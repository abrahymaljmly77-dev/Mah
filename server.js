import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import pino from 'pino';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const publicDir = path.join(__dirname, 'public');
const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const waAuthDir = path.join('/tmp', 'almunir-wa-auth');

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(express.json({ limit: '1mb' }));

// WhatsApp Linked Devices (Baileys) session state
let waSock = null;
let waState = 'disconnected'; // 'disconnected' | 'connecting' | 'qr' | 'connected'
let waQrDataUrl = null;
let waUser = null;
let waLastError = '';
let waManualDisconnect = false;
let waConnectLock = false;
let waBatchBusy = false;

function isCloudApiConfigured() {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
  );
}

function getWhatsAppStatusPayload() {
  const cloudApiConfigured = isCloudApiConfigured();
  const qrConnected = waState === 'connected' && Boolean(waSock);
  return {
    configured: cloudApiConfigured || qrConnected,
    cloudApiConfigured,
    qrConnected,
    mode: cloudApiConfigured ? 'cloud' : qrConnected ? 'qr' : 'none',
    waState,
    qrDataUrl: waState === 'qr' ? waQrDataUrl : null,
    waUser,
    lastError: waLastError,
  };
}

async function connectWhatsAppSocket() {
  if (waConnectLock) return;
  if (waState === 'connected' && waSock) return;

  waConnectLock = true;
  waManualDisconnect = false;
  waLastError = '';
  if (waState !== 'qr') {
    waState = 'connecting';
  }

  try {
    fs.mkdirSync(waAuthDir, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(waAuthDir);
    const { version } = await fetchLatestBaileysVersion();

    if (waSock) {
      try {
        waSock.end(undefined);
      } catch {}
      waSock = null;
    }

    const sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      browser: Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: false,
      printQRInTerminal: false,
    });
    waSock = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      if (waSock !== sock) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          waQrDataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 2 });
          waState = 'qr';
          waLastError = '';
        } catch (err) {
          waLastError = 'تعذر إنشاء رمز QR';
        }
      }

      if (connection === 'open') {
        waState = 'connected';
        waQrDataUrl = null;
        waLastError = '';
        waUser = sock.user
          ? {
              id: sock.user.id || '',
              name: sock.user.name || '',
            }
          : null;
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut;
        waSock = null;
        waQrDataUrl = null;

        if (waManualDisconnect || isLoggedOut) {
          waState = 'disconnected';
          waUser = null;
          if (isLoggedOut) {
            fs.rmSync(waAuthDir, { recursive: true, force: true });
            waLastError = 'تم تسجيل الخروج من الواتساب على الهاتف';
          }
        } else if (
          statusCode === DisconnectReason.restartRequired ||
          statusCode === 515 ||
          statusCode === 408 ||
          statusCode === 428 ||
          statusCode === 503
        ) {
          waState = 'connecting';
          setTimeout(() => {
            if (!waManualDisconnect) {
              connectWhatsAppSocket().catch(() => {});
            }
          }, 1200);
        } else {
          waState = 'disconnected';
          waUser = null;
          waLastError =
            lastDisconnect?.error?.message || 'انقطع الاتصال بواتساب';
        }
      }
    });
  } catch (err) {
    waState = 'disconnected';
    waQrDataUrl = null;
    waLastError = err?.message || 'تعذر بدء اتصال واتساب';
  } finally {
    waConnectLock = false;
  }
}

// Auto-resume existing Linked Device session if present
if (fs.existsSync(path.join(waAuthDir, 'creds.json'))) {
  connectWhatsAppSocket().catch(() => {});
}

app.get('/api/firebase-config', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const raw = fs.readFileSync(firebaseConfigPath, 'utf8');
    res.json(JSON.parse(raw));
  } catch (err) {
    res.status(500).json({ error: 'Firebase configuration not available' });
  }
});

app.get('/api/whatsapp/status', (_req, res) => {
  res.json(getWhatsAppStatusPayload());
});

app.post('/api/whatsapp/qr/connect', async (_req, res) => {
  if (waState === 'disconnected') {
    await connectWhatsAppSocket();
  }
  const deadline = Date.now() + 6000;
  while (
    Date.now() < deadline &&
    waState === 'connecting' &&
    !waQrDataUrl &&
    !waLastError
  ) {
    await new Promise((r) => setTimeout(r, 250));
  }
  res.json(getWhatsAppStatusPayload());
});

app.post('/api/whatsapp/qr/disconnect', async (_req, res) => {
  waManualDisconnect = true;
  if (waSock) {
    try {
      await waSock.logout();
    } catch {}
    try {
      waSock.end(undefined);
    } catch {}
    waSock = null;
  }
  fs.rmSync(waAuthDir, { recursive: true, force: true });
  waState = 'disconnected';
  waQrDataUrl = null;
  waUser = null;
  waLastError = '';
  res.json(getWhatsAppStatusPayload());
});

app.post('/api/whatsapp/send-batch', async (req, res) => {
  const cloudApiConfigured = isCloudApiConfigured();
  const qrConnected = waState === 'connected' && Boolean(waSock);

  if (!cloudApiConfigured && !qrConnected) {
    return res.status(503).json({
      error: 'يرجى ربط الواتساب برمز QR أولاً أو ضبط WhatsApp Business API على الخادم.',
      configured: false,
    });
  }

  if (waBatchBusy) {
    return res.status(409).json({
      error: 'توجد دفعة رسائل قيد الإرسال حالياً. يرجى الانتظار حتى تكتمل.',
    });
  }

  const items = req.body?.messages;
  if (!Array.isArray(items) || items.length === 0 || items.length > 500) {
    return res.status(400).json({ error: 'قائمة الرسائل غير صالحة (مطلوب من 1 إلى 500 رسالة).' });
  }

  waBatchBusy = true;
  const results = [];
  try {

  if (cloudApiConfigured) {
    const token = process.env.WHATSAPP_ACCESS_TOKEN;
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const templateName = process.env.WHATSAPP_TEMPLATE_NAME || '';
    const templateLang = process.env.WHATSAPP_TEMPLATE_LANG || 'ar';
    const endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`;

    for (const item of items) {
      const to = String(item?.to || '').replace(/\D/g, '');
      const body = String(item?.body || '').trim().slice(0, 4096);
      const name = String(item?.name || '').trim();
      const debt = String(item?.debt || '').trim();
      const station = String(item?.station || '').trim();

      if (to.length < 7 || to.length > 15 || !body) {
        results.push({
          id: item?.id ?? null,
          name,
          to,
          ok: false,
          error: 'رقم الهاتف أو نص الرسالة غير صالح',
        });
        continue;
      }

      const payload = templateName
        ? {
            messaging_product: 'whatsapp',
            to,
            type: 'template',
            template: {
              name: templateName,
              language: { code: templateLang },
              components: [
                {
                  type: 'body',
                  parameters: [
                    { type: 'text', text: name || 'المشترك' },
                    { type: 'text', text: debt || '0' },
                    { type: 'text', text: station || 'المنير' },
                  ],
                },
              ],
            },
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to,
            type: 'text',
            text: { preview_url: false, body },
          };

      try {
        const apiRes = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });
        const data = await apiRes.json().catch(() => ({}));
        if (!apiRes.ok) {
          results.push({
            id: item?.id ?? null,
            name,
            to,
            ok: false,
            error: data?.error?.message || `HTTP ${apiRes.status}`,
          });
        } else {
          results.push({
            id: item?.id ?? null,
            name,
            to,
            ok: true,
            messageId: data?.messages?.[0]?.id || null,
          });
        }
      } catch (err) {
        results.push({
          id: item?.id ?? null,
          name,
          to,
          ok: false,
          error: 'تعذر الاتصال بخدمة واتساب',
        });
      }

      if (items.length > 1) {
        await new Promise((r) => setTimeout(r, 120));
      }
    }
  } else {
    // Send via Linked WhatsApp Device (Baileys)
    for (const item of items) {
      const to = String(item?.to || '').replace(/\D/g, '');
      const body = String(item?.body || '').trim().slice(0, 4096);
      const name = String(item?.name || '').trim();

      if (to.length < 7 || to.length > 15 || !body) {
        results.push({
          id: item?.id ?? null,
          name,
          to,
          ok: false,
          error: 'رقم الهاتف أو نص الرسالة غير صالح',
        });
        continue;
      }

      if (waState !== 'connected' || !waSock) {
        results.push({
          id: item?.id ?? null,
          name,
          to,
          ok: false,
          error: 'انقطع اتصال الواتساب بالخادم',
        });
        continue;
      }

      try {
        let jid = `${to}@s.whatsapp.net`;
        const check = await waSock.onWhatsApp(to).catch(() => null);
        if (Array.isArray(check) && check.length > 0) {
          if (!check[0].exists) {
            results.push({
              id: item?.id ?? null,
              name,
              to,
              ok: false,
              error: 'الرقم غير مسجل على واتساب',
            });
            continue;
          }
          if (check[0].jid) {
            jid = check[0].jid;
          }
        }
        const sentMsg = await waSock.sendMessage(jid, { text: body });
        results.push({
          id: item?.id ?? null,
          name,
          to,
          ok: true,
          messageId: sentMsg?.key?.id || null,
        });
      } catch (err) {
        results.push({
          id: item?.id ?? null,
          name,
          to,
          ok: false,
          error: err?.message || 'تعذر إرسال الرسالة',
        });
      }

      if (items.length > 1) {
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
  }

  const sent = results.filter((r) => r.ok).length;
  res.json({ sent, failed: results.length - sent, results });
  } finally {
    waBatchBusy = false;
  }
});

app.post(
  '/api/accounts/parse-sqlite',
  express.raw({ type: '*/*', limit: '20mb' }),
  (req, res) => {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length < 100) {
      return res.status(400).json({ error: 'ملف قاعدة البيانات غير صالح أو فارغ.' });
    }
    if (buf.subarray(0, 15).toString('ascii') !== 'SQLite format 3') {
      return res.status(400).json({ error: 'الملف المرفوع ليس قاعدة بيانات SQLite صالحة.' });
    }

    const tmpPath = path.join(
      '/tmp',
      `almunir-sqlite-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
    );

    let db = null;
    try {
      fs.writeFileSync(tmpPath, buf);
      db = new DatabaseSync(tmpPath, { open: true, readOnly: true });
      const tables = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('android_metadata','room_master_table')"
        )
        .all()
        .map((r) => String(r.name || ''));

      if (!tables.length) {
        return res.status(400).json({ error: 'قاعدة البيانات لا تحتوي على جداول.' });
      }

      const normCol = (c) =>
        String(c || '')
          .toLowerCase()
          .replace(/[^a-z0-9\u0600-\u06FF]/g, '');

      const accountLookup = new Map();
      const tableMeta = [];

      for (const tbl of tables) {
        const quoted = `"${tbl.replace(/"/g, '""')}"`;
        const cols = db
          .prepare(`PRAGMA table_info(${quoted})`)
          .all()
          .map((c) => String(c.name || ''));
        const rows = db.prepare(`SELECT * FROM ${quoted} LIMIT 50000`).all();
        tableMeta.push({ tbl, cols, rows });

        const colNorms = cols.map((c) => ({ raw: c, norm: normCol(c) }));
        const idCol = colNorms.find((c) => ['id', 'accountid', 'accid', 'cid'].includes(c.norm))?.raw;
        const nameCol = colNorms.find((c) =>
          ['name', 'accountname', 'customername', 'title', 'اسمالحساب', 'الاسم'].includes(c.norm)
        )?.raw;
        const hasAmount = colNorms.some((c) =>
          ['amount', 'value', 'debit', 'credit', 'المبلغ', 'مدين', 'دائن'].includes(c.norm)
        );
        if (idCol && nameCol && !hasAmount) {
          for (const r of rows) {
            if (r[idCol] !== undefined && r[idCol] !== null && r[nameCol]) {
              accountLookup.set(String(r[idCol]), String(r[nameCol]).trim());
            }
          }
        }
      }

      let bestEntries = [];
      let sourceTable = '';

      for (const { tbl, cols, rows } of tableMeta) {
        if (!rows.length) continue;
        const colNorms = cols.map((c) => ({ raw: c, norm: normCol(c) }));
        const findCol = (list) => colNorms.find((c) => list.includes(c.norm))?.raw;

        const nameCol = findCol([
          'accountname',
          'accname',
          'customername',
          'account',
          'name',
          'title',
          'اسمالحساب',
          'الحساب',
          'الاسم',
        ]);
        const fkCol = findCol(['accountid', 'accid', 'customerid', 'cid', 'pid']);
        const amountCol = findCol(['amount', 'value', 'money', 'price', 'sum', 'المبلغ', 'القيمه']);
        const debitCol = findCol(['debit', 'out', 'madin', 'عليه', 'مدين']);
        const creditCol = findCol(['credit', 'in', 'dain', 'له', 'دائن']);
        const typeCol = findCol(['type', 'kind', 'transtype', 'optype', 'direction', 'النوع', 'نوعالحساب']);
        const dateCol = findCol(['date', 'transdate', 'createdat', 'timestamp', 'day', 'التاريخ']);
        const noteCol = findCol(['note', 'notes', 'details', 'description', 'memo', 'statement', 'البيان', 'ملاحظات']);

        if ((!nameCol && !fkCol) || (!amountCol && !debitCol && !creditCol)) continue;

        const entries = [];
        for (const r of rows) {
          let accountName = nameCol ? String(r[nameCol] ?? '').trim() : '';
          if (!accountName && fkCol && r[fkCol] !== undefined && r[fkCol] !== null) {
            accountName = accountLookup.get(String(r[fkCol])) || '';
          }
          if (!accountName) continue;

          let dateVal = dateCol ? r[dateCol] : '';
          if (typeof dateVal === 'number' && dateVal > 100000000000) {
            dateVal = new Date(dateVal).toISOString().slice(0, 10);
          } else if (typeof dateVal === 'number' && dateVal > 1000000000) {
            dateVal = new Date(dateVal * 1000).toISOString().slice(0, 10);
          } else {
            dateVal = String(dateVal ?? '').trim();
          }

          const note = noteCol ? String(r[noteCol] ?? '').trim() : '';

          const dNum = debitCol ? Number(r[debitCol]) : 0;
          const cNum = creditCol ? Number(r[creditCol]) : 0;
          if ((Number.isFinite(dNum) && dNum > 0) || (Number.isFinite(cNum) && cNum > 0)) {
            if (dNum > 0) entries.push({ accountName, type: 'debit', amount: dNum, date: dateVal, note });
            if (cNum > 0) entries.push({ accountName, type: 'credit', amount: cNum, date: dateVal, note });
            continue;
          }

          const amt = amountCol ? Number(r[amountCol]) : NaN;
          if (!Number.isFinite(amt) || amt === 0) continue;

          let typeVal = typeCol ? String(r[typeCol] ?? '').trim().toLowerCase() : '';
          let mappedType = null;
          if (
            typeVal === '0' ||
            typeVal === 'debit' ||
            typeVal === 'dr' ||
            typeVal === 'out' ||
            typeVal.includes('عليه') ||
            typeVal.includes('مدين')
          ) {
            mappedType = 'debit';
          } else if (
            typeVal === '1' ||
            typeVal === 'credit' ||
            typeVal === 'cr' ||
            typeVal === 'in' ||
            typeVal.includes('له') ||
            typeVal.includes('دائن')
          ) {
            mappedType = 'credit';
          } else {
            mappedType = amt < 0 ? 'debit' : 'credit';
          }

          entries.push({
            accountName,
            type: mappedType,
            amount: Math.abs(amt),
            date: dateVal,
            note,
          });
        }

        if (entries.length > bestEntries.length) {
          bestEntries = entries;
          sourceTable = tbl;
        }
      }

      if (!bestEntries.length) {
        return res.status(400).json({
          error: `لم يتم العثور على جدول حركات مالية متوافق في قاعدة البيانات (الجداول الموجودة: ${tables.join('، ')}).`,
        });
      }

      res.json({ sourceTable, entries: bestEntries });
    } catch (err) {
      res.status(500).json({ error: 'تعذر قراءة ملف قاعدة بيانات SQLite. تأكد من سلامة الملف.' });
    } finally {
      try {
        if (db) db.close();
      } catch {}
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {}
    }
  }
);

app.use(
  express.static(publicDir, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('sw.js')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      } else if (filePath.endsWith('version.json')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      } else if (filePath.endsWith('.webmanifest')) {
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      } else if (filePath.includes(`${path.sep}downloads${path.sep}`)) {
        const safeName = path.basename(filePath).replace(/[^a-zA-Z0-9._-]/g, '_');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      } else if (filePath.endsWith('xlsx.full.min.js') || filePath.includes(`${path.sep}vendor${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=2592000');
      } else if (filePath.endsWith('.html') || filePath.endsWith('.js')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    },
  })
);

app.get('*', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Server running at http://${HOST}:${PORT}`);
});

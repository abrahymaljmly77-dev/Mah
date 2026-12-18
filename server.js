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
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const publicDir = path.join(__dirname, 'public');
const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const versionJsonPath = path.join(publicDir, 'version.json');
const waAuthDir = path.join('/tmp', 'almunir-wa-auth');
const DEFAULT_PUBLIC_ORIGIN = 'https://ais-pre-h2m4vpzjdc2o3sj7dacngj-1027699114895.europe-west2.run.app';
const bundleMemoryCache = new Map();

function readVersionManifest() {
  try {
    return JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));
  } catch {
    return {
      version: '2.15.35',
      build: 72,
      releasedAt: new Date().toISOString().slice(0, 10),
      updateUrl: `${DEFAULT_PUBLIC_ORIGIN}/?station=almunir_main`,
      notes: 'تحديث شامل لواجهة البطاقات والأزرار وتحسين سرعة الطباعة الحرارية وتوحيد أسماء ملفات المشاركة PDF.',
    };
  }
}

function resolvePublicBaseUrl(req) {
  const mf = readVersionManifest();
  let fallbackOrigin = DEFAULT_PUBLIC_ORIGIN;
  try {
    if (mf.updateUrl && /^https:\/\//i.test(mf.updateUrl)) {
      fallbackOrigin = new URL(mf.updateUrl).origin;
    }
  } catch {}
  try {
    const rawHost = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim();
    const rawProto = String(req?.headers?.['x-forwarded-proto'] || req?.protocol || 'https').split(',')[0].trim().toLowerCase();
    const hostLower = rawHost.toLowerCase();
    const isLocalOrDev =
      !hostLower ||
      hostLower.startsWith('localhost') ||
      hostLower.startsWith('127.0.0.1') ||
      hostLower.startsWith('0.0.0.0') ||
      hostLower.includes('ais-dev-');
    if (!isLocalOrDev && rawProto === 'https') {
      return `https://${rawHost}`;
    }
  } catch {}
  return fallbackOrigin;
}

function escapeInlineScript(code) {
  return String(code || '').replace(/<\/script/gi, '<\\/script');
}

function rewriteAppUrls(html, publicBaseUrl) {
  const liveAppUrl = `${publicBaseUrl}/?station=almunir_main`;
  const liveVerUrl = `${publicBaseUrl}/version.json`;
  return String(html || '')
    .replace(/window\.ALMUNIR_DEFAULT_UPDATE_URL\s*=\s*'[^']*'/g, `window.ALMUNIR_DEFAULT_UPDATE_URL='${liveAppUrl}'`)
    .replace(/window\.ALMUNIR_REMOTE_VERSION_URL\s*=\s*'[^']*'/g, `window.ALMUNIR_REMOTE_VERSION_URL='${liveVerUrl}'`);
}

function buildSingleFileAppHtml(publicBaseUrl) {
  let html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  html = rewriteAppUrls(html, publicBaseUrl);

  // Embed app icon as data URI so standalone HTML has zero broken links
  let iconDataUri = '';
  try {
    const pngBuf = fs.readFileSync(path.join(publicDir, 'pwa-192x192.png'));
    iconDataUri = `data:image/png;base64,${pngBuf.toString('base64')}`;
  } catch {}
  let svgDataUri = '';
  try {
    const svgBuf = fs.readFileSync(path.join(publicDir, 'icon.svg'));
    svgDataUri = `data:image/svg+xml;base64,${svgBuf.toString('base64')}`;
  } catch {}

  html = html
    .replace(/<link rel="manifest"[^>]*>/gi, '')
    .replace(/href="\/pwa-192x192\.png"/gi, iconDataUri ? `href="${iconDataUri}"` : 'href="#"')
    .replace(/href="\/apple-touch-icon\.png"/gi, iconDataUri ? `href="${iconDataUri}"` : 'href="#"')
    .replace(/href="\/icon\.svg"/gi, svgDataUri ? `href="${svgDataUri}"` : 'href="#"');

  // Mark standalone mode before boot script runs
  html = html.replace(
    '<body class="auth-locked"><script>',
    '<body class="auth-locked"><script>window.__ALMUNIR_SINGLE_FILE__=true;'
  );

  // Inline classic scripts (supports both direct <script src="..."> tags and lazy-loaded modules)
  const classicScripts = [
    'xlsx.full.min.js',
    'pdf_templates.js',
    'thermal_printer.js',
    'solar_systems.js',
    'smart_tools.js',
    'owner_reports.js',
    'auto_backup.js',
    'import_excel.js',
    'import_accounts.js',
  ];
  const extraClassicScripts = [];
  for (const file of classicScripts) {
    const tag = `<script src="${file}"></script>`;
    const js = escapeInlineScript(fs.readFileSync(path.join(publicDir, file), 'utf8'));
    if (html.includes(tag)) {
      html = html.replace(tag, () => `<script>${js}</script>`);
    } else {
      extraClassicScripts.push(`<script>${js}</script>`);
    }
  }
  if (extraClassicScripts.length) {
    html = html.replace('<!--ALMUNIR_DEFERRED_BUNDLE_SLOT-->', () => extraClassicScripts.join(''));
  }

  // Build ES module importmap for Firebase vendor bundles
  const fbAppCode = fs.readFileSync(path.join(publicDir, 'vendor/firebase/firebase-app.js'), 'utf8');
  const fbAuthCode = fs
    .readFileSync(path.join(publicDir, 'vendor/firebase/firebase-auth.js'), 'utf8')
    .replace(/from\s*["']\.\/firebase-app\.js["']/g, 'from"almunir-firebase-app"');
  const fbFsCode = fs
    .readFileSync(path.join(publicDir, 'vendor/firebase/firebase-firestore.js'), 'utf8')
    .replace(/from\s*["']\.\/firebase-app\.js["']/g, 'from"almunir-firebase-app"');

  const importMap = {
    imports: {
      'almunir-firebase-app': `data:text/javascript;base64,${Buffer.from(fbAppCode, 'utf8').toString('base64')}`,
      'almunir-firebase-auth': `data:text/javascript;base64,${Buffer.from(fbAuthCode, 'utf8').toString('base64')}`,
      'almunir-firebase-firestore': `data:text/javascript;base64,${Buffer.from(fbFsCode, 'utf8').toString('base64')}`,
    },
  };

  const rewriteAppModule = (code) =>
    escapeInlineScript(
      code
        .replace(/['"]\.\/vendor\/firebase\/firebase-app\.js['"]/g, '"almunir-firebase-app"')
        .replace(/['"]\.\/vendor\/firebase\/firebase-auth\.js['"]/g, '"almunir-firebase-auth"')
        .replace(/['"]\.\/vendor\/firebase\/firebase-firestore\.js['"]/g, '"almunir-firebase-firestore"')
    );

  const cloudSyncJs = rewriteAppModule(fs.readFileSync(path.join(publicDir, 'cloud_sync.js'), 'utf8'));
  const driveBackupJs = rewriteAppModule(fs.readFileSync(path.join(publicDir, 'drive_backup.js'), 'utf8'));

  const modTags = '<script type="module" src="cloud_sync.js"></script><script type="module" src="drive_backup.js"></script>';
  const modSingleTag = '<script type="module" src="cloud_sync.js"></script>';
  const modReplacement = `<script type="importmap">${JSON.stringify(importMap)}</script><script type="module">${cloudSyncJs}</script><script type="module">${driveBackupJs}</script>`;
  if (html.includes(modTags)) {
    html = html.replace(modTags, () => modReplacement);
  } else if (html.includes(modSingleTag)) {
    html = html.replace(modSingleTag, () => modReplacement);
  } else {
    html = html.replace('</body>', () => `${modReplacement}</body>`);
  }

  return html;
}

function buildGoogleSitesEmbedHtml(publicBaseUrl) {
  const appUrl = `${publicBaseUrl}/?station=almunir_main`;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>المنير | نظام إدارة المحطة</title>
<style>
html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#0c263b;font-family:system-ui,-apple-system,sans-serif}
iframe{border:0;width:100%;height:100vh;display:block;background:#eff3f7}
.bar{position:fixed;bottom:10px;left:10px;z-index:9;opacity:.88}
.bar a{background:#0c263b;color:#fff;text-decoration:none;padding:6px 12px;border-radius:8px;font-size:12px;border:1px solid rgba(255,255,255,.35)}
</style>
</head>
<body>
<iframe src="${appUrl}" allow="clipboard-read; clipboard-write; bluetooth" allowfullscreen loading="eager" referrerpolicy="no-referrer-when-downgrade"></iframe>
<div class="bar"><a href="${appUrl}" target="_blank" rel="noopener noreferrer">فتح في نافذة مستقلة</a></div>
</body>
</html>`;
}

function buildZipBuffer(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);

  for (const entry of files) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const crc = zlib.crc32(rawBuf) >>> 0;
    const deflated = zlib.deflateRawSync(rawBuf, { level: 6 });
    const useDeflate = deflated.length < rawBuf.length;
    const payload = useDeflate ? deflated : rawBuf;
    const method = useDeflate ? 8 : 0;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0800, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(dosTime, 12);
    cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);

    localParts.push(lfh, nameBuf, payload);
    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + payload.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function collectPublicFilesForBundle(publicBaseUrl, prefix = '') {
  const entries = [];
  const walk = (dir, relBase) => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = relBase ? `${relBase}/${item.name}` : item.name;
      if (rel === 'downloads' || rel.startsWith('downloads/')) continue;
      const full = path.join(dir, item.name);
      if (item.isDirectory()) {
        walk(full, rel);
      } else if (item.isFile()) {
        let data = fs.readFileSync(full);
        if (rel === 'index.html') {
          data = Buffer.from(rewriteAppUrls(data.toString('utf8'), publicBaseUrl), 'utf8');
        } else if (rel === 'version.json') {
          const mf = readVersionManifest();
          mf.updateUrl = `${publicBaseUrl}/?station=almunir_main`;
          data = Buffer.from(JSON.stringify(mf, null, 2), 'utf8');
        }
        entries.push({ name: prefix ? `${prefix}/${rel}` : rel, data });
      }
    }
  };
  walk(publicDir, '');
  return entries;
}

function getCachedBundle(key, publicBaseUrl, builder) {
  const mf = readVersionManifest();
  const idxMtime = fs.statSync(path.join(publicDir, 'index.html')).mtimeMs;
  const verMtime = fs.existsSync(versionJsonPath) ? fs.statSync(versionJsonPath).mtimeMs : 0;
  const sig = `${mf.version}:${mf.build}:${idxMtime}:${verMtime}:${publicBaseUrl}`;
  const hit = bundleMemoryCache.get(key);
  if (hit && hit.sig === sig) return hit.payload;
  const payload = builder();
  bundleMemoryCache.set(key, { sig, payload });
  return payload;
}

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Gzip compression for text/JS/JSON/HTML/SVG responses to accelerate mobile loads
app.use((req, res, next) => {
  if (req.method === 'HEAD') return next();
  const ae = String(req.headers['accept-encoding'] || '');
  if (!/\bgzip\b/i.test(ae)) return next();

  let gzip = null;
  let decided = false;
  let sockNeedsDrain = false;
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  const origWriteHead = res.writeHead.bind(res);

  const shouldCompress = () => {
    if (res.statusCode < 200 || res.statusCode === 204 || res.statusCode === 304) return false;
    if (res.getHeader('Content-Encoding')) return false;
    const ct = String(res.getHeader('Content-Type') || '');
    if (!/(text\/|javascript|json|svg\+xml|manifest|xml)/i.test(ct)) return false;
    const cl = Number(res.getHeader('Content-Length'));
    if (Number.isFinite(cl) && cl > 0 && cl < 860) return false;
    return true;
  };

  res.on('drain', () => {
    if (sockNeedsDrain && gzip) {
      sockNeedsDrain = false;
      gzip.resume();
    }
  });

  res.on('close', () => {
    if (gzip && !gzip.destroyed) {
      try { gzip.destroy(); } catch {}
    }
  });

  const initStream = () => {
    if (decided) return;
    decided = true;
    if (!shouldCompress()) return;
    res.removeHeader('Content-Length');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    gzip = zlib.createGzip({ level: 6 });
    gzip.on('data', (chunk) => {
      if (origWrite(chunk) === false) {
        sockNeedsDrain = true;
        gzip.pause();
      }
    });
    gzip.on('drain', () => {
      if (!sockNeedsDrain) res.emit('drain');
    });
    gzip.on('end', () => origEnd());
    gzip.on('error', () => {
      try { origEnd(); } catch {}
    });
  };

  res.writeHead = (statusCode, ...rest) => {
    if (rest.length && typeof rest[rest.length - 1] === 'object' && rest[rest.length - 1] !== null) {
      const hdrs = rest[rest.length - 1];
      for (const [k, v] of Object.entries(hdrs)) res.setHeader(k, v);
      rest.pop();
    }
    res.statusCode = statusCode;
    initStream();
    return origWriteHead(statusCode, ...rest);
  };

  res.write = (chunk, encoding, cb) => {
    initStream();
    if (gzip) return gzip.write(chunk, encoding, cb);
    return origWrite(chunk, encoding, cb);
  };

  res.end = (chunk, encoding, cb) => {
    if (!decided && (!chunk || chunk.length < 860) && !res.getHeader('Content-Length')) {
      decided = true;
    } else {
      initStream();
    }
    if (gzip) {
      if (typeof chunk === 'function') {
        cb = chunk;
        chunk = undefined;
      }
      if (typeof encoding === 'function') {
        cb = encoding;
        encoding = undefined;
      }
      if (cb) res.once('finish', cb);
      if (chunk !== undefined) gzip.end(chunk, encoding);
      else gzip.end();
      return res;
    }
    return origEnd(chunk, encoding, cb);
  };

  next();
});

app.use(express.json({ limit: '1mb' }));

// Dynamic version manifest and live bundle downloads
app.get('/version.json', (req, res) => {
  const mf = readVersionManifest();
  const baseUrl = resolvePublicBaseUrl(req);
  mf.updateUrl = `${baseUrl}/?station=almunir_main`;
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.json(mf);
});

app.get(['/downloads/AlMunir-App.html', '/downloads/index.html', '/downloads/AlMunir-GoogleSite.html'], (req, res) => {
  try {
    const baseUrl = resolvePublicBaseUrl(req);
    const html = getCachedBundle('singlehtml', baseUrl, () =>
      Buffer.from(buildSingleFileAppHtml(baseUrl), 'utf8')
    );
    const downloadName = req.path.endsWith('index.html') ? 'index.html' : 'AlMunir-App.html';
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (err) {
    res.status(500).type('text/plain; charset=utf-8').send('Failed to build standalone HTML');
  }
});

app.get('/downloads/AlMunir-GoogleSites-Embed.html', (req, res) => {
  try {
    const baseUrl = resolvePublicBaseUrl(req);
    const html = getCachedBundle('googlesites', baseUrl, () =>
      Buffer.from(buildGoogleSitesEmbedHtml(baseUrl), 'utf8')
    );
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Content-Disposition', 'attachment; filename="AlMunir-GoogleSites-Embed.html"');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch {
    res.status(500).type('text/plain; charset=utf-8').send('Failed to build embed HTML');
  }
});

app.get(['/downloads/AlMunir-App.zip', '/downloads/AlMunir-AppMint.zip'], (req, res) => {
  try {
    const baseUrl = resolvePublicBaseUrl(req);
    const zip = getCachedBundle('appmint', baseUrl, () =>
      buildZipBuffer(collectPublicFilesForBundle(baseUrl, ''))
    );
    const downloadName = req.path.endsWith('AlMunir-App.zip') ? 'AlMunir-App.zip' : 'AlMunir-AppMint.zip';
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('Content-Type', 'application/zip');
    res.send(zip);
  } catch {
    res.status(500).type('text/plain; charset=utf-8').send('Failed to build App bundle');
  }
});

app.get('/downloads/AlMunir-GoogleHosting.zip', (req, res) => {
  try {
    const baseUrl = resolvePublicBaseUrl(req);
    const zip = getCachedBundle('firebasehosting', baseUrl, () => {
      let projectId = 'gen-lang-client-0406012233';
      try {
        const cfg = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));
        if (cfg.projectId) projectId = cfg.projectId;
      } catch {}
      const firebaseJson = JSON.stringify(
        {
          hosting: {
            public: 'public',
            ignore: ['firebase.json', '**/.*', '**/node_modules/**'],
            rewrites: [{ source: '**', destination: '/index.html' }],
          },
        },
        null,
        2
      );
      const firebaserc = JSON.stringify({ projects: { default: projectId } }, null, 2);
      const files = [
        { name: 'firebase.json', data: firebaseJson },
        { name: '.firebaserc', data: firebaserc },
        ...collectPublicFilesForBundle(baseUrl, 'public'),
      ];
      return buildZipBuffer(files);
    });
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Content-Disposition', 'attachment; filename="AlMunir-GoogleHosting.zip"');
    res.setHeader('Content-Type', 'application/zip');
    res.send(zip);
  } catch {
    res.status(500).type('text/plain; charset=utf-8').send('Failed to build Google Hosting bundle');
  }
});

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

app.post('/api/whatsapp/send-pdf', async (req, res) => {
  if (waState !== 'connected' || !waSock) {
    return res.status(503).json({ ok: false, configured: false, error: 'واتساب غير متصل بالخادم' });
  }
  const to = String(req.body?.to || '').replace(/\D/g, '');
  const b64 = String(req.body?.pdfBase64 || '').trim();
  const caption = String(req.body?.caption || '').trim().slice(0, 2000);
  const rawName = String(req.body?.fileName || 'document.pdf').replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || 'document.pdf';
  const fileName = rawName.toLowerCase().endsWith('.pdf') ? rawName : `${rawName}.pdf`;

  if (to.length < 7 || to.length > 15 || !b64 || b64.length > 20 * 1024 * 1024) {
    return res.status(400).json({ ok: false, error: 'بيانات الإرسال غير صالحة' });
  }

  try {
    const pdfBuf = Buffer.from(b64, 'base64');
    if (!pdfBuf.length) {
      return res.status(400).json({ ok: false, error: 'ملف PDF فارغ' });
    }
    let jid = `${to}@s.whatsapp.net`;
    const check = await waSock.onWhatsApp(to).catch(() => null);
    if (Array.isArray(check) && check.length > 0) {
      if (!check[0].exists) {
        return res.status(404).json({ ok: false, error: 'الرقم غير مسجل على واتساب' });
      }
      if (check[0].jid) {
        jid = check[0].jid;
      }
    }
    const sentMsg = await waSock.sendMessage(jid, {
      document: pdfBuf,
      mimetype: 'application/pdf',
      fileName,
      caption: caption || undefined,
    });
    return res.json({ ok: true, sentDirect: true, messageId: sentMsg?.key?.id || null });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err?.message || 'تعذر إرسال ملف PDF عبر واتساب' });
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
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        if (filePath.endsWith('.zip')) {
          res.setHeader('Content-Type', 'application/zip');
        } else if (filePath.endsWith('.html')) {
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
        }
      } else if (filePath.endsWith('xlsx.full.min.js') || filePath.includes(`${path.sep}vendor${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=2592000');
      } else if (filePath.endsWith('.html') || filePath.endsWith('.js')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    },
  })
);

app.use(['/downloads', '/api', '/vendor', '/assets'], (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  if (req.baseUrl === '/api') {
    return res.status(404).json({ error: 'المسار المطلوب غير موجود.' });
  }
  return res.status(404).type('text/plain; charset=utf-8').send('File not found');
});

app.get('*', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Server running at http://${HOST}:${PORT}`);
});

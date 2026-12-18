function importAccountsFile(event) {
  const input = event && event.target;
  const file = input && input.files && input.files[0];
  if (!file) return;
  const resetInput = () => {
    if (input) input.value = '';
  };
  processImportedAccountFile(file).finally(resetInput);
}

async function importAttachedAccountsCsv() {
  const url = '/assets/aistudio/______________________________________71027b7b.csv';
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('تعذر تحميل ملف الحسابات المرفق');
    const blob = await res.blob();
    const file = new File([blob], 'كشف-الحسابات-السابقة.csv', { type: 'text/csv' });
    await processImportedAccountFile(file);
  } catch (err) {
    showAccountImportNotice(
      'تعذر فتح الملف المرفق',
      escHtmlAcc(err?.message || 'حدث خطأ أثناء تحميل الملف')
    );
  }
}

function escHtmlAcc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function showAccountImportNotice(title, htmlBody) {
  if (typeof window.openModal === 'function') {
    window.openModal(
      title,
      `<div class="notice">${htmlBody}</div>
       <div class="actions"><button type="button" onclick="closeModal()">إغلاق</button></div>`
    );
  }
}

async function processImportedAccountFile(file) {
  const name = String(file.name || '').toLowerCase();
  try {
    if (file.size > 25 * 1024 * 1024) {
      throw new Error('حجم الملف أكبر من الحد المسموح (25 ميجابايت)');
    }

    if (name.endsWith('.json')) {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (parsed && parsed.format === 'almunir-account-book-backup') {
        mergeAccountBackupObject(parsed, file.name, false);
        return;
      }
      if (parsed && parsed.format === 'almunir-full-backup' && parsed.data) {
        const cust = Array.isArray(parsed.data.customers) ? parsed.data.customers.length : 0;
        const acc = Array.isArray(parsed.data.accounts) ? parsed.data.accounts.length : 0;
        const led = Array.isArray(parsed.data.ledger) ? parsed.data.ledger.length : 0;
        window.openModal(
          'تأكيد استعادة النسخة الكاملة',
          `<div class="notice">سيتم استبدال بيانات التطبيق الحالية بمحتوى النسخة الكاملة (<b>${cust}</b> مشترك، <b>${acc}</b> حساب، <b>${led}</b> حركة).</div>
           <div class="actions">
             <button type="button" class="danger" id="confirmFullJsonRestoreBtn">تأكيد الاستبدال والاستعادة</button>
             <button type="button" class="secondary" onclick="closeModal()">إلغاء</button>
           </div>`
        );
        const btn = document.getElementById('confirmFullJsonRestoreBtn');
        if (btn) {
          btn.onclick = () => {
            window.closeModal();
            restoreFullBackupObject(parsed);
          };
        }
        return;
      }
      if (Array.isArray(parsed)) {
        const entries = normalizeGenericAccountObjects(parsed);
        promptMergeNormalizedLedger(entries, file.name);
        return;
      }
      throw new Error('صيغة ملف JSON غير مدعومة لدفتر الحسابات');
    }

    if (name.endsWith('.db') || name.endsWith('.sqlite') || name.endsWith('.sqlite3')) {
      if (typeof window.openModal === 'function') {
        window.openModal(
          'جارٍ قراءة قاعدة البيانات',
          '<p class="muted">يتم تحليل جداول قاعدة البيانات واستخراج الحسابات والحركات السابقة…</p>'
        );
      }
      const buffer = await file.arrayBuffer();
      const res = await fetch('/api/accounts/parse-sqlite', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Name': encodeURIComponent(file.name || 'accounts.db'),
        },
        body: buffer,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'تعذر قراءة ملف قاعدة البيانات');
      }
      const entries = normalizeGenericAccountObjects(data.entries || []);
      promptMergeNormalizedLedger(entries, file.name, data.sourceTable ? `الجدول: ${data.sourceTable}` : '');
      return;
    }

    // CSV / XLSX / XLS
    if (!window.XLSX && typeof window.ensureXlsxLoaded === 'function') {
      await window.ensureXlsxLoaded();
    }
    if (!window.XLSX) {
      throw new Error('لم يتم تحميل قارئ الجداول (Excel/CSV)');
    }
    const buffer = await file.arrayBuffer();
    let book;
    if (name.endsWith('.csv') || file.type === 'text/csv') {
      const bytes = new Uint8Array(buffer);
      let text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      if (text.includes('\uFFFD')) {
        try {
          text = new TextDecoder('windows-1256').decode(bytes);
        } catch {}
      }
      text = text.replace(/^\uFEFF/, '');
      book = XLSX.read(text, { type: 'string', raw: true });
    } else {
      book = XLSX.read(new Uint8Array(buffer), { type: 'array', cellDates: false });
    }

    const entries = extractEntriesFromWorkbook(book);
    promptMergeNormalizedLedger(entries, file.name);
  } catch (err) {
    showAccountImportNotice(
      'تعذر استيراد ملف الحسابات',
      escHtmlAcc(err?.message || 'تحقق من صيغة الملف وأعد المحاولة.')
    );
  }
}

function normalizeAccHeader(v) {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^a-z0-9\u0600-\u06FF]/g, '');
}

function parseArabicNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const s0 = String(value)
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .trim();
  if (!s0) return null;
  const s = s0
    .replace(/[٬،,\s]/g, '')
    .replace(/[٫]/g, '.')
    .replace(/[^0-9.+-]/g, '');
  if (!s || s === '+' || s === '-' || s === '.') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function normalizeAccDate(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 20000 && value < 90000 && window.XLSX?.SSF?.parse_date_code) {
    const parsed = window.XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const s = String(value ?? '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .trim();
  if (!s) return localDay();

  // YYYY-MM-DD or YYYY/MM/DD (with optional time)
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  // DD/MM/YYYY or DD-MM-YYYY
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const day = a > 12 ? m[1] : b > 12 ? m[2] : m[1];
    const mon = a > 12 ? m[2] : b > 12 ? m[1] : m[2];
    return `${m[3]}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const ts = Date.parse(s);
  if (Number.isFinite(ts)) {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  return localDay();
}

function classifyLedgerType(rawType) {
  const norm = normalizeAccHeader(rawType);
  if (!norm) return null;
  if (
    norm.includes('عليه') ||
    norm.includes('مدين') ||
    norm === 'debit' ||
    norm === 'dr' ||
    norm === 'out' ||
    norm.includes('سحب') ||
    norm.includes('صرف')
  ) {
    return 'debit';
  }
  if (
    norm.includes('له') ||
    norm.includes('دائن') ||
    norm === 'credit' ||
    norm === 'cr' ||
    norm === 'in' ||
    norm.includes('ايداع') ||
    norm.includes('توريد')
  ) {
    return 'credit';
  }
  return null;
}

function isSummaryRowLabel(accountName) {
  const norm = normalizeAccHeader(accountName);
  return (
    !norm ||
    norm === 'الرصيدالاجمالي' ||
    norm === 'الاجمالي' ||
    norm === 'المجموع' ||
    norm === 'اجمالي' ||
    norm === 'total' ||
    norm === 'grandtotal'
  );
}

function extractEntriesFromWorkbook(book) {
  if (!book || !book.SheetNames || !book.SheetNames.length) {
    throw new Error('الملف فارغ أو لا يحتوي على أوراق بيانات');
  }

  const aliases = {
    account: ['اسمالاحساب', 'اسماللحساب', 'اسمالاحسابات', 'اسمالحساب', 'الحساب', 'العميل', 'الجهه', 'الاسم', 'account', 'accountname', 'name'],
    type: ['نوعالحساب', 'نوعالحركه', 'النوع', 'الحركه', 'type', 'kind'],
    amount: ['المبلغ', 'القيمه', 'الرصيد', 'amount', 'value'],
    debit: ['مدينعليه', 'مدين', 'عليه', 'debit', 'dr'],
    credit: ['دائنله', 'دائن', 'له', 'credit', 'cr'],
    date: ['التاريخ', 'تاريخ', 'تاريخالحركه', 'date', 'day'],
    note: ['البيان', 'التفاصيل', 'ملاحظات', 'ملاحظه', 'الوصف', 'note', 'notes', 'details', 'description'],
  };
  const aliasSets = Object.fromEntries(
    Object.entries(aliases).map(([k, arr]) => [k, new Set(arr.map(normalizeAccHeader))])
  );

  let chosenRows = null;
  let headerRow = -1;
  let columns = {};
  let bestScore = -1;

  for (const sheetName of book.SheetNames) {
    const sheet = book.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: '',
      raw: false,
      blankrows: false,
    });
    if (!rows.length) continue;

    for (let r = 0; r < Math.min(rows.length, 25); r++) {
      const row = rows[r] || [];
      const cand = {};
      for (const k of Object.keys(aliasSets)) {
        cand[k] = row.findIndex((cell) => aliasSets[k].has(normalizeAccHeader(cell)));
      }
      if (cand.account < 0) {
        cand.account = row.findIndex((cell) => {
          const nh = normalizeAccHeader(cell);
          return nh && (nh.includes('حساب') || nh === 'الاسم') && !nh.includes('نوع');
        });
      }
      if (cand.type < 0) {
        cand.type = row.findIndex((cell) => {
          const nh = normalizeAccHeader(cell);
          return nh && (nh.includes('نوع') || nh.includes('حركه'));
        });
      }
      if (cand.amount < 0) {
        cand.amount = row.findIndex((cell) => {
          const nh = normalizeAccHeader(cell);
          return nh && (nh.includes('مبلغ') || nh.includes('قيمه'));
        });
      }

      const hasMoneyCol = cand.amount >= 0 || cand.debit >= 0 || cand.credit >= 0;
      const score =
        Object.values(cand).filter((i) => i >= 0).length +
        (cand.account >= 0 ? 4 : 0) +
        (hasMoneyCol ? 3 : 0) +
        (cand.type >= 0 ? 2 : 0);

      if (cand.account >= 0 && hasMoneyCol && score > bestScore) {
        bestScore = score;
        headerRow = r;
        columns = cand;
        chosenRows = rows;
      }
    }
    if (headerRow >= 0 && chosenRows) break;
  }

  if (!chosenRows || headerRow < 0) {
    throw new Error(
      'لم أتعرف على أعمدة دفتر الحسابات (يلزم وجود عمود لاسم الحساب والمبلغ، مثل: التاريخ، نوع الحساب، المبلغ، اسم الحساب).'
    );
  }

  const out = [];
  for (let r = headerRow + 1; r < chosenRows.length; r++) {
    const row = chosenRows[r] || [];
    const rawAccount = String(columns.account >= 0 ? row[columns.account] ?? '' : '').trim();
    const rawDate = columns.date >= 0 ? row[columns.date] : '';
    const rawType = columns.type >= 0 ? row[columns.type] : '';
    const rawNote = String(columns.note >= 0 ? row[columns.note] ?? '' : '').trim();

    if (isSummaryRowLabel(rawAccount) && !String(rawType || '').trim() && !String(rawDate || '').trim()) {
      continue;
    }
    if (!rawAccount || isSummaryRowLabel(rawAccount)) continue;

    const date = normalizeAccDate(rawDate);
    const debitVal = columns.debit >= 0 ? parseArabicNumber(row[columns.debit]) : null;
    const creditVal = columns.credit >= 0 ? parseArabicNumber(row[columns.credit]) : null;

    if ((debitVal && debitVal > 0) || (creditVal && creditVal > 0)) {
      if (debitVal && debitVal > 0) {
        out.push({ accountName: rawAccount, type: 'debit', amount: debitVal, date, note: rawNote });
      }
      if (creditVal && creditVal > 0) {
        out.push({ accountName: rawAccount, type: 'credit', amount: creditVal, date, note: rawNote });
      }
      continue;
    }

    const amountVal = columns.amount >= 0 ? parseArabicNumber(row[columns.amount]) : null;
    if (amountVal === null || amountVal === 0) continue;

    let type = classifyLedgerType(rawType);
    let absAmount = Math.abs(amountVal);
    if (!type) {
      type = amountVal < 0 ? 'debit' : 'credit';
    }
    out.push({
      accountName: rawAccount,
      type,
      amount: absAmount,
      date,
      note: rawNote || 'مستورد من كشف سابق',
    });
  }

  if (!out.length) {
    throw new Error('لم يتم العثور على حركات مالية صالحة في الملف.');
  }
  return out;
}

function normalizeGenericAccountObjects(items) {
  if (!Array.isArray(items) || !items.length) {
    throw new Error('لا توجد حركات مالية للاستيراد.');
  }
  const out = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const accountName = String(
      item.accountName ?? item.account ?? item.name ?? item['اسم الحساب'] ?? item['الحساب'] ?? ''
    ).trim();
    if (!accountName || isSummaryRowLabel(accountName)) continue;

    const amountRaw = parseArabicNumber(
      item.amount ?? item['المبلغ'] ?? item.value ?? item.debit ?? item.credit
    );
    if (amountRaw === null || amountRaw === 0) continue;

    let type =
      classifyLedgerType(item.type ?? item.kind ?? item['نوع الحساب'] ?? item['النوع']) ||
      (parseArabicNumber(item.debit) > 0 ? 'debit' : null) ||
      (parseArabicNumber(item.credit) > 0 ? 'credit' : null) ||
      (amountRaw < 0 ? 'debit' : 'credit');

    out.push({
      accountName,
      type,
      amount: Math.abs(amountRaw),
      date: normalizeAccDate(item.date ?? item['التاريخ'] ?? item.createdAt),
      note: String(item.note ?? item.details ?? item['البيان'] ?? 'مستورد من قاعدة سابقة').trim(),
    });
  }
  if (!out.length) {
    throw new Error('لم يتم العثور على حركات صالحة في الملف.');
  }
  return out;
}

function promptMergeNormalizedLedger(entries, sourceName, extraSubtitle = '') {
  const uniqueNames = new Set(entries.map((e) => e.accountName.trim().toLocaleLowerCase()));
  let creditCents = 0;
  let debitCents = 0;
  for (const e of entries) {
    const c = amountCents(e.amount);
    if (e.type === 'credit') creditCents += c;
    else debitCents += c;
  }

  const previewRows = entries
    .slice(0, 6)
    .map(
      (e) =>
        `<tr>
          <td>${escHtmlAcc(e.date)}</td>
          <td>${escHtmlAcc(e.accountName)}</td>
          <td>${e.type === 'credit' ? '<b class="green">له (دائن)</b>' : '<b class="red">عليه (مدين)</b>'}</td>
          <td>${money(e.amount)}</td>
        </tr>`
    )
    .join('');

  window.openModal(
    'تأكيد استيراد حركات دفتر الحسابات',
    `<div class="notice">
       <div><b>الملف:</b> ${escHtmlAcc(sourceName)}${extraSubtitle ? ' — ' + escHtmlAcc(extraSubtitle) : ''}</div>
       <div><b>عدد الحسابات:</b> ${uniqueNames.size} حساب | <b>عدد الحركات:</b> ${entries.length} حركة</div>
       <div><b>إجمالي «له / دائن»:</b> <span class="green">${money(fromCents(creditCents))}</span> | <b>إجمالي «عليه / مدين»:</b> <span class="red">${money(fromCents(debitCents))}</span></div>
       <div class="muted" style="margin-top:4px">سيتم دمج الحسابات والحركات مع الدفتر الحالي دون حذف أي بيانات سابقة، مع منع تكرار الحركات المستوردة مسبقاً.</div>
     </div>
     <div class="tablewrap ruled-table" style="max-height:220px;overflow:auto;margin-bottom:12px">
       <table>
         <thead><tr><th>التاريخ</th><th>الحساب</th><th>النوع</th><th>المبلغ</th></tr></thead>
         <tbody>${previewRows}</tbody>
       </table>
     </div>
     <div class="actions">
       <button type="button" class="good" id="confirmAccountImportBtn">تأكيد استيراد ${entries.length} حركة</button>
       <button type="button" class="secondary" onclick="closeModal()">إلغاء</button>
     </div>`
  );

  const btn = document.getElementById('confirmAccountImportBtn');
  if (btn) {
    btn.onclick = () => {
      window.closeModal();
      const result = mergeNormalizedLedgerEntries(entries);
      show('accounts');
      showAccountImportNotice(
        'اكتمل استيراد دفتر الحسابات',
        `تمت إضافة <b>${result.addedAccounts}</b> حساب جديد و<b>${result.addedEntries}</b> حركة جديدة` +
          (result.skippedDuplicates ? ` (وتجاهل <b>${result.skippedDuplicates}</b> حركة مكررة كانت مستوردة مسبقاً).` : '.')
      );
    };
  }
}

function mergeNormalizedLedgerEntries(entries) {
  const accounts = [...(D.accounts || [])];
  const ledger = [...(D.ledger || [])];

  const byName = new Map();
  for (const a of accounts) {
    byName.set(String(a.name || '').trim().toLocaleLowerCase(), a);
  }

  const existingKeys = new Set(ledger.map((x) => String(x._backupKey || '')).filter(Boolean));
  const tupleCounter = new Map();

  let addedAccounts = 0;
  let addedEntries = 0;
  let skippedDuplicates = 0;

  for (const e of entries) {
    const cleanName = String(e.accountName || '').trim();
    const normName = cleanName.toLocaleLowerCase();
    let acc = byName.get(normName);
    if (!acc) {
      acc = {
        id: ID(),
        name: cleanName,
        note: 'مستورد',
        created: localDay(),
      };
      accounts.push(acc);
      byName.set(normName, acc);
      addedAccounts++;
    }

    const cents = amountCents(e.amount);
    if (cents <= 0) continue;
    const note = String(e.note || '').trim();
    const baseSig = `${normName}|${e.date}|${e.type}|${cents}|${note}`;
    const idx = tupleCounter.get(baseSig) || 0;
    tupleCounter.set(baseSig, idx + 1);
    const marker = `imp|${baseSig}|#${idx}`;

    if (existingKeys.has(marker)) {
      skippedDuplicates++;
      continue;
    }

    ledger.push({
      id: ID(),
      accountId: acc.id,
      type: e.type,
      amount: fromCents(cents),
      date: e.date,
      note,
      _backupKey: marker,
    });
    existingKeys.add(marker);
    addedEntries++;
  }

  D.accounts = accounts;
  D.ledger = ledger;
  persist();

  return { addedAccounts, addedEntries, skippedDuplicates };
}

window.importAccountsFile = importAccountsFile;
window.importAttachedAccountsCsv = importAttachedAccountsCsv;

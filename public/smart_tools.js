/* Al-Munir Smart Search, 2-Letter Collector Initials, Post-Receipt Messaging & Overdue Reminders */
(function (global) {
  'use strict';

  const REMINDED_STORAGE_KEY = 'almunir_reminded_day_v1';

  // Curated common Arabic first names -> natural 2-letter uppercase English prefixes
  const AR_NAME_INITIALS = {
    'احمد': 'AH', 'محمد': 'MO', 'محمود': 'MA', 'مصطفي': 'MU', 'مختار': 'MK',
    'مراد': 'MR', 'منصور': 'MN', 'ماجد': 'MJ', 'مازن': 'MZ', 'ماهر': 'MH',
    'مالك': 'ML', 'مبارك': 'MB', 'مجاهد': 'MJ', 'مجدي': 'MG', 'محسن': 'MH',
    'مروان': 'MR', 'مسعد': 'MS', 'مشعل': 'MS', 'معاذ': 'MU', 'معتز': 'MZ',
    'مفيد': 'MF', 'منير': 'MN', 'مهدي': 'MH', 'مهند': 'MH', 'موسي': 'MO',
    'علي': 'AL', 'عمر': 'OM', 'عادل': 'AD', 'عبدالله': 'AB', 'عبدالرحمن': 'AB',
    'عبدالعزيز': 'AB', 'عبدالكريم': 'AB', 'عبدالملك': 'AB', 'عبدالحكيم': 'AB',
    'عبدالسلام': 'AB', 'عبدالوهاب': 'AB', 'عبدالقادر': 'AB', 'عبدالمجيد': 'AB',
    'عبده': 'AB', 'عبد': 'AB', 'عدنان': 'AD', 'عماد': 'EM', 'عصام': 'ES',
    'عثمان': 'OT', 'عاصم': 'AS', 'عارف': 'AR', 'علاء': 'AL', 'عوض': 'AW',
    'عزالدين': 'EZ', 'صالح': 'SA', 'صادق': 'SD', 'صلاح': 'SL', 'صدام': 'SM',
    'سالم': 'SL', 'سعيد': 'SA', 'سامي': 'SM', 'سليمان': 'SU', 'سمير': 'SM',
    'سلطان': 'SU', 'سفيان': 'SF', 'سيف': 'SA', 'خالد': 'KH', 'خليل': 'KH',
    'ابراهيم': 'IB', 'اسماعيل': 'IS', 'اسامه': 'OS', 'امين': 'AM', 'انس': 'AN',
    'ايمن': 'AY', 'اكرم': 'AK', 'انور': 'AN', 'اشرف': 'AS', 'اياد': 'EY',
    'يوسف': 'YO', 'يحيي': 'YA', 'ياسر': 'YA', 'ياسين': 'YS', 'يزيد': 'YZ',
    'يعقوب': 'YA', 'يونس': 'YO', 'حسن': 'HA', 'حسين': 'HU', 'حمد': 'HM',
    'حمود': 'HM', 'حامد': 'HA', 'حسام': 'HS', 'حمزه': 'HZ', 'حاتم': 'HT',
    'فهد': 'FA', 'فيصل': 'FA', 'فواد': 'FO', 'فارس': 'FR', 'فاروق': 'FR',
    'فتحي': 'FT', 'فهمي': 'FH', 'فواز': 'FW', 'طارق': 'TA', 'طه': 'TA',
    'طلال': 'TL', 'ناصر': 'NA', 'نبيل': 'NB', 'نايف': 'NY', 'نادر': 'ND',
    'نجيب': 'NJ', 'نزار': 'NZ', 'نعمان': 'NO', 'نواف': 'NW', 'نور': 'NO',
    'وليد': 'WA', 'وسيم': 'WS', 'وائل': 'WA', 'وديع': 'WD', 'وهيب': 'WH',
    'زيد': 'ZA', 'زكريا': 'ZK', 'زهير': 'ZU', 'زياد': 'ZI', 'جمال': 'JA',
    'جلال': 'JL', 'جابر': 'JB', 'جعفر': 'JF', 'بلال': 'BI', 'بدر': 'BA',
    'باسم': 'BS', 'بشير': 'BS', 'بشار': 'BS', 'بكر': 'BK', 'كريم': 'KA',
    'كمال': 'KM', 'كاظم': 'KZ', 'رامي': 'RA', 'رشاد': 'RS', 'رياض': 'RI',
    'رائد': 'RA', 'ربيع': 'RB', 'رضوان': 'RD', 'رمزي': 'RM', 'راشد': 'RS',
    'هاني': 'HA', 'هشام': 'HI', 'هادي': 'HD', 'هاشم': 'HS', 'هيثم': 'HY',
    'قاسم': 'QA', 'قيس': 'QA', 'قتيبه': 'QT', 'شادي': 'SH', 'شهاب': 'SH',
    'شاكر': 'SH', 'شرف': 'SH', 'شكري': 'SH', 'شوقي': 'SH', 'ثابت': 'TH',
    'ثامر': 'TH', 'غسان': 'GH', 'غالب': 'GH', 'غازي': 'GH', 'ذياب': 'DH',
    'ضياء': 'DH', 'توفيق': 'TA', 'تامر': 'TM', 'تركي': 'TU', 'داود': 'DA',
    'لطفي': 'LU', 'لوي': 'LO', 'لقمان': 'LQ', 'ادريس': 'ID', 'المدير': 'AD',
    'المالك': 'OW', 'المحاسب': 'AC', 'محاسب': 'AC',
  };

  const AR_CHAR_MAP = {
    'ا': 'A', 'ب': 'B', 'ت': 'T', 'ث': 'TH', 'ج': 'J', 'ح': 'H', 'خ': 'KH',
    'د': 'D', 'ذ': 'DH', 'ر': 'R', 'ز': 'Z', 'س': 'S', 'ش': 'SH', 'ص': 'S',
    'ض': 'D', 'ط': 'T', 'ظ': 'Z', 'ع': 'A', 'غ': 'GH', 'ف': 'F', 'ق': 'Q',
    'ك': 'K', 'ل': 'L', 'م': 'M', 'ن': 'N', 'ه': 'H', 'و': 'W', 'ي': 'Y',
  };

  function normalizeArToken(str) {
    return String(str ?? '')
      .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .trim();
  }

  /**
   * Returns strictly 2 uppercase English letters derived from an explicit 2-letter
   * code (if provided as [A-Z]{2}) or transliterated from the start of the collector's name.
   */
  function deriveCollectorInitials(name, explicitCode, fallback = 'MN') {
    const cleanExp = String(explicitCode ?? '').replace(/[^a-zA-Z]/g, '').toUpperCase();
    if (cleanExp.length >= 2) {
      return cleanExp.slice(0, 2);
    }

    const raw = String(name ?? '').trim();
    if (raw) {
      // Remove email domain if an email was passed
      const baseName = raw.includes('@') ? raw.split('@')[0] : raw;

      // Remove common title words when another meaningful word follows
      const rawWords = baseName
        .replace(/[_\-./\\,،]+/g, ' ')
        .split(/\s+/)
        .map((w) => w.trim())
        .filter(Boolean);

      const skipTitles = new Set(['المتحصل', 'متحصل', 'المحصل', 'محصل', 'الاخ', 'اخ', 'الاستاذ', 'استاذ', 'م', 'رقم']);
      const meaningful = rawWords.filter((w) => {
        const nw = normalizeArToken(w);
        return nw && !skipTitles.has(nw) && !/^\d+$/.test(nw);
      });
      const words = meaningful.length ? meaningful : rawWords;
      const firstWord = words[0] || baseName;

      // 1. Direct Latin letters from first word (or whole name)
      const latinFirst = firstWord.replace(/[^a-zA-Z]/g, '').toUpperCase();
      if (latinFirst.length >= 2) return latinFirst.slice(0, 2);
      const latinAll = words.join('').replace(/[^a-zA-Z]/g, '').toUpperCase();
      if (latinAll.length >= 2) return latinAll.slice(0, 2);

      // 2. Curated Arabic name dictionary
      const arFirst = normalizeArToken(firstWord).replace(/[^ا-ي]/g, '');
      if (arFirst && AR_NAME_INITIALS[arFirst]) {
        return AR_NAME_INITIALS[arFirst];
      }
      // Check compound prefix like "عبد الله" -> "عبدالله"
      if (words.length >= 2) {
        const arPair = normalizeArToken(words[0] + words[1]).replace(/[^ا-ي]/g, '');
        if (arPair && AR_NAME_INITIALS[arPair]) {
          return AR_NAME_INITIALS[arPair];
        }
      }
      // Try stripping leading "ال" if longer than 3 chars
      if (arFirst.startsWith('ال') && arFirst.length > 3) {
        const stripped = arFirst.slice(2);
        if (AR_NAME_INITIALS[stripped]) return AR_NAME_INITIALS[stripped];
      }

      // 3. Letter-by-letter transliteration of the start of the name
      const source = (arFirst.startsWith('ال') && arFirst.length > 3) ? arFirst.slice(2) : arFirst;
      let out = '';
      for (const ch of source) {
        if (AR_CHAR_MAP[ch]) out += AR_CHAR_MAP[ch];
        if (out.length >= 2) break;
      }
      if (out.length < 2 && words.length >= 2) {
        const second = normalizeArToken(words[1]).replace(/[^ا-ي]/g, '');
        for (const ch of second) {
          if (AR_CHAR_MAP[ch]) out += AR_CHAR_MAP[ch];
          if (out.length >= 2) break;
        }
      }
      if (out.length >= 2) return out.slice(0, 2).toUpperCase();
      if (out.length === 1) return (out + 'A').toUpperCase();
    }

    if (cleanExp.length === 1) return cleanExp + 'X';
    const fb = String(fallback || 'MN').replace(/[^a-zA-Z]/g, '').toUpperCase();
    return (fb + 'MN').slice(0, 2);
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function jsStr(v) {
    return JSON.stringify(String(v ?? '')).replace(/"/g, '&quot;');
  }

  function normSearch(s) {
    return String(s ?? '')
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
      .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/(\d)[,٬]+(?=\d)/g, '$1')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Highlights matching query tokens inside escaped text (Arabic-normalization aware).
   */
  function highlightMatch(rawText, query) {
    const str = String(rawText ?? '');
    const qNorm = normSearch(query);
    if (!qNorm || !str) return esc(str);

    const tokens = qNorm.split(' ').filter((t) => t.length >= 1);
    if (!tokens.length) return esc(str);

    // Map each character index in original string to normalized stream
    const normChars = [];
    const origIdx = [];
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/.test(ch)) continue;
      let nc = ch;
      const code = ch.charCodeAt(0);
      if (code >= 0x0660 && code <= 0x0669) nc = String(code - 0x0660);
      else if (code >= 0x06F0 && code <= 0x06F9) nc = String(code - 0x06F0);
      else if ('أإآٱ'.includes(ch)) nc = 'ا';
      else if (ch === 'ى') nc = 'ي';
      else if (ch === 'ة') nc = 'ه';
      else if (ch === 'ؤ') nc = 'و';
      else if (ch === 'ئ') nc = 'ي';
      else nc = ch.toLowerCase();
      normChars.push(nc);
      origIdx.push(i);
    }
    const normJoined = normChars.join('');
    const marks = new Uint8Array(str.length);

    for (const tok of tokens) {
      let from = 0;
      while (from < normJoined.length) {
        const pos = normJoined.indexOf(tok, from);
        if (pos === -1) break;
        const startO = origIdx[pos];
        const endO = origIdx[Math.min(pos + tok.length - 1, origIdx.length - 1)];
        for (let k = startO; k <= endO; k++) marks[k] = 1;
        from = pos + tok.length;
      }
    }

    let out = '';
    let inMark = false;
    for (let i = 0; i < str.length; i++) {
      if (marks[i] && !inMark) {
        out += '<mark class="sr-hl">';
        inMark = true;
      } else if (!marks[i] && inMark) {
        out += '</mark>';
        inMark = false;
      }
      out += esc(str[i]);
    }
    if (inMark) out += '</mark>';
    return out;
  }

  function formatWaDigits(phone) {
    let p = String(phone || '').replace(/[^0-9+]/g, '').replace(/^\+/, '');
    if (p.startsWith('00')) p = p.slice(2);
    else if (p.startsWith('0')) p = '967' + p.slice(1);
    else if (p.startsWith('7') && p.length === 9) p = '967' + p;
    return p;
  }

  function cleanSmsPhone(phone) {
    return String(phone || '').replace(/[^0-9+]/g, '');
  }

  function openExternalLinkSafe(url) {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 250);
  }

  function moneyFmt(n) {
    if (typeof global.money === 'function') return global.money(n);
    return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' ريال';
  }

  function localDayStr() {
    if (typeof global.localDay === 'function') return global.localDay();
    const d = new Date();
    const p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function normGroup(v) {
    const s = String(v ?? '').trim();
    return ['1', '2', '3', '4'].includes(s) ? s : '';
  }

  function stationName() {
    const raw = String(global.D?.settings?.name || 'المنير').trim() || 'المنير';
    return raw.startsWith('محطة') ? raw : `محطة ${raw}`;
  }

  // ── 1. Receipt Message Builder & Post-Receipt Action Modal ──
  function buildReceiptMessageText(p, customer) {
    const st = stationName();
    const cName = customer?.name || p.customerName || 'مشتركنا الكريم';
    const members = global.AlmunirCloudSync?.getMembersList?.() || [];
    const mMap = new Map(members.map((m) => [String(m.uid), m]));
    const m = p._updatedBy ? mMap.get(String(p._updatedBy)) : null;
    const colName = String(p.collectorName || m?.displayName || '').trim();
    const colCode = deriveCollectorInitials(colName, p.collectorCode || m?.collectorCode || '', '');
    const grp = normGroup(p.collectorGroup || customer?.group || m?.assignedGroup || '');
    const before = Number(p.balanceBefore);
    const after = Number(p.balanceAfter);
    const hasBal = Number.isFinite(before) && Number.isFinite(after);

    const lines = [
      `سند قبض — ${st}`,
      `رقم السند: ${p.receipt || '—'}`,
      `المشترك: ${cName}`,
      grp ? `المجموعة: مجموعة ${grp}` : '',
      `المبلغ المستلم: ${moneyFmt(p.amount)} (نقداً)`,
      `التاريخ: ${p.date || localDayStr()}`,
      hasBal ? `الرصيد السابق: ${moneyFmt(before)}` : '',
      hasBal ? `الرصيد المتبقي: ${moneyFmt(after)}` : '',
      colName ? `المحصّل: ${colName}${colCode ? ` (${colCode})` : ''}` : (colCode ? `رمز المحصّل: ${colCode}` : ''),
      String(global.D?.settings?.note || 'شكراً لتعاونكم وسرعة سدادكم.').trim(),
    ].filter(Boolean);

    return lines.join('\n');
  }

  function openPostReceiptModal(paymentOrId, isJustSaved = false) {
    const D = global.D || { payments: [], customers: [], settings: {} };
    const p =
      typeof paymentOrId === 'object' && paymentOrId
        ? paymentOrId
        : (D.payments || []).find((x) => String(x.id) === String(paymentOrId));
    if (!p) return;

    const cust = (D.customers || []).find((x) => String(x.id) === String(p.customerId)) || null;
    const initPhone = String(cust?.phone || '').trim();
    const msgText = buildReceiptMessageText(p, cust);
    const before = Number(p.balanceBefore);
    const after = Number(p.balanceAfter);
    const hasBal = Number.isFinite(before) && Number.isFinite(after);
    const grp = normGroup(p.collectorGroup || cust?.group || '');
    const cCode = deriveCollectorInitials(p.collectorName || '', p.collectorCode || '');

    const title = isJustSaved ? 'تم إصدار سند القبض بنجاح' : `إرسال تفاصيل السند ${p.receipt || ''}`;
    const body = `
      <div class="pr-hero">
        <div class="pr-hero-top">
          <div>
            <div class="pr-kicker">${isJustSaved ? 'تم الحفظ وتحديث رصيد المشترك' : 'سند قبض نقدي'}</div>
            <div class="pr-receipt-no num">${esc(p.receipt || '—')}</div>
          </div>
          <div class="pr-amount-box">
            <small>المبلغ المستلم (نقداً)</small>
            <strong class="num">${esc(moneyFmt(p.amount))}</strong>
          </div>
        </div>
        <div class="pr-meta-line">
          <span><b>${esc(p.customerName || '—')}</b></span>
          ${grp ? `<span>·</span><span>مجموعة ${esc(grp)}</span>` : ''}
          <span>·</span>
          <span class="num">${esc(p.date || '')}</span>
          ${p.collectorName ? `<span>·</span><span>المحصّل: ${esc(p.collectorName)} (${esc(cCode)})</span>` : `<span>·</span><span class="num">${esc(cCode)}</span>`}
        </div>
        ${hasBal ? `
          <div class="pr-bal-strip">
            <div><small>الرصيد قبل السداد</small><b class="num">${esc(moneyFmt(before))}</b></div>
            <div><small>المسدد نقداً</small><b class="green num">${esc(moneyFmt(p.amount))}</b></div>
            <div><small>الرصيد المتبقي</small><b class="${after > 0 ? 'red' : 'green'} num">${esc(moneyFmt(after))}</b></div>
          </div>
        ` : ''}
      </div>

      <div class="pr-send-box">
        <div class="pr-send-title">إرسال رسالة للمشترك بتفاصيل السند</div>
        <div class="formgrid" style="grid-template-columns:1fr;gap:6px">
          <div>
            <label for="prPhoneInput" style="margin-top:4px">رقم هاتف المشترك (واتساب / SMS)</label>
            <div style="display:flex;gap:6px;align-items:center">
              <input id="prPhoneInput" type="tel" inputmode="tel" dir="ltr" style="flex:1;text-align:left" value="${esc(initPhone)}" placeholder="مثال: 771234567 أو +967771234567">
              ${cust ? `<button type="button" id="prSavePhoneBtn" class="small secondary" style="white-space:nowrap">حفظ الرقم</button>` : ''}
            </div>
            ${!initPhone ? '<div class="muted" style="font-size:11.5px;margin-top:3px">لا يوجد رقم مسجل لهذا المشترك — أدخل الرقم واضغط «حفظ الرقم» أو أرسل مباشرة.</div>' : ''}
          </div>
          <div>
            <label for="prMsgText">نص الرسالة (قابل للتعديل قبل الإرسال)</label>
            <textarea id="prMsgText" rows="6" style="line-height:1.6;font-size:12.5px">${esc(msgText)}</textarea>
          </div>
        </div>
        <div class="actions" style="margin-top:10px">
          <a id="prWaLink" href="#" target="_blank" rel="noopener noreferrer" class="btn-like good">إرسال عبر واتساب</a>
          <button type="button" id="prShareCardBtn" class="secondary">إرسال بطاقة السند (صورة)</button>
          <button type="button" id="prSmsBtn">إرسال رسالة SMS</button>
          <button type="button" class="secondary" id="prCopyBtn">نسخ الرسالة</button>
          <button type="button" class="secondary" id="prShareBtn" style="display:none">مشاركة نص</button>
        </div>
      </div>

      <div class="pr-foot-actions">
        <div class="actions">
          <button type="button" class="small secondary" onclick="printThermalReceipt(${jsStr(p.id)})">طباعة حرارية</button>
          <button type="button" class="small secondary" onclick="reprint(${jsStr(p.id)})">عرض / حفظ PDF</button>
        </div>
        <div class="actions">
          ${isJustSaved ? '<button type="button" class="small good" onclick="closeModal();openPayment()">+ سند قبض آخر</button>' : ''}
          <button type="button" class="small secondary" onclick="closeModal()">إغلاق</button>
        </div>
      </div>
    `;

    global.openModal?.(title, body);

    const phoneEl = document.getElementById('prPhoneInput');
    const msgEl = document.getElementById('prMsgText');
    const waLink = document.getElementById('prWaLink');
    const smsBtn = document.getElementById('prSmsBtn');
    const copyBtn = document.getElementById('prCopyBtn');
    const shareBtn = document.getElementById('prShareBtn');

    const syncLinks = () => {
      const digits = formatWaDigits(phoneEl?.value || '');
      const text = msgEl?.value || '';
      if (waLink) {
        waLink.href = digits.length >= 7
          ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
          : `https://wa.me/?text=${encodeURIComponent(text)}`;
      }
    };
    syncLinks();
    phoneEl?.addEventListener('input', syncLinks);
    msgEl?.addEventListener('input', syncLinks);

    const savePhoneBtn = document.getElementById('prSavePhoneBtn');
    savePhoneBtn?.addEventListener('click', () => {
      if (!cust || typeof global.saveCustomerPhoneValue !== 'function') return;
      const ok = global.saveCustomerPhoneValue(cust.id, phoneEl?.value || '');
      if (ok && savePhoneBtn) {
        const prevTxt = savePhoneBtn.textContent;
        savePhoneBtn.textContent = 'تم الحفظ ✓';
        setTimeout(() => { savePhoneBtn.textContent = prevTxt; }, 1600);
      }
    });

    waLink?.addEventListener('click', (e) => {
      syncLinks();
      const digits = formatWaDigits(phoneEl?.value || '');
      if (digits.length < 7 && (phoneEl?.value || '').trim()) {
        e.preventDefault();
        global.showToast?.('تحقق من رقم الهاتف أو اتركه فارغاً لاختيار المحادثة داخل واتساب');
        return;
      }
      if (typeof global.recordWaHistory === 'function' && cust) {
        try {
          global.recordWaHistory([{
            at: new Date().toISOString(),
            customerId: cust.id,
            name: cust.name || p.customerName,
            phone: phoneEl?.value?.trim() || cust.phone || '',
            debt: Number(p.balanceAfter) || 0,
            method: 'receipt',
            ok: true,
          }]);
        } catch {
          // ignore
        }
      }
      global.showToast?.('جارٍ فتح واتساب بتفاصيل السند…');
    });

    smsBtn?.addEventListener('click', () => {
      const phone = cleanSmsPhone(phoneEl?.value || '');
      const text = msgEl?.value || '';
      if (phone.replace(/\D/g, '').length < 7) {
        global.showToast?.('أدخل رقم هاتف المشترك أولاً لإرسال SMS');
        phoneEl?.focus();
        return;
      }
      if (global.AndroidApp && global.AndroidApp.composeSms) {
        global.AndroidApp.composeSms(phone, text);
      } else {
        global.location.href = `sms:${phone}?body=${encodeURIComponent(text)}`;
      }
    });

    copyBtn?.addEventListener('click', async () => {
      const text = msgEl?.value || '';
      try {
        await navigator.clipboard.writeText(text);
        global.showToast?.('تم نسخ نص رسالة السند');
      } catch {
        msgEl?.select();
        global.showToast?.('حدّد النص واضغط نسخ');
      }
    });

    const shareCardBtn = document.getElementById('prShareCardBtn');
    shareCardBtn?.addEventListener('click', async () => {
      try {
        const canvas = global.AlmunirPDF?.renderReceiptCardCanvas?.(p, D.settings || {});
        if (canvas && global.AlmunirPDF?.shareOrDownloadCanvas) {
          await global.AlmunirPDF.shareOrDownloadCanvas(
            canvas,
            `سند-${p.receipt || p.id || ''}.png`,
            `سند قبض ${p.receipt || ''}`,
            ''
          );
        } else {
          global.reprint?.(p.id);
        }
      } catch {
        global.reprint?.(p.id);
      }
    });

    if (shareBtn && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      shareBtn.style.display = '';
      shareBtn.addEventListener('click', () => {
        navigator.share({
          title: `سند قبض ${p.receipt || ''}`,
          text: msgEl?.value || '',
        }).catch(() => {});
      });
    }
  }

  // ── 2. Collector & Owner Overdue Reminders Modal ──
  const REMINDER_TEMPLATES = {
    gentle: 'عزيزي المشترك {الاسم}، نود تذكيركم بأن الرصيد المستحق لاستهلاك الكهرباء هو {المديونية}. نرجو التكرم بالسداد نقداً لدى المحصّل، وشكراً لتعاونكم. — {المحطة}',
    overdue: 'الأخ / {الاسم} المحترم، يرجى العلم بوجود متأخرات مستحقة عليكم بقيمة {المديونية} (عداد: {العداد}). نأمل سرعة السداد لتفادي تراكم المبلغ. — {المحطة}',
    final: 'تنبيه هام للأخ / {الاسم}: نرجو المسارعة بسداد المديونية المتأخرة وقدرها {المديونية} (عداد: {العداد}) خلال 48 ساعة تفادياً لفصل الخدمة. — {المحطة}',
  };

  function readRemindedToday() {
    try {
      const raw = JSON.parse(localStorage.getItem(REMINDED_STORAGE_KEY) || '{}');
      const today = localDayStr();
      if (raw && raw.day === today && raw.map && typeof raw.map === 'object') {
        return raw.map;
      }
      return {};
    } catch {
      return {};
    }
  }

  function markRemindedToday(customerId, channel) {
    try {
      const today = localDayStr();
      const map = readRemindedToday();
      const now = new Date();
      const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      map[String(customerId)] = { ch: channel || 'wa', at: hm };
      localStorage.setItem(REMINDED_STORAGE_KEY, JSON.stringify({ day: today, map }));
    } catch {
      // ignore
    }
  }

  function buildReminderText(customer, tpl) {
    const g = normGroup(customer?.group);
    const base = tpl || REMINDER_TEMPLATES.gentle;
    return base
      .replaceAll('{الاسم}', customer?.name || 'مشتركنا الكريم')
      .replaceAll('{المديونية}', moneyFmt(Math.max(0, Number(customer?.balance) || 0)))
      .replaceAll('{العداد}', customer?.meterNo || '—')
      .replaceAll('{الحساب}', customer?.accountNo || customer?.legacyCode || '—')
      .replaceAll('{المجموعة}', g ? `مجموعة ${g}` : '—')
      .replaceAll('{المحطة}', stationName());
  }

  let _remState = {
    query: '',
    minDebt: 0,
    group: 'all',
    onlyWithPhone: false,
    hideReminded: false,
    preset: 'gentle',
    template: REMINDER_TEMPLATES.gentle,
    seqQueue: [],
    seqIdx: 0,
  };

  function getScopedOverdueList() {
    const col = Boolean(global.isCollectorMode?.());
    const base = typeof global.visibleCustomersForRole === 'function'
      ? global.visibleCustomersForRole()
      : (global.D?.customers || []);
    const reminded = readRemindedToday();
    const minVal = Math.max(0, Number(_remState.minDebt) || 0);
    const q = _remState.query || '';

    return base
      .filter((s) => {
        const bal = Number(s.balance) || 0;
        if (!(bal > 0)) return false;
        if (minVal > 0 && bal < minVal) return false;
        if (!col) {
          const g = normGroup(s.group);
          if (_remState.group === 'none' && g !== '') return false;
          if (['1', '2', '3', '4'].includes(_remState.group) && g !== _remState.group) return false;
        }
        if (_remState.onlyWithPhone && formatWaDigits(s.phone).length < 7) return false;
        if (_remState.hideReminded && reminded[String(s.id)]) return false;
        if (q) {
          const hay = `${s.name || ''} ${s.phone || ''} ${s.meterNo || ''} ${s.address || ''} ${s.accountNo || ''}`;
          const nq = normSearch(q);
          const nh = normSearch(hay);
          if (!nq.split(' ').every((t) => nh.includes(t))) return false;
        }
        return true;
      })
      .sort((a, b) => (Number(b.balance) || 0) - (Number(a.balance) || 0));
  }

  function renderOverdueRemindersBody() {
    const listWrap = document.getElementById('remListWrap');
    const summaryEl = document.getElementById('remSummaryLine');
    if (!listWrap) return;

    const list = getScopedOverdueList();
    const reminded = readRemindedToday();
    const totalDebt = list.reduce((s, c) => s + Math.max(0, Number(c.balance) || 0), 0);
    const withPhone = list.filter((c) => formatWaDigits(c.phone).length >= 7).length;
    const remindedCount = list.filter((c) => Boolean(reminded[String(c.id)])).length;

    if (summaryEl) {
      summaryEl.innerHTML = `
        <span><b>${list.length}</b> متأخر</span>
        <span>·</span>
        <span>إجمالي المتأخرات: <b class="red num">${esc(moneyFmt(totalDebt))}</b></span>
        <span>·</span>
        <span>لديهم رقم هاتف: <b class="num">${withPhone}</b></span>
        <span>·</span>
        <span>تم تذكيرهم اليوم: <b class="green num">${remindedCount}</b></span>
      `;
    }

    if (!list.length) {
      listWrap.innerHTML = '<div class="empty">لا يوجد مشتركون متخلفون عن السداد مطابقون للتصفية الحالية.</div>';
      return;
    }

    listWrap.innerHTML = list
      .map((s) => {
        const g = normGroup(s.group);
        const digits = formatWaDigits(s.phone);
        const hasPhone = digits.length >= 7;
        const msg = buildReminderText(s, _remState.template);
        const waUrl = hasPhone
          ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`
          : `https://wa.me/?text=${encodeURIComponent(msg)}`;
        const rem = reminded[String(s.id)];
        const metaParts = [
          g ? `مجموعة ${g}` : '',
          s.meterNo ? `عداد ${s.meterNo}` : '',
          s.phone ? s.phone : 'بدون رقم هاتف',
          rem ? `تم التذكير اليوم ${rem.at}` : '',
        ].filter(Boolean);

        return `
          <div class="rem-row ${rem ? 'is-reminded' : ''}">
            <div class="rem-info">
              <div class="rem-name">${highlightMatch(s.name || '—', _remState.query)}</div>
              <div class="rem-meta">${metaParts.map((m, i) => `${i ? ' · ' : ''}<span${rem && i === metaParts.length - 1 ? ' class="green" style="font-weight:600"' : ''}>${esc(m)}</span>`).join('')}</div>
            </div>
            <div class="rem-amt red num">${esc(moneyFmt(s.balance))}</div>
            <div class="btn-row-act rem-acts">
              <a href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer" class="btn-like small good" onclick="AlmunirTools.onQuickRemind(${jsStr(s.id)},'wa')">${hasPhone ? 'واتساب' : 'واتساب (اختر)'}</a>
              ${hasPhone ? `<button type="button" class="small" onclick="AlmunirTools.sendQuickSmsReminder(${jsStr(s.id)})">SMS</button>` : ''}
              <button type="button" class="small secondary" onclick="AlmunirTools.copyReminder(${jsStr(s.id)})">نسخ</button>
              <button type="button" class="small secondary" onclick="closeModal();openPayment(${jsStr(s.id)})">تحصيل</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function openOverdueRemindersModal(presetGroup) {
    const col = Boolean(global.isCollectorMode?.());
    const ag = col ? normGroup(global.getMyAssignedGroup?.() || '') : '';
    if (!col && presetGroup) _remState.group = presetGroup;
    if (col) _remState.group = ag || 'all';

    const grpControl = col
      ? ''
      : `<div>
           <label for="remGrpSel">المجموعة</label>
           <select id="remGrpSel" onchange="AlmunirTools._setRemFilter('group',this.value)">
             <option value="all" ${_remState.group === 'all' ? 'selected' : ''}>كل المجموعات</option>
             <option value="1" ${_remState.group === '1' ? 'selected' : ''}>مجموعة 1</option>
             <option value="2" ${_remState.group === '2' ? 'selected' : ''}>مجموعة 2</option>
             <option value="3" ${_remState.group === '3' ? 'selected' : ''}>مجموعة 3</option>
             <option value="4" ${_remState.group === '4' ? 'selected' : ''}>مجموعة 4</option>
             <option value="none" ${_remState.group === 'none' ? 'selected' : ''}>غير مصنّف</option>
           </select>
         </div>`;

    const title = col && ag
      ? `تذكير المتخلفين عن السداد — مجموعة ${ag}`
      : 'تذكير المتخلفين عن السداد (واتساب / SMS)';

    const html = `
      <div class="rem-toolbar">
        <div class="formgrid" style="align-items:end">
          <div>
            <label for="remSearchIn" style="margin-top:0">بحث بالاسم أو العداد أو الهاتف</label>
            <input id="remSearchIn" type="search" value="${esc(_remState.query)}" placeholder="ابحث عن مشترك متأخر…" oninput="AlmunirTools._setRemFilter('query',this.value)" autocomplete="off">
          </div>
          <div>
            <label for="remMinSel" style="margin-top:0">الحد الأدنى للمديونية</label>
            <select id="remMinSel" onchange="AlmunirTools._setRemFilter('minDebt',Number(this.value)||0)">
              <option value="0" ${_remState.minDebt === 0 ? 'selected' : ''}>جميع المتأخرين (أكثر من 0)</option>
              <option value="1000" ${_remState.minDebt === 1000 ? 'selected' : ''}>1,000 ريال فأكثر</option>
              <option value="5000" ${_remState.minDebt === 5000 ? 'selected' : ''}>5,000 ريال فأكثر</option>
              <option value="10000" ${_remState.minDebt === 10000 ? 'selected' : ''}>10,000 ريال فأكثر</option>
              <option value="25000" ${_remState.minDebt === 25000 ? 'selected' : ''}>25,000 ريال فأكثر</option>
              <option value="50000" ${_remState.minDebt === 50000 ? 'selected' : ''}>50,000 ريال فأكثر</option>
            </select>
          </div>
          ${grpControl}
        </div>
        <div class="rem-checks">
          <label><input type="checkbox" ${_remState.onlyWithPhone ? 'checked' : ''} onchange="AlmunirTools._setRemFilter('onlyWithPhone',this.checked)"> الذين لديهم رقم هاتف فقط</label>
          <label><input type="checkbox" ${_remState.hideReminded ? 'checked' : ''} onchange="AlmunirTools._setRemFilter('hideReminded',this.checked)"> إخفاء من تم تذكيرهم اليوم</label>
        </div>
      </div>

      <details class="solar-details" style="margin:0 0 10px">
        <summary>
          <span>قالب رسالة التذكير (<span id="remPresetName">${_remState.preset === 'gentle' ? 'تذكير لطيف' : (_remState.preset === 'overdue' ? 'إشعار تأخر' : 'تنبيه قبل الفصل')}</span>)</span>
          <span class="muted" style="font-size:11.5px;font-weight:500">تعديل النص ▾</span>
        </summary>
        <div class="seg-bar" style="margin-bottom:8px" id="remPresetBar">
          <button type="button" class="${_remState.preset === 'gentle' ? 'active' : ''}" onclick="AlmunirTools._setRemPreset('gentle')">تذكير لطيف</button>
          <button type="button" class="${_remState.preset === 'overdue' ? 'active' : ''}" onclick="AlmunirTools._setRemPreset('overdue')">إشعار تأخر</button>
          <button type="button" class="${_remState.preset === 'final' ? 'active' : ''}" onclick="AlmunirTools._setRemPreset('final')">تنبيه قبل الفصل</button>
        </div>
        <textarea id="remTemplateTa" rows="3" style="font-size:12.5px" oninput="AlmunirTools._setRemTemplate(this.value)">${esc(_remState.template)}</textarea>
        <div class="muted" style="font-size:11px;margin-top:4px">المتغيرات المتاحة: {الاسم} · {المديونية} · {العداد} · {المجموعة} · {المحطة}</div>
      </details>

      <div class="rem-head-bar">
        <div id="remSummaryLine" class="rem-summary-line"></div>
        <button type="button" class="small good" onclick="AlmunirTools.startSequentialReminders()">إرسال متتابع (واتساب)</button>
      </div>

      <div id="remListWrap" class="rem-list-wrap"></div>

      <div class="actions" style="margin-top:10px;justify-content:flex-end">
        <button type="button" class="secondary" onclick="closeModal()">إغلاق</button>
      </div>
    `;

    global.openModal?.(title, html, true);
    renderOverdueRemindersBody();
    setTimeout(() => document.getElementById('remSearchIn')?.focus(), 50);
  }

  function onQuickRemind(customerId, channel) {
    markRemindedToday(customerId, channel);
    const s = (global.D?.customers || []).find((x) => String(x.id) === String(customerId));
    if (s && typeof global.recordWaHistory === 'function') {
      try {
        global.recordWaHistory([{
          at: new Date().toISOString(),
          customerId: s.id,
          name: s.name,
          phone: s.phone || '',
          debt: Number(s.balance) || 0,
          method: channel === 'sms' ? 'sms' : 'web',
          ok: true,
        }]);
      } catch {
        // ignore
      }
    }
    setTimeout(renderOverdueRemindersBody, 120);
  }

  function sendQuickSmsReminder(customerId) {
    const s = (global.D?.customers || []).find((x) => String(x.id) === String(customerId));
    if (!s) return;
    const phone = cleanSmsPhone(s.phone);
    if (phone.replace(/\D/g, '').length < 7) {
      global.showToast?.('لا يوجد رقم هاتف صحيح لهذا المشترك');
      return;
    }
    const text = buildReminderText(s, _remState.template);
    onQuickRemind(s.id, 'sms');
    if (global.AndroidApp && global.AndroidApp.composeSms) {
      global.AndroidApp.composeSms(phone, text);
    } else {
      global.location.href = `sms:${phone}?body=${encodeURIComponent(text)}`;
    }
  }

  function sendQuickWaReminderDirect(customerId) {
    const s = (global.D?.customers || []).find((x) => String(x.id) === String(customerId));
    if (!s) return;
    const digits = formatWaDigits(s.phone);
    const text = buildReminderText(s, _remState.template);
    const url = digits.length >= 7
      ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    onQuickRemind(s.id, 'wa');
    openExternalLinkSafe(url);
    global.showToast?.(`تم تجهيز رسالة واتساب لـ ${s.name}`);
  }

  async function copyReminder(customerId) {
    const s = (global.D?.customers || []).find((x) => String(x.id) === String(customerId));
    if (!s) return;
    const text = buildReminderText(s, _remState.template);
    try {
      await navigator.clipboard.writeText(text);
      global.showToast?.(`تم نسخ رسالة التذكير لـ ${s.name}`);
    } catch {
      global.showToast?.('تعذر النسخ التلقائي');
    }
  }

  function startSequentialReminders() {
    const targets = getScopedOverdueList().filter((s) => formatWaDigits(s.phone).length >= 7);
    if (!targets.length) {
      global.showToast?.('لا يوجد مشتركون متأخرون بأرقام هاتف في القائمة الحالية');
      return;
    }
    _remState.seqQueue = targets;
    _remState.seqIdx = 0;
    renderSequentialReminderStep();
  }

  function renderSequentialReminderStep() {
    const q = _remState.seqQueue;
    const i = _remState.seqIdx;
    if (i >= q.length) {
      global.showToast?.(`اكتمل إرسال التذكيرات (${q.length} مشترك)`);
      openOverdueRemindersModal();
      return;
    }
    const s = q[i];
    const g = normGroup(s.group);
    const digits = formatWaDigits(s.phone);
    const msg = buildReminderText(s, _remState.template);
    const waUrl = `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
    const pct = Math.round(((i + 1) / q.length) * 100);

    global.openModal?.(
      `إرسال تذكير (${i + 1} من ${q.length})`,
      `
        <div class="prog-bar" style="margin:0 0 12px;height:6px"><div class="prog-fill" style="width:${pct}%"></div></div>
        <div class="pr-hero" style="margin-bottom:10px">
          <div class="pr-hero-top">
            <div>
              <div class="pr-kicker">${g ? `مجموعة ${esc(g)} · ` : ''}عداد: ${esc(s.meterNo || '—')}</div>
              <div style="font-size:17px;font-weight:700;color:#0f2c44">${esc(s.name)}</div>
              <div class="muted num" style="font-size:12.5px">${esc(s.phone || '')}</div>
            </div>
            <div class="pr-amount-box" style="text-align:left">
              <small>المديونية المستحقة</small>
              <strong class="red num">${esc(moneyFmt(s.balance))}</strong>
            </div>
          </div>
        </div>
        <label for="seqRemText">نص الرسالة</label>
        <textarea id="seqRemText" rows="4" style="font-size:12.5px;line-height:1.6">${esc(msg)}</textarea>
        <div class="actions" style="margin-top:12px">
          <a id="seqRemWaLink" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer" class="btn-like good">1. فتح واتساب</a>
          <button type="button" id="seqRemSmsBtn" class="secondary">إرسال SMS</button>
          <button type="button" onclick="AlmunirTools._advanceSeq(true)">2. تم الإرسال ← التالي</button>
          <button type="button" class="secondary" onclick="AlmunirTools._advanceSeq(false)">تخطي</button>
          <button type="button" class="secondary" onclick="AlmunirTools.openOverdueRemindersModal()">العودة للقائمة</button>
        </div>
      `
    );

    const ta = document.getElementById('seqRemText');
    const a = document.getElementById('seqRemWaLink');
    const sb = document.getElementById('seqRemSmsBtn');
    ta?.addEventListener('input', () => {
      if (a) a.href = `https://wa.me/${digits}?text=${encodeURIComponent(ta.value)}`;
    });
    a?.addEventListener('click', () => {
      markRemindedToday(s.id, 'wa');
    });
    sb?.addEventListener('click', () => {
      markRemindedToday(s.id, 'sms');
      const ph = cleanSmsPhone(s.phone);
      const txt = ta?.value || msg;
      if (global.AndroidApp && global.AndroidApp.composeSms) {
        global.AndroidApp.composeSms(ph, txt);
      } else {
        global.location.href = `sms:${ph}?body=${encodeURIComponent(txt)}`;
      }
    });
  }

  // ── 3. Subscriber Card Search Engine (Matches Clean Stacked Card Layout) ──
  const PHONE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1.02l-2.2 2.2z"/></svg>';

  function fmtPlainNum(n) {
    const num = Math.round((Number(n) || 0) * 100) / 100;
    return num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  function isCollectorOwnTodayPayment(p, today, myUid) {
    if (!p) return false;
    if (String(p.method || '').trim() === 'خصم') return false;
    if (String(p.date || '') !== today) return false;
    if (myUid && p._updatedBy && String(p._updatedBy) !== myUid) return false;
    return true;
  }

  function buildCustomerFinanceIndex(cycleFilter) {
    const D = global.D || {};
    const col = Boolean(global.isCollectorMode?.());
    const myUid = col ? String(global.AlmunirCloudSync?.getUserUid?.() || '') : '';
    const today = localDayStr();
    const curMonth = today.slice(0, 7);
    const activeCycle = cycleFilter || curMonth;
    const latestBillByCust = new Map();
    const cycleBillByCust = new Map();
    const allBillsByCust = new Map();
    const paysByCust = new Map();

    for (const b of (D.bills || [])) {
      const cid = String(b.customerId ?? '');
      if (!cid) continue;
      let bArr = allBillsByCust.get(cid);
      if (!bArr) {
        bArr = [];
        allBillsByCust.set(cid, bArr);
      }
      bArr.push(b);
      if (activeCycle && b.cycle === activeCycle && !cycleBillByCust.has(cid)) {
        cycleBillByCust.set(cid, b);
      }
      const prev = latestBillByCust.get(cid);
      if (!prev) {
        latestBillByCust.set(cid, b);
      } else {
        const kb = `${b.cycle || ''}|${b.date || ''}`;
        const kp = `${prev.cycle || ''}|${prev.date || ''}`;
        if (kb > kp) latestBillByCust.set(cid, b);
      }
    }

    for (const p of (D.payments || [])) {
      if (col && !isCollectorOwnTodayPayment(p, today, myUid)) continue;
      const cid = String(p.customerId ?? '');
      if (!cid) continue;
      let arr = paysByCust.get(cid);
      if (!arr) {
        arr = [];
        paysByCust.set(cid, arr);
      }
      arr.push(p);
    }

    for (const arr of paysByCust.values()) {
      arr.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    }

    return { latestBillByCust, cycleBillByCust, allBillsByCust, paysByCust, col, myUid, today, activeCycle };
  }

  function computeCustomerCardStats(s, idx) {
    const cid = String(s.id ?? '');
    const latestBill = idx.latestBillByCust.get(cid) || null;
    const pays = idx.paysByCust.get(cid) || [];
    const invoiceNo = latestBill
      ? String(latestBill.invoiceNumber || String(latestBill.id || '').slice(-5) || '—')
      : String(s.accountNo || s.legacyCode || '—');

    let collected = 0;
    if (idx.col) {
      // Collectors always see ONLY today's collection — never cumulative or cycle totals
      for (const p of pays) {
        collected += Number(p.amount) || 0;
      }
    } else if (latestBill && latestBill.date) {
      const bd = String(latestBill.date);
      for (const p of pays) {
        if (String(p.date || '') >= bd) collected += Number(p.amount) || 0;
      }
    } else {
      const ym = idx.today.slice(0, 7);
      for (const p of pays) {
        if (String(p.date || '').startsWith(ym)) collected += Number(p.amount) || 0;
      }
    }
    collected = Math.round(collected * 100) / 100;
    const remaining = Math.round((Number(s.balance) || 0) * 100) / 100;
    const due = Math.round((remaining >= 0 ? remaining + collected : Math.max(0, remaining + collected)) * 100) / 100;

    return {
      meterNo: String(s.meterNo || '—'),
      invoiceNo,
      latestBill,
      pays,
      collected,
      remaining,
      due,
    };
  }

  let _openCardDrawers = new Set();

  function renderCardDrawerContent(customerId, mode) {
    const D = global.D || {};
    const col = Boolean(global.isCollectorMode?.());
    const myUid = col ? String(global.AlmunirCloudSync?.getUserUid?.() || '') : '';
    const today = localDayStr();
    const s = (D.customers || []).find((x) => String(x.id) === String(customerId));
    if (!s) return '<div class="sc-drw-empty">تعذر العثور على بيانات المشترك.</div>';

    const members = global.AlmunirCloudSync?.getMembersList?.() || [];
    const mMap = new Map(members.map((m) => [String(m.uid), m]));
    const pays = (D.payments || [])
      .filter((p) => String(p.customerId) === String(s.id) && (!col || isCollectorOwnTodayPayment(p, today, myUid)))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

    const g = normGroup(s.group);
    const bills = (D.bills || [])
      .filter((b) => String(b.customerId) === String(s.id))
      .sort((a, b) => `${b.cycle || ''}|${b.date || ''}`.localeCompare(`${a.cycle || ''}|${a.date || ''}`));
    const latestBill = bills[0] || null;
    const closePrefix = '';

    const paysHtml = pays.length
      ? pays.slice(0, 12).map((p) => {
          const m = p._updatedBy ? mMap.get(String(p._updatedBy)) : null;
          const cName = String(p.collectorName || m?.displayName || '').trim();
          const cCode = deriveCollectorInitials(cName, p.collectorCode || m?.collectorCode || '', '');
          return `
            <div class="sc-rc-item">
              <div class="sc-rc-main">
                <div class="sc-rc-top">
                  <span class="sc-rc-no num">${esc(p.receipt || '—')}</span>
                  <span class="sc-rc-amt green num">${esc(moneyFmt(p.amount))}</span>
                </div>
                <div class="sc-rc-sub">
                  <span class="num">${esc(p.date || '—')}</span>
                  <span>${String(p.method || '').trim() === 'خصم' ? '· خصم' : '· نقداً'}</span>
                  ${cName ? `<span>· ${esc(cName)} (${esc(cCode)})</span>` : (cCode ? `<span>· ${esc(cCode)}</span>` : '')}
                  ${p.balanceAfter !== undefined ? `<span>· المتبقي: <b class="num">${esc(fmtPlainNum(p.balanceAfter))}</b></span>` : ''}
                </div>
              </div>
              <div class="btn-row-act sc-rc-acts">
                <button type="button" class="small good" onclick="${closePrefix}AlmunirTools.openPostReceiptModal(${jsStr(p.id)},false)">رسالة</button>
                <button type="button" class="small secondary" onclick="${closePrefix}reprint(${jsStr(p.id)})">PDF</button>
                <button type="button" class="small secondary" onclick="${closePrefix}printThermalReceipt(${jsStr(p.id)})">حراري</button>
              </div>
            </div>
          `;
        }).join('') + (pays.length > 12 ? `<div class="muted" style="font-size:11.5px;text-align:center;padding:4px 0">يتم عرض أحدث 12 سنداً من أصل ${pays.length}</div>` : '')
      : `<div class="sc-drw-empty">${col ? 'لا توجد سندات تحصيل مسجلة لهذا المشترك اليوم.' : 'لا توجد سندات تحصيل مسجلة لهذا المشترك بعد.'}</div>`;

    const billLine = latestBill
      ? `
        <div class="sc-bill-mini">
          <div>
            <b>آخر فاتورة #${esc(latestBill.invoiceNumber || String(latestBill.id).slice(-5))}</b>
            <span class="muted"> · دورة ${esc(latestBill.cycle || '—')} · ${esc(latestBill.previous)} ← ${esc(latestBill.current)} (${esc(latestBill.units)} kWh) · <b class="num">${esc(moneyFmt(latestBill.amount))}</b></span>
          </div>
          <div class="btn-row-act">
            <button type="button" class="small secondary" onclick="${closePrefix}printInvoice(${jsStr(latestBill.id)})">PDF</button>
            <button type="button" class="small secondary" onclick="${closePrefix}printThermalInvoice(${jsStr(latestBill.id)})">حراري</button>
            <button type="button" class="small good" onclick="${closePrefix}sendInvoiceWhatsApp(${jsStr(latestBill.id)})">واتساب</button>
          </div>
        </div>
      `
      : '';

    const grpSelect = !col && mode === 'customers'
      ? `<select class="grp-inline-sel" style="min-height:30px" aria-label="مجموعة ${esc(s.name)}" onchange="setCustomerGroup(${jsStr(s.id)},this.value)">
           <option value="" ${!g ? 'selected' : ''}>بدون مجموعة</option>
           <option value="1" ${g === '1' ? 'selected' : ''}>مجموعة 1</option>
           <option value="2" ${g === '2' ? 'selected' : ''}>مجموعة 2</option>
           <option value="3" ${g === '3' ? 'selected' : ''}>مجموعة 3</option>
           <option value="4" ${g === '4' ? 'selected' : ''}>مجموعة 4</option>
         </select>`
      : '';

    return `
      <div class="sc-drw-head">
        <span>سندات التحصيل <span class="num">(${pays.length})</span>${col ? ' <span class="muted" style="font-size:10.5px">· اليوم</span>' : ''}</span>
        <span class="muted num" style="font-size:11.5px">${s.phone ? esc(s.phone) : 'بدون هاتف'}</span>
      </div>
      <div class="sc-rc-list">${paysHtml}</div>
      ${billLine}
      <div class="sc-drw-actions">
        <button type="button" class="small good" onclick="openPayment(${jsStr(s.id)})">+ سند قبض</button>
        <button type="button" class="small" onclick="openMeter(${jsStr(s.id)})">إدخال قراءة</button>
        <button type="button" class="small secondary" onclick="openEditCustomerPhone(${jsStr(s.id)})">${s.phone ? 'تعديل الهاتف' : '+ رقم هاتف'}</button>
        ${!col ? `<button type="button" class="small secondary" onclick="setStatement(${jsStr(s.id)})">كشف PDF</button>` : ''}
        ${!col && mode === 'customers' ? `${grpSelect}<button type="button" class="small secondary" onclick="openCustomer(${jsStr(s.id)})">تعديل</button><button type="button" class="small danger" onclick="removeCustomer(${jsStr(s.id)})">حذف</button>` : ''}
      </div>
    `;
  }

  function renderSubscriberCardHtml(s, query, opts, idx) {
    const options = opts || {};
    const mode = options.mode || 'search';
    const prefix = options.prefix || mode;
    const stats = computeCustomerCardStats(s, idx);
    const hl = (t) => (query ? highlightMatch(t, query) : esc(t));
    const drawerKey = `${prefix}:${String(s.id)}`;
    const drawerId = `sc-drw-${prefix}-${String(s.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const isOpen = _openCardDrawers.has(drawerKey);
    const g = normGroup(s.group);
    const cleanPhone = cleanSmsPhone(s.phone || '');
    const hasPhone = cleanPhone.replace(/\D/g, '').length >= 7;
    const closePrefix = '';

    // Check debt alert icon for customers page
    const limit = options.debtLimit || 0;
    const over = limit > 0 && stats.remaining > limit;

    // Quiet right-side inline action balancing the left phone icon (keeps عرض السندات dead-center)
    let startAction = `<button type="button" class="sc-quick-link is-pay" onclick="${closePrefix}openPayment(${jsStr(s.id)})">تحصيل</button>`;
    if (mode === 'meter') {
      const cyBill = idx.cycleBillByCust.get(String(s.id));
      startAction = cyBill
        ? `<span class="sc-meter-done">تمت (${esc(cyBill.units)})</span>`
        : `<button type="button" class="sc-quick-link is-read" onclick="openMeter(${jsStr(s.id)})">إدخال قراءة</button>`;
    }

    const callHtml = hasPhone
      ? `<a href="tel:${esc(cleanPhone)}" class="sc-call-btn" aria-label="اتصال بـ ${esc(s.name || 'المشترك')}" title="اتصال: ${esc(s.phone || '')}">${PHONE_SVG}</a>`
      : `<button type="button" class="sc-call-btn is-empty" aria-label="إضافة رقم هاتف لـ ${esc(s.name || 'المشترك')}" title="إضافة رقم هاتف" onclick="openEditCustomerPhone(${jsStr(s.id)})">${PHONE_SVG}</button>`;

    const metaBadge = g ? `<span class="sc-grp-muted">مجموعة ${esc(g)}</span>` : '';
    const remClass = stats.remaining > 0 ? 'sc-rem-val' : (stats.remaining < 0 ? 'green' : '');
    const remSuffix = stats.remaining < 0 ? ' (دائن)' : '';
    const vouchersLabel = isOpen
      ? 'إخفاء السندات'
      : (stats.pays.length > 0 ? `عرض السندات (${stats.pays.length})` : 'عرض السندات');

    return `
      <article class="sc-card ${isOpen ? 'is-open' : ''}${over ? ' is-warn' : ''}" data-cid="${esc(String(s.id))}">
        <div class="sc-lines">
          <div class="sc-line sc-head">
            <span class="sc-head-txt">العداد: <span class="num">${hl(stats.meterNo)}</span></span>
            ${metaBadge}
          </div>
          <div class="sc-line"><span class="sc-lbl">المشترك:</span> <span class="sc-val">${over ? '<span class="sc-warn-dot" title="تجاوز حد المديونية">!</span> ' : ''}${hl(s.name || '—')}</span></div>
          <div class="sc-line"><span class="sc-lbl">العنوان:</span> <span class="sc-val">${hl(s.address || '—')}</span></div>
          <div class="sc-line"><span class="sc-lbl">الفاتورة:</span> <span class="sc-val num">${hl(stats.invoiceNo)}</span></div>
          <div class="sc-line"><span class="sc-lbl">المستحق:</span> <span class="sc-val num">${esc(fmtPlainNum(stats.due))}</span></div>
          <div class="sc-line"><span class="sc-lbl">${idx.col ? 'تحصيل اليوم:' : 'التحصيل:'}</span> <span class="sc-val num${stats.collected > 0 ? ' green' : ''}">${esc(fmtPlainNum(stats.collected))}</span></div>
          <div class="sc-line"><span class="sc-lbl">المتبقي:</span> <span class="sc-val num ${remClass}">${esc(fmtPlainNum(stats.remaining))}${remSuffix}</span></div>
        </div>
        <div class="sc-foot">
          <div class="sc-foot-start">${startAction}</div>
          <button type="button" class="sc-vouchers-btn" aria-expanded="${isOpen ? 'true' : 'false'}" onclick="AlmunirTools.toggleCardReceipts(${jsStr(drawerId)},${jsStr(drawerKey)},${jsStr(s.id)},this,${jsStr(mode)})">${esc(vouchersLabel)}</button>
          <div class="sc-foot-end">${callHtml}</div>
        </div>
        <div class="sc-drawer" id="${esc(drawerId)}" style="display:${isOpen ? 'block' : 'none'}">${isOpen ? renderCardDrawerContent(s.id, mode) : ''}</div>
      </article>
    `;
  }

  function renderSubscriberCards(list, query, opts) {
    const options = opts || {};
    const idx = buildCustomerFinanceIndex(options.cycle || '');
    const gridCls = options.grid ? 'sc-list sc-list-grid' : 'sc-list';
    const limit = Number(options.limit) > 0 ? Math.floor(Number(options.limit)) : 0;
    const shown = limit > 0 && list.length > limit ? list.slice(0, limit) : list;
    const rem = list.length - shown.length;
    const moreHtml = rem > 0 && options.onMore
      ? `<div class="sc-more-wrap"><button type="button" class="secondary" onclick="${esc(options.onMore)}">عرض المزيد (${rem.toLocaleString('en-US')} متبقي)</button></div>`
      : '';
    return `<div class="${gridCls}">${shown.map((s) => renderSubscriberCardHtml(s, query, options, idx)).join('')}</div>${moreHtml}`;
  }

  function toggleCardReceipts(drawerId, drawerKey, customerId, btnEl, mode) {
    const el = document.getElementById(drawerId);
    if (!el) return;
    const willOpen = el.style.display === 'none' || !el.style.display;
    const card = el.closest('.sc-card, .sc-list-row');
    const isList = Boolean(card && card.classList.contains('sc-list-row'));
    if (willOpen) {
      _openCardDrawers.add(drawerKey);
      el.innerHTML = renderCardDrawerContent(customerId, mode || 'search');
      el.style.display = 'block';
      card?.classList.add('is-open');
      if (btnEl) {
        btnEl.setAttribute('aria-expanded', 'true');
        btnEl.textContent = isList ? 'إخفاء' : 'إخفاء السندات';
      }
    } else {
      _openCardDrawers.delete(drawerKey);
      el.style.display = 'none';
      card?.classList.remove('is-open');
      if (btnEl) {
        const col = Boolean(global.isCollectorMode?.());
        const myUid = col ? String(global.AlmunirCloudSync?.getUserUid?.() || '') : '';
        const today = localDayStr();
        const cnt = (global.D?.payments || []).filter((p) => String(p.customerId) === String(customerId) && (!col || isCollectorOwnTodayPayment(p, today, myUid))).length;
        btnEl.setAttribute('aria-expanded', 'false');
        btnEl.textContent = isList
          ? (cnt > 0 ? `السندات (${cnt})` : 'السندات')
          : (cnt > 0 ? `عرض السندات (${cnt})` : 'عرض السندات');
      }
    }
  }

  // Enhanced Normal Search Page Controller (#cardSearch)
  // Includes deep search across all bills/receipts/fields, filter chips, group chips (owner),
  // cards/list view toggle, relevance ranking, smart Arabic keywords, and ZERO truncation.
  let _cardFilter = 'all'; // 'all' | 'debt' | 'clear' | 'read' | 'unread' | 'paid_today'
  let _cardGroup = 'all';  // 'all' | '1' | '2' | '3' | '4' | 'none'
  let _cardView = 'cards'; // 'cards' | 'list'

  function parseSmartQuery(rawQ) {
    let qNorm = normSearch(rawQ);
    let impliedFilter = '';
    const phraseRules = [
      { re: /(?:^|\s)(?:لم تقرا|غير مقروء|بدون قراءه|بانتظار القراءه)(?=\s|$)/g, f: 'unread' },
      { re: /(?:^|\s)(?:تمت القراءه|مقروء|مقروءه)(?=\s|$)/g, f: 'read' },
      { re: /(?:^|\s)(?:دفع اليوم|تحصيل اليوم|اليوم)(?=\s|$)/g, f: 'paid_today' },
      { re: /(?:^|\s)(?:مديونين|مديونون|مديون|متاخرين|متاخرون|متاخر|عليه رصيد)(?=\s|$)/g, f: 'debt' },
      { re: /(?:^|\s)(?:مسددين|مسددون|مسدد|خالص|دائن|دائنون)(?=\s|$)/g, f: 'clear' },
    ];
    for (const rule of phraseRules) {
      if (rule.re.test(qNorm)) {
        if (!impliedFilter) impliedFilter = rule.f;
        qNorm = qNorm.replace(rule.re, ' ').replace(/\s+/g, ' ').trim();
      }
    }
    const tokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];
    return { qNorm, tokens, impliedFilter };
  }

  function renderCompactSearchRowHtml(s, hlQuery, idx) {
    const cid = String(s.id ?? '');
    const stats = computeCustomerCardStats(s, idx);
    const hl = (t) => (hlQuery ? highlightMatch(t, hlQuery) : esc(t));
    const g = normGroup(s.group);
    const cyBill = idx.cycleBillByCust.get(cid);
    const drawerKey = `cspl:${cid}`;
    const drawerId = `sc-drw-cspl-${cid.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const isOpen = _openCardDrawers.has(drawerKey);
    const accNo = String(s.accountNo || s.legacyCode || '').trim();
    const cleanPhone = cleanSmsPhone(s.phone || '');
    const hasPhone = cleanPhone.replace(/\D/g, '').length >= 7;
    const remClass = stats.remaining > 0 ? 'red' : (stats.remaining < 0 ? 'green' : '');
    const remSuffix = stats.remaining < 0 ? ' (دائن)' : '';
    const debtLimit = Number(global.D?.settings?.debtAlertThreshold) || 0;
    const over = debtLimit > 0 && stats.remaining > debtLimit;
    const vouchersLabel = isOpen
      ? 'إخفاء'
      : (stats.pays.length > 0 ? `السندات (${stats.pays.length})` : 'السندات');

    const metaParts = [
      `عداد: <b class="num">${hl(stats.meterNo)}</b>`,
      accNo && accNo !== stats.meterNo ? `حساب: <span class="num">${hl(accNo)}</span>` : '',
      stats.invoiceNo && stats.invoiceNo !== '—' ? `فاتورة: <span class="num">${hl(stats.invoiceNo)}</span>` : '',
      g ? `<span>م${esc(g)}</span>` : '',
      s.address ? hl(s.address) : '',
      s.phone ? `<span class="num">${hl(s.phone)}</span>` : '',
      cyBill ? `<span class="green">تمت القراءة (${esc(cyBill.units)} kWh)</span>` : '<span class="muted">بانتظار القراءة</span>',
    ].filter(Boolean);

    const callHtml = hasPhone
      ? `<a href="tel:${esc(cleanPhone)}" class="small secondary" style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none" aria-label="اتصال بـ ${esc(s.name || 'المشترك')}" title="اتصال: ${esc(s.phone || '')}">اتصال</a>`
      : '';

    return `
      <article class="sc-list-row ${isOpen ? 'is-open' : ''}${over ? ' is-warn' : ''}" data-cid="${esc(cid)}">
        <div class="sc-list-row-top">
          <div class="sc-list-row-main">
            <div class="sc-list-row-title">${over ? '<span class="sc-warn-dot" title="تجاوز حد المديونية">!</span> ' : ''}${hl(s.name || '—')}</div>
            <div class="sc-list-row-meta">${metaParts.join(' · ')}</div>
          </div>
          <div class="sc-list-row-nums">
            <div class="num ${remClass}" style="font-weight:700;font-size:14px">${esc(fmtPlainNum(stats.remaining))}${remSuffix}</div>
            <div class="muted" style="font-size:11px">${idx.col ? 'اليوم:' : 'تحصيل:'} <span class="num${stats.collected > 0 ? ' green' : ''}">${esc(fmtPlainNum(stats.collected))}</span></div>
          </div>
          <div class="btn-row-act sc-list-row-acts">
            <button type="button" class="small good" onclick="openPayment(${jsStr(s.id)})">تحصيل</button>
            <button type="button" class="small" onclick="openMeter(${jsStr(s.id)})">قراءة</button>
            <button type="button" class="small secondary" onclick="openEditCustomerPhone(${jsStr(s.id)})">${s.phone ? 'تعديل الهاتف' : '+ هاتف'}</button>
            <button type="button" class="small secondary" aria-expanded="${isOpen ? 'true' : 'false'}" onclick="AlmunirTools.toggleCardReceipts(${jsStr(drawerId)},${jsStr(drawerKey)},${jsStr(s.id)},this,'search')">${esc(vouchersLabel)}</button>
            ${!idx.col ? `<button type="button" class="small secondary" onclick="setStatement(${jsStr(s.id)})">كشف</button>` : ''}
            ${callHtml}
          </div>
        </div>
        <div class="sc-drawer" id="${esc(drawerId)}" style="display:${isOpen ? 'block' : 'none'}">${isOpen ? renderCardDrawerContent(s.id, 'search') : ''}</div>
      </article>
    `;
  }

  function renderCardSearchPage() {
    const listEl = document.getElementById('cardSearchList');
    const inp = document.getElementById('cardSearchInput');
    const clearBtn = document.getElementById('cardSearchClear');
    const infoEl = document.getElementById('cardSearchInfo');
    const toolbarEl = document.getElementById('cardSearchToolbar');
    if (!listEl) return;

    const rawQ = String(inp?.value || '').trim();
    if (clearBtn) clearBtn.style.display = rawQ ? 'inline-flex' : 'none';

    const col = Boolean(global.isCollectorMode?.());
    if (col) _cardGroup = 'all';
    const ag = col ? normGroup(global.getMyAssignedGroup?.() || '') : '';
    const scopeAll = typeof global.visibleCustomersForRole === 'function'
      ? global.visibleCustomersForRole()
      : (global.D?.customers || []);
    const activeCycle = document.getElementById('meterCycle')?.value || '';
    const idx = buildCustomerFinanceIndex(activeCycle);
    const today = idx.today;

    const groupScope = !col && _cardGroup !== 'all'
      ? scopeAll.filter((s) => {
          const g = normGroup(s.group);
          return _cardGroup === 'none' ? !g : g === _cardGroup;
        })
      : scopeAll;

    const { qNorm, tokens, impliedFilter } = parseSmartQuery(rawQ);
    const rawTrim = rawQ.trim();
    const rawLower = rawTrim.toLowerCase();

    // Match by text tokens first so filter chip counts reflect the current search text
    const textMatched = [];
    for (const s of groupScope) {
      const cid = String(s.id ?? '');
      const bills = idx.allBillsByCust.get(cid) || [];
      const pays = idx.paysByCust.get(cid) || [];
      const g = normGroup(s.group);
      const bal = Number(s.balance) || 0;
      const isRead = idx.cycleBillByCust.has(cid);
      const paidToday = pays.some((p) => String(p.date || '') === today && String(p.method || '').trim() !== 'خصم');

      if (!tokens.length) {
        textMatched.push({ s, score: 0, bal, isRead, paidToday });
        continue;
      }

      const billTokens = bills.map((b) => `${b.invoiceNumber || ''} ${String(b.id || '').slice(-5)} ${b.cycle || ''} ${b.amount ?? ''} ${b.units ?? ''}`).join(' ');
      const payTokens = pays.map((p) => `${p.receipt || ''} ${p.date || ''} ${p.amount ?? ''} ${p.collectorCode || ''} ${p.collectorName || ''}`).join(' ');
      const accNo = String(s.accountNo || s.legacyCode || '').trim();
      const hay = normSearch(
        `${s.name || ''} ${s.meterNo || ''} ${accNo} ${s.phone || ''} ${s.address || ''} ${s.notes || ''} ${g ? `مجموعه ${g} م${g}` : ''} ${bal} ${billTokens} ${payTokens}`
      );

      if (tokens.every((t) => hay.includes(t))) {
        let score = 1;
        const meterTrim = String(s.meterNo || '').trim().toLowerCase();
        const accLower = accNo.toLowerCase();
        const exactBill = bills.some((b) => String(b.invoiceNumber || '').trim().toLowerCase() === rawLower || String(b.id || '').slice(-5).toLowerCase() === rawLower);
        const exactPay = pays.some((p) => String(p.receipt || '').trim().toLowerCase() === rawLower);
        const nameNorm = normSearch(s.name || '');

        if ((rawLower && (meterTrim === rawLower || accLower === rawLower)) || exactBill || exactPay) {
          score = 6;
        } else if (qNorm && nameNorm.startsWith(qNorm)) {
          score = 4;
        } else if (tokens.every((t) => nameNorm.includes(t))) {
          score = 2;
        }
        textMatched.push({ s, score, bal, isRead, paidToday });
      }
    }

    // Compute live chip counts from textMatched
    const counts = {
      all: textMatched.length,
      debt: 0,
      clear: 0,
      unread: 0,
      read: 0,
      paid_today: 0,
    };
    for (const item of textMatched) {
      if (item.bal > 0) counts.debt++;
      else counts.clear++;
      if (item.isRead) counts.read++;
      else counts.unread++;
      if (item.paidToday) counts.paid_today++;
    }

    const effectiveFilter = _cardFilter !== 'all' ? _cardFilter : (impliedFilter || 'all');

    const matchesStatus = (item, f) => {
      if (f === 'debt') return item.bal > 0;
      if (f === 'clear') return item.bal <= 0;
      if (f === 'read') return item.isRead;
      if (f === 'unread') return !item.isRead;
      if (f === 'paid_today') return item.paidToday;
      return true;
    };

    const filtered = textMatched.filter((item) => matchesStatus(item, effectiveFilter));

    if (tokens.length || effectiveFilter === 'debt') {
      filtered.sort((a, b) => b.score - a.score || b.bal - a.bal || String(a.s.name || '').localeCompare(String(b.s.name || ''), 'ar'));
    }

    // Render toolbar: status chips + cards/list view toggle (+ owner-only group chips)
    if (toolbarEl) {
      const statusDefs = [
        { k: 'all', lbl: 'الكل', c: counts.all },
        { k: 'debt', lbl: 'مديونون', c: counts.debt },
        { k: 'clear', lbl: 'مسددون', c: counts.clear },
        { k: 'unread', lbl: 'لم تُقرأ', c: counts.unread },
        { k: 'read', lbl: 'تمت القراءة', c: counts.read },
        { k: 'paid_today', lbl: 'دفع اليوم', c: counts.paid_today },
      ];
      const statusHtml = statusDefs.map((d) => (
        `<button type="button" class="sc-chip ${effectiveFilter === d.k ? 'active' : ''}" onclick="AlmunirCardSearch.setFilter(${jsStr(d.k)})">${esc(d.lbl)} <span class="num">(${d.c})</span></button>`
      )).join('');

      const viewToggleHtml = `
        <div class="sc-view-toggle" role="group" aria-label="طريقة العرض">
          <button type="button" class="sc-chip ${_cardView === 'cards' ? 'active' : ''}" onclick="AlmunirCardSearch.setView('cards')">بطاقات</button>
          <button type="button" class="sc-chip ${_cardView === 'list' ? 'active' : ''}" onclick="AlmunirCardSearch.setView('list')">قائمة</button>
        </div>
      `;

      let groupRowHtml = '';
      if (!col) {
        const gDefs = [
          { k: 'all', lbl: 'كل المجموعات' },
          { k: '1', lbl: 'م1' },
          { k: '2', lbl: 'م2' },
          { k: '3', lbl: 'م3' },
          { k: '4', lbl: 'م4' },
          { k: 'none', lbl: 'غير مصنّف' },
        ];
        groupRowHtml = `<div class="sc-toolbar-row"><div class="sc-chips" role="group" aria-label="المجموعة">${gDefs.map((gd) => (
          `<button type="button" class="sc-chip ${_cardGroup === gd.k ? 'active' : ''}" onclick="AlmunirCardSearch.setGroup(${jsStr(gd.k)})">${esc(gd.lbl)}</button>`
        )).join('')}</div></div>`;
      }

      toolbarEl.innerHTML = `
        <div class="sc-toolbar-row">
          <div class="sc-chips" role="tablist" aria-label="تصفية نتائج البحث">${statusHtml}</div>
          ${viewToggleHtml}
        </div>
        ${groupRowHtml}
      `;
    }

    const total = filtered.length;
    const allShown = filtered.map((x) => x.s);
    const debtLimit = Number(global.D?.settings?.debtAlertThreshold) || 0;
    const hlQuery = tokens.length ? qNorm : '';

    if (infoEl) {
      if (!scopeAll.length) {
        infoEl.textContent = ag ? `لا يوجد مشتركون مسجلون في مجموعة ${ag} بعد.` : 'لا يوجد مشتركون مسجلون بعد.';
      } else if (rawQ || effectiveFilter !== 'all' || (!col && _cardGroup !== 'all')) {
        infoEl.innerHTML = `النتائج: <b class="num">${total}</b> من <span class="num">${scopeAll.length}</span> مشترك (عرض جميع المطابقين)${ag ? ` · مجموعة ${esc(ag)}` : ''}`;
      } else {
        infoEl.innerHTML = `إجمالي المشتركين: <b class="num">${total}</b> مشترك${ag ? ` · مجموعة ${esc(ag)}` : ''}`;
      }
    }

    if (!allShown.length) {
      listEl.innerHTML = `
        <div class="sc-empty">
          <div style="font-weight:700;color:#1e293b;margin-bottom:4px">${rawQ ? `لا توجد نتائج مطابقة لـ «${esc(rawQ)}»` : 'لا يوجد مشتركون ضمن هذه التصفية'}</div>
          <div class="muted" style="font-size:12.5px">جرّب البحث بالاسم أو رقم العداد أو الحساب أو رقم الفاتورة أو رقم السند أو العنوان أو الهاتف أو المبلغ.</div>
          ${(rawQ || _cardFilter !== 'all' || (!col && _cardGroup !== 'all')) ? '<div style="margin-top:8px"><button type="button" class="small secondary" onclick="AlmunirCardSearch.clear()">إعادة ضبط البحث</button></div>' : ''}
        </div>
      `;
      return;
    }

    // Show ALL matching subscribers with ZERO truncation
    if (_cardView === 'list') {
      listEl.innerHTML = `<div class="sc-list">${allShown.map((s) => renderCompactSearchRowHtml(s, hlQuery, idx)).join('')}</div>`;
    } else {
      listEl.innerHTML = `<div class="sc-list">${allShown.map((s) => renderSubscriberCardHtml(s, hlQuery, { mode: 'search', prefix: 'csp', debtLimit }, idx)).join('')}</div>`;
    }
  }

  // ── 4. Normal Search Redirect (Quick Search spotlight overlay removed) ──
  function closeSearch() {
    const ov = document.getElementById('globalSearchOverlay');
    if (ov) ov.remove();
  }

  function findActiveSearchInput() {
    const activePage = document.querySelector('section.page.active');
    const pageId = activePage ? activePage.id : '';
    const map = {
      customers: 'customerSearch',
      meter: 'meterSearch',
      cash: 'paymentSearch',
      accounts: 'accountSearch',
      solar: 'solarSearch',
    };
    const id = map[pageId];
    return id ? document.getElementById(id) : null;
  }

  function openSearch(initialQuery) {
    closeSearch();
    const hasQuery = typeof initialQuery === 'string' && initialQuery.trim().length > 0;
    let target = !hasQuery ? findActiveSearchInput() : null;
    if (!target) {
      const col = typeof global.isCollectorMode === 'function' && global.isCollectorMode();
      global.show?.(col ? 'meter' : 'customers');
      target = document.getElementById(col ? 'meterSearch' : 'customerSearch');
    }
    if (target) {
      if (typeof initialQuery === 'string') {
        target.value = initialQuery;
        target.dispatchEvent(new Event('input', { bubbles: true }));
      }
      target.focus();
      try { target.select(); } catch (_) {}
    }
  }

  function openInCards(initialQuery) {
    closeSearch();
    const col = typeof global.isCollectorMode === 'function' && global.isCollectorMode();
    global.show?.(col ? 'meter' : 'customers');
    const inp = document.getElementById(col ? 'meterSearch' : 'customerSearch');
    if (inp) {
      if (typeof initialQuery === 'string') {
        inp.value = initialQuery;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      }
      inp.focus();
    }
  }

  // Global keyboard shortcuts: Ctrl/Cmd+K or "/" focuses the normal search input
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
      e.preventDefault();
      openSearch();
      return;
    }
    if (e.key === '/') {
      const tag = String(document.activeElement?.tagName || '').toLowerCase();
      const gateOpen = document.getElementById('unifiedLoginGate')?.style.display === 'flex';
      const modalOpen = document.getElementById('modal')?.classList.contains('open');
      if (!gateOpen && !modalOpen && !['input', 'textarea', 'select'].includes(tag)) {
        e.preventDefault();
        openSearch();
      }
    }
  });

  global.deriveCollectorInitials = deriveCollectorInitials;
  global.highlightMatch = highlightMatch;

  global.AlmunirTools = {
    deriveCollectorInitials,
    highlightMatch,
    formatWaDigits,
    openExternalLinkSafe,
    buildReceiptMessageText,
    openPostReceiptModal,
    openOverdueRemindersModal,
    sendQuickSmsReminder,
    sendQuickWaReminderDirect,
    copyReminder,
    onQuickRemind,
    startSequentialReminders,
    readRemindedToday,
    buildCustomerFinanceIndex,
    computeCustomerCardStats,
    renderSubscriberCards,
    renderSubscriberCardHtml,
    toggleCardReceipts,
    _setRemFilter: (key, val) => {
      _remState[key] = val;
      renderOverdueRemindersBody();
    },
    _setRemPreset: (preset) => {
      if (!REMINDER_TEMPLATES[preset]) return;
      _remState.preset = preset;
      _remState.template = REMINDER_TEMPLATES[preset];
      const ta = document.getElementById('remTemplateTa');
      if (ta) ta.value = _remState.template;
      const lbl = document.getElementById('remPresetName');
      if (lbl) lbl.textContent = preset === 'gentle' ? 'تذكير لطيف' : (preset === 'overdue' ? 'إشعار تأخر' : 'تنبيه قبل الفصل');
      document.querySelectorAll('#remPresetBar button').forEach((b, idx) => {
        const k = idx === 0 ? 'gentle' : (idx === 1 ? 'overdue' : 'final');
        b.classList.toggle('active', k === preset);
      });
      renderOverdueRemindersBody();
    },
    _setRemTemplate: (val) => {
      _remState.template = val;
      renderOverdueRemindersBody();
    },
    _advanceSeq: (markSent) => {
      const s = _remState.seqQueue[_remState.seqIdx];
      if (markSent && s) onQuickRemind(s.id, 'wa');
      _remState.seqIdx++;
      renderSequentialReminderStep();
    },
  };

  global.AlmunirCardSearch = {
    render: () => renderCardSearchPage(),
    setFilter: (f) => {
      _cardFilter = f || 'all';
      renderCardSearchPage();
    },
    setGroup: (g) => {
      _cardGroup = g || 'all';
      renderCardSearchPage();
    },
    setView: (v) => {
      _cardView = v === 'list' ? 'list' : 'cards';
      renderCardSearchPage();
    },
    clear: () => {
      _cardFilter = 'all';
      _cardGroup = 'all';
      const inp = document.getElementById('cardSearchInput');
      if (inp) {
        inp.value = '';
        inp.focus();
      }
      renderCardSearchPage();
    },
    showMore: () => renderCardSearchPage(),
  };

  global.AlmunirSearch = {
    open: openSearch,
    close: closeSearch,
    openInCards,
    setQuery: (q) => openInCards(String(q || '')),
  };
})(window);

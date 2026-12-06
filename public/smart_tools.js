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
            <input id="prPhoneInput" type="tel" inputmode="tel" dir="ltr" style="text-align:left" value="${esc(initPhone)}" placeholder="مثال: 771234567 أو +967771234567">
            ${!initPhone ? '<div class="muted" style="font-size:11.5px;margin-top:3px">لا يوجد رقم مسجل لهذا المشترك — يمكنك إدخال الرقم هنا للإرسال مباشرة.</div>' : ''}
          </div>
          <div>
            <label for="prMsgText">نص الرسالة (قابل للتعديل قبل الإرسال)</label>
            <textarea id="prMsgText" rows="6" style="line-height:1.6;font-size:12.5px">${esc(msgText)}</textarea>
          </div>
        </div>
        <div class="actions" style="margin-top:10px">
          <a id="prWaLink" href="#" target="_blank" rel="noopener noreferrer" class="btn-like good">إرسال عبر واتساب</a>
          <button type="button" id="prSmsBtn">إرسال رسالة SMS</button>
          <button type="button" class="secondary" id="prCopyBtn">نسخ الرسالة</button>
          <button type="button" class="secondary" id="prShareBtn" style="display:none">مشاركة</button>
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

  function buildCustomerFinanceIndex(cycleFilter) {
    const D = global.D || {};
    const col = Boolean(global.isCollectorMode?.());
    const today = localDayStr();
    const latestBillByCust = new Map();
    const cycleBillByCust = new Map();
    const paysByCust = new Map();

    for (const b of (D.bills || [])) {
      const cid = String(b.customerId ?? '');
      if (!cid) continue;
      if (cycleFilter && b.cycle === cycleFilter && !cycleBillByCust.has(cid)) {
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
      if (col && String(p.date || '') !== today) continue;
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

    return { latestBillByCust, cycleBillByCust, paysByCust, col, today };
  }

  function computeCustomerCardStats(s, idx) {
    const cid = String(s.id ?? '');
    const latestBill = idx.latestBillByCust.get(cid) || null;
    const pays = idx.paysByCust.get(cid) || [];
    const invoiceNo = latestBill
      ? String(latestBill.invoiceNumber || String(latestBill.id || '').slice(-5) || '—')
      : String(s.accountNo || s.legacyCode || '—');

    let collected = 0;
    if (latestBill && latestBill.date) {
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
    const today = localDayStr();
    const s = (D.customers || []).find((x) => String(x.id) === String(customerId));
    if (!s) return '<div class="sc-drw-empty">تعذر العثور على بيانات المشترك.</div>';

    const members = global.AlmunirCloudSync?.getMembersList?.() || [];
    const mMap = new Map(members.map((m) => [String(m.uid), m]));
    const pays = (D.payments || [])
      .filter((p) => String(p.customerId) === String(s.id) && (!col || String(p.date || '') === today))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

    const bal = Number(s.balance) || 0;
    const g = normGroup(s.group);
    const bills = (D.bills || [])
      .filter((b) => String(b.customerId) === String(s.id))
      .sort((a, b) => `${b.cycle || ''}|${b.date || ''}`.localeCompare(`${a.cycle || ''}|${a.date || ''}`));
    const latestBill = bills[0] || null;
    const fromSpotlight = mode === 'spotlight';
    const closePrefix = fromSpotlight ? 'AlmunirSearch.close();' : '';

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
        <span>سندات التحصيل <span class="num">(${pays.length})</span></span>
        ${col ? '<span class="muted" style="font-size:11px">سندات اليوم فقط</span>' : (s.phone ? `<span class="muted num" style="font-size:11.5px">${esc(s.phone)}</span>` : '')}
      </div>
      <div class="sc-rc-list">${paysHtml}</div>
      ${billLine}
      <div class="sc-drw-actions">
        <button type="button" class="small good" onclick="${closePrefix}openPayment(${jsStr(s.id)})">+ سند قبض</button>
        <button type="button" class="small" onclick="${closePrefix}openMeter(${jsStr(s.id)})">إدخال قراءة</button>
        ${bal > 0 ? `<button type="button" class="small secondary" onclick="AlmunirTools.sendQuickWaReminderDirect(${jsStr(s.id)})">تذكير واتساب</button>` : ''}
        ${!col ? `<button type="button" class="small secondary" onclick="${closePrefix}setStatement(${jsStr(s.id)})">كشف PDF</button>` : ''}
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
    const closePrefix = mode === 'spotlight' ? 'AlmunirSearch.close();' : '';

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
      : `<button type="button" class="sc-call-btn is-empty" aria-label="لا يوجد رقم هاتف" title="لا يوجد رقم هاتف مسجل" onclick="showToast('لا يوجد رقم هاتف مسجل لهذا المشترك')">${PHONE_SVG}</button>`;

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
          <div class="sc-line"><span class="sc-lbl">التحصيل:</span> <span class="sc-val num${stats.collected > 0 ? ' green' : ''}">${esc(fmtPlainNum(stats.collected))}</span></div>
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
    const card = el.closest('.sc-card');
    if (willOpen) {
      _openCardDrawers.add(drawerKey);
      el.innerHTML = renderCardDrawerContent(customerId, mode || 'search');
      el.style.display = 'block';
      card?.classList.add('is-open');
      if (btnEl) {
        btnEl.setAttribute('aria-expanded', 'true');
        btnEl.textContent = 'إخفاء السندات';
      }
    } else {
      _openCardDrawers.delete(drawerKey);
      el.style.display = 'none';
      card?.classList.remove('is-open');
      if (btnEl) {
        const col = Boolean(global.isCollectorMode?.());
        const today = localDayStr();
        const cnt = (global.D?.payments || []).filter((p) => String(p.customerId) === String(customerId) && (!col || String(p.date || '') === today)).length;
        btnEl.setAttribute('aria-expanded', 'false');
        btnEl.textContent = cnt > 0 ? `عرض السندات (${cnt})` : 'عرض السندات';
      }
    }
  }

  // Dedicated Card Search Page Controller (#cardSearch)
  let _cardPageLimit = 30;
  function renderCardSearchPage(resetLimit = false) {
    const listEl = document.getElementById('cardSearchList');
    const inp = document.getElementById('cardSearchInput');
    const clearBtn = document.getElementById('cardSearchClear');
    const infoEl = document.getElementById('cardSearchInfo');
    if (!listEl) return;

    if (resetLimit) _cardPageLimit = 30;
    const rawQ = String(inp?.value || '').trim();
    if (clearBtn) clearBtn.style.display = rawQ ? 'inline-flex' : 'none';

    const col = Boolean(global.isCollectorMode?.());
    const ag = col ? normGroup(global.getMyAssignedGroup?.() || '') : '';
    const scope = typeof global.visibleCustomersForRole === 'function'
      ? global.visibleCustomersForRole()
      : (global.D?.customers || []);
    const idx = buildCustomerFinanceIndex('');
    const qNorm = normSearch(rawQ);
    const tokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];

    let matched = [];
    for (const s of scope) {
      const lb = idx.latestBillByCust.get(String(s.id));
      const invNo = lb ? String(lb.invoiceNumber || String(lb.id || '').slice(-5)) : '';
      const g = normGroup(s.group);
      if (!tokens.length) {
        matched.push({ s, score: 0 });
        continue;
      }
      const hay = normSearch(`${s.name || ''} ${s.meterNo || ''} ${s.address || ''} ${invNo} ${s.phone || ''} ${s.accountNo || s.legacyCode || ''} ${g ? `مجموعه ${g} م${g}` : ''} ${s.balance ?? ''}`);
      if (tokens.every((t) => hay.includes(t))) {
        let score = 1;
        if (String(s.meterNo || '').trim() === rawQ || invNo === rawQ) score = 5;
        else if (normSearch(s.name || '').startsWith(qNorm)) score = 3;
        matched.push({ s, score });
      }
    }

    if (tokens.length) {
      matched.sort((a, b) => b.score - a.score || (Number(b.s.balance) || 0) - (Number(a.s.balance) || 0));
    }

    const total = matched.length;
    const shown = matched.slice(0, _cardPageLimit).map((x) => x.s);

    if (infoEl) {
      if (!scope.length) {
        infoEl.textContent = ag ? `لا يوجد مشتركون مسجلون في مجموعة ${ag} بعد.` : 'لا يوجد مشتركون مسجلون بعد.';
      } else if (rawQ) {
        infoEl.innerHTML = `النتائج: <b class="num">${total}</b> من <span class="num">${scope.length}</span>${ag ? ` · مجموعة ${esc(ag)}` : ''}`;
      } else {
        infoEl.innerHTML = `عرض <b class="num">${shown.length}</b> من <span class="num">${total}</span> مشترك${ag ? ` · مجموعة ${esc(ag)}` : ''}`;
      }
    }

    if (!shown.length) {
      listEl.innerHTML = `
        <div class="sc-empty">
          <div style="font-weight:700;color:#1e293b;margin-bottom:4px">${rawQ ? `لا توجد نتائج مطابقة لـ «${esc(rawQ)}»` : 'لا يوجد مشتركون للعرض'}</div>
          ${rawQ ? '<div class="muted" style="font-size:12.5px">جرّب البحث بالاسم أو رقم العداد أو رقم الفاتورة أو العنوان أو الهاتف.</div>' : ''}
        </div>
      `;
      return;
    }

    const cardsHtml = `<div class="sc-list">${shown.map((s) => renderSubscriberCardHtml(s, rawQ, { mode: 'search', prefix: 'csp' }, idx)).join('')}</div>`;
    const moreHtml = total > shown.length
      ? `<div class="sc-more-wrap"><button type="button" class="secondary" onclick="AlmunirCardSearch.showMore()">عرض المزيد (${total - shown.length} متبقي)</button></div>`
      : '';
    listEl.innerHTML = cardsHtml + moreHtml;
  }

  // ── 4. Professional Global Spotlight Search (بحث سريع — Preserved) ──
  let _searchState = {
    open: false,
    query: '',
    cat: 'all',
    activeIdx: -1,
    results: [],
    custView: 'list', // 'list' (compact quick search) | 'cards' (stacked cards)
  };

  function ensureSearchOverlay() {
    let ov = document.getElementById('globalSearchOverlay');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'globalSearchOverlay';
    ov.className = 'gs-overlay no-print';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', 'البحث السريع في بيانات المحطة');
    ov.innerHTML = `
      <div class="gs-dialog" id="gsDialog">
        <div class="gs-input-bar">
          <svg class="gs-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input id="gsInput" type="search" placeholder="ابحث عن مشترك، رقم عداد، فاتورة، هاتف، رقم سند، متحصل، أو حساب…" autocomplete="off" spellcheck="false">
          <button type="button" id="gsClearBtn" class="gs-clear" style="display:none" aria-label="مسح البحث">مسح</button>
          <button type="button" id="gsCloseBtn" class="gs-close" aria-label="إغلاق">إغلاق</button>
        </div>
        <div class="gs-tabs" id="gsTabs" role="tablist"></div>
        <div class="gs-body" id="gsBody"></div>
        <div class="gs-footer">
          <span id="gsFooterCount" class="muted">ابدأ الكتابة للبحث الفوري في جميع السجلات</span>
          <span class="gs-kbd-hint muted">↑↓ للتنقل · Enter للفتح · Esc للإغلاق</span>
        </div>
      </div>
    `;
    document.body.appendChild(ov);

    ov.addEventListener('click', (e) => {
      if (e.target === ov) closeSearch();
    });
    const inp = document.getElementById('gsInput');
    inp?.addEventListener('input', (e) => {
      _searchState.query = e.target.value || '';
      _searchState.activeIdx = -1;
      renderSearchResults();
    });
    inp?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeSearch();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (_searchState.results.length) {
          _searchState.activeIdx = (_searchState.activeIdx + 1) % _searchState.results.length;
          updateActiveRowHighlight();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (_searchState.results.length) {
          _searchState.activeIdx = (_searchState.activeIdx - 1 + _searchState.results.length) % _searchState.results.length;
          updateActiveRowHighlight();
        }
      } else if (e.key === 'Enter' && _searchState.activeIdx >= 0) {
        const activeBtn = document.querySelector(`.gs-row[data-idx="${_searchState.activeIdx}"]`);
        if (activeBtn) {
          e.preventDefault();
          const fn = _searchState.results[_searchState.activeIdx]?.onPrimary;
          if (typeof fn === 'function') fn();
        }
      }
    });
    document.getElementById('gsClearBtn')?.addEventListener('click', () => {
      _searchState.query = '';
      _searchState.activeIdx = -1;
      if (inp) {
        inp.value = '';
        inp.focus();
      }
      renderSearchResults();
    });
    document.getElementById('gsCloseBtn')?.addEventListener('click', closeSearch);
    return ov;
  }

  function updateActiveRowHighlight() {
    document.querySelectorAll('#gsBody .gs-row').forEach((el) => {
      const active = Number(el.dataset.idx) === _searchState.activeIdx;
      el.classList.toggle('is-active', active);
      if (active) el.scrollIntoView({ block: 'nearest' });
    });
  }

  function collectSearchData(rawQuery) {
    const D = global.D || {};
    const q = normSearch(rawQuery);
    const tokens = q ? q.split(' ') : [];
    const match = (text) => {
      if (!tokens.length) return true;
      const h = normSearch(text);
      return tokens.every((t) => h.includes(t));
    };

    const col = Boolean(global.isCollectorMode?.());
    const today = localDayStr();
    const members = global.AlmunirCloudSync?.getMembersList?.() || [];
    const mMap = new Map(members.map((m) => [String(m.uid), m]));
    const custScope = typeof global.visibleCustomersForRole === 'function'
      ? global.visibleCustomersForRole()
      : (D.customers || []);
    const allowedCustIds = new Set(custScope.map((c) => String(c.id)));
    const cMap = new Map(custScope.map((c) => [String(c.id), c]));
    const finIdx = buildCustomerFinanceIndex('');

    const buckets = {
      customers: [],
      payments: [],
      bills: [],
      collectors: [],
      accounts: [],
      solar: [],
      _finIdx: finIdx,
    };

    if (!tokens.length) return buckets;

    // Special smart Arabic keywords
    const wantOverdue = q === 'متاخر' || q === 'متاخرين' || q === 'متخلفين' || q === 'مديونين';
    const wantToday = q === 'اليوم';
    const wantUnread = q === 'بانتظار القراءه' || q === 'لم تقرا' || q === 'غير مقروء';
    const curCycle = document.getElementById('meterCycle')?.value || today.slice(0, 7);
    const billedSet = new Set((D.bills || []).filter((b) => b.cycle === curCycle).map((b) => String(b.customerId)));

    // 1. Customers (now also matches latest invoice number)
    for (const s of custScope) {
      const g = normGroup(s.group);
      const bal = Number(s.balance) || 0;
      const lb = finIdx.latestBillByCust.get(String(s.id));
      const invNo = lb ? String(lb.invoiceNumber || String(lb.id || '').slice(-5)) : '';
      const hay = `${s.name || ''} ${s.phone || ''} ${s.meterNo || ''} ${invNo} ${s.accountNo || s.legacyCode || ''} ${s.address || ''} ${g ? `مجموعه ${g} م${g}` : ''} ${bal}`;
      const ok =
        (wantOverdue && bal > 0) ||
        (wantUnread && !billedSet.has(String(s.id))) ||
        (!wantOverdue && !wantUnread && !wantToday && match(hay));
      if (ok) {
        buckets.customers.push({
          cat: 'customers',
          title: s.name || '—',
          meta: [
            g ? `مجموعة ${g}` : 'بدون مجموعة',
            s.meterNo ? `عداد ${s.meterNo}` : '',
            invNo ? `فاتورة ${invNo}` : '',
            s.phone ? s.phone : '',
            s.address ? s.address : '',
          ].filter(Boolean),
          valueText: moneyFmt(bal),
          valueTone: bal > 0 ? 'red' : 'green',
          subValue: `قراءة: ${s.currentRead !== undefined ? s.currentRead : (s.meter ?? 0)}`,
          raw: s,
          score: (String(s.meterNo || '') === rawQuery.trim() || invNo === rawQuery.trim()) ? 4 : (normSearch(s.name || '').startsWith(q) ? 3 : 1),
          onPrimary: () => {
            closeSearch();
            if (col) global.openPayment?.(s.id);
            else {
              global.show?.('customers');
              const cs = document.getElementById('customerSearch');
              if (cs) cs.value = s.name || '';
              global.drawCustomers?.();
            }
          },
          actionsHtml: `
            <button type="button" class="small good" onclick="AlmunirSearch.runAction('pay',${jsStr(s.id)})">تحصيل</button>
            <button type="button" class="small" onclick="AlmunirSearch.runAction('meter',${jsStr(s.id)})">قراءة</button>
            ${bal > 0 ? `<button type="button" class="small secondary" onclick="AlmunirSearch.runAction('wa_remind',${jsStr(s.id)})">واتساب</button>` : ''}
            ${!col ? `<button type="button" class="small secondary" onclick="AlmunirSearch.runAction('stmt',${jsStr(s.id)})">كشف</button>` : ''}
          `,
        });
      }
    }
    buckets.customers.sort((a, b) => b.score - a.score || (Number(b.raw.balance) || 0) - (Number(a.raw.balance) || 0));

    // 2. Payments (collectors: today's own only)
    const payPool = col
      ? (D.payments || []).filter((p) => String(p.date || '') === today)
      : (D.payments || []);
    for (const p of payPool) {
      const m = p._updatedBy ? mMap.get(String(p._updatedBy)) : null;
      const c = cMap.get(String(p.customerId));
      const cName = String(p.collectorName || m?.displayName || '').trim();
      const cCode = deriveCollectorInitials(cName, p.collectorCode || m?.collectorCode || '', '');
      const g = normGroup(p.collectorGroup || c?.group || m?.assignedGroup || '');
      const hay = `${p.receipt || ''} ${p.customerName || ''} ${p.date || ''} ${p.amount || ''} ${cCode} ${cName} ${g ? `مجموعه ${g} م${g}` : ''} نقدا`;
      if ((wantToday && String(p.date || '') === today) || (!wantOverdue && !wantUnread && match(hay))) {
        buckets.payments.push({
          cat: 'payments',
          title: `${p.customerName || '—'}`,
          codePrefix: p.receipt || '—',
          meta: [
            p.date || '—',
            'نقداً',
            cName ? `${cName} (${cCode})` : (cCode ? `رمز ${cCode}` : ''),
            g ? `مجموعة ${g}` : '',
          ].filter(Boolean),
          valueText: moneyFmt(p.amount),
          valueTone: 'green',
          subValue: p.balanceAfter !== undefined ? `المتبقي: ${moneyFmt(p.balanceAfter)}` : '',
          raw: p,
          onPrimary: () => {
            closeSearch();
            openPostReceiptModal(p, false);
          },
          actionsHtml: `
            <button type="button" class="small good" onclick="AlmunirSearch.runAction('rc_msg',${jsStr(p.id)})">رسالة</button>
            <button type="button" class="small secondary" onclick="AlmunirSearch.runAction('rc_pdf',${jsStr(p.id)})">PDF</button>
            <button type="button" class="small secondary" onclick="AlmunirSearch.runAction('rc_th',${jsStr(p.id)})">حراري</button>
          `,
        });
      }
    }

    // 3. Bills / Readings
    const billPool = col
      ? (D.bills || []).filter((b) => allowedCustIds.has(String(b.customerId)))
      : (D.bills || []);
    for (const b of billPool) {
      const m = b._updatedBy ? mMap.get(String(b._updatedBy)) : null;
      const c = cMap.get(String(b.customerId));
      const rName = String(m?.displayName || '').trim();
      const rCode = rName ? deriveCollectorInitials(rName, m?.collectorCode || '', '') : '';
      const g = normGroup(c?.group || m?.assignedGroup || '');
      const hay = `${b.invoiceNumber || ''} ${b.customerName || ''} ${b.meterNo || ''} ${b.cycle || ''} ${b.date || ''} ${b.units || ''} ${b.amount || ''} ${rName} ${rCode} ${g ? `مجموعه ${g} م${g}` : ''}`;
      if ((wantToday && String(b.date || '') === today) || (!wantOverdue && !wantUnread && match(hay))) {
        buckets.bills.push({
          cat: 'bills',
          title: b.customerName || '—',
          codePrefix: `#${b.invoiceNumber || String(b.id || '').slice(-5)}`,
          meta: [
            `دورة ${b.cycle || '—'}`,
            `${b.previous} ← ${b.current} (${b.units} kWh)`,
            g ? `مجموعة ${g}` : '',
            rName ? `القارئ: ${rName}` : '',
          ].filter(Boolean),
          valueText: moneyFmt(b.amount),
          valueTone: 'navy',
          subValue: b.date || '',
          raw: b,
          onPrimary: () => {
            closeSearch();
            global.printInvoice?.(b.id);
          },
          actionsHtml: `
            <button type="button" class="small secondary" onclick="AlmunirSearch.runAction('inv_pdf',${jsStr(b.id)})">PDF</button>
            <button type="button" class="small good" onclick="AlmunirSearch.runAction('inv_wa',${jsStr(b.id)})">واتساب</button>
          `,
        });
      }
    }

    // Privileged categories (hidden completely from collectors)
    if (!col) {
      // 4. Collectors / Team Members
      for (const m of members) {
        const name = m.displayName || m.email || 'عضو';
        const code = deriveCollectorInitials(name, m.collectorCode || '');
        const g = normGroup(m.assignedGroup);
        const hay = `${name} ${code} ${m.collectorCode || ''} ${g ? `مجموعه ${g} م${g}` : ''} ${m.role || ''}`;
        if (!wantOverdue && !wantUnread && !wantToday && match(hay)) {
          const pays = (D.payments || []).filter((p) => String(p._updatedBy || '') === String(m.uid));
          const tot = pays.reduce((sum, x) => sum + (Number(x.amount) || 0), 0);
          const reads = (D.bills || []).filter((b) => String(b._updatedBy || '') === String(m.uid)).length;
          buckets.collectors.push({
            cat: 'collectors',
            title: name,
            codePrefix: code,
            meta: [
              m.role === 'collector' ? 'متحصّل' : (m.role === 'owner' ? 'مالك' : (m.role === 'admin' ? 'مدير' : 'محاسب')),
              g ? `مجموعة ${g}` : 'كل المجموعات',
              `${pays.length} سند · ${reads} قراءة`,
            ],
            valueText: moneyFmt(tot),
            valueTone: 'green',
            subValue: 'إجمالي التحصيل',
            raw: m,
            onPrimary: () => {
              closeSearch();
              if (global.AlmunirOwnerReports?.openForCollector) {
                global.AlmunirOwnerReports.openForCollector('u:' + m.uid);
              } else {
                global.show?.('cash');
                global.setPaymentCollectorFilter?.('u:' + m.uid);
              }
            },
            actionsHtml: `
              <button type="button" class="small" onclick="AlmunirSearch.runAction('col_rep',${jsStr('u:' + m.uid)})">تقرير المحصّل</button>
            `,
          });
        }
      }

      // 5. Ledger Accounts
      for (const a of (D.accounts || [])) {
        const hay = `${a.name || ''} ${a.note || ''}`;
        if (!wantOverdue && !wantUnread && !wantToday && match(hay)) {
          const bal = typeof global.accountBalance === 'function' ? global.accountBalance(a.id) : 0;
          buckets.accounts.push({
            cat: 'accounts',
            title: a.name || '—',
            meta: [a.note || 'حساب في الدفتر'].filter(Boolean),
            valueText: `${moneyFmt(Math.abs(bal))} ${bal >= 0 ? 'له' : 'عليه'}`,
            valueTone: bal >= 0 ? 'green' : 'red',
            subValue: 'رصيد الحساب',
            raw: a,
            onPrimary: () => {
              closeSearch();
              global.viewAccountStatement?.(a.id);
            },
            actionsHtml: `
              <button type="button" class="small secondary" onclick="AlmunirSearch.runAction('acc_view',${jsStr(a.id)})">كشف الحساب</button>
            `,
          });
        }
      }

      // 6. Solar Systems
      for (const sys of (D.solarSystems || [])) {
        const hay = `${sys.name || ''} ${sys.location || ''} ${sys.note || ''} ${sys.capacityKw || ''}`;
        if (!wantOverdue && !wantUnread && !wantToday && match(hay)) {
          buckets.solar.push({
            cat: 'solar',
            title: sys.name || '—',
            meta: [sys.capacityKw ? `${sys.capacityKw} kW` : '', sys.location || ''].filter(Boolean),
            valueText: sys.capacityKw ? `${sys.capacityKw} kW` : 'منظومة',
            valueTone: 'navy',
            subValue: 'الطاقة الشمسية',
            raw: sys,
            onPrimary: () => {
              closeSearch();
              global.show?.('solar');
            },
            actionsHtml: `
              <button type="button" class="small secondary" onclick="AlmunirSearch.runAction('solar_open','')">فتح المنظومات</button>
            `,
          });
        }
      }
    }

    return buckets;
  }

  function renderSearchResults() {
    const tabsEl = document.getElementById('gsTabs');
    const bodyEl = document.getElementById('gsBody');
    const footEl = document.getElementById('gsFooterCount');
    const clearBtn = document.getElementById('gsClearBtn');
    if (!bodyEl || !tabsEl) return;

    const rawQ = _searchState.query || '';
    const trimmed = rawQ.trim();
    if (clearBtn) clearBtn.style.display = trimmed ? '' : 'none';
    const col = Boolean(global.isCollectorMode?.());
    const ag = col ? normGroup(global.getMyAssignedGroup?.() || '') : '';

    if (!trimmed) {
      tabsEl.innerHTML = '';
      _searchState.results = [];
      const shortcuts = [
        { label: 'المتأخرون عن السداد', q: 'متأخرين' },
        { label: 'تحصيلات اليوم', q: 'اليوم' },
        { label: 'بانتظار القراءة', q: 'بانتظار القراءة' },
        ...(!col
          ? [
              { label: 'مجموعة 1', q: 'مجموعة 1' },
              { label: 'مجموعة 2', q: 'مجموعة 2' },
              { label: 'مجموعة 3', q: 'مجموعة 3' },
              { label: 'مجموعة 4', q: 'مجموعة 4' },
            ]
          : []),
      ];
      bodyEl.innerHTML = `
        <div class="gs-empty-guide">
          <div class="gs-guide-title">بحث سريع ومباشر${col && ag ? ` · مجموعة ${esc(ag)}` : ''}</div>
          <p class="muted" style="margin:4px 0 12px;font-size:12.5px">اكتب اسم المشترك أو رقم العداد أو الفاتورة أو الهاتف أو رقم السند (مثل AH-) أو اسم المتحصل أو المبلغ.</p>
          <div class="gs-shortcuts">
            ${shortcuts.map((sc) => `<button type="button" class="gs-shortcut-btn" onclick="AlmunirSearch.setQuery(${jsStr(sc.q)})">${esc(sc.label)}</button>`).join('')}
          </div>
          <div class="gs-quick-jump">
            <button type="button" class="small" onclick="AlmunirSearch.openInCards()">فتح بحث البطاقات</button>
            <button type="button" class="small good" onclick="AlmunirSearch.close();openPayment()">+ سند قبض جديد</button>
            <button type="button" class="small secondary" onclick="AlmunirSearch.close();AlmunirTools.openOverdueRemindersModal()">تذكير المتأخرين (واتساب / SMS)</button>
            ${!col && global.isOwnerOrAdminMode?.() ? '<button type="button" class="small secondary" onclick="AlmunirSearch.close();show(\'ownerReports\')">تقارير المتحصلين والقراءات</button>' : ''}
          </div>
        </div>
      `;
      if (footEl) footEl.textContent = 'اكتب أي حرف أو رقم لإظهار النتائج مصنفة فوراً';
      return;
    }

    const buckets = collectSearchData(rawQ);
    const catDefs = [
      { key: 'customers', label: 'المشتركون', items: buckets.customers },
      { key: 'payments', label: 'سندات التحصيل', items: buckets.payments },
      { key: 'bills', label: 'القراءات والفواتير', items: buckets.bills },
      ...(!col
        ? [
            { key: 'collectors', label: 'المتحصلون', items: buckets.collectors },
            { key: 'accounts', label: 'الحسابات', items: buckets.accounts },
            { key: 'solar', label: 'الطاقة الشمسية', items: buckets.solar },
          ]
        : []),
    ];

    const totalAll = catDefs.reduce((s, c) => s + c.items.length, 0);
    if (_searchState.cat !== 'all' && !catDefs.some((c) => c.key === _searchState.cat && c.items.length > 0)) {
      _searchState.cat = 'all';
    }

    const viewSwitchHtml = buckets.customers.length > 0
      ? `<span class="gs-view-pill">
           <button type="button" class="gs-tab ${_searchState.custView === 'list' ? 'active' : ''}" onclick="AlmunirSearch.setCustView('list')" title="عرض القائمة السريعة">قائمة</button>
           <button type="button" class="gs-tab ${_searchState.custView === 'cards' ? 'active' : ''}" onclick="AlmunirSearch.setCustView('cards')" title="عرض بطاقات المشتركين">بطاقات</button>
         </span>`
      : '';

    tabsEl.innerHTML = `
      <button type="button" class="gs-tab ${_searchState.cat === 'all' ? 'active' : ''}" onclick="AlmunirSearch.setCat('all')">الكل <span class="num">(${totalAll})</span></button>
      ${catDefs
        .filter((c) => c.items.length > 0)
        .map((c) => `<button type="button" class="gs-tab ${_searchState.cat === c.key ? 'active' : ''}" onclick="AlmunirSearch.setCat('${c.key}')">${esc(c.label)} <span class="num">(${c.items.length})</span></button>`)
        .join('')}
      ${viewSwitchHtml}
    `;

    if (totalAll === 0) {
      _searchState.results = [];
      bodyEl.innerHTML = `
        <div class="gs-no-res">
          <div style="font-size:15px;font-weight:700;color:#0f2c44;margin-bottom:4px">لا توجد نتائج مطابقة لعبارة «${esc(trimmed)}»</div>
          <div class="muted" style="font-size:12.5px">جرّب البحث بجزء من الاسم، أو رقم العداد، أو رقم الفاتورة، أو آخر أرقام الهاتف، أو رمز السند.</div>
        </div>
      `;
      if (footEl) footEl.textContent = '0 نتائج';
      return;
    }

    const flat = [];
    const sectionsHtml = [];
    const maxPerCat = _searchState.cat === 'all' ? 8 : 40;

    for (const cd of catDefs) {
      if (_searchState.cat !== 'all' && _searchState.cat !== cd.key) continue;
      if (!cd.items.length) continue;
      const shown = cd.items.slice(0, maxPerCat);

      let innerHtml = '';
      if (cd.key === 'customers' && _searchState.custView === 'cards') {
        const cards = shown.map((item) => {
          flat.push(item);
          return renderSubscriberCardHtml(item.raw, trimmed, { mode: 'spotlight', prefix: 'gsp' }, buckets._finIdx);
        }).join('');
        innerHtml = `<div class="sc-list gs-cards-pad">${cards}</div>`;
      } else {
        innerHtml = shown
          .map((item) => {
            const idx = flat.length;
            flat.push(item);
            const metaStr = item.meta.map((m) => highlightMatch(m, trimmed)).join(' <span class="gs-sep" aria-hidden="true">·</span> ');
            return `
              <div class="gs-row ${idx === _searchState.activeIdx ? 'is-active' : ''}" data-idx="${idx}" onclick="AlmunirSearch.triggerPrimary(${idx}, event)">
                <div class="gs-row-main">
                  <div class="gs-row-title">
                    ${item.codePrefix ? `<span class="gs-code num">${highlightMatch(item.codePrefix, trimmed)}</span>` : ''}
                    <span>${highlightMatch(item.title, trimmed)}</span>
                  </div>
                  <div class="gs-row-meta">${metaStr}</div>
                </div>
                <div class="gs-row-val">
                  <div class="gs-val-num num ${item.valueTone || ''}">${esc(item.valueText)}</div>
                  ${item.subValue ? `<div class="gs-val-sub">${esc(item.subValue)}</div>` : ''}
                </div>
                <div class="gs-row-acts btn-row-act" onclick="event.stopPropagation()">
                  ${item.actionsHtml}
                </div>
              </div>
            `;
          })
          .join('');
      }

      const moreBtn = cd.items.length > maxPerCat
        ? `<button type="button" class="gs-more-btn" onclick="AlmunirSearch.setCat('${cd.key}')">عرض الكل (${cd.items.length})</button>`
        : '';

      sectionsHtml.push(`
        <div class="gs-group">
          <div class="gs-group-head">
            <span>${esc(cd.label)} <span class="muted num">(${cd.items.length})</span></span>
            ${moreBtn}
          </div>
          ${innerHtml}
        </div>
      `);
    }

    _searchState.results = flat;
    bodyEl.innerHTML = sectionsHtml.join('');
    if (footEl) footEl.textContent = `تم العثور على ${totalAll} نتيجة مطابقة`;
  }

  function openSearch(initialQuery) {
    const ov = ensureSearchOverlay();
    _searchState.open = true;
    _searchState.cat = 'all';
    _searchState.activeIdx = -1;
    if (typeof initialQuery === 'string') _searchState.query = initialQuery;
    ov.classList.add('open');
    document.body.classList.add('no-scroll');
    const inp = document.getElementById('gsInput');
    if (inp) {
      inp.value = _searchState.query;
      setTimeout(() => {
        inp.focus();
        inp.select();
      }, 30);
    }
    renderSearchResults();
  }

  function closeSearch() {
    _searchState.open = false;
    document.getElementById('globalSearchOverlay')?.classList.remove('open');
    if (!document.getElementById('modal')?.classList.contains('open')) {
      document.body.classList.remove('no-scroll');
    }
  }

  function openInCards() {
    const q = _searchState.query || '';
    closeSearch();
    global.show?.('cardSearch');
    const inp = document.getElementById('cardSearchInput');
    if (inp) {
      inp.value = q;
      setTimeout(() => inp.focus(), 40);
    }
    renderCardSearchPage(true);
  }

  function triggerPrimary(idx, ev) {
    if (ev && ev.target && ev.target.closest('button, a')) return;
    const item = _searchState.results[idx];
    if (item && typeof item.onPrimary === 'function') item.onPrimary();
  }

  function runAction(kind, id) {
    closeSearch();
    if (kind === 'pay') global.openPayment?.(id);
    else if (kind === 'meter') global.openMeter?.(id);
    else if (kind === 'wa_remind') sendQuickWaReminderDirect(id);
    else if (kind === 'stmt') global.setStatement?.(id);
    else if (kind === 'rc_msg') openPostReceiptModal(id, false);
    else if (kind === 'rc_pdf') global.reprint?.(id);
    else if (kind === 'rc_th') global.printThermalReceipt?.(id);
    else if (kind === 'inv_pdf') global.printInvoice?.(id);
    else if (kind === 'inv_wa') global.sendInvoiceWhatsApp?.(id);
    else if (kind === 'col_rep') {
      if (global.AlmunirOwnerReports?.openForCollector && global.isOwnerOrAdminMode?.()) {
        global.AlmunirOwnerReports.openForCollector(id);
      } else {
        global.show?.('cash');
        global.setPaymentCollectorFilter?.(id);
      }
    } else if (kind === 'acc_view') global.viewAccountStatement?.(id);
    else if (kind === 'solar_open') global.show?.('solar');
  }

  // Global keyboard shortcuts: Ctrl/Cmd+K or "/" outside text fields
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
      e.preventDefault();
      if (_searchState.open) closeSearch();
      else openSearch();
      return;
    }
    if (e.key === '/' && !_searchState.open) {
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
    render: (resetLimit = false) => renderCardSearchPage(resetLimit),
    clear: () => {
      const inp = document.getElementById('cardSearchInput');
      if (inp) {
        inp.value = '';
        inp.focus();
      }
      renderCardSearchPage(true);
    },
    showMore: () => {
      _cardPageLimit += 40;
      renderCardSearchPage(false);
    },
  };

  global.AlmunirSearch = {
    open: openSearch,
    close: closeSearch,
    openInCards,
    setQuery: (q) => {
      _searchState.query = String(q || '');
      _searchState.activeIdx = -1;
      const inp = document.getElementById('gsInput');
      if (inp) {
        inp.value = _searchState.query;
        inp.focus();
      }
      renderSearchResults();
    },
    setCat: (cat) => {
      _searchState.cat = cat || 'all';
      _searchState.activeIdx = -1;
      renderSearchResults();
    },
    setCustView: (mode) => {
      _searchState.custView = mode === 'cards' ? 'cards' : 'list';
      _searchState.activeIdx = -1;
      renderSearchResults();
    },
    triggerPrimary,
    runAction,
  };
})(window);

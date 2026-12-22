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
    if (!s) return '';
    const str = String(s);
    if (!str.trim()) return '';
    return str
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

  function normalizeSmartDigitsAndUnits(str) {
    if (!str) return '';
    return String(str)
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
      .replace(/(\d)[,٬]+(?=\d)/g, '$1')
      .replace(/(\d+(?:\.\d+)?)\s*(?:k|الف|الاف|ألف|آلاف)(?=\s|$|[+\-.:]|ريال)/gi, (_, n) => String(Number(n) * 1000));
  }

  const _smartQueryCache = new Map();
  function clearSmartQueryCache() {
    _smartQueryCache.clear();
  }

  function parseSmartMeterQuery(rawQuery) {
    if (rawQuery && typeof rawQuery === 'object' && Array.isArray(rawQuery.amountFilters)) {
      return rawQuery;
    }
    const rawKey = String(rawQuery ?? '').trim();
    if (!rawKey) {
      return { qNorm: '', amountFilters: [], statusFilters: [], textTokens: [], highlightQuery: '' };
    }
    const cached = _smartQueryCache.get(rawKey);
    if (cached) return cached;

    const pre = normalizeSmartDigitsAndUnits(rawKey);
    let q = normSearch(pre);
    const amountFilters = [];
    if (!q) {
      const emptyRes = { qNorm: '', amountFilters, statusFilters: [], textTokens: [], highlightQuery: '' };
      if (_smartQueryCache.size > 48) {
        const firstKey = _smartQueryCache.keys().next().value;
        _smartQueryCache.delete(firstKey);
      }
      _smartQueryCache.set(rawKey, emptyRes);
      return emptyRes;
    }

    const consume = (re, fn) => {
      q = q.replace(re, (...args) => {
        const res = fn(...args);
        return res === false ? args[0] : ' ';
      }).replace(/\s+/g, ' ').trim();
    };

    // 1. Explicit ranges: "من 1000 الى 5000", "1000..5000", "بين 1000 و 5000", "1000-5000"
    consume(/(?:^|\s)(?:من\s+)?(\d+(?:\.\d+)?)\s*(?:الي|إلي|الى|حتي|حتى|\.\.|:|-)\s*(\d+(?:\.\d+)?)(?:\s*(?:ريال|ر\.ي|ر))?(?=\s|$)/g, (full, aRaw, bRaw) => {
      const a = Number(aRaw);
      const b = Number(bRaw);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
      const isDash = full.includes('-') && !full.includes('..') && !/(?:من|الي|إلي|الى|حتي|حتى)/.test(full);
      if (isDash) {
        // Avoid misclassifying codes like "05-123" or billing cycles like "2026-12"
        if ((aRaw.length > 1 && aRaw.startsWith('0')) || a > b || (a >= 1900 && a <= 2100 && b >= 1 && b <= 12)) {
          return false;
        }
      }
      amountFilters.push({ op: 'range', min: Math.min(a, b), max: Math.max(a, b) });
      return true;
    });

    consume(/(?:^|\s)بين\s+(\d+(?:\.\d+)?)\s+و\s*(\d+(?:\.\d+)?)(?:\s*(?:ريال|ر\.ي|ر))?(?=\s|$)/g, (_, aRaw, bRaw) => {
      const a = Number(aRaw);
      const b = Number(bRaw);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
      amountFilters.push({ op: 'range', min: Math.min(a, b), max: Math.max(a, b) });
      return true;
    });

    // 2. Comparisons & tiers: ">=5000", ">5000", "5000+", "فوق 5000", "اكثر من 5000", "5000 فاكثر"
    consume(/(?:^|\s)(?:>=|=>)\s*(\d+(?:\.\d+)?)(?:\s*(?:ريال|ر\.ي|ر))?(?=\s|$)/g, (_, v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return false;
      amountFilters.push({ op: 'gte', val: n });
      return true;
    });
    consume(/(?:^|\s)(?:<=|=<)\s*(\d+(?:\.\d+)?)(?:\s*(?:ريال|ر\.ي|ر))?(?=\s|$)/g, (_, v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return false;
      amountFilters.push({ op: 'lte', val: n });
      return true;
    });
    consume(/(?:^|\s)>\s*(\d+(?:\.\d+)?)(?:\s*(?:ريال|ر\.ي|ر))?(?=\s|$)/g, (_, v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return false;
      amountFilters.push({ op: 'gt', val: n });
      return true;
    });
    consume(/(?:^|\s)<\s*(\d+(?:\.\d+)?)(?:\s*(?:ريال|ر\.ي|ر))?(?=\s|$)/g, (_, v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return false;
      amountFilters.push({ op: 'lt', val: n });
      return true;
    });
    consume(/(?:^|\s)(?:(\d+(?:\.\d+)?)\s*(?:\+|فاكثر|فما فوق)|(?:\+)\s*(\d+(?:\.\d+)?))(?:\s*(?:ريال|ر\.ي|ر))?(?=\s|$)/g, (_, v1, v2) => {
      const n = Number(v1 || v2);
      if (!Number.isFinite(n)) return false;
      amountFilters.push({ op: 'gte', val: n });
      return true;
    });
    consume(/(?:^|\s)(\d+(?:\.\d+)?)\s*(?:فاقل|فما دون)(?:\s*(?:ريال|ر\.ي|ر))?(?=\s|$)/g, (_, v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return false;
      amountFilters.push({ op: 'lte', val: n });
      return true;
    });
    consume(/(?:^|\s)(?:فوق|اكثر من|اكبر من|تجاوز|زياده عن)\s+(\d+(?:\.\d+)?)(?:\s*(?:ريال|ر\.ي|ر))?(?=\s|$)/g, (_, v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return false;
      amountFilters.push({ op: 'gt', val: n });
      return true;
    });
    consume(/(?:^|\s)(?:تحت|اقل من|اصغر من|دون)\s+(\d+(?:\.\d+)?)(?:\s*(?:ريال|ر\.ي|ر))?(?=\s|$)/g, (_, v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return false;
      amountFilters.push({ op: 'lt', val: n });
      return true;
    });
    consume(/(?:^|\s)حتي\s+(\d+(?:\.\d+)?)(?:\s*(?:ريال|ر\.ي|ر))?(?=\s|$)/g, (_, v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return false;
      amountFilters.push({ op: 'lte', val: n });
      return true;
    });
    consume(/(?:^|\s)(?:=\s*(\d+(?:\.\d+)?)|(?:مبلغ|رصيد|مديونيه|فئه)\s*:?\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:ريال|ر\.ي))(?=\s|$)/g, (_, v1, v2, v3) => {
      const n = Number(v1 || v2 || v3);
      if (!Number.isFinite(n)) return false;
      amountFilters.push({ op: 'eq', val: n });
      return true;
    });

    // 3. Smart status phrases for both Reading (#meter) and Collection (#cash) windows
    const statusFilters = [];
    const statusRules = [
      { re: /(?:^|\s)(?:لم تقرا|غير مقروء|غير مقروءه|بدون قراءه|بانتظار القراءه|مش مقروء)(?=\s|$)/g, f: 'unread' },
      { re: /(?:^|\s)(?:تمت القراءه|مقروء|مقروءه|تمت قراءته)(?=\s|$)/g, f: 'read' },
      { re: /(?:^|\s)(?:دفع اليوم|تحصيل اليوم|مسدد اليوم|سندات اليوم)(?=\s|$)/g, f: 'paid_today' },
      { re: /(?:^|\s)(?:مديونين|مديونون|مديون|متاخرين|متاخرون|متاخر|عليه رصيد|عليهم رصيد|مستحق)(?=\s|$)/g, f: 'debt' },
      { re: /(?:^|\s)(?:مسددين|مسددون|مسدد|خالص|دائن|دائنون|بلا رصيد|صفر)(?=\s|$)/g, f: 'clear' },
      { re: /(?:^|\s)(?:موقوفين|موقوفون|موقوف|متوقف|متوقفين)(?=\s|$)/g, f: 'suspended' },
      { re: /(?:^|\s)(?:مفعلين|مفعلون|مفعل|نشط|نشطين)(?=\s|$)/g, f: 'active' },
    ];
    for (const rule of statusRules) {
      const replaced = q.replace(rule.re, ' ');
      if (replaced !== q) {
        if (!statusFilters.includes(rule.f)) statusFilters.push(rule.f);
        q = replaced.replace(/\s+/g, ' ').trim();
      }
    }

    const textTokens = q ? q.split(' ').filter(Boolean) : [];
    const result = {
      qNorm: normSearch(rawKey),
      amountFilters,
      statusFilters,
      textTokens,
      highlightQuery: textTokens.join(' '),
    };
    if (_smartQueryCache.size > 48) {
      const firstKey = _smartQueryCache.keys().next().value;
      _smartQueryCache.delete(firstKey);
    }
    _smartQueryCache.set(rawKey, result);
    return result;
  }

  function evalAmountFilter(f, bal, billAmt, payAmts, sFilters) {
    const check = (val) => {
      if (f.op === 'range') return val >= f.min && val <= f.max;
      if (f.op === 'gt') return val > f.val;
      if (f.op === 'gte') return val >= f.val;
      if (f.op === 'lt') return val < f.val;
      if (f.op === 'lte') return val <= f.val;
      if (f.op === 'eq') return Math.abs(val - f.val) < 0.01;
      return false;
    };
    const hasDebt = Array.isArray(sFilters) && sFilters.includes('debt');
    const hasPaidToday = Array.isArray(sFilters) && sFilters.includes('paid_today');
    if (hasDebt) {
      if (check(bal)) return true;
      return f.op === 'eq' && billAmt !== null && check(billAmt);
    }
    if (hasPaidToday) {
      return Array.isArray(payAmts) && payAmts.some((v) => v > 0 && check(v));
    }
    if (check(bal)) return true;
    if (f.op === 'eq' && billAmt !== null && check(billAmt)) return true;
    if (Array.isArray(payAmts) && payAmts.some((v) => (f.op === 'eq' ? check(v) : v > 0 && check(v)))) return true;
    return false;
  }

  function evalStatusFilters(statusFilters, s, ctx) {
    if (!statusFilters || !statusFilters.length) return true;
    const bal = Math.round((Number(s.balance) || 0) * 100) / 100;
    const suspended = String(s.status || '').trim() === 'suspended';
    let hasBill = ctx?.hasBill;
    if (hasBill === undefined) {
      if (ctx?.bill !== undefined) {
        hasBill = Boolean(ctx.bill);
      } else {
        const cy = ctx?.cycle || document.getElementById?.('meterCycle')?.value || localDayStr().slice(0, 7);
        hasBill = Boolean((global.D?.bills || []).some((b) => String(b.customerId) === String(s.id) && b.cycle === cy));
      }
    }
    let paidToday = ctx?.paidToday;
    if (paidToday === undefined) {
      const today = localDayStr();
      const col = Boolean(ctx?.collector);
      const myUid = col ? String(global.AlmunirCloudSync?.getUserUid?.() || '') : '';
      paidToday = Boolean((global.D?.payments || []).some((p) => {
        if (String(p.customerId) !== String(s.id)) return false;
        if (col) return isCollectorOwnTodayPayment(p, today, myUid);
        return String(p.date || '') === today && String(p.method || '').trim() !== 'خصم';
      }));
    }
    for (const f of statusFilters) {
      if (f === 'unread' && (hasBill || suspended)) return false;
      if (f === 'read' && !hasBill) return false;
      if (f === 'debt' && !(bal > 0)) return false;
      if (f === 'clear' && bal > 0) return false;
      if (f === 'paid_today' && !paidToday) return false;
      if (f === 'suspended' && !suspended) return false;
      if (f === 'active' && suspended) return false;
    }
    return true;
  }

  function scoreCustomerSmartMatch(s, rawQuery, ctx) {
    const parsed = (rawQuery && typeof rawQuery === 'object' && Array.isArray(rawQuery.amountFilters))
      ? rawQuery
      : parseSmartMeterQuery(rawQuery);
    const sFilters = parsed.statusFilters || [];
    if (!parsed.amountFilters.length && !sFilters.length && !parsed.textTokens.length) return 1;

    const bal = Math.round((Number(s.balance) || 0) * 100) / 100;
    const billAmt = ctx?.bill ? Math.round((Number(ctx.bill.amount) || 0) * 100) / 100 : null;
    const rawPayAmts = Array.isArray(ctx?.payAmts) ? ctx.payAmts : [];
    const payAmts = [];
    const addPayAmt = (v) => {
      const n = Math.round((Number(v) || 0) * 100) / 100;
      if (Number.isFinite(n) && n >= 0 && !payAmts.includes(n)) payAmts.push(n);
    };
    for (const v of rawPayAmts) addPayAmt(v);
    if (Number(ctx?.paidToday) > 0) addPayAmt(ctx.paidToday);
    if (Number(ctx?.collected) > 0) addPayAmt(ctx.collected);

    for (const f of parsed.amountFilters) {
      if (!evalAmountFilter(f, bal, billAmt, payAmts, sFilters)) return 0;
    }

    if (!evalStatusFilters(sFilters, s, ctx)) return 0;

    if (!parsed.textTokens.length) return sFilters.length ? 3 : 2;

    const col = Boolean(ctx?.collector);
    const nameN = normSearch(s.name || '');
    const meterN = normSearch(s.meterNo || '');
    const accN = normSearch(s.accountNo || s.legacyCode || '');
    const phoneN = normSearch(s.phone || '');
    const addrN = normSearch(s.address || '');
    const notesN = normSearch(s.notes || '');
    const invN = normSearch(ctx?.invStr || '');
    const recN = normSearch(ctx?.recStr || '');
    const g = normGroup(s.group);
    const gTxt = (!col && g) ? `مجموعه ${g} م${g}` : '';
    const balTxt = normSearch(String(s.balance ?? ''));
    const billTxt = billAmt !== null ? normSearch(String(billAmt)) : '';
    const idHay = `${meterN} ${accN} ${phoneN} ${invN} ${recN}`;
    const textHay = `${nameN} ${meterN} ${accN} ${addrN} ${notesN} ${phoneN} ${invN} ${recN} ${gTxt}`;

    let score = 1;
    for (const tok of parsed.textTokens) {
      const isPureNum = /^\d+(?:\.\d+)?$/.test(tok);
      if (isPureNum) {
        const tokNum = Number(tok);
        const leadZero = tok.length > 1 && tok.startsWith('0');
        const idHit = idHay.includes(tok);
        const payAmtHit = !leadZero && payAmts.some((v) => Math.abs(v - tokNum) < 0.01 || Math.trunc(v) === tokNum);
        const amtHit = !leadZero && (
          Math.abs(bal - tokNum) < 0.01 ||
          Math.trunc(bal) === tokNum ||
          (billAmt !== null && (Math.abs(billAmt - tokNum) < 0.01 || Math.trunc(billAmt) === tokNum)) ||
          payAmtHit ||
          balTxt === tok ||
          billTxt === tok
        );
        if (!idHit && !amtHit) return 0;
        if (meterN === tok || accN === tok) score += 6;
        else if (meterN.startsWith(tok) || accN.startsWith(tok)) score += 4;
        else if (idHit) score += 3;
        else score += 2;
      } else {
        if (!textHay.includes(tok)) return 0;
        if (meterN === tok || accN === tok) score += 6;
        else if (nameN.startsWith(tok)) score += 4;
        else if (nameN.includes(tok)) score += 3;
        else score += 1;
      }
    }
    return score;
  }

  function matchesCustomerSmart(s, rawQuery, ctx) {
    return scoreCustomerSmartMatch(s, rawQuery, ctx) > 0;
  }

  function scorePaymentSmartMatch(p, rawQuery, ctx) {
    const parsed = (rawQuery && typeof rawQuery === 'object' && Array.isArray(rawQuery.amountFilters))
      ? rawQuery
      : parseSmartMeterQuery(rawQuery);
    const sFilters = parsed.statusFilters || [];
    if (!parsed.amountFilters.length && !sFilters.length && !parsed.textTokens.length) return 1;

    const payAmt = Math.round((Number(p.amount) || 0) * 100) / 100;
    for (const f of parsed.amountFilters) {
      if (!evalAmountFilter(f, payAmt, null)) return 0;
    }
    const cust = ctx?.cust || null;
    if (sFilters.length) {
      const today = localDayStr();
      const bal = Math.round((Number(cust?.balance) || 0) * 100) / 100;
      const isTodayCash = String(p.date || '') === today && String(p.method || '').trim() !== 'خصم';
      for (const f of sFilters) {
        if (f === 'paid_today' && !isTodayCash) return 0;
        if (f === 'debt' && !(bal > 0)) return 0;
        if (f === 'clear' && bal > 0) return 0;
      }
    }
    if (!parsed.textTokens.length) return 2;

    const col = Boolean(ctx?.collector);
    const info = ctx?.info || {};
    const custNameN = normSearch(p.customerName || cust?.name || '');
    const meterN = normSearch(cust?.meterNo || p.meterNo || '');
    const accN = normSearch(cust?.accountNo || cust?.legacyCode || '');
    const recN = normSearch(p.receipt || '');
    const phoneN = normSearch(cust?.phone || '');
    const addrN = normSearch(cust?.address || '');
    const colNameN = normSearch(info.name || p.collectorName || '');
    const colCodeN = normSearch(info.code || p.collectorCode || '');
    const noteN = normSearch(p.note || '');
    const methodN = normSearch(String(p.method || '').trim() === 'خصم' ? 'خصم' : 'نقدا');
    const g = normGroup(info.group || cust?.group || '');
    const gTxt = (!col && g) ? `مجموعه ${g} م${g}` : '';
    const amtTxt = normSearch(String(p.amount ?? ''));

    const idHay = `${meterN} ${accN} ${recN} ${phoneN}`;
    const textHay = `${custNameN} ${meterN} ${accN} ${recN} ${phoneN} ${addrN} ${colNameN} ${colCodeN} ${noteN} ${methodN} ${gTxt}`;

    let score = 1;
    for (const tok of parsed.textTokens) {
      const isPureNum = /^\d+(?:\.\d+)?$/.test(tok);
      if (isPureNum) {
        const tokNum = Number(tok);
        const leadZero = tok.length > 1 && tok.startsWith('0');
        const idHit = idHay.includes(tok);
        const amtHit = !leadZero && (
          Math.abs(payAmt - tokNum) < 0.01 ||
          Math.trunc(payAmt) === tokNum ||
          amtTxt === tok
        );
        if (!idHit && !amtHit) return 0;
        if (meterN === tok || accN === tok || recN === tok) score += 6;
        else if (meterN.startsWith(tok) || accN.startsWith(tok) || recN.startsWith(tok)) score += 4;
        else if (idHit) score += 3;
        else score += 2;
      } else {
        if (!textHay.includes(tok)) return 0;
        if (meterN === tok || accN === tok || recN === tok || colCodeN === tok) score += 6;
        else if (custNameN.startsWith(tok)) score += 4;
        else if (custNameN.includes(tok)) score += 3;
        else score += 1;
      }
    }
    return score;
  }

  function matchesPaymentSmart(p, rawQuery, ctx) {
    return scorePaymentSmartMatch(p, rawQuery, ctx) > 0;
  }

  /**
   * Highlights matching query tokens inside escaped text (Arabic-normalization aware).
   */
  function highlightMatch(rawText, query) {
    const str = String(rawText ?? '');
    const parsed = parseSmartMeterQuery(query);
    const qNorm = parsed.highlightQuery || '';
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

  function normalizeLatinDigits(str) {
    return String(str || '').replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (ch) => {
      const code = ch.charCodeAt(0);
      return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
    });
  }

  function formatWaDigits(phone) {
    let p = normalizeLatinDigits(phone).replace(/[^0-9+]/g, '').replace(/^\+/, '');
    if (p.startsWith('00')) p = p.slice(2);
    else if (p.startsWith('0')) p = '967' + p.slice(1);
    else if (p.startsWith('7') && p.length === 9) p = '967' + p;
    return p;
  }

  function cleanSmsPhone(phone) {
    return normalizeLatinDigits(phone).replace(/[^0-9+]/g, '');
  }

  function openExternalLinkSafe(url) {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    if (a.style) a.style.display = 'none';
    const host = document.body || document.documentElement;
    if (host && typeof host.appendChild === 'function') host.appendChild(a);
    if (typeof a.click === 'function') a.click();
    if (typeof setTimeout === 'function') {
      setTimeout(() => { if (typeof a.remove === 'function') a.remove(); }, 250);
    } else if (typeof a.remove === 'function') {
      a.remove();
    }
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

  function shortStationLabel() {
    const raw = String(global.D?.settings?.name || 'المنير').trim() || 'المنير';
    return raw.startsWith('محطة') ? raw : `محطة ${raw}`;
  }

  function compactNum(n) {
    const v = Math.round((Number(n) || 0) * 100) / 100;
    return v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 2 });
  }

  function buildCompactReceiptSmsText(p, customer) {
    if (!p) return '';
    const st = shortStationLabel();
    const cName = String(customer?.name || p.customerName || 'المشترك').trim();
    const isDisc = String(p.method || '').trim() === 'خصم';
    const after = Number(p.balanceAfter);
    const hasAfter = Number.isFinite(after);
    const ref = String(p.receipt || p.id || '').trim();
    return [
      `${st} | ${isDisc ? 'خصم' : 'سند'} ${ref}`,
      cName,
      `المسدد: ${compactNum(p.amount)} ر${hasAfter ? ` | المتبقي: ${compactNum(after)} ر` : ''}`,
      p.date || localDayStr(),
    ].filter(Boolean).join('\n');
  }

  function buildCompactReceiptWaCaption(p, customer) {
    if (!p) return '';
    const st = shortStationLabel();
    const cName = String(customer?.name || p.customerName || 'المشترك').trim();
    const isDisc = String(p.method || '').trim() === 'خصم';
    const after = Number(p.balanceAfter);
    const hasAfter = Number.isFinite(after);
    const ref = String(p.receipt || p.id || '').trim();
    return `${st} | ${isDisc ? 'إشعار خصم' : 'سند قبض'} ${ref}\n${cName} — المسدد: ${moneyFmt(p.amount)}${hasAfter ? ` | المتبقي: ${moneyFmt(after)}` : ''}`;
  }

  function buildCompactReadingSmsText(b, customer) {
    if (!b) return '';
    const st = shortStationLabel();
    const cName = String(customer?.name || b.customerName || 'المشترك').trim();
    const invNo = b.invoiceNumber || String(b.id || '').slice(-5) || '—';
    const meterNo = String(b.meterNo || customer?.meterNo || '').trim();
    const prev = Number(b.previous) || 0;
    const curr = Number(b.current) || 0;
    const units = Number(b.units) || Math.max(0, curr - prev);
    const amt = Number(b.amount) || 0;
    const arrears = b.arrears !== undefined
      ? Math.max(0, Number(b.arrears) || 0)
      : Math.max(0, (Number(customer?.balance) || 0) - amt);
    const totalDue = Math.round((arrears + amt) * 100) / 100;
    return [
      `${st} | فاتورة #${invNo}`,
      `${cName}${meterNo ? ` (${meterNo})` : ''}`,
      `القراءة: ${prev}←${curr} (${compactNum(units)} K)`,
      `الفاتورة: ${compactNum(amt)} ر${arrears > 0 ? ` | سابق: ${compactNum(arrears)} ر` : ''} | المستحق: ${compactNum(totalDue)} ر`,
    ].join('\n');
  }

  function buildCompactReadingWaCaption(b, customer) {
    if (!b) return '';
    const st = shortStationLabel();
    const cName = String(customer?.name || b.customerName || 'المشترك').trim();
    const invNo = b.invoiceNumber || String(b.id || '').slice(-5) || '—';
    const prev = Number(b.previous) || 0;
    const curr = Number(b.current) || 0;
    const units = Number(b.units) || Math.max(0, curr - prev);
    const amt = Number(b.amount) || 0;
    const arrears = b.arrears !== undefined
      ? Math.max(0, Number(b.arrears) || 0)
      : Math.max(0, (Number(customer?.balance) || 0) - amt);
    const totalDue = Math.round((arrears + amt) * 100) / 100;
    return `${st} | فاتورة #${invNo}\n${cName} — المستحق: ${moneyFmt(totalDue)} (${compactNum(units)} K)`;
  }

  // ── 1. Receipt & Reading Share Builders (Concise SMS + Formal PDF WhatsApp) ──
  function buildReceiptMessageText(p, customer) {
    return buildCompactReceiptSmsText(p, customer);
  }

  function buildReadingShareText(b, customer) {
    return buildCompactReadingSmsText(b, customer);
  }

  function resolveReceiptByIdOrObj(paymentOrId) {
    if (typeof paymentOrId === 'object' && paymentOrId) return paymentOrId;
    const D = global.D || global.almunirBackup?.getRawData?.() || { payments: [] };
    const key = String(paymentOrId ?? '').trim();
    if (!key) return null;
    const list = D.payments || [];
    return (
      list.find((x) => String(x.id) === key) ||
      list.find((x) => String(x.receipt || '').trim() === key) ||
      null
    );
  }

  function resolveBillByIdOrObj(billOrCustId) {
    if (typeof billOrCustId === 'object' && billOrCustId) return billOrCustId;
    const D = global.D || global.almunirBackup?.getRawData?.() || { bills: [] };
    const key = String(billOrCustId ?? '').trim();
    if (!key) return null;
    const list = D.bills || [];
    let b = list.find((x) => String(x.id) === key) || list.find((x) => String(x.invoiceNumber || '').trim() === key);
    if (!b) {
      const cy = document.getElementById('meterCycle')?.value || '';
      const custBills = list
        .filter((x) => String(x.customerId) === key)
        .sort((x, y) => `${y.cycle || ''}|${y.date || ''}`.localeCompare(`${x.cycle || ''}|${x.date || ''}`));
      b = (cy && custBills.find((x) => x.cycle === cy)) || custBills[0] || null;
    }
    return b;
  }

  function safeSubscriberPdfName(name) {
    const base = String(name || 'المشترك').replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || 'المشترك';
    return `${base}.pdf`;
  }

  function downloadPdfPkgLocally(pdfPkg, fileName) {
    if (!pdfPkg) return false;
    const safeName = pdfPkg.safeName || safeSubscriberPdfName(String(fileName || '').replace(/\.pdf$/i, ''));
    if (global.AndroidApp && typeof global.AndroidApp.saveFile === 'function' && pdfPkg.base64) {
      try {
        global.AndroidApp.saveFile(safeName, 'application/pdf', pdfPkg.base64);
        return true;
      } catch {}
    }
    if (pdfPkg.blob && global.AlmunirPDF?.triggerBlobDownload) {
      global.AlmunirPDF.triggerBlobDownload(pdfPkg.blob, safeName);
      return true;
    }
    if (pdfPkg.blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const a = document.createElement('a');
      const u = URL.createObjectURL(pdfPkg.blob);
      a.href = u;
      a.download = safeName;
      (document.body || document.documentElement)?.appendChild?.(a);
      a.click?.();
      a.remove?.();
      setTimeout(() => URL.revokeObjectURL(u), 2500);
      return true;
    }
    return false;
  }

  function resolveCustomerForRecord(custId, fallbackName) {
    const list = global.D?.customers || [];
    const byId = custId !== undefined && custId !== null && String(custId) !== ''
      ? list.find((x) => String(x.id) === String(custId))
      : null;
    if (byId) return byId;
    const nName = normSearch(fallbackName);
    if (!nName) return null;
    return list.find((x) => normSearch(x.name) === nName) || null;
  }

  async function shareWhatsAppPdfDocument({ canvas, fileName, custName, caption, rawPhone, customer, historyMethod, balanceAfter }) {
    const safeName = fileName && String(fileName).toLowerCase().endsWith('.pdf')
      ? String(fileName)
      : safeSubscriberPdfName(custName);
    const phoneStr = String(rawPhone || '').trim();
    const digits = formatWaDigits(phoneStr);
    const hasPhone = digits.length >= 7;
    const waUrl = hasPhone
      ? `https://wa.me/${digits}?text=${encodeURIComponent(caption)}`
      : `https://wa.me/?text=${encodeURIComponent(caption)}`;

    let pdfPkg = null;
    if (canvas && global.AlmunirPDF?.canvasToPdfPackage) {
      pdfPkg = global.AlmunirPDF.canvasToPdfPackage(canvas, safeName);
    } else if (canvas && global.AlmunirPDF?.canvasToPdfBlob) {
      const blob = await global.AlmunirPDF.canvasToPdfBlob(canvas);
      if (blob) pdfPkg = { safeName, blob, base64: '' };
    }

    if (historyMethod && typeof global.recordWaHistory === 'function' && customer) {
      try {
        global.recordWaHistory([{
          at: new Date().toISOString(),
          customerId: customer.id,
          name: customer.name || custName,
          phone: phoneStr,
          debt: Number(balanceAfter) || 0,
          method: historyMethod,
          ok: true,
        }]);
      } catch {}
    }

    if (global.AndroidApp && typeof global.AndroidApp.sharePdfToWhatsApp === 'function' && pdfPkg?.base64) {
      try {
        global.AndroidApp.sharePdfToWhatsApp(pdfPkg.base64, safeName, digits, caption);
        return true;
      } catch {}
    }

    downloadPdfPkgLocally(pdfPkg, safeName);
    openExternalLinkSafe(waUrl);

    if (hasPhone) {
      global.showToast?.(`تم تجهيز PDF (${safeName}) وفتح واتساب لرقم المشترك (${phoneStr})`);
    } else {
      global.showToast?.(`لا يوجد رقم مسجل للمشترك — تم تجهيز PDF (${safeName}) وفتح واتساب لاختيار المحادثة`);
    }
    return true;
  }

  async function shareReadingWhatsAppPdf(billOrId, customPhone, customCaption) {
    return shareReadingWhatsAppImage(billOrId, customPhone, customCaption);
  }

  async function sharePaymentWhatsAppPdf(paymentOrId, customPhone, customCaption) {
    return sharePaymentWhatsAppImage(paymentOrId, customPhone, customCaption);
  }

  async function shareReadingOperation(billIdOrCustId) {
    return shareReadingWhatsAppPdf(billIdOrCustId);
  }

  async function sharePaymentOperation(paymentId) {
    return sharePaymentWhatsAppPdf(paymentId);
  }

  async function canvasToPngPackage(canvas, fileName) {
    if (!canvas || typeof canvas.toDataURL !== 'function') return null;
    const safeName = String(fileName || 'receipt.png').replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || 'receipt.png';
    const pngName = safeName.toLowerCase().endsWith('.png') ? safeName : `${safeName}.png`;
    let dataUrl = '';
    try {
      dataUrl = canvas.toDataURL('image/png');
    } catch {
      return null;
    }
    const base64 = String(dataUrl.split(',')[1] || '');
    let blob = null;
    if (typeof canvas.toBlob === 'function') {
      blob = await new Promise((resolve) => {
        try {
          canvas.toBlob((b) => resolve(b || null), 'image/png');
        } catch {
          resolve(null);
        }
      });
    }
    if (!blob && base64 && typeof atob === 'function') {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      blob = new Blob([bytes], { type: 'image/png' });
    }
    return { safeName: pngName, dataUrl, base64, blob };
  }

  function downloadPngLocally(pngPkg, safeName) {
    if (!pngPkg) return false;
    if (global.AndroidApp && typeof global.AndroidApp.saveFile === 'function' && pngPkg.base64) {
      try {
        global.AndroidApp.saveFile(safeName, 'image/png', pngPkg.base64);
        return true;
      } catch {}
    }
    try {
      const href = pngPkg.blob ? URL.createObjectURL(pngPkg.blob) : pngPkg.dataUrl;
      if (!href) return false;
      const a = document.createElement('a');
      a.href = href;
      a.download = safeName;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (pngPkg.blob) setTimeout(() => URL.revokeObjectURL(href), 2500);
      return true;
    } catch {
      return false;
    }
  }

  let _pendingWaShare = null;

  function hasPendingWaShare() {
    return Boolean(_pendingWaShare && _pendingWaShare.digits && _pendingWaShare.pngPkg?.base64);
  }

  function recordWaResult({ customer, custName, phoneStr, balanceAfter, historyMethod, ok, error }) {
    if (!historyMethod || typeof global.recordWaHistory !== 'function' || !customer) return;
    try {
      global.recordWaHistory([{
        at: new Date().toISOString(),
        customerId: customer.id,
        name: customer.name || custName,
        phone: phoneStr,
        debt: Number(balanceAfter) || 0,
        method: historyMethod,
        ok: Boolean(ok),
        error: error || undefined,
      }]);
    } catch {}
  }

  function openPendingWaChatWithDownload() {
    const item = _pendingWaShare;
    if (!item) return false;
    if (!item.dispatched) {
      item.dispatched = true;
      downloadPngLocally(item.pngPkg, item.pngName);
      openExternalLinkSafe(item.waUrl);
      recordWaResult({ ...item, ok: true });
      global.showToast?.(`تم حفظ الصورة (${item.pngName}) وفتح واتساب لرقم المشترك (${item.phoneStr})`);
    }
    if (typeof global.closeModal === 'function') global.closeModal();
    return true;
  }

  async function sharePendingWaNative() {
    const item = _pendingWaShare;
    if (!item?.pngPkg?.blob || typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof File !== 'function') {
      return false;
    }
    try {
      const imgFile = new File([item.pngPkg.blob], item.pngName, { type: 'image/png' });
      const canShareImg = typeof navigator.canShare === 'function' ? navigator.canShare({ files: [imgFile] }) : true;
      if (!canShareImg) return false;
      await navigator.share({
        files: [imgFile],
        title: item.custName || item.pngName,
        text: item.caption || '',
      });
      recordWaResult({ ...item, ok: true });
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') return false;
      return false;
    }
  }

  function canShareNativeImageFile(pngPkg, pngName) {
    if (!pngPkg?.blob || typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof File !== 'function') {
      return false;
    }
    try {
      const f = new File([pngPkg.blob], pngName, { type: 'image/png' });
      return typeof navigator.canShare === 'function' ? navigator.canShare({ files: [f] }) : true;
    } catch {
      return false;
    }
  }

  async function shareWhatsAppImageSlip({
    canvas,
    fileName,
    custName,
    caption,
    rawPhone,
    customer,
    historyMethod,
    balanceAfter,
  }) {
    const safeName = String(fileName || `${custName || 'المشترك'}.png`).replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
    const pngName = safeName.toLowerCase().endsWith('.png') ? safeName : `${safeName}.png`;
    const pngPkg = await canvasToPngPackage(canvas, pngName);
    if (!pngPkg) {
      global.showToast?.('تعذر تجهيز صورة السند أو الفاتورة');
      return false;
    }

    const phoneStr = String(rawPhone ?? customer?.phone ?? '').trim();
    const digits = formatWaDigits(phoneStr);
    const hasPhone = digits.length >= 7;
    const waUrl = hasPhone
      ? `https://wa.me/${digits}?text=${encodeURIComponent(caption)}`
      : `https://wa.me/?text=${encodeURIComponent(caption)}`;

    const shareItem = {
      digits,
      phoneStr,
      custName,
      pngName,
      pngPkg,
      caption,
      waUrl,
      customer,
      historyMethod,
      balanceAfter,
    };

    if (global.AndroidApp && typeof global.AndroidApp.shareImageToWhatsApp === 'function' && pngPkg.base64) {
      try {
        global.AndroidApp.shareImageToWhatsApp(pngPkg.base64, pngName, digits, caption);
        recordWaResult({ ...shareItem, ok: true });
        return true;
      } catch {}
    }

    if (hasPhone) {
      shareItem.dispatched = true;
      _pendingWaShare = shareItem;
      downloadPngLocally(pngPkg, pngName);
      openExternalLinkSafe(waUrl);
      recordWaResult({ ...shareItem, ok: true });
      global.showToast?.(`تم حفظ الصورة (${pngName}) وفتح واتساب لرقم المشترك (${phoneStr})`);
      return true;
    }

    if (canShareNativeImageFile(pngPkg, pngName)) {
      try {
        const imgFile = new File([pngPkg.blob], pngName, { type: 'image/png' });
        await navigator.share({
          files: [imgFile],
          title: custName || pngName,
          text: caption || '',
        });
        recordWaResult({ ...shareItem, ok: true });
        return true;
      } catch (err) {
        if (err && err.name === 'AbortError') return false;
      }
    }

    downloadPngLocally(pngPkg, pngName);
    openExternalLinkSafe(waUrl);
    global.showToast?.(`لا يوجد رقم هاتف مسجل للمشترك — تم حفظ الصورة (${pngName}) وفتح واتساب`);
    return true;
  }

  async function shareReadingWhatsAppImage(billOrId, customPhone, customCaption) {
    const D = global.D || {};
    const b = resolveBillByIdOrObj(billOrId);
    if (!b) {
      global.showToast?.('لا توجد قراءة أو فاتورة لمشاركتها');
      return false;
    }
    const matchedCust = resolveCustomerForRecord(b.customerId, b.customerName);
    const cust = matchedCust || {
      id: b.customerId,
      name: b.customerName,
      balance: 0,
      phone: b.phone || '',
      meterNo: b.meterNo || '',
      address: b.address || '',
    };
    const caption = String(customCaption || '').trim() || buildCompactReadingWaCaption(b, cust);
    const custName = String(cust.name || b.customerName || 'المشترك').trim() || 'المشترك';
    const safeCust = custName.replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || 'المشترك';
    const canvas = global.AlmunirPDF?.renderInvoiceCardCanvas?.(b, cust, D.settings || {}) || null;
    const rawPhone = customPhone !== undefined ? customPhone : (cust.phone || b.phone || '');

    return shareWhatsAppImageSlip({
      canvas,
      fileName: `${safeCust}.png`,
      custName,
      caption,
      rawPhone,
      customer: cust,
      historyMethod: 'invoice',
      balanceAfter: Number(cust.balance) || 0,
    });
  }

  async function sharePaymentWhatsAppImage(paymentOrId, customPhone, customCaption) {
    const D = global.D || {};
    const p = resolveReceiptByIdOrObj(paymentOrId);
    if (!p) {
      global.showToast?.('تعذر العثور على سند التحصيل');
      return false;
    }
    const cust = resolveCustomerForRecord(p.customerId, p.customerName);
    const caption = String(customCaption || '').trim() || buildCompactReceiptWaCaption(p, cust);
    const custName = String(p.customerName || cust?.name || 'المشترك').trim() || 'المشترك';
    const safeCust = custName.replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || 'المشترك';
    const canvas = global.AlmunirPDF?.renderReceiptCardCanvas?.(p, D.settings || {}) || null;
    const rawPhone = customPhone !== undefined ? customPhone : (cust?.phone || p.phone || '');

    return shareWhatsAppImageSlip({
      canvas,
      fileName: `${safeCust}.png`,
      custName,
      caption,
      rawPhone,
      customer: cust,
      historyMethod: 'receipt',
      balanceAfter: Number(p.balanceAfter) || 0,
    });
  }

  async function sharePdfViaSystemSheet({ canvas, fileName, custName, caption, fallbackFn }) {
    const safeName = fileName && String(fileName).toLowerCase().endsWith('.pdf')
      ? String(fileName)
      : safeSubscriberPdfName(custName);
    let pdfPkg = null;
    if (canvas && global.AlmunirPDF?.canvasToPdfPackage) {
      pdfPkg = global.AlmunirPDF.canvasToPdfPackage(canvas, safeName);
    } else if (canvas && global.AlmunirPDF?.canvasToPdfBlob) {
      const blob = await global.AlmunirPDF.canvasToPdfBlob(canvas);
      if (blob) pdfPkg = { safeName, blob, base64: '' };
    }

    if (pdfPkg?.blob && typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File === 'function') {
      try {
        const pdfFile = new File([pdfPkg.blob], safeName, { type: 'application/pdf' });
        const canShareFiles = typeof navigator.canShare === 'function' ? navigator.canShare({ files: [pdfFile] }) : true;
        if (canShareFiles) {
          await navigator.share({
            files: [pdfFile],
            title: custName || safeName,
            text: caption || custName || '',
          });
          return true;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return false;
      }
    }

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: custName || safeName,
          text: caption || custName || '',
        });
        if (pdfPkg) downloadPdfPkgLocally(pdfPkg, safeName);
        return true;
      } catch (err) {
        if (err && err.name === 'AbortError') return false;
      }
    }

    if (typeof fallbackFn === 'function') {
      return fallbackFn();
    }
    if (pdfPkg) {
      downloadPdfPkgLocally(pdfPkg, safeName);
      global.showToast?.(`تم حفظ ملف PDF (${safeName}) للمشاركة`);
      return true;
    }
    return false;
  }

  async function shareReadingSystemFile(billOrId, customPhone, customCaption) {
    const D = global.D || {};
    const b = resolveBillByIdOrObj(billOrId);
    if (!b) {
      global.showToast?.('لا توجد قراءة أو فاتورة لمشاركتها');
      return false;
    }
    const matchedCust = resolveCustomerForRecord(b.customerId, b.customerName);
    const cust = matchedCust || {
      id: b.customerId,
      name: b.customerName,
      phone: b.phone || '',
      meterNo: b.meterNo || '',
      address: b.address || '',
    };
    const caption = String(customCaption || '').trim() || buildCompactReadingWaCaption(b, cust);
    const custName = String(cust.name || b.customerName || 'المشترك').trim() || 'المشترك';
    const safeCust = custName.replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || 'المشترك';
    const canvas = global.AlmunirPDF?.renderInvoiceCardCanvas?.(b, cust, D.settings || {}) || null;
    return sharePdfViaSystemSheet({
      canvas,
      fileName: `${safeCust}.pdf`,
      custName,
      caption,
      fallbackFn: () => shareReadingWhatsAppPdf(b, customPhone, caption),
    });
  }

  async function sharePaymentSystemFile(paymentOrId, customPhone, customCaption) {
    const D = global.D || {};
    const p = resolveReceiptByIdOrObj(paymentOrId);
    if (!p) {
      global.showToast?.('تعذر العثور على سند التحصيل');
      return false;
    }
    const cust = resolveCustomerForRecord(p.customerId, p.customerName);
    const caption = String(customCaption || '').trim() || buildCompactReceiptWaCaption(p, cust);
    const custName = String(p.customerName || cust?.name || 'المشترك').trim() || 'المشترك';
    const safeCust = custName.replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || 'المشترك';
    const canvas = global.AlmunirPDF?.renderReceiptCardCanvas?.(p, D.settings || {}) || null;
    return sharePdfViaSystemSheet({
      canvas,
      fileName: `${safeCust}.pdf`,
      custName,
      caption,
      fallbackFn: () => sharePaymentWhatsAppPdf(p.id, customPhone, caption),
    });
  }

  function buildReadingPreviewBill(s, cy) {
    const D = global.D || { settings: {} };
    const prevRead = Number(s.previousRead ?? 0) || 0;
    const currRead = Number(s.currentRead ?? s.meter ?? 0) || 0;
    const bal = Math.max(0, Number(s.balance) || 0);
    return {
      id: 'temp_' + s.id,
      isPreview: true,
      invoiceNumber: String(s.accountNo || s.legacyCode || s.id).slice(-5),
      customerId: s.id,
      customerName: s.name,
      cycle: cy || document.getElementById('meterCycle')?.value || localDayStr().slice(0, 7),
      previous: prevRead,
      current: currRead,
      units: Math.max(0, currRead - prevRead),
      rate: Number(D.settings?.rate || 0),
      subscription: Number(s.subscription || D.settings?.subscription || 0),
      amount: 0,
      arrears: bal,
      totalDue: bal,
      meterNo: s.meterNo || '',
      address: s.address || '',
      phone: s.phone || '',
      date: localDayStr(),
    };
  }

  function renderExactReadingSlipFallback(b, c, settings) {
    const st = settings || {};
    const rawName = String(st.name || 'المنير').trim() || 'المنير';
    const stName = rawName.startsWith('محطة') ? rawName : `محطة ${rawName}`;
    const name = c?.name || b?.customerName || '—';
    const phone = c?.phone || b?.phone || '—';
    const address = b?.address || c?.address || '—';
    const meterNo = b?.meterNo || c?.meterNo || '—';
    const accountNo = c?.accountNo || c?.legacyCode || b?.accountNo || '—';
    const invNo = b?.invoiceNumber || String(b?.id || '').slice(-5) || '—';
    const cycleAr = global.AlmunirPDF?.cycleLabelAr ? global.AlmunirPDF.cycleLabelAr(b?.cycle) : (b?.cycle || '—');
    const prev = Number(b?.previous) || 0;
    const curr = Number(b?.current) || 0;
    const units = b?.units !== undefined ? (Number(b.units) || 0) : Math.max(0, curr - prev);
    const billAmt = Number(b?.amount) || 0;
    const subscription = Number(b?.subscription ?? st?.subscription) || 0;
    const arrears = b?.arrears !== undefined ? Math.max(0, Number(b.arrears) || 0) : Math.max(0, (Number(c?.balance) || 0) - billAmt);
    const totalDue = b?.isPreview
      ? Math.max(0, Number(b?.totalDue !== undefined ? b.totalDue : (c?.balance ?? arrears)) || 0)
      : (b?.totalDue !== undefined ? Math.max(0, Number(b.totalDue) || 0) : Math.round((arrears + billAmt) * 100) / 100);
    const d = new Date();
    const p = (x) => String(x).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    const rows = [
      ['رقم الحساب:', accountNo, true, false],
      ['رقم الفاتورة:', `#${invNo}`, true, false],
      ['رقم العداد:', meterNo, true, false],
      ['اسم العميل:', name, false, false],
      ['هاتف العميل:', phone, true, false],
      ['عنوان العميل:', address, false, false],
      ['القراءة السابقة:', Number(prev).toLocaleString('en-US'), true, false],
      ['القراءة الحالية:', Number(curr).toLocaleString('en-US'), true, false],
      ['الاستهلاك:', `${Number(units).toLocaleString('en-US')} ك.و.س`, false, false],
      ...(!b?.isPreview ? [['الفاتورة الحالية:', `${Number(billAmt).toLocaleString('en-US')} ريال`, false, false]] : []),
      ...(subscription > 0 ? [['منها اشتراك:', `${Number(subscription).toLocaleString('en-US')} ريال`, false, false]] : []),
      ['المتأخرات السابقة:', `${Number(arrears).toLocaleString('en-US')} ريال`, false, false],
      ['إجمالي المستحق:', `${Number(totalDue).toLocaleString('en-US')} ريال يمني`, false, true],
      ['المندوب:', st.delegateName || '—', false, false],
    ];
    const headLines = [
      `<div class="rs-station">${esc(stName)}</div>`,
      st.address ? `<div class="rs-hline">العنوان: ${esc(st.address)}</div>` : '',
      st.phone ? `<div class="rs-hline">رقم الهاتف: <span dir="ltr">${esc(st.phone)}</span></div>` : '',
      st.emergencyPhone ? `<div class="rs-hline">رقم الطوارئ: <span dir="ltr">${esc(st.emergencyPhone)}</span></div>` : '',
      st.delegatePhone ? `<div class="rs-hline">رقم المندوب: <span dir="ltr">${esc(st.delegatePhone)}</span></div>` : '',
    ].filter(Boolean).join('');
    const rowsHtml = rows
      .map(([l, v, isLtr, isTotal]) => `<tr${isTotal ? ' class="rs-row-total"' : ''}><td class="rs-lbl">${esc(l)}</td><td class="rs-val">${isLtr ? `<span dir="ltr">${esc(v)}</span>` : esc(v)}</td></tr>`)
      .join('');
    return `<div class="rs-card"><div class="rs-head">${headLines}</div><div class="rs-title">فاتورة الكهرباء ${esc(cycleAr)}</div><table class="rs-tbl"><tbody>${rowsHtml}</tbody></table><div class="rs-foot">الوقت : <span dir="ltr">${esc(stamp)}</span></div></div>`;
  }

  let _activeReadingModalCtx = null;

  function openReadingDetailsByCustomer(custId, billId = '') {
    const D = global.D || { bills: [], customers: [], settings: {} };
    const cy = document.getElementById('meterCycle')?.value || localDayStr().slice(0, 7);
    const idx = buildCustomerFinanceIndex(cy);
    const cyBill = idx.cycleBillByCust.get(String(custId)) || null;
    const allBills = idx.allBillsByCust.get(String(custId)) || [];
    const targetBill = billId
      ? (D.bills || []).find((x) => String(x.id) === String(billId))
      : (cyBill || allBills[0] || null);
    if (targetBill) {
      openPostReadingModal(targetBill, false);
      return;
    }
    const s = (D.customers || []).find((x) => String(x.id) === String(custId));
    if (!s) return;
    openPostReadingModal(buildReadingPreviewBill(s, cy), false);
  }

  const PRINT_ICO_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>';
  const SHARE_ICO_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>';

  function buildPostSlipBoxesHtml(showShare, legacyIds = true) {
    const idPrint = legacyIds ? ' id="psPrintBoxBtn"' : '';
    const idShare = legacyIds ? ' id="psShareBoxBtn"' : '';
    return `
      <div class="ps-action-grid" role="group" aria-label="طباعة ومشاركة">
        <button type="button"${idPrint} data-ps-role="print" class="ps-action-box is-print">
          <span class="ps-box-ico">${PRINT_ICO_SVG}</span>
          <span class="ps-box-txt">
            <strong>طباعة</strong>
            <small>طابعة حرارية بالبلوتوث</small>
          </span>
        </button>
        <button type="button"${idShare} data-ps-role="share" class="ps-action-box is-share ${showShare ? 'is-open' : ''}" aria-expanded="${showShare ? 'true' : 'false'}">
          <span class="ps-box-ico">${SHARE_ICO_SVG}</span>
          <span class="ps-box-txt">
            <strong>مشاركة</strong>
            <small>صورة للواتساب · SMS</small>
          </span>
        </button>
      </div>
    `;
  }

  function buildPostSlipSharePanelHtml({ showMsgPanel, legacyIds = true, idSuffix = '' }) {
    const suf = idSuffix ? `-${String(idSuffix).replace(/[^a-zA-Z0-9_-]/g, '_')}` : '';
    const panelId = legacyIds ? 'prSendPanel' : `prSendPanel${suf}`;
    const waId = legacyIds ? 'prWaImgBtn' : `prWaImgBtn${suf}`;
    const smsId = legacyIds ? 'prSmsBtn' : `prSmsBtn${suf}`;
    return `
      <div id="${esc(panelId)}" data-ps-role="panel" class="pr-send-box" style="display:${showMsgPanel ? 'block' : 'none'}">
        <div class="pr-send-title">اختر طريقة المشاركة</div>
        <div class="actions" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px">
          <button type="button" id="${esc(waId)}" data-ps-role="wa-img" class="good">صورة إلى الواتساب</button>
          <button type="button" id="${esc(smsId)}" data-ps-role="sms" class="secondary">إرسال SMS</button>
        </div>
      </div>
    `;
  }

  function renderReceiptSlipBlockHtml(p, cust, settings, opts = {}) {
    const D = global.D || { customers: [], settings: {} };
    const s = cust || (D.customers || []).find((x) => String(x.id) === String(p?.customerId)) || null;
    const smsText = buildCompactReceiptSmsText(p, s);
    const showMsgPanel = Boolean(opts?.expandMsg);
    const legacyIds = Boolean(opts?.legacyIds);
    const idSuffix = opts?.idSuffix || '';
    const slipHtml = renderExactCollectionSlipHtml(p, s, settings || D.settings || {});
    return `
      <div class="rs-multi-item" data-slip-kind="payment" data-slip-id="${esc(String(p?.id ?? ''))}" data-slip-cid="${esc(String(s?.id ?? p?.customerId ?? ''))}">
        <div class="rs-modal-wrap" style="margin-bottom:12px">
          ${slipHtml}
        </div>
        ${buildPostSlipBoxesHtml(showMsgPanel, legacyIds)}
        ${buildPostSlipSharePanelHtml({
          showMsgPanel,
          cust: s,
          smsText,
          legacyIds,
          idSuffix,
        })}
      </div>
    `;
  }

  async function handleSlipRoleClick(role, btnEl, itemEl) {
    if (!role || !btnEl || !itemEl) return;
    const kind = itemEl.getAttribute('data-slip-kind') || 'payment';
    const slipId = itemEl.getAttribute('data-slip-id') || '';
    const slipCid = itemEl.getAttribute('data-slip-cid') || '';
    const D = global.D || { customers: [], payments: [], bills: [], settings: {} };

    const sendPanel = itemEl.querySelector?.('[data-ps-role="panel"]') || document.getElementById('prSendPanel');
    const shareBtn = itemEl.querySelector?.('[data-ps-role="share"]') || document.getElementById('psShareBoxBtn');

    if (role === 'share') {
      if (!sendPanel) return;
      const open = sendPanel.style.display === 'none';
      sendPanel.style.display = open ? 'block' : 'none';
      if (shareBtn) {
        shareBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        shareBtn.classList.toggle('is-open', open);
      }
      if (open) {
        sendPanel.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }

    const p = kind === 'payment' ? resolveReceiptByIdOrObj(slipId) : null;
    const b = kind === 'reading' ? resolveBillByIdOrObj(slipId) : null;
    const cust =
      (D.customers || []).find((x) => String(x.id) === String(slipCid || p?.customerId || b?.customerId || '')) ||
      (b ? { id: b.customerId, name: b.customerName, phone: b.phone || '', address: b.address || '', meterNo: b.meterNo || '', balance: Number(b.arrears) || 0 } : null);

    if (role === 'print') {
      if (btnEl.disabled) return;
      btnEl.disabled = true;
      const strongEl = btnEl.querySelector?.('strong');
      const prevTitle = strongEl ? strongEl.textContent : '';
      if (strongEl) strongEl.textContent = 'جارٍ الطباعة…';
      try {
        if (kind === 'reading' && b) {
          await global.AlmunirPrinter?.printBill?.(b, cust);
        } else if (p) {
          await global.AlmunirPrinter?.printReceipt?.(p, cust);
        }
      } finally {
        btnEl.disabled = false;
        if (strongEl) strongEl.textContent = prevTitle || 'طباعة';
      }
      return;
    }

    const rawPhone = String(cust?.phone || b?.phone || '').trim();

    if (role === 'wa-img') {
      const digits = formatWaDigits(rawPhone);
      if (digits.length < 7 && rawPhone) {
        global.showToast?.('تحقق من رقم هاتف المشترك المسجّل أو أزل الرقم غير الصالح');
        return;
      }
      if (btnEl.disabled) return;
      btnEl.disabled = true;
      const prevTxt = btnEl.textContent;
      btnEl.textContent = 'جارٍ تجهيز الصورة…';
      try {
        if (kind === 'reading' && b) {
          await shareReadingWhatsAppImage(b, rawPhone, buildCompactReadingWaCaption(b, cust));
        } else if (p) {
          await sharePaymentWhatsAppImage(p.id, rawPhone, buildCompactReceiptWaCaption(p, cust));
        }
      } finally {
        btnEl.disabled = false;
        btnEl.textContent = prevTxt;
      }
      return;
    }

    if (role === 'sms') {
      const text = kind === 'reading' && b
        ? buildCompactReadingSmsText(b, cust)
        : (p ? buildCompactReceiptSmsText(p, cust) : '');
      const phone = cleanSmsPhone(rawPhone);
      if (global.AndroidApp && global.AndroidApp.composeSms) {
        global.AndroidApp.composeSms(phone, text);
      } else {
        global.location.href = `sms:${phone}?body=${encodeURIComponent(text)}`;
      }
    }
  }

  let _psDelegatedBound = false;
  function bindSlipDelegatedEvents() {
    if (_psDelegatedBound || typeof document === 'undefined' || !document.addEventListener) return;
    _psDelegatedBound = true;
    document.addEventListener('click', (ev) => {
      if (ev.__psHandled) return;
      const btn = ev.target?.closest?.('.rs-multi-item [data-ps-role]');
      if (!btn) return;
      const role = btn.getAttribute('data-ps-role');
      if (!['print', 'share', 'wa-img', 'sms'].includes(role)) return;
      const itemEl = btn.closest('.rs-multi-item');
      if (!itemEl) return;
      ev.__psHandled = true;
      handleSlipRoleClick(role, btn, itemEl);
    });
  }
  bindSlipDelegatedEvents();

  function wirePostSlipInteractions({ cust, smsText, onPrint, onWaImage }) {
    const printBtn = document.getElementById('psPrintBoxBtn');
    const shareBtn = document.getElementById('psShareBoxBtn');
    const sendPanel = document.getElementById('prSendPanel');

    printBtn?.addEventListener('click', async (ev) => {
      if (ev?.__psHandled) return;
      if (ev) ev.__psHandled = true;
      if (printBtn.disabled) return;
      printBtn.disabled = true;
      const strongEl = printBtn.querySelector('strong');
      const prevTitle = strongEl ? strongEl.textContent : '';
      if (strongEl) strongEl.textContent = 'جارٍ الطباعة…';
      try {
        await onPrint();
      } finally {
        printBtn.disabled = false;
        if (strongEl) strongEl.textContent = prevTitle || 'طباعة';
      }
    });

    shareBtn?.addEventListener('click', (ev) => {
      if (ev?.__psHandled) return;
      if (ev) ev.__psHandled = true;
      if (!sendPanel) return;
      const open = sendPanel.style.display === 'none';
      sendPanel.style.display = open ? 'block' : 'none';
      shareBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      shareBtn.classList.toggle('is-open', open);
      if (open) {
        sendPanel.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      }
    });

    const waImgBtn = document.getElementById('prWaImgBtn');
    const smsBtn = document.getElementById('prSmsBtn');
    const rawPhone = String(cust?.phone || '').trim();

    waImgBtn?.addEventListener('click', async (ev) => {
      if (ev?.__psHandled) return;
      if (ev) ev.__psHandled = true;
      const digits = formatWaDigits(rawPhone);
      if (digits.length < 7 && rawPhone) {
        global.showToast?.('تحقق من رقم هاتف المشترك المسجّل أو أزل الرقم غير الصالح');
        return;
      }
      if (waImgBtn.disabled) return;
      waImgBtn.disabled = true;
      const prevTxt = waImgBtn.textContent;
      waImgBtn.textContent = 'جارٍ تجهيز الصورة…';
      try {
        await onWaImage(rawPhone);
      } finally {
        waImgBtn.disabled = false;
        waImgBtn.textContent = prevTxt;
      }
    });

    smsBtn?.addEventListener('click', (ev) => {
      if (ev?.__psHandled) return;
      if (ev) ev.__psHandled = true;
      const phone = cleanSmsPhone(rawPhone);
      const text = smsText;
      if (global.AndroidApp && global.AndroidApp.composeSms) {
        global.AndroidApp.composeSms(phone, text);
      } else {
        global.location.href = `sms:${phone}?body=${encodeURIComponent(text)}`;
      }
    });
  }

  function openPostReadingModal(billOrId, isJustSaved = false, opts = {}) {
    const D = global.D || { bills: [], customers: [], settings: {} };
    const b = resolveBillByIdOrObj(billOrId);
    if (!b) return;

    const cust = (D.customers || []).find((x) => String(x.id) === String(b.customerId)) || {
      id: b.customerId,
      name: b.customerName,
      phone: b.phone || '',
      address: b.address || '',
      meterNo: b.meterNo || '',
      balance: Number(b.arrears) || 0,
    };
    _activeReadingModalCtx = { bill: b, cust };

    const slipHtml = global.AlmunirPDF?.readingCardExactSlipHtml
      ? global.AlmunirPDF.readingCardExactSlipHtml(b, cust, D.settings || {})
      : renderExactReadingSlipFallback(b, cust, D.settings || {});

    const smsText = buildCompactReadingSmsText(b, cust);
    const waCaption = buildCompactReadingWaCaption(b, cust);
    const showMsgPanel = Boolean(opts?.expandMsg);

    const title = isJustSaved ? 'تم تسجيل القراءة وإصدار الفاتورة' : 'تفاصيل القراءة';
    const body = `
      <div class="rs-multi-item" data-slip-kind="reading" data-slip-id="${esc(String(b.id))}" data-slip-cid="${esc(String(cust?.id || b.customerId || ''))}">
        <div class="rs-modal-wrap" style="margin-bottom:12px">
          ${slipHtml}
        </div>

        ${buildPostSlipBoxesHtml(showMsgPanel, true)}
        ${buildPostSlipSharePanelHtml({
          showMsgPanel,
          legacyIds: true,
        })}
      </div>
    `;

    global.openModal?.(title, body, false);

    wirePostSlipInteractions({
      cust: cust?.id ? cust : null,
      smsText,
      onPrint: () => global.AlmunirPrinter?.printBill?.(b, cust),
      onWaImage: (ph) => shareReadingWhatsAppImage(b, ph, waCaption),
    });
  }

  function renderExactCollectionSlipHtml(p, cust, settings) {
    const st = settings || {};
    const rawName = String(st.name || 'المنير').trim() || 'المنير';
    const stName = rawName.startsWith('محطة') ? rawName : `محطة ${rawName}`;
    const rawDate = String(p?.date || localDayStr()).trim().slice(0, 10);
    const dParts = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const displayDate = dParts ? `${dParts[3]}-${dParts[2]}-${dParts[1]}` : rawDate;
    const cycleKey = dParts ? `${dParts[1]}-${dParts[2]}` : localDayStr().slice(0, 7);
    const cycleAr = global.AlmunirPDF?.cycleLabelAr
      ? global.AlmunirPDF.cycleLabelAr(cycleKey)
      : cycleKey;
    const accountNo = cust?.accountNo || cust?.legacyCode || cust?.meterNo || p?.meterNo || '—';
    const custName = p?.customerName || cust?.name || '—';
    const amtNum = Number(p?.amount) || 0;
    const amtStr = Number.isFinite(amtNum)
      ? (Math.round((amtNum + Number.EPSILON) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
      : '0';
    const isDisc = String(p?.method || '').trim() === 'خصم';
    const repName = String(p?.collectorName || st.delegateName || '').trim();
    const now = new Date();
    const pad = (x) => String(x).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const fmtBal = (v) => (Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

    const headLines = [
      `<div class="rs-station">${esc(stName)}</div>`,
      st.address ? `<div class="rs-hline">العنوان: ${esc(st.address)}</div>` : '',
      st.phone ? `<div class="rs-hline">الهاتف: <span dir="ltr">${esc(st.phone)}</span></div>` : '',
      st.emergencyPhone ? `<div class="rs-hline">الطوارئ: <span dir="ltr">${esc(st.emergencyPhone)}</span></div>` : '',
      st.delegatePhone ? `<div class="rs-hline">هاتف المندوب: <span dir="ltr">${esc(st.delegatePhone)}</span></div>` : '',
    ].filter(Boolean).join('');

    return `<div class="rs-card rs-receipt-card">
      <div class="rs-head">${headLines}</div>
      <div class="rs-title">${isDisc ? 'إشعار خصم' : 'سند تحصيل'} — ${esc(cycleAr)}</div>
      <table class="rs-tbl">
        <colgroup><col style="width:38%"><col style="width:34%"><col style="width:28%"></colgroup>
        <tbody>
          <tr><td class="rs-lbl">رقم السند:</td><td class="rs-val" colspan="2"><span dir="ltr">${esc(p?.receipt || p?.receiptNo || '—')}</span></td></tr>
          <tr><td class="rs-lbl">تاريخ السند:</td><td class="rs-val" colspan="2"><span dir="ltr">${esc(displayDate)}</span></td></tr>
          ${accountNo && accountNo !== '—' ? `<tr><td class="rs-lbl">رقم الحساب:</td><td class="rs-val" colspan="2"><span dir="ltr">${esc(accountNo)}</span></td></tr>` : ''}
          <tr><td class="rs-lbl">اسم العميل:</td><td class="rs-val" colspan="2">${esc(custName)}</td></tr>
          <tr><td class="rs-lbl">${isDisc ? 'قيمة الخصم:' : 'المبلغ المستلم:'}</td><td class="rs-val-amt"><span dir="ltr">${esc(amtStr)}</span></td><td class="rs-cur">ريال يمني</td></tr>
          ${p?.balanceBefore !== undefined ? `<tr><td class="rs-lbl">الرصيد السابق:</td><td class="rs-val" colspan="2">${esc(fmtBal(p.balanceBefore))} ريال</td></tr>` : ''}
          ${p?.balanceAfter !== undefined ? `<tr><td class="rs-lbl">الرصيد المتبقي:</td><td class="rs-val" colspan="2">${esc(fmtBal(p.balanceAfter))} ريال</td></tr>` : ''}
          ${repName ? `<tr><td class="rs-lbl">المحصّل:</td><td class="rs-val" colspan="2">${esc(repName)}</td></tr>` : ''}
        </tbody>
      </table>
      <div class="rs-foot">تاريخ الطباعة: <span dir="ltr">${esc(stamp)}</span></div>
    </div>`;
  }

  function getCustomerScopedPayments(customerId) {
    const D = global.D || { payments: [] };
    const col = Boolean(global.isCollectorMode?.());
    const myUid = col ? String(global.AlmunirCloudSync?.getUserUid?.() || '') : '';
    const today = localDayStr();
    return (D.payments || [])
      .filter((p) => String(p.customerId) === String(customerId) && (!col || isCollectorOwnTodayPayment(p, today, myUid)))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }

  function openCustomerReceiptsModal(customerId, opts = {}) {
    const D = global.D || { payments: [], customers: [], settings: {} };
    const s = (D.customers || []).find((x) => String(x.id) === String(customerId)) || null;
    if (!s) {
      global.showToast?.('تعذر العثور على بيانات المشترك');
      return;
    }
    if (typeof global.isCustomerInCollectorScope === 'function' && !global.isCustomerInCollectorScope(s)) {
      global.appNotice?.('هذا المشترك غير موجود ضمن قائمتك الحالية.', 'تنبيه');
      return;
    }

    const pays = getCustomerScopedPayments(s.id);
    if (!pays.length) {
      global.showToast?.(global.isCollectorMode?.() ? 'لا توجد سندات تحصيل مسجلة لهذا المشترك اليوم' : 'لا توجد سندات تحصيل مسجلة لهذا المشترك بعد');
      return;
    }
    if (pays.length === 1) {
      openPostReceiptModal(pays[0], false, opts);
      return;
    }

    const slipsHtml = pays
      .map((p, i) =>
        renderReceiptSlipBlockHtml(p, s, D.settings || {}, {
          expandMsg: i === 0 && Boolean(opts?.expandMsg),
          legacyIds: i === 0,
          idSuffix: `cust-${String(s.id)}-${i}`,
        })
      )
      .join('');

    const title = `سندات التحصيل — ${s.name || 'المشترك'} (${pays.length})`;
    const body = `<div class="rs-multi-list">${slipsHtml}</div>`;
    global.openModal?.(title, body, false);
  }

  function openPostReceiptModal(paymentOrId, isJustSaved = false, opts = {}) {
    const D = global.D || { payments: [], customers: [], settings: {} };
    const p = resolveReceiptByIdOrObj(paymentOrId);
    if (!p) return;

    const cust = (D.customers || []).find((x) => String(x.id) === String(p.customerId)) || null;
    const smsText = buildCompactReceiptSmsText(p, cust);
    const waCaption = buildCompactReceiptWaCaption(p, cust);

    // When viewing an existing subscriber's collection receipts (unless explicitly single-only),
    // show ALL of that subscriber's receipts at their exact original size when multiple exist.
    if (!isJustSaved && !opts?.singleOnly && p.customerId !== undefined && p.customerId !== null) {
      const custPays = getCustomerScopedPayments(p.customerId);
      if (custPays.length > 1) {
        const ordered = [p, ...custPays.filter((x) => String(x.id) !== String(p.id))];
        const slipsHtml = ordered
          .map((rp, i) =>
            renderReceiptSlipBlockHtml(rp, cust, D.settings || {}, {
              expandMsg: i === 0 && Boolean(opts?.expandMsg),
              legacyIds: i === 0,
              idSuffix: `post-${String(rp.customerId || '')}-${i}`,
            })
          )
          .join('');
        const title = `سندات التحصيل — ${p.customerName || cust?.name || 'المشترك'} (${ordered.length})`;
        global.openModal?.(title, `<div class="rs-multi-list">${slipsHtml}</div>`, false);
        return;
      }
    }

    const title = isJustSaved ? 'تم إصدار سند القبض بنجاح' : `تفاصيل السند ${p.receipt || ''}`;
    const body = renderReceiptSlipBlockHtml(p, cust, D.settings || {}, {
      expandMsg: Boolean(opts?.expandMsg),
      legacyIds: true,
    });

    global.openModal?.(title, body, false);

    wirePostSlipInteractions({
      cust,
      smsText,
      onPrint: () => global.AlmunirPrinter?.printReceipt?.(p, cust),
      onWaImage: (ph) => sharePaymentWhatsAppImage(p.id, ph, waCaption),
    });
  }

  // ── 2. Collector & Owner Overdue Reminders Modal (WhatsApp & SMS) ──
  const REMINDER_TEMPLATES = {
    smsShort: '{الاسم}: مستحق الكهرباء {المديونية} (عداد {العداد}). نرجو السداد — {المحطة}',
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
    minDebt: '',
    group: 'all',
    channel: 'wa',
    preset: 'gentle',
    template: REMINDER_TEMPLATES.gentle,
    excludedIds: new Set(),
    seqQueue: [],
    seqIdx: 0,
    seqChannel: 'wa',
  };

  function hasSelectedReminderTier() {
    return String(_remState.minDebt ?? '').trim() !== '';
  }

  function getScopedOverdueList() {
    if (!hasSelectedReminderTier()) return [];
    const col = Boolean(global.isCollectorMode?.());
    const base = typeof global.visibleCustomersForRole === 'function'
      ? global.visibleCustomersForRole()
      : (global.D?.customers || []);
    const minVal = Math.max(0, Number(_remState.minDebt) || 0);
    const q = _remState.query || '';

    const parsedQ = q.trim() ? parseSmartMeterQuery(q) : null;
    const scored = [];
    for (const s of base) {
      const bal = Number(s.balance) || 0;
      if (!(bal > 0)) continue;
      if (minVal > 0 && bal < minVal) continue;
      if (!col) {
        const g = normGroup(s.group);
        if (_remState.group === 'none' && g !== '') continue;
        if (['1', '2', '3', '4'].includes(_remState.group) && g !== _remState.group) continue;
      }
      if (parsedQ) {
        const sc = scoreCustomerSmartMatch(s, parsedQ, { bill: null, invStr: '', recStr: '', collector: col });
        if (sc <= 0) continue;
        scored.push({ s, sc, bal });
      } else {
        scored.push({ s, sc: 0, bal });
      }
    }
    scored.sort((a, b) => (b.sc - a.sc) || (b.bal - a.bal));
    return scored.map((x) => x.s);
  }

  function getSelectedOverdueList() {
    return getScopedOverdueList().filter((s) => !_remState.excludedIds.has(String(s.id)));
  }

  function renderOverdueRemindersBody() {
    const listWrap = document.getElementById('remListWrap');
    const summaryEl = document.getElementById('remSummaryLine');
    const headBar = document.getElementById('remHeadBar');
    if (!listWrap) return;

    const prevScrollTop = listWrap.scrollTop || 0;

    if (!hasSelectedReminderTier()) {
      if (headBar) headBar.style.display = 'none';
      if (summaryEl) summaryEl.innerHTML = '';
      listWrap.innerHTML = '<div class="rem-kashf-empty">اختر الفئة المستهدفة أعلاه لعرض الكشف وتحديد المستهدفين.</div>';
      return;
    }

    if (headBar) headBar.style.display = '';
    const list = getScopedOverdueList();
    const selectedList = list.filter((s) => !_remState.excludedIds.has(String(s.id)));
    const reminded = readRemindedToday();
    const selectedDebt = selectedList.reduce((sum, c) => sum + Math.max(0, Number(c.balance) || 0), 0);
    const remindedCount = list.filter((c) => Boolean(reminded[String(c.id)])).length;
    const smsFirst = _remState.channel === 'sms';
    const allSelected = list.length > 0 && selectedList.length === list.length;

    if (summaryEl) {
      summaryEl.innerHTML = `
        <span>المستهدفون: <b class="num">${selectedList.length}</b> من <b class="num">${list.length}</b></span>
        <span>·</span>
        <span>إجمالي المديونية: <b class="red num">${esc(moneyFmt(selectedDebt))}</b></span>
        <span>·</span>
        <span>تم تذكيرهم اليوم: <b class="green num">${remindedCount}</b></span>
      `;
    }

    if (!list.length) {
      listWrap.innerHTML = '<div class="rem-kashf-empty">لا يوجد مشتركون متخلفون عن السداد مطابقون للفئة المستهدفة والبحث الحالي.</div>';
      return;
    }

    const rowsHtml = list
      .map((s) => {
        const sid = String(s.id);
        const isSelected = !_remState.excludedIds.has(sid);
        const g = normGroup(s.group);
        const digits = formatWaDigits(s.phone);
        const hasPhone = digits.length >= 7;
        const msg = buildReminderText(s, _remState.template);
        const waUrl = hasPhone
          ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`
          : `https://wa.me/?text=${encodeURIComponent(msg)}`;
        const rem = reminded[sid];
        const metaParts = [
          g ? `مجموعة ${g}` : '',
          s.meterNo ? `عداد ${s.meterNo}` : '',
          s.phone ? s.phone : 'بدون رقم هاتف',
          rem ? `تم التذكير اليوم ${rem.at}` : '',
        ].filter(Boolean);

        const waBtnHtml = `<a href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer" class="btn-like small ${smsFirst ? 'secondary' : 'good'}" onclick="AlmunirTools.onQuickRemind(${jsStr(s.id)},'wa')">${hasPhone ? 'واتساب' : 'واتساب (اختر)'}</a>`;
        const smsBtnHtml = hasPhone
          ? `<button type="button" class="small ${smsFirst ? 'good' : ''}" onclick="AlmunirTools.sendQuickSmsReminder(${jsStr(s.id)})">SMS</button>`
          : '';
        const rowCls = [rem ? 'is-reminded' : '', isSelected ? '' : 'is-excluded'].filter(Boolean).join(' ');

        return `
          <tr class="${rowCls}">
            <td class="rem-pick-col">
              <input type="checkbox" class="rem-pick-cb" ${isSelected ? 'checked' : ''} aria-label="تضمين ${esc(s.name || 'المشترك')} ضمن المستهدفين" onchange="AlmunirTools._toggleRemTarget(${jsStr(s.id)},this.checked)">
            </td>
            <td>
              <div class="rem-info">
                <div class="rem-name">${highlightMatch(s.name || '—', _remState.query)}</div>
                <div class="rem-meta">${metaParts.map((m, i) => `${i ? ' · ' : ''}<span${rem && i === metaParts.length - 1 ? ' class="green" style="font-weight:600"' : ''}>${esc(m)}</span>`).join('')}</div>
              </div>
            </td>
            <td class="rem-amt red num">${esc(moneyFmt(s.balance))}</td>
            <td>
              <div class="btn-row-act rem-acts">
                ${smsFirst ? `${smsBtnHtml}${waBtnHtml}` : `${waBtnHtml}${smsBtnHtml}`}
                <button type="button" class="small secondary" onclick="AlmunirTools.copyReminder(${jsStr(s.id)})">نسخ</button>
                <button type="button" class="small secondary" onclick="closeModal();openPayment(${jsStr(s.id)})">تحصيل</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    listWrap.innerHTML = `
      <table class="rem-kashf-tbl" aria-label="كشف المشتركين المستهدفين">
        <thead>
          <tr>
            <th class="rem-pick-col">
              <input id="remSelectAllCb" type="checkbox" class="rem-pick-cb" ${allSelected ? 'checked' : ''} aria-label="تحديد أو إلغاء تحديد الكل" onchange="AlmunirTools._toggleAllRemTargets(this.checked)">
            </th>
            <th>المشترك</th>
            <th>المديونية</th>
            <th>الإجراء</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;

    const selectAllEl = document.getElementById('remSelectAllCb');
    if (selectAllEl) {
      selectAllEl.indeterminate = selectedList.length > 0 && selectedList.length < list.length;
    }
    listWrap.scrollTop = prevScrollTop;
  }

  function remPresetLabel(preset) {
    if (preset === 'smsShort') return 'SMS مختصر';
    if (preset === 'overdue') return 'إشعار تأخر';
    if (preset === 'final') return 'تنبيه قبل الفصل';
    return 'تذكير لطيف';
  }

  function openOverdueRemindersModal(presetGroup, opts = {}) {
    const col = Boolean(global.isCollectorMode?.());
    const ag = col ? normGroup(global.getMyAssignedGroup?.() || '') : '';
    const preserve = Boolean(opts && opts.preserveSelection);
    if (!col && presetGroup) _remState.group = presetGroup;
    if (col) _remState.group = ag || 'all';

    if (!preserve) {
      _remState.query = '';
      _remState.minDebt = '';
      _remState.excludedIds = new Set();
    }

    if (opts && opts.channel === 'sms') {
      _remState.channel = 'sms';
      _remState.preset = 'smsShort';
      _remState.template = REMINDER_TEMPLATES.smsShort;
    } else if (opts && opts.channel === 'wa') {
      _remState.channel = 'wa';
      if (_remState.preset === 'smsShort') {
        _remState.preset = 'gentle';
        _remState.template = REMINDER_TEMPLATES.gentle;
      }
    }

    const minValStr = String(_remState.minDebt ?? '');
    const smsFirst = _remState.channel === 'sms';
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

    const templateControlHtml = col
      ? ''
      : `<details class="solar-details" style="margin:0 0 10px" ${smsFirst ? 'open' : ''}>
        <summary>
          <span>قالب رسالة التذكير (<span id="remPresetName">${remPresetLabel(_remState.preset)}</span>)</span>
          <span class="muted" style="font-size:11.5px;font-weight:500">تعديل النص ▾</span>
        </summary>
        <div class="seg-bar" style="margin-bottom:8px" id="remPresetBar">
          <button type="button" data-rp="smsShort" class="${_remState.preset === 'smsShort' ? 'active' : ''}" onclick="AlmunirTools._setRemPreset('smsShort')">SMS مختصر</button>
          <button type="button" data-rp="gentle" class="${_remState.preset === 'gentle' ? 'active' : ''}" onclick="AlmunirTools._setRemPreset('gentle')">تذكير لطيف</button>
          <button type="button" data-rp="overdue" class="${_remState.preset === 'overdue' ? 'active' : ''}" onclick="AlmunirTools._setRemPreset('overdue')">إشعار تأخر</button>
          <button type="button" data-rp="final" class="${_remState.preset === 'final' ? 'active' : ''}" onclick="AlmunirTools._setRemPreset('final')">تنبيه قبل الفصل</button>
        </div>
        <textarea id="remTemplateTa" rows="3" style="font-size:12.5px" oninput="AlmunirTools._setRemTemplate(this.value)">${esc(_remState.template)}</textarea>
        <div class="muted" style="font-size:11px;margin-top:4px">المتغيرات المتاحة: {الاسم} · {المديونية} · {العداد} · {المجموعة} · {المحطة}</div>
      </details>`;

    const baseTitle = smsFirst ? 'رسائل تذكير SMS للمتأخرين' : 'تذكير المتخلفين عن السداد (واتساب / SMS)';
    const title = col && ag ? `${baseTitle} — مجموعة ${ag}` : baseTitle;

    const html = `
      <div class="rem-toolbar">
        <div class="formgrid" style="align-items:end">
          <div class="sr-outline-box is-compact" style="flex:1 1 220px">
            <svg class="sr-outline-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
            <input id="remSearchIn" type="search" value="${esc(_remState.query)}" aria-label="بحث" oninput="AlmunirTools._setRemFilter('query',this.value)" autocomplete="off">
          </div>
          <div>
            <label for="remMinSel" style="margin-top:0">الفئة المستهدفة</label>
            <select id="remMinSel" onchange="AlmunirTools._setRemFilter('minDebt',this.value)">
              <option value="" ${minValStr === '' ? 'selected' : ''}>— اختر الفئة المستهدفة —</option>
              <option value="0" ${minValStr === '0' ? 'selected' : ''}>جميع المتأخرين (أكثر من 0)</option>
              <option value="1000" ${minValStr === '1000' ? 'selected' : ''}>1,000 ريال فأكثر</option>
              <option value="5000" ${minValStr === '5000' ? 'selected' : ''}>5,000 ريال فأكثر</option>
              <option value="10000" ${minValStr === '10000' ? 'selected' : ''}>10,000 ريال فأكثر</option>
              <option value="25000" ${minValStr === '25000' ? 'selected' : ''}>25,000 ريال فأكثر</option>
              <option value="50000" ${minValStr === '50000' ? 'selected' : ''}>50,000 ريال فأكثر</option>
            </select>
          </div>
          ${grpControl}
        </div>
      </div>

      ${templateControlHtml}

      <div id="remHeadBar" class="rem-head-bar" style="${hasSelectedReminderTier() ? '' : 'display:none'}">
        <div id="remSummaryLine" class="rem-summary-line"></div>
        <div class="actions">
          <button type="button" class="small ${smsFirst ? 'good' : 'secondary'}" onclick="AlmunirTools.startSequentialSmsReminders()">إرسال متتابع (SMS)</button>
          <button type="button" class="small ${smsFirst ? 'secondary' : 'good'}" onclick="AlmunirTools.startSequentialReminders('wa')">إرسال متتابع (واتساب)</button>
        </div>
      </div>

      <div id="remListWrap" class="rem-list-wrap"></div>

      <div class="actions" style="margin-top:10px;justify-content:flex-end">
        <button type="button" class="secondary" onclick="closeModal()">إغلاق</button>
      </div>
    `;

    global.openModal?.(title, html, true);
    renderOverdueRemindersBody();
    setTimeout(() => document.getElementById(hasSelectedReminderTier() ? 'remSearchIn' : 'remMinSel')?.focus(), 50);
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

  function startSequentialReminders(channel = 'wa') {
    if (!hasSelectedReminderTier()) {
      global.showToast?.('اختر الفئة المستهدفة أولاً لعرض الكشف');
      return;
    }
    const ch = channel === 'sms' ? 'sms' : 'wa';
    const targets = getSelectedOverdueList().filter((s) => (ch === 'sms' ? cleanSmsPhone(s.phone).replace(/\D/g, '').length >= 7 : formatWaDigits(s.phone).length >= 7));
    if (!targets.length) {
      global.showToast?.('لا يوجد مشتركون مستهدفون بأرقام هاتف في الكشف الحالي');
      return;
    }
    _remState.seqChannel = ch;
    _remState.seqQueue = targets;
    _remState.seqIdx = 0;
    renderSequentialReminderStep();
  }

  function startSequentialSmsReminders() {
    if (!hasSelectedReminderTier()) {
      global.showToast?.('اختر الفئة المستهدفة أولاً لعرض الكشف');
      return;
    }
    if (_remState.preset !== 'smsShort') {
      _remState.preset = 'smsShort';
      _remState.template = REMINDER_TEMPLATES.smsShort;
    }
    const targets = getSelectedOverdueList().filter((s) => cleanSmsPhone(s.phone).replace(/\D/g, '').length >= 7);
    if (!targets.length) {
      global.showToast?.('لا يوجد مشتركون مستهدفون بأرقام هاتف في الكشف الحالي');
      return;
    }
    if (global.AndroidApp && typeof global.AndroidApp.sendBulkSms === 'function' && typeof global.sendPersonalSmsBatch === 'function') {
      const items = targets.map((s) => ({
        phone: cleanSmsPhone(s.phone),
        message: buildReminderText(s, _remState.template),
      }));
      targets.forEach((s) => markRemindedToday(s.id, 'sms'));
      global.sendPersonalSmsBatch(items, 'تذكير المديونيات');
      return;
    }
    startSequentialReminders('sms');
  }

  function renderSequentialReminderStep() {
    const q = _remState.seqQueue;
    const i = _remState.seqIdx;
    const ch = _remState.seqChannel === 'sms' ? 'sms' : 'wa';
    if (i >= q.length) {
      global.showToast?.(`اكتمل إرسال التذكيرات (${q.length} مشترك)`);
      openOverdueRemindersModal(null, { channel: _remState.channel, preserveSelection: true });
      return;
    }
    const s = q[i];
    const g = normGroup(s.group);
    const digits = formatWaDigits(s.phone);
    const msg = buildReminderText(s, _remState.template);
    const waUrl = `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
    const pct = Math.round(((i + 1) / q.length) * 100);

    const primaryActionHtml = ch === 'sms'
      ? `<button type="button" id="seqRemSmsBtn" class="good">1. إرسال رسالة SMS</button><a id="seqRemWaLink" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer" class="btn-like secondary">واتساب</a>`
      : `<a id="seqRemWaLink" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer" class="btn-like good">1. فتح واتساب</a><button type="button" id="seqRemSmsBtn" class="secondary">إرسال SMS</button>`;

    global.openModal?.(
      `إرسال تذكير ${ch === 'sms' ? 'SMS' : 'واتساب'} (${i + 1} من ${q.length})`,
      `
        <div class="prog-bar" style="margin:0 0 12px;height:6px"><div class="prog-fill" style="width:${pct}%"></div></div>
        <div class="pr-hero" style="margin-bottom:10px">
          <div class="pr-hero-top">
            <div>
              <div class="pr-kicker">${g ? `مجموعة ${esc(g)} · ` : ''}عداد: ${esc(s.meterNo || '—')}</div>
              <div style="font-size:17px;font-weight:700;color:var(--title,#0f2c44)">${esc(s.name)}</div>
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
          ${primaryActionHtml}
          <button type="button" onclick="AlmunirTools._advanceSeq(true,${jsStr(ch)})">2. تم الإرسال ← التالي</button>
          <button type="button" class="secondary" onclick="AlmunirTools._advanceSeq(false,${jsStr(ch)})">تخطي</button>
          <button type="button" class="secondary" onclick="AlmunirTools.openOverdueRemindersModal(null,{channel:${jsStr(_remState.channel)},preserveSelection:true})">العودة للقائمة</button>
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

  let _lastFinanceIndexKey = '';
  let _cachedFinanceIndex = null;

  function buildCustomerFinanceIndex(cycleFilter) {
    const D = global.D || {};
    const col = Boolean(global.isCollectorMode?.());
    const myUid = col ? String(global.AlmunirCloudSync?.getUserUid?.() || '') : '';
    const today = localDayStr();
    const curMonth = today.slice(0, 7);
    const activeCycle = cycleFilter || curMonth;
    const bills = D.bills || [];
    const pays = D.payments || [];
    const cacheKey = `${col ? myUid : 'all'}|${activeCycle}|${today}|${bills.length}|${pays.length}|${bills[0]?.id || ''}|${pays[0]?.id || ''}`;
    if (_cachedFinanceIndex && _lastFinanceIndexKey === cacheKey) {
      return _cachedFinanceIndex;
    }
    const latestBillByCust = new Map();
    const cycleBillByCust = new Map();
    const allBillsByCust = new Map();
    const paysByCust = new Map();

    for (const b of bills) {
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

    for (const p of pays) {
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
      if (arr.length > 1) {
        arr.sort((a, b) => (String(b.date || '') > String(a.date || '') ? 1 : String(b.date || '') < String(a.date || '') ? -1 : 0));
      }
    }

    _lastFinanceIndexKey = cacheKey;
    _cachedFinanceIndex = { latestBillByCust, cycleBillByCust, allBillsByCust, paysByCust, col, myUid, today, activeCycle };
    return _cachedFinanceIndex;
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

  let _closingCardDrawers = false;

  function closeAllCardDrawers() {
    if (_closingCardDrawers) return;
    _closingCardDrawers = true;
    _openCardDrawers.clear();
    try {
      document.querySelectorAll('.sc-drawer').forEach((d) => {
        d.style.display = 'none';
        d.classList.remove('open');
      });
      document.querySelectorAll('.sc-card.is-open, .sc-list-row.is-open').forEach((c) => {
        c.classList.remove('is-open');
      });
      document.querySelectorAll('.sc-vouchers-btn').forEach((b) => {
        b.setAttribute('aria-expanded', 'false');
        const txt = String(b.textContent || '');
        if (txt.startsWith('إخفاء السندات')) {
          b.textContent = txt.replace(/^إخفاء السندات/, 'السندات');
        }
      });
      document.body?.classList?.remove('card-details-open');
    } catch {}
    finally {
      _closingCardDrawers = false;
    }
  }

  function renderCardDrawerContent(customerId, mode) {
    const D = global.D || {};
    const col = Boolean(global.isCollectorMode?.());
    const myUid = col ? String(global.AlmunirCloudSync?.getUserUid?.() || '') : '';
    const today = localDayStr();
    const s = (D.customers || []).find((x) => String(x.id) === String(customerId));
    if (!s) return '<div class="sc-drw-empty">تعذر العثور على بيانات المشترك.</div>';

    const members = global.AlmunirCloudSync?.getMembersList?.() || [];
    const pays = getCustomerScopedPayments(s.id);

    const g = normGroup(s.group);
    const bills = (D.bills || [])
      .filter((b) => String(b.customerId) === String(s.id))
      .sort((a, b) => `${b.cycle || ''}|${b.date || ''}`.localeCompare(`${a.cycle || ''}|${a.date || ''}`));
    const latestBill = bills[0] || null;
    const closePrefix = '';

    const isMeterOnly = mode === 'meter';
    const isCashOnly = mode === 'cash';

    const paysHtml = !isMeterOnly
      ? (pays.length
          ? `<div class="rs-multi-list">${pays.map((p, idx) =>
              renderReceiptSlipBlockHtml(p, s, D.settings || {}, {
                expandMsg: false,
                legacyIds: false,
                idSuffix: `drw-${String(s.id)}-${idx}`,
              })
            ).join('')}</div>`
          : `<div class="sc-drw-empty">${col ? 'لا توجد سندات تحصيل مسجلة لهذا المشترك اليوم.' : 'لا توجد سندات تحصيل مسجلة لهذا المشترك بعد.'}</div>`)
      : '';

    const billLine = (!isCashOnly && latestBill)
      ? `
        <div class="sc-bill-mini">
          <div>
            <b>${col ? 'قراءة الدورة' : `آخر فاتورة #${esc(latestBill.invoiceNumber || String(latestBill.id).slice(-5))}`}</b>
            <span class="muted"> · دورة ${esc(latestBill.cycle || '—')} · ${esc(latestBill.previous)} ← ${esc(latestBill.current)} (${esc(latestBill.units)} K)${col ? '' : ` · <b class="num">${esc(moneyFmt(latestBill.amount))}</b>`}</span>
          </div>
          <div class="btn-row-act">
            <button type="button" class="small" onclick="${closePrefix}AlmunirTools.openPostReadingModal(${jsStr(latestBill.id)},false)">تفاصيل القراءة</button>
            <button type="button" class="small good" onclick="${closePrefix}sendInvoiceWhatsApp(${jsStr(latestBill.id)})">واتساب</button>
            ${col ? '' : `<button type="button" class="small secondary" onclick="${closePrefix}openEditBill(${jsStr(latestBill.id)})">تعديل</button>`}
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
    const suspended = String(s.status || '').trim() === 'suspended';
    const canToggleStatus = typeof global.canToggleCustomerStatus === 'function' ? global.canToggleCustomerStatus() : !col;
    const toggleStatusBtn = canToggleStatus
      ? `<button type="button" class="small ${suspended ? 'good' : 'warn'}" onclick="toggleCustomerStatus(${jsStr(s.id)})">${suspended ? 'تفعيل المشترك' : 'توقيف المشترك'}</button>`
      : '';

    if (isMeterOnly) {
      return `
        <div class="sc-drw-head">
          <span>تفاصيل القراءة</span>
          <span class="muted num" style="font-size:11.5px">${s.phone ? esc(s.phone) : 'بدون هاتف'}</span>
        </div>
        ${billLine || '<div class="sc-drw-empty">لا توجد قراءة مسجلة لهذا المشترك بعد.</div>'}
        <div class="sc-drw-actions">
          ${suspended ? '' : `<button type="button" class="small" onclick="openMeter(${jsStr(s.id)})">إدخال قراءة</button>`}
          <button type="button" class="small secondary" onclick="openEditCustomerPhone(${jsStr(s.id)})">${s.phone ? 'تعديل الهاتف' : '+ رقم هاتف'}</button>
          ${toggleStatusBtn}
        </div>
      `;
    }

    if (isCashOnly) {
      return `
        <div class="sc-rc-list">${paysHtml}</div>
      `;
    }

    return `
      <div class="sc-drw-head">
        <span>سندات التحصيل <span class="num">(${pays.length})</span>${col ? ' <span class="muted" style="font-size:10.5px">· اليوم</span>' : ''}</span>
        <span class="muted num" style="font-size:11.5px">${s.phone ? esc(s.phone) : 'بدون هاتف'}</span>
      </div>
      <div class="sc-rc-list">${paysHtml}</div>
      ${billLine}
      <div class="sc-drw-actions">
        <button type="button" class="small good" onclick="openPayment(${jsStr(s.id)})">+ سند قبض</button>
        ${suspended ? '' : `<button type="button" class="small" onclick="openMeter(${jsStr(s.id)})">إدخال قراءة</button>`}
        <button type="button" class="small secondary" onclick="openEditCustomerPhone(${jsStr(s.id)})">${s.phone ? 'تعديل الهاتف' : '+ رقم هاتف'}</button>
        ${toggleStatusBtn}
        ${!col ? `<button type="button" class="small secondary" onclick="setStatement(${jsStr(s.id)})">كشف حساب</button>` : ''}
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
    const suspended = String(s.status || '').trim() === 'suspended';
    const suspBadgeHtml = suspended ? ' <span class="cust-susp-badge">موقوف</span>' : '';

    // Quiet right-side inline action balancing the left controls
    let startAction = `<button type="button" class="sc-quick-link is-pay" onclick="${closePrefix}openPayment(${jsStr(s.id)})">تحصيل</button>`;
    const cyBill = (mode === 'meter' || mode === 'cash') ? idx.cycleBillByCust.get(String(s.id)) : null;
    if (mode === 'cash') {
      startAction = `<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap"><button type="button" class="sc-quick-link is-pay" onclick="${closePrefix}openPayment(${jsStr(s.id)})">+ سند قبض</button>${stats.remaining > 0 && hasPhone ? `<button type="button" class="sc-quick-link" style="background:var(--surface-head,#eef4f9);color:var(--title,#0f2c44);border:1px solid var(--line-strong,#b8c9d9)" onclick="AlmunirTools.sendQuickSmsReminder(${jsStr(s.id)})">SMS تذكير</button>` : ''}</div>`;
    } else if (mode === 'meter') {
      startAction = cyBill
        ? `<span class="sc-meter-done">تمت القراءة</span>`
        : (suspended ? '<span class="cust-susp-badge">موقوف</span>' : `<button type="button" class="sc-quick-link is-read" onclick="openMeter(${jsStr(s.id)})">إدخال قراءة</button>`);
    }

    const callHtml = hasPhone
      ? `<a href="tel:${esc(cleanPhone)}" class="sc-call-btn" aria-label="اتصال بـ ${esc(s.name || 'المشترك')}" title="اتصال: ${esc(s.phone || '')}">${PHONE_SVG}</a>`
      : `<button type="button" class="sc-call-btn is-empty" aria-label="إضافة رقم هاتف لـ ${esc(s.name || 'المشترك')}" title="إضافة رقم هاتف" onclick="openEditCustomerPhone(${jsStr(s.id)})">${PHONE_SVG}</button>`;

    const remClass = stats.remaining > 0 ? 'red' : (stats.remaining < 0 ? 'green' : '');
    const remSuffix = stats.remaining < 0 ? ' (دائن)' : '';
    const vouchersLabel = isOpen
      ? (stats.pays.length > 0 ? `إخفاء السندات (${stats.pays.length})` : 'إخفاء السندات')
      : (stats.pays.length > 0 ? `السندات (${stats.pays.length})` : 'السندات');

    const prevRead = s.previousRead !== undefined ? s.previousRead : '—';
    const currRead = s.currentRead !== undefined ? s.currentRead : (s.meter ?? 0);
    const readText = cyBill
      ? `<span class="num">${esc(cyBill.previous)}</span> ← <span class="num">${esc(cyBill.current)}</span> (<span class="num">${esc(cyBill.units)}</span> K)`
      : `<span class="num">${esc(prevRead)}</span> ← <span class="num">${esc(currRead)}</span>`;
    const headMeta = [
      `<span>عداد <span class="num">${hl(stats.meterNo)}</span></span>`,
      !idx.col && g ? `<span>م${esc(g)}</span>` : '',
    ].filter(Boolean).join('<span class="sc-sep" aria-hidden="true">·</span>');

    const latestPay = stats.pays[0] || null;
    let infoLine = [
      s.address ? hl(s.address) : '',
      `القراءة: <span class="sc-read-flow">${readText}</span>`,
    ].filter(Boolean).join(' · ');

    let metricsHtml = `
            <span class="sc-metric"><span class="sc-m-lbl">المتبقي</span> <b class="sc-m-val ${remClass}"><span class="num">${esc(fmtPlainNum(stats.remaining))}</span> <span class="sc-m-unit">ريال${remSuffix}</span></b></span>
            <span class="sc-metric"><span class="sc-m-lbl">${idx.col ? 'تحصيل اليوم' : 'المحصّل'}</span> <b class="sc-m-val ${stats.collected > 0 ? 'green' : ''}"><span class="num">${esc(fmtPlainNum(stats.collected))}</span> <span class="sc-m-unit">ريال</span></b></span>
            ${stats.pays.length > 0 ? `<span class="sc-metric is-count"><span class="sc-m-lbl">عدد السندات</span> <b class="num">${stats.pays.length}</b></span>` : ''}
    `;

    let middleFootHtml = `<button type="button" class="sc-vouchers-btn" aria-expanded="${isOpen ? 'true' : 'false'}" onclick="AlmunirTools.toggleCardReceipts(${jsStr(drawerId)},${jsStr(drawerKey)},${jsStr(s.id)},this,${jsStr(mode)})">${esc(vouchersLabel)}</button>`;

    if (mode === 'meter') {
      const mStatusHtml = cyBill
        ? '<span class="sc-meter-done">تمت القراءة</span>'
        : (suspended ? '<span class="cust-susp-badge">موقوف</span>' : '<span class="amber">بانتظار القراءة</span>');
      infoLine = [
        s.address ? hl(s.address) : '',
        mStatusHtml,
      ].filter(Boolean).join(' · ');

      const showPrev = cyBill ? cyBill.previous : prevRead;
      const showCurr = cyBill ? cyBill.current : currRead;
      metricsHtml = `
            <span class="sc-metric"><span class="sc-m-lbl">السابقة</span> <b class="num sc-m-val">${esc(showPrev)}</b></span>
            <span class="sc-metric"><span class="sc-m-lbl">${cyBill ? 'الحالية' : 'المسجلة'}</span> <b class="num sc-m-val ${cyBill ? 'green' : ''}">${esc(showCurr)}</b></span>
      `;
      middleFootHtml = cyBill
        ? `<button type="button" class="sc-vouchers-btn" onclick="AlmunirTools.openPostReadingModal(${jsStr(cyBill.id)},false)">تفاصيل القراءة</button>`
        : `<button type="button" class="sc-vouchers-btn" onclick="AlmunirTools.openReadingDetailsByCustomer(${jsStr(s.id)},'')">تفاصيل القراءة</button>`;
    } else if (mode === 'cash') {
      infoLine = [
        s.address ? hl(s.address) : '',
        s.phone ? `<span class="num">${hl(s.phone)}</span>` : '',
        latestPay ? `آخر سند: <span class="num">${hl(latestPay.receipt || '—')}</span>` : '',
      ].filter(Boolean).join(' · ') || 'اضغط لإضافة سند قبض جديد';
    }

    return `
      <article class="sc-card ${isOpen ? 'is-open' : ''}${over ? ' is-warn' : ''}${suspended ? ' is-suspended' : ''}" data-cid="${esc(String(s.id))}" data-mode="${esc(mode)}">
        <div class="sc-lines">
          <div class="sc-line sc-head">
            <span class="sc-head-txt">${over ? '<span class="sc-warn-dot" title="تجاوز حد المديونية">!</span> ' : ''}${hl(s.name || '—')}${suspBadgeHtml}</span>
            <span class="sc-grp-muted">${headMeta}</span>
          </div>
          <div class="sc-line sc-subline">${infoLine}</div>
          <div class="sc-line sc-metrics">
${metricsHtml}
          </div>
        </div>
        <div class="sc-foot">
          <div class="sc-foot-start">${startAction}</div>
          ${middleFootHtml}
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

  let _activeMountJobId = 0;
  function cancelProgressiveMounts() {
    _activeMountJobId++;
  }

  function mountSubscriberCardsProgressive(containerEl, list, query, opts, tailHtml = '') {
    if (!containerEl) return;
    cancelProgressiveMounts();
    const jobId = _activeMountJobId;
    const options = opts || {};
    const items = Array.isArray(list) ? list : [];
    const limit = Number(options.limit) > 0 ? Math.floor(Number(options.limit)) : 0;
    const targetList = limit > 0 && items.length > limit ? items.slice(0, limit) : items;

    if (targetList.length <= 40 || typeof requestAnimationFrame !== 'function') {
      containerEl.innerHTML = renderSubscriberCards(items, query, options) + (tailHtml || '');
      return;
    }

    const idx = buildCustomerFinanceIndex(options.cycle || '');
    const gridCls = options.grid ? 'sc-list sc-list-grid' : 'sc-list';
    const BATCH_SIZE = 40;
    const firstBatch = targetList.slice(0, BATCH_SIZE);
    const remCount = items.length - targetList.length;
    const moreHtml = remCount > 0 && options.onMore
      ? `<div class="sc-more-wrap"><button type="button" class="secondary" onclick="${esc(options.onMore)}">عرض المزيد (${remCount.toLocaleString('en-US')} متبقي)</button></div>`
      : '';

    containerEl.innerHTML = `<div class="${gridCls}">${firstBatch.map((s) => renderSubscriberCardHtml(s, query, options, idx)).join('')}</div>${moreHtml}${tailHtml || ''}`;

    let nextIdx = BATCH_SIZE;
    const gridEl = containerEl.querySelector('.' + (options.grid ? 'sc-list-grid' : 'sc-list'));
    if (!gridEl) return;

    function renderNextBatch() {
      if (_activeMountJobId !== jobId || nextIdx >= targetList.length) return;
      const chunk = targetList.slice(nextIdx, nextIdx + BATCH_SIZE);
      nextIdx += BATCH_SIZE;
      const chunkHtml = chunk.map((s) => renderSubscriberCardHtml(s, query, options, idx)).join('');
      gridEl.insertAdjacentHTML('beforeend', chunkHtml);
      if (nextIdx < targetList.length) {
        requestAnimationFrame(renderNextBatch);
      }
    }

    requestAnimationFrame(renderNextBatch);
  }

  function renderSingleSubscriberCardView(list, query, opts) {
    const arr = Array.isArray(list) ? list : [];
    if (!arr.length) return '';
    const options = opts || {};
    const finIdx = buildCustomerFinanceIndex(options.cycle || '');
    const rawIdx = Number.isFinite(Number(options.index)) ? Math.floor(Number(options.index)) : 0;
    const curIdx = Math.max(0, Math.min(arr.length - 1, rawIdx));
    const currentSub = arr[curIdx];
    const onStep = String(options.onStep || '').trim();
    const onJump = String(options.onJump || '').trim();

    const optHtml = arr.map((s, i) => {
      const mNo = s.meterNo ? ` (${s.meterNo})` : '';
      return `<option value="${i}" ${i === curIdx ? 'selected' : ''}>${i + 1}. ${esc(s.name || '—')}${esc(mNo)}</option>`;
    }).join('');

    return `
      <div class="sc-single-wrap">
        <div class="sc-single-nav" role="region" aria-label="التنقل بين بطاقات المشتركين">
          <button type="button" class="small secondary sc-step-btn" ${curIdx <= 0 ? 'disabled' : ''} onclick="${onStep ? `${esc(onStep)}(-1)` : ''}">‹ السابق</button>
          <div class="sc-single-mid">
            <span class="sc-single-counter num">${curIdx + 1} / ${arr.length}</span>
            <select class="sc-single-jump" aria-label="اختر مشتركاً" onchange="${onJump ? `${esc(onJump)}(Number(this.value)||0)` : ''}">${optHtml}</select>
          </div>
          <button type="button" class="small secondary sc-step-btn" ${curIdx >= arr.length - 1 ? 'disabled' : ''} onclick="${onStep ? `${esc(onStep)}(1)` : ''}">التالي ›</button>
        </div>
        <div class="sc-single-stage">
          ${renderSubscriberCardHtml(currentSub, query, options, finIdx)}
        </div>
      </div>
    `;
  }

  function resolvePayCardActor(p, mMap, cMap) {
    if (typeof global.resolvePaymentCollector === 'function') {
      return global.resolvePaymentCollector(p, mMap, cMap);
    }
    const cust = cMap.get(String(p.customerId));
    const m = p._updatedBy ? mMap.get(String(p._updatedBy)) : null;
    const name = String(p.collectorName || m?.displayName || '').trim() || 'الإدارة / محلي';
    const code = deriveCollectorInitials(name, p.collectorCode || m?.collectorCode || '', '');
    const group = normGroup(p.collectorGroup || cust?.group || m?.assignedGroup || '');
    return { name, code, group };
  }

  function renderPaymentCardHtml(p, query, opts, ctx) {
    const options = opts || {};
    const hl = (t) => (query ? highlightMatch(t, query) : esc(t));
    const pid = String(p.id ?? '');
    const cid = String(p.customerId ?? '');
    const cust = ctx.cMap.get(cid) || null;
    const info = resolvePayCardActor(p, ctx.mMap, ctx.cMap);
    const disc = String(p.method || '').trim() === 'خصم';
    const beforeTxt = p.balanceBefore !== undefined ? moneyFmt(p.balanceBefore) : '—';
    const afterNum = Number(p.balanceAfter);
    const afterTxt = p.balanceAfter !== undefined ? moneyFmt(afterNum) : '—';
    const afterCls = p.balanceAfter !== undefined ? (afterNum > 0 ? 'red' : 'green') : '';
    const meterNo = String(cust?.meterNo || p.meterNo || '').trim();
    const headMeta = [
      `<span class="num">#${hl(p.receipt || '—')}</span>`,
      `<b class="${disc ? 'amber' : 'green'}">${disc ? 'خصم' : 'نقداً'}</b>`,
      info.group ? `<span>م${esc(info.group)}</span>` : '',
    ].filter(Boolean).join('<span class="sc-sep" aria-hidden="true">·</span>');
    const infoParts = [
      `${hl(info.name)}${info.code ? ` <span class="code-chip num">${hl(info.code)}</span>` : ''}`,
      `<span class="num">${esc(p.date || '—')}</span>`,
      meterNo ? `عداد <span class="num">${hl(meterNo)}</span>` : '',
      p.note ? hl(p.note) : '',
    ].filter(Boolean);

    return `
      <article class="sc-card sc-pay-card${disc ? ' is-warn' : ''}" data-pay-id="${esc(pid)}" data-pay-cid="${esc(cid)}">
        <div class="sc-lines">
          <div class="sc-line sc-head">
            <span class="sc-head-txt">${hl(p.customerName || cust?.name || '—')}</span>
            <span class="sc-grp-muted">${headMeta}</span>
          </div>
          <div class="sc-line sc-subline">${infoParts.join(' · ')}</div>
          <div class="sc-line sc-metrics">
            <span class="sc-metric"><span class="sc-m-lbl">${disc ? 'الخصم' : 'المدفوع'}</span> <b class="sc-m-val ${disc ? 'amber' : 'green'}">${esc(moneyFmt(p.amount))}</b></span>
            ${afterTxt !== '—' ? `<span class="sc-metric"><span class="sc-m-lbl">المتبقي</span> <b class="sc-m-val ${afterCls}">${esc(afterTxt)}</b></span>` : ''}
          </div>
        </div>
        <div class="sc-pay-foot">
          <div class="btn-row-act">
            ${disc ? '' : `<button type="button" class="small good" onclick="AlmunirTools.openPostReceiptModal(${jsStr(p.id)},false)">رسالة</button>`}
            ${!options.col ? `<button type="button" class="small secondary" onclick="openEditPayment(${jsStr(p.id)})">تعديل</button><button type="button" class="small danger" onclick="deletePayment(${jsStr(p.id)})">حذف</button>` : ''}
          </div>
        </div>
      </article>
    `;
  }

  function renderPaymentCards(list, query, opts) {
    const options = opts || {};
    const D = global.D || {};
    const members = global.AlmunirCloudSync?.getMembersList?.() || [];
    const ctx = {
      col: Boolean(options.col ?? global.isCollectorMode?.()),
      mMap: new Map(members.map((m) => [String(m.uid), m])),
      cMap: new Map((D.customers || []).map((c) => [String(c.id), c])),
    };
    const gridCls = options.grid === false ? 'sc-list' : 'sc-list sc-list-grid';
    const limit = Number(options.limit) > 0 ? Math.floor(Number(options.limit)) : 0;
    const shown = limit > 0 && list.length > limit ? list.slice(0, limit) : list;
    const rem = list.length - shown.length;
    const moreHtml = rem > 0 && options.onMore
      ? `<div class="sc-more-wrap"><button type="button" class="secondary" onclick="${esc(options.onMore)}">عرض المزيد (${rem.toLocaleString('en-US')} متبقي)</button></div>`
      : '';
    return `<div class="${gridCls}">${shown.map((p) => renderPaymentCardHtml(p, query, { col: ctx.col }, ctx)).join('')}</div>${moreHtml}`;
  }

  function toggleCardReceipts(drawerId, drawerKey, customerId, btnEl, mode) {
    const el = document.getElementById(drawerId);
    if (!el) return;
    const willOpen = el.style.display === 'none' || !el.style.display;
    const card = el.closest('.sc-card, .sc-list-row');
    const isList = Boolean(card && card.classList.contains('sc-list-row'));
    const col = Boolean(global.isCollectorMode?.());
    const myUid = col ? String(global.AlmunirCloudSync?.getUserUid?.() || '') : '';
    const today = localDayStr();
    const cnt = (global.D?.payments || []).filter((p) => String(p.customerId) === String(customerId) && (!col || isCollectorOwnTodayPayment(p, today, myUid))).length;
    if (willOpen) {
      _openCardDrawers.add(drawerKey);
      el.innerHTML = renderCardDrawerContent(customerId, mode || 'search');
      el.style.display = 'block';
      card?.classList.add('is-open');
      if (btnEl) {
        btnEl.setAttribute('aria-expanded', 'true');
        btnEl.textContent = isList
          ? (cnt > 0 ? `إخفاء (${cnt})` : 'إخفاء')
          : (cnt > 0 ? `إخفاء السندات (${cnt})` : 'إخفاء السندات');
      }
    } else {
      _openCardDrawers.delete(drawerKey);
      el.style.display = 'none';
      card?.classList.remove('is-open');
      if (btnEl) {
        btnEl.setAttribute('aria-expanded', 'false');
        btnEl.textContent = cnt > 0 ? `السندات (${cnt})` : 'السندات';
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
      cyBill ? `<span class="green">تمت القراءة (${esc(cyBill.units)} K)</span>` : '<span class="muted">بانتظار القراءة</span>',
    ].filter(Boolean);

    const suspended = String(s.status || '').trim() === 'suspended';
    const suspBadge = suspended ? ' <span class="cust-susp-badge">موقوف</span>' : '';
    const callHtml = hasPhone
      ? `<a href="tel:${esc(cleanPhone)}" class="small secondary" style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none" aria-label="اتصال بـ ${esc(s.name || 'المشترك')}" title="اتصال: ${esc(s.phone || '')}">اتصال</a>`
      : '';

    return `
      <article class="sc-list-row ${isOpen ? 'is-open' : ''}${over ? ' is-warn' : ''}${suspended ? ' is-suspended' : ''}" data-cid="${esc(cid)}" data-mode="search">
        <div class="sc-list-row-top">
          <div class="sc-list-row-main">
            <div class="sc-list-row-title">${over ? '<span class="sc-warn-dot" title="تجاوز حد المديونية">!</span> ' : ''}${hl(s.name || '—')}${suspBadge}</div>
            <div class="sc-list-row-meta">${metaParts.join(' · ')}</div>
          </div>
          <div class="sc-list-row-nums">
            <div class="num ${remClass}" style="font-weight:700;font-size:14px">${esc(fmtPlainNum(stats.remaining))}${remSuffix}</div>
            <div class="muted" style="font-size:11px">${idx.col ? 'اليوم:' : 'تحصيل:'} <span class="num${stats.collected > 0 ? ' green' : ''}">${esc(fmtPlainNum(stats.collected))}</span></div>
          </div>
          <div class="btn-row-act sc-list-row-acts">
            <button type="button" class="small good" onclick="openPayment(${jsStr(s.id)})">تحصيل</button>
            ${suspended ? '' : `<button type="button" class="small" onclick="openMeter(${jsStr(s.id)})">قراءة</button>`}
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

  function hideActivePageSearchBoxes() {
    try {
      document.body?.classList?.add('subscriber-selected');
      const custBox = document.getElementById('customerSearchBox');
      const custBtn = document.getElementById('custSearchToggleBtn');
      if (custBox) {
        custBox.classList.add('search-box-hidden');
        custBox.style.setProperty('display', 'none', 'important');
      }
      if (custBtn) custBtn.style.display = 'inline-flex';

      const meterBox = document.getElementById('meterSearchBox');
      const meterBtn = document.getElementById('meterSearchToggleBtn');
      if (meterBox) {
        meterBox.classList.add('search-box-hidden');
        meterBox.style.setProperty('display', 'none', 'important');
      }
      if (meterBtn) meterBtn.style.display = 'inline-flex';

      const payBox = document.getElementById('paymentSearchBox');
      const cashCard = document.getElementById('cashSearchCard');
      const cashBtn = document.getElementById('cashSearchToggleBtn');
      if (payBox) {
        payBox.classList.add('search-box-hidden');
        payBox.style.setProperty('display', 'none', 'important');
      }
      if (global.isCollectorMode?.() && cashCard) {
        cashCard.classList.add('search-box-hidden');
        cashCard.style.setProperty('display', 'none', 'important');
      }
      if (cashBtn) cashBtn.style.display = 'inline-flex';

      const cashCustBox = document.getElementById('cashSearchCustomersBox');
      if (cashCustBox) cashCustBox.remove();

      const accFilters = document.getElementById('modernAccountFilters');
      if (accFilters) accFilters.style.display = 'none';

      const orQuick = document.querySelector('.or-quick-search-row');
      if (orQuick) orQuick.style.display = 'none';

      const pSearchRow = document.querySelector('#pCustPickerWrap .pay-picker-search-row');
      if (pSearchRow) pSearchRow.style.display = 'none';
      const pResults = document.getElementById('pCustResults');
      if (pResults) pResults.hidden = true;
    } catch {}
  }

  function showCustomerSearchBox(opts) {
    try {
      const custBox = document.getElementById('customerSearchBox');
      const custBtn = document.getElementById('custSearchToggleBtn');
      if (custBox) {
        custBox.classList.remove('search-box-hidden');
        custBox.style.removeProperty('display');
        if (opts?.focus !== false) {
          const inp = document.getElementById('customerSearch');
          if (inp) {
            inp.focus();
            inp.select?.();
          }
        }
      }
      if (custBtn) custBtn.style.display = 'none';
    } catch {}
  }

  function showMeterSearchBox(opts) {
    try {
      const meterBox = document.getElementById('meterSearchBox');
      const meterBtn = document.getElementById('meterSearchToggleBtn');
      if (meterBox) {
        meterBox.classList.remove('search-box-hidden');
        meterBox.style.removeProperty('display');
        if (opts?.focus !== false) {
          const inp = document.getElementById('meterSearch');
          if (inp) {
            inp.focus();
            inp.select?.();
          }
        }
      }
      if (meterBtn) meterBtn.style.display = 'none';
    } catch {}
  }

  function showCashSearchBox(opts) {
    try {
      const payBox = document.getElementById('paymentSearchBox');
      const cashCard = document.getElementById('cashSearchCard');
      const cashBtn = document.getElementById('cashSearchToggleBtn');
      if (payBox) {
        payBox.classList.remove('search-box-hidden');
        payBox.style.removeProperty('display');
        if (opts?.focus !== false) {
          const inp = document.getElementById('paymentSearch');
          if (inp) {
            inp.focus();
            inp.select?.();
          }
        }
      }
      if (cashCard) {
        cashCard.classList.remove('search-box-hidden');
        cashCard.style.removeProperty('display');
      }
      if (cashBtn) cashBtn.style.display = 'none';
    } catch {}
  }

  global.showCustomerSearchBox = showCustomerSearchBox;
  global.showMeterSearchBox = showMeterSearchBox;
  global.showCashSearchBox = showCashSearchBox;
  global.hideActivePageSearchBoxes = hideActivePageSearchBoxes;

  function closePageSearchOnCardSelect(opts) {
    const clear = opts?.clear !== false;
    const hideSearch = opts?.hideSearch !== false;
    try {
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      closeSearch();
      const searchIds = [
        'customerSearch',
        'meterSearch',
        'paymentSearch',
        'accountSearch',
        'solarSearch',
        'orQuickSearch',
        'orSearch',
        'cardSearchInput',
        'pCustSearch',
      ];
      for (const id of searchIds) {
        const el = document.getElementById(id);
        if (el && typeof el.blur === 'function') el.blur();
      }
      const accFilters = document.getElementById('modernAccountFilters');
      if (accFilters && clear) accFilters.style.display = 'none';

      const cashCustBox = document.getElementById('cashSearchCustomersBox');
      if (cashCustBox) cashCustBox.remove();

      if (clear) {
        const cInp = document.getElementById('customerSearch');
        if (cInp && cInp.value) {
          cInp.value = '';
          global.drawCustomers?.();
        }
        const mInp = document.getElementById('meterSearch');
        if (mInp && mInp.value) {
          mInp.value = '';
          global.drawMeters?.();
        }
        const pInp = document.getElementById('paymentSearch');
        if (pInp && pInp.value) {
          pInp.value = '';
          global.drawPayments?.();
        }
        const aInp = document.getElementById('accountSearch');
        if (aInp && aInp.value) {
          aInp.value = '';
          global.drawAccounts?.();
        }
        const sInp = document.getElementById('solarSearch');
        if (sInp && sInp.value) {
          sInp.value = '';
          global.AlmunirSolar?.render?.();
        }
        const orQ = document.getElementById('orQuickSearch');
        const orS = document.getElementById('orSearch');
        if ((orQ && orQ.value) || (orS && orS.value)) {
          if (orQ) orQ.value = '';
          if (orS) orS.value = '';
          global.AlmunirOwnerReports?.render?.();
        }
        const csInp = document.getElementById('cardSearchInput');
        if (csInp && csInp.value) {
          csInp.value = '';
          renderCardSearchPage();
        }
        const pcInp = document.getElementById('pCustSearch');
        if (pcInp) {
          pcInp.value = '';
          const row = document.querySelector('#pCustPickerWrap .pay-picker-search-row');
          if (row) row.style.display = 'none';
          const res = document.getElementById('pCustResults');
          if (res) res.hidden = true;
        }
      }

      if (hideSearch) {
        hideActivePageSearchBoxes();
      }
    } catch {}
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

  function openCardInfoModal(customerId, mode, billId) {
    const D = global.D || {};
    const s = (D.customers || []).find((x) => String(x.id) === String(customerId));
    if (!s) {
      global.showToast?.('تعذر العثور على بيانات البطاقة');
      return;
    }
    if (typeof global.isCustomerInCollectorScope === 'function' && !global.isCustomerInCollectorScope(s)) {
      global.appNotice?.('هذا المشترك غير موجود ضمن قائمتك الحالية.', 'تنبيه');
      return;
    }

    const col = Boolean(global.isCollectorMode?.());
    const activeCycle = document.getElementById('meterCycle')?.value || localDayStr().slice(0, 7);
    const idx = buildCustomerFinanceIndex(activeCycle);
    const stats = computeCustomerCardStats(s, idx);
    const cid = String(s.id ?? '');
    const g = normGroup(s.group);
    const cyBill = idx.cycleBillByCust.get(cid) || null;
    const allBills = (idx.allBillsByCust.get(cid) || [])
      .slice()
      .sort((a, b) => `${b.cycle || ''}|${b.date || ''}`.localeCompare(`${a.cycle || ''}|${a.date || ''}`));
    const focusBill = billId ? allBills.find((b) => String(b.id) === String(billId)) : null;
    const pays = stats.pays || [];
    const members = global.AlmunirCloudSync?.getMembersList?.() || [];
    const mMap = new Map(members.map((m) => [String(m.uid), m]));

    const currRead = s.currentRead !== undefined ? s.currentRead : (s.meter ?? 0);
    const prevRead = s.previousRead !== undefined ? s.previousRead : '—';
    const accNo = String(s.accountNo || s.legacyCode || '').trim();
    const cleanPhone = cleanSmsPhone(s.phone || '');
    const hasPhone = cleanPhone.replace(/\D/g, '').length >= 7;
    const remClass = stats.remaining > 0 ? 'red' : (stats.remaining < 0 ? 'green' : '');
    const remSuffix = stats.remaining < 0 ? ' (دائن)' : '';

    const suspended = String(s.status || '').trim() === 'suspended';
    const canToggleStatus = typeof global.canToggleCustomerStatus === 'function' ? global.canToggleCustomerStatus() : !col;
    const isMeterOnly = mode === 'meter';
    const isCashOnly = mode === 'cash';
    const cycleStatusHtml = cyBill
      ? (col
          ? `<span class="green">تمت القراءة (${esc(cyBill.previous)} ← ${esc(cyBill.current)} = <b class="num">${esc(cyBill.units)} K</b>)</span>`
          : `<span class="green">تمت القراءة · #${esc(cyBill.invoiceNumber || String(cyBill.id || '').slice(-5))} (${esc(cyBill.previous)} ← ${esc(cyBill.current)} = <b class="num">${esc(cyBill.units)} K</b> · <b class="num">${esc(moneyFmt(cyBill.amount))}</b>)</span>`)
      : (suspended ? '<span class="red">الاشتراك موقوف مؤقتاً</span>' : `<span class="amber">${col ? 'بانتظار القراءة' : `بانتظار قراءة دورة ${esc(activeCycle)}`}</span>`);

    const phoneHtml = hasPhone
      ? `<a href="tel:${esc(cleanPhone)}" class="num" style="color:#156589;font-weight:700;text-decoration:none">${esc(s.phone)}</a>`
      : (s.phone ? `<span class="num">${esc(s.phone)}</span>` : '<span class="muted">غير مسجل</span>');

    const latestBill = cyBill || allBills[0] || null;
    const latestPay = pays[0] || null;

    const showBillAct = !isCashOnly && latestBill;
    const showPayAct = !isMeterOnly && latestPay;
    const recentActivityHtml = (showBillAct || showPayAct) ? `
      <div class="card-info-sec" style="display:flex;flex-direction:column;gap:4px;padding:7px 10px;background:var(--surface-soft);border:1px solid var(--line);border-radius:8px;font-size:12px">
        ${showBillAct ? `<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><span>${col ? 'آخر قراءة مسجلة' : `آخر فاتورة #<b>${esc(latestBill.invoiceNumber || String(latestBill.id || '').slice(-5))}</b>`} (${esc(latestBill.cycle || '—')})</span><b class="num">${esc(latestBill.units ?? 0)} K${col ? '' : ` · ${esc(moneyFmt(latestBill.amount))}`}</b></div>` : ''}
        ${showPayAct ? `<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><span>آخر سند #<b>${esc(latestPay.receipt || '—')}</b> (${esc(latestPay.date || '—')})</span><b class="num green">${esc(moneyFmt(latestPay.amount))}</b></div>` : ''}
      </div>
    ` : '';

    const readBtnHtml = cyBill
      ? `<button type="button" class="small" onclick="AlmunirTools.openPostReadingModal(${jsStr(cyBill.id)},false)">تفاصيل القراءة</button>`
      : (suspended ? '' : `<button type="button" class="small good" onclick="closeModal();openMeter(${jsStr(s.id)})">+ قراءة</button>`);
    const toggleBtnHtml = canToggleStatus
      ? `<button type="button" class="small ${suspended ? 'good' : 'warn'}" onclick="closeModal();toggleCustomerStatus(${jsStr(s.id)})">${suspended ? 'تفعيل المشترك' : 'توقيف المشترك'}</button>`
      : '';

    const kvHtml = isMeterOnly
      ? `
        <div class="card-info-kv">
          <div class="card-info-cell"><span>القراءة</span><b class="num">${esc(prevRead)} ← ${esc(currRead)}</b></div>
          <div class="card-info-cell"><span>رقم العداد</span><b class="num">${esc(stats.meterNo)}</b></div>
          <div class="card-info-cell card-info-span2"><span>${col ? 'حالة القراءة' : `دورة ${esc(activeCycle)}`}</span><b>${cycleStatusHtml}</b></div>
        </div>
      `
      : (isCashOnly
          ? `
            <div class="card-info-kv">
              <div class="card-info-cell"><span>${col ? 'تحصيل اليوم' : 'إجمالي التحصيل'}</span><b class="num green">${esc(fmtPlainNum(stats.collected))} ريال</b></div>
              <div class="card-info-cell"><span>الرصيد المتبقي</span><b class="num ${remClass}">${esc(fmtPlainNum(stats.remaining))} ريال${remSuffix}</b></div>
              ${pays.length > 0 ? `<div class="card-info-cell"><span>عدد السندات</span><b class="num">${pays.length}</b></div>` : ''}
              <div class="card-info-cell${pays.length > 0 ? '' : ' card-info-span2'}"><span>رقم الهاتف</span><b>${phoneHtml}</b></div>
            </div>
          `
          : `
            <div class="card-info-kv">
              <div class="card-info-cell"><span>القراءة</span><b class="num">${esc(prevRead)} ← ${esc(currRead)}</b></div>
              <div class="card-info-cell"><span>المستحق / ${col ? 'اليوم' : 'التحصيل'}</span><b class="num">${esc(fmtPlainNum(stats.due))} / <span class="green">${esc(fmtPlainNum(stats.collected))}</span></b></div>
              <div class="card-info-cell card-info-span2"><span>${col ? 'حالة القراءة' : `دورة ${esc(activeCycle)}`}</span><b>${cycleStatusHtml}</b></div>
            </div>
          `);

    const bodyHtml = `
      <div class="card-info-modal" style="display:flex;flex-direction:column;gap:10px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:8px;border-bottom:1px solid var(--line)">
          <div>
            <b style="font-size:15px;color:var(--title)">${esc(s.name || '—')}</b>${suspended ? ' <span class="cust-susp-badge">موقوف</span>' : ''}
            <div class="muted" style="font-size:11.5px;margin-top:2px">عداد: <b class="num">${esc(stats.meterNo)}</b> · ${phoneHtml}</div>
          </div>
          <div style="text-align:left">
            <span class="num" style="font-weight:800;font-size:14px;color:${stats.remaining > 0 ? 'var(--red)' : 'var(--green)'}">${esc(fmtPlainNum(stats.remaining))} ريال</span>
            <div class="muted" style="font-size:10.5px">المتبقي</div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;font-size:12px">
          <div style="background:var(--surface-soft);padding:6px 9px;border-radius:8px"><span>القراءة: </span><b class="num">${esc(prevRead)} ← ${esc(currRead)}</b></div>
          <div style="background:var(--surface-soft);padding:6px 9px;border-radius:8px"><span>الحالة: </span><b>${cycleStatusHtml}</b></div>
          ${pays.length > 0 ? `<div style="background:var(--surface-soft);padding:6px 9px;border-radius:8px"><span>عدد السندات</span><b class="num">${pays.length}</b></div>` : ''}
        </div>

        <div class="actions" style="margin-top:4px;justify-content:flex-start;gap:6px;flex-wrap:wrap">
          ${isCashOnly ? '' : readBtnHtml}
          ${isMeterOnly ? '' : `<button type="button" class="small good" onclick="closeModal();openPayment(${jsStr(s.id)})">+ سند قبض</button>`}
          ${!col && !isMeterOnly ? `<button type="button" class="small secondary" onclick="closeModal();setStatement(${jsStr(s.id)})">كشف حساب</button>` : ''}
          <button type="button" class="small secondary" onclick="closeModal()">إغلاق</button>
        </div>
      </div>
    `;
    closePageSearchOnCardSelect({ clear: true, hideSearch: true });
    global.openModal?.(`${s.name || 'المشترك'} — ملخص البطاقة`, bodyHtml, false);
    document.body?.classList?.add('card-details-open');
  }

  function openPaymentInfoModal(paymentId) {
    const D = global.D || {};
    const p = (D.payments || []).find((x) => String(x.id) === String(paymentId));
    if (!p) {
      global.showToast?.('تعذر العثور على بيانات سند التحصيل');
      return;
    }

    const col = Boolean(global.isCollectorMode?.());
    const myUid = col ? String(global.AlmunirCloudSync?.getUserUid?.() || '') : '';
    const today = localDayStr();
    if (col && !isCollectorOwnTodayPayment(p, today, myUid)) {
      global.appNotice?.('هذا السند غير متاح للعرض في وضع المحصّل الحالي.', 'تنبيه');
      return;
    }

    const s = (D.customers || []).find((x) => String(x.id) === String(p.customerId)) || null;
    if (col && s && typeof global.isCustomerInCollectorScope === 'function' && !global.isCustomerInCollectorScope(s)) {
      global.appNotice?.('هذا المشترك غير موجود ضمن قائمتك الحالية.', 'تنبيه');
      return;
    }

    closePageSearchOnCardSelect({ clear: true, hideSearch: true });
    openPostReceiptModal(p, false);
    document.body?.classList?.add('card-details-open');
  }

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || typeof t.closest !== 'function') return;

    if (t.closest('button, a, input, select, textarea, label, .sc-drawer, .btn-row-act')) return;
    if (t.closest('.sc-card, .sc-pay-card, .sc-list-row, .cash-search-cust-row, .modern-card, tr[data-card-cid], tr[data-pay-id], tr[data-pay-cid], tr[data-bill-id], tr[data-acc-id]')) {
      closePageSearchOnCardSelect({ clear: true, hideSearch: true });
    }
    try {
      const sel = global.getSelection?.();
      if (sel && String(sel.toString() || '').trim().length > 0) return;
    } catch {}
    const payHost = t.closest('.sc-pay-card[data-pay-id], tr[data-pay-id]');
    if (payHost) {
      const pid = payHost.getAttribute('data-pay-id');
      if (pid) {
        openPaymentInfoModal(pid);
        return;
      }
    }
    const host = t.closest('.sc-card[data-cid], .sc-list-row[data-cid], .cash-search-cust-row[data-card-cid], tr[data-card-cid]');
    if (!host) {
      if (t.closest('.modern-card')) closePageSearchOnCardSelect({ clear: true, hideSearch: true });
      return;
    }
    const cid = host.getAttribute('data-cid') || host.getAttribute('data-card-cid');
    if (!cid) return;
    const mode = host.getAttribute('data-mode') || (host.tagName === 'TR' ? 'meter' : 'customers');
    const billId = host.getAttribute('data-bill-id') || '';
    if (mode === 'cash') {
      openCustomerReceiptsModal(cid);
      return;
    }
    if (mode === 'meter' || billId) {
      openReadingDetailsByCustomer(cid, billId);
      return;
    }
    openCustomerReceiptsModal(cid);
  });

  global.deriveCollectorInitials = deriveCollectorInitials;
  global.highlightMatch = highlightMatch;
  global.shareReadingOperation = shareReadingOperation;
  global.sharePaymentOperation = sharePaymentOperation;

  global.AlmunirTools = {
    deriveCollectorInitials,
    highlightMatch,
    parseSmartMeterQuery,
    scoreCustomerSmartMatch,
    matchesCustomerSmart,
    scorePaymentSmartMatch,
    matchesPaymentSmart,
    formatWaDigits,
    openExternalLinkSafe,
    buildCompactReceiptSmsText,
    buildCompactReceiptWaCaption,
    buildCompactReadingSmsText,
    buildCompactReadingWaCaption,
    buildReceiptMessageText,
    buildReadingShareText,
    shareReadingWhatsAppPdf,
    sharePaymentWhatsAppPdf,
    shareReadingWhatsAppImage,
    sharePaymentWhatsAppImage,
    hasPendingWaShare,
    openPendingWaChatWithDownload,
    sharePendingWaNative,
    shareReadingSystemFile,
    sharePaymentSystemFile,
    shareReadingOperation,
    sharePaymentOperation,
    openPostReadingModal,
    openReadingDetailsByCustomer,
    openPostReceiptModal,
    openCustomerReceiptsModal,
    openOverdueRemindersModal,
    sendQuickSmsReminder,
    sendQuickWaReminderDirect,
    copyReminder,
    onQuickRemind,
    startSequentialReminders,
    startSequentialSmsReminders,
    readRemindedToday,
    buildCustomerFinanceIndex,
    computeCustomerCardStats,
    renderSubscriberCards,
    mountSubscriberCardsProgressive,
    cancelProgressiveMounts,
    clearSmartQueryCache,
    renderSingleSubscriberCardView,
    renderSubscriberCardHtml,
    renderPaymentCards,
    renderPaymentCardHtml,
    toggleCardReceipts,
    closeAllCardDrawers,
    hideActivePageSearchBoxes,
    showCustomerSearchBox,
    showMeterSearchBox,
    showCashSearchBox,
    openCardInfoModal,
    openPaymentInfoModal,
    _setRemFilter: (key, val) => {
      _remState[key] = val;
      if (key === 'minDebt' || key === 'group') {
        _remState.excludedIds = new Set();
      }
      renderOverdueRemindersBody();
    },
    _toggleRemTarget: (id, checked) => {
      const sid = String(id);
      if (checked) _remState.excludedIds.delete(sid);
      else _remState.excludedIds.add(sid);
      renderOverdueRemindersBody();
    },
    _toggleAllRemTargets: (checked) => {
      const list = getScopedOverdueList();
      for (const s of list) {
        const sid = String(s.id);
        if (checked) _remState.excludedIds.delete(sid);
        else _remState.excludedIds.add(sid);
      }
      renderOverdueRemindersBody();
    },
    _setRemPreset: (preset) => {
      if (!REMINDER_TEMPLATES[preset]) return;
      _remState.preset = preset;
      _remState.template = REMINDER_TEMPLATES[preset];
      const ta = document.getElementById('remTemplateTa');
      if (ta) ta.value = _remState.template;
      const lbl = document.getElementById('remPresetName');
      if (lbl) lbl.textContent = remPresetLabel(preset);
      document.querySelectorAll('#remPresetBar button').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-rp') === preset);
      });
      renderOverdueRemindersBody();
    },
    _setRemTemplate: (val) => {
      _remState.template = val;
      renderOverdueRemindersBody();
    },
    _advanceSeq: (markSent, ch) => {
      const s = _remState.seqQueue[_remState.seqIdx];
      const usedCh = ch === 'sms' ? 'sms' : 'wa';
      if (markSent && s) onQuickRemind(s.id, usedCh);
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

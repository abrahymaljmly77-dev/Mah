/* Al-Munir Owner Window: Compact Collectors, Readings, Debt, Statements & Discounts */
(function (global) {
  'use strict';

  let _viewScreen = 'menu'; // 'menu' | 'readings_summary' | 'summary' | 'overdue' | 'unread' | 'payments' | 'readings'
  let _subTab = 'readings_summary'; // 'readings_summary' | 'summary' | 'overdue' | 'unread' | 'payments' | 'readings'
  let _quickRange = 'month'; // 'today' | 'yesterday' | 'week' | 'this_week' | 'last30' | 'month' | 'prev_month' | 'quarter' | 'year' | 'all' | 'month_pick' | 'custom'
  let _initialized = false;
  let _saveDiscountLock = false;
  let _stmtState = { customerId: '', from: '', to: '' };
  let _sortCol = 'total'; // 'total' | 'count' | 'name'
  let _sortDir = 'desc'; // 'desc' | 'asc'
  let _showZero = false;
  let _drillCollector = ''; // '' or actor key when tapped inside summary / readings_summary
  let _menuBound = false;
  let _debtShowResults = false;
  let _debtGroups = new Set(['1', '2', '3', '4', 'none']); // 'none' = غير مصنّف
  let _debtCycle = ''; // '' = الكل, otherwise 'YYYY-MM'
  let _debtCustomerId = ''; // '' = لم يتم الاختيار
  let _debtStatusActive = true;
  let _debtStatusClosed = false;
  const OR_STATE_KEY = 'almunir_or_period_v1';

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));

  const jsStr = (v) =>
    JSON.stringify(String(v ?? ''))
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '\\u003c');

  const cents = (n) => {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round((v + Number.EPSILON) * 100) : 0;
  };
  const fromCents = (c) => Number(c || 0) / 100;
  const sumCents = (arr, pick) => arr.reduce((s, x) => s + cents(pick(x)), 0);
  const moneyFmt = (n) =>
    (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' ريال';
  const numFmt = (n) =>
    (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  const isDiscount = (p) => String(p?.method || '').trim() === 'خصم';

  const normGroup = (v) => {
    const s = String(v ?? '').trim();
    return ['1', '2', '3', '4'].includes(s) ? s : '';
  };

  const pad2 = (n) => String(n).padStart(2, '0');

  const toAsciiDigits = (s) =>
    String(s ?? '')
      .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06F0));

  function normAr(s) {
    return toAsciiDigits(s)
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/[ىئ]/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function matchSearch(haystack, query) {
    if (!query) return true;
    if (typeof global.matchesQuery === 'function') {
      try {
        return Boolean(global.matchesQuery(haystack, query));
      } catch {
        // fallback below
      }
    }
    const h = normAr(haystack);
    const parts = normAr(query).split(' ').filter(Boolean);
    return parts.every((w) => h.includes(w));
  }

  function formatDateObj(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseYmd(s) {
    const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function addDays(ymd, delta) {
    const d = parseYmd(ymd);
    if (!d) return ymd;
    d.setDate(d.getDate() + delta);
    return formatDateObj(d);
  }

  function daysBetweenInclusive(from, to) {
    const a = parseYmd(from);
    const b = parseYmd(to);
    if (!a || !b) return 0;
    const msA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const msB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round(Math.abs(msB - msA) / 86400000) + 1;
  }

  function monthRangeOf(year, month1to12) {
    const d = new Date(year, month1to12 - 1, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const last = new Date(y, m, 0).getDate();
    return {
      ym: `${y}-${pad2(m)}`,
      from: `${y}-${pad2(m)}-01`,
      to: `${y}-${pad2(m)}-${pad2(last)}`,
    };
  }

  function isFullMonthRange(from, to) {
    if (!from || !to) return false;
    const a = parseYmd(from);
    const b = parseYmd(to);
    if (!a || !b) return false;
    if (a.getFullYear() !== b.getFullYear() || a.getMonth() !== b.getMonth()) return false;
    const last = new Date(a.getFullYear(), a.getMonth() + 1, 0).getDate();
    return a.getDate() === 1 && b.getDate() === last;
  }

  function isFullYearRange(from, to) {
    return /^\d{4}-01-01$/.test(from) && /^\d{4}-12-31$/.test(to) && from.slice(0, 4) === to.slice(0, 4);
  }

  function arabicDaysLabel(n) {
    if (!n || n < 1) return '';
    if (n === 1) return 'يوم واحد';
    if (n === 2) return 'يومان';
    if (n >= 3 && n <= 10) return `${n} أيام`;
    return `${n} يوماً`;
  }

  function arabicWeekday(ymd) {
    const d = parseYmd(ymd);
    if (!d) return '';
    const days = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    return days[d.getDay()] || '';
  }

  function arabicMonthLabel(ym) {
    const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) return ym || '';
    const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    const idx = Number(m[2]) - 1;
    return months[idx] ? `${months[idx]} ${m[1]}` : ym;
  }

  function localDay(offsetDays = 0) {
    const d = new Date();
    if (offsetDays) d.setDate(d.getDate() + offsetDays);
    return formatDateObj(d);
  }

  function thisArabicWeekStart() {
    // Arabic work-week starting Saturday (getDay() === 6)
    const d = new Date();
    const diff = (d.getDay() + 1) % 7; // Sat->0, Sun->1, ..., Fri->6
    d.setDate(d.getDate() - diff);
    return formatDateObj(d);
  }

  function prevMonthRange() {
    const d = new Date();
    return monthRangeOf(d.getFullYear(), d.getMonth());
  }

  function normDateStr(raw) {
    const dt = toAsciiDigits(raw).trim();
    if (!dt) return '';
    const iso = dt.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (iso) return `${iso[1]}-${pad2(iso[2])}-${pad2(iso[3])}`;
    const slashYmd = dt.match(/^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})/);
    if (slashYmd) return `${slashYmd[1]}-${pad2(slashYmd[2])}-${pad2(slashYmd[3])}`;
    const dmy = dt.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
    if (dmy) return `${dmy[3]}-${pad2(dmy[2])}-${pad2(dmy[1])}`;
    return dt;
  }

  function billDateOf(b) {
    const normalized = normDateStr(b?.date);
    if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return normalized;
    const cy = toAsciiDigits(b?.cycle).trim();
    if (/^\d{4}-\d{2}$/.test(cy)) return cy + '-01';
    return normalized;
  }

  function billCycleOf(b) {
    const cy = toAsciiDigits(b?.cycle).trim();
    if (/^\d{4}-\d{2}$/.test(cy)) return cy;
    const dt = billDateOf(b);
    return /^\d{4}-\d{2}/.test(dt) ? dt.slice(0, 7) : '';
  }

  function payDateOf(p) {
    return normDateStr(p?.date);
  }

  const PRESET_TITLES = {
    today: 'اليوم',
    yesterday: 'أمس',
    week: 'آخر 7 أيام',
    this_week: 'هذا الأسبوع',
    last30: 'آخر 30 يوماً',
    month: 'هذا الشهر',
    prev_month: 'الشهر الماضي',
    quarter: 'آخر 3 أشهر',
    year: 'هذه السنة',
    all: 'جميع الفترات',
  };

  function savePeriodState() {
    try {
      const f = document.getElementById('orFrom')?.value || '';
      const t = document.getElementById('orTo')?.value || '';
      const dm = document.getElementById('orDateMode')?.value || 'date';
      sessionStorage.setItem(OR_STATE_KEY, JSON.stringify({ mode: _quickRange, from: f, to: t, dateMode: dm }));
    } catch {
      // ignore storage errors
    }
  }

  function readPeriodState() {
    try {
      const raw = sessionStorage.getItem(OR_STATE_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      return obj && typeof obj === 'object' ? obj : null;
    } catch {
      return null;
    }
  }

  function syncQuickBarUI(from, to) {
    document.querySelectorAll('#orQuickBar button').forEach((b) => {
      b.classList.toggle('active', b.dataset.orq === _quickRange);
    });
    const mEl = document.getElementById('orMonth');
    if (mEl) {
      if (isFullMonthRange(from, to)) {
        mEl.value = from.slice(0, 7);
      } else if (_quickRange === 'month' && from && /^\d{4}-\d{2}-01$/.test(from)) {
        mEl.value = from.slice(0, 7);
      } else {
        mEl.value = '';
      }
    }
  }

  function initialsOf(name, code) {
    if (typeof global.deriveCollectorInitials === 'function') {
      return global.deriveCollectorInitials(name, code, 'MN');
    }
    const clean = String(code || '').replace(/[^a-zA-Z]/g, '').toUpperCase();
    return (clean + 'MN').slice(0, 2);
  }

  function tableHtml(headers, rows, footerRow, rowAttrFn) {
    const foot = footerRow
      ? `<tfoot><tr>${footerRow.map((c) => `<td>${c}</td>`).join('')}</tr></tfoot>`
      : '';
    return `<div class="tablewrap ruled-table"><table class="or-table"><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => {
      const attrs = typeof rowAttrFn === 'function' ? ` ${rowAttrFn(r, i) || ''}` : '';
      return `<tr${attrs}>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`;
    }).join('')}</tbody>${foot}</table></div>`;
  }

  function memberDisplayName(m) {
    if (!m) return '';
    if (m.displayName) return String(m.displayName).trim();
    const em = String(m.email || '');
    if (em && !em.endsWith('@almunir-staff.app')) return em.split('@')[0];
    return 'موظف';
  }

  function resolveActor(uid, explicitName, explicitCode, explicitGroup, cust, mMap) {
    const m = uid ? mMap.get(String(uid)) : null;
    const name = String(explicitName || memberDisplayName(m) || '').trim();
    const code = (name || explicitCode || m?.collectorCode)
      ? initialsOf(name, explicitCode || m?.collectorCode || '')
      : '';
    const group = normGroup(explicitGroup || cust?.group || m?.assignedGroup || '');
    const key = uid
      ? `u:${uid}`
      : (code ? `c:${code}` : (name ? `n:${name}` : 'unassigned'));
    return {
      key,
      uid: uid ? String(uid) : '',
      name: name || (code ? `محصّل ${code}` : 'الإدارة / محلي'),
      code: code || '—',
      group,
      assignedGroup: normGroup(m?.assignedGroup || ''),
      role: m?.role || '',
    };
  }

  function ensureDefaults() {
    if (_initialized) return;
    _initialized = true;
    const fEl = document.getElementById('orFrom');
    const tEl = document.getElementById('orTo');
    const dmEl = document.getElementById('orDateMode');
    const saved = readPeriodState();
    if (saved && typeof saved.mode === 'string') {
      _quickRange = saved.mode || 'month';
      if (dmEl && (saved.dateMode === 'date' || saved.dateMode === 'cycle')) {
        dmEl.value = saved.dateMode;
      }
      if (saved.mode === 'all') {
        if (fEl) fEl.value = '';
        if (tEl) tEl.value = '';
      } else if (saved.from || saved.to) {
        if (fEl) fEl.value = saved.from || '';
        if (tEl) tEl.value = saved.to || '';
      } else {
        const today = localDay();
        if (fEl) fEl.value = today.slice(0, 7) + '-01';
        if (tEl) tEl.value = today;
      }
      syncQuickBarUI(fEl?.value || '', tEl?.value || '');
      return;
    }
    const today = localDay();
    if (fEl && !fEl.value) fEl.value = today.slice(0, 7) + '-01';
    if (tEl && !tEl.value) tEl.value = today;
    syncQuickBarUI(fEl?.value || '', tEl?.value || '');
  }

  function computeQuickDates(mode) {
    const today = localDay();
    const now = new Date();
    if (mode === 'today') return { from: today, to: today };
    if (mode === 'yesterday') {
      const y = localDay(-1);
      return { from: y, to: y };
    }
    if (mode === 'week') return { from: localDay(-6), to: today };
    if (mode === 'this_week') return { from: thisArabicWeekStart(), to: today };
    if (mode === 'last30') return { from: localDay(-29), to: today };
    if (mode === 'month') return { from: today.slice(0, 7) + '-01', to: today };
    if (mode === 'prev_month') return prevMonthRange();
    if (mode === 'quarter') {
      const r = monthRangeOf(now.getFullYear(), now.getMonth() - 1);
      return { from: r.from, to: today };
    }
    if (mode === 'year') return { from: `${now.getFullYear()}-01-01`, to: today };
    if (mode === 'all') return { from: '', to: '' };
    return { from: today.slice(0, 7) + '-01', to: today };
  }

  function setQuickRange(mode) {
    _initialized = true;
    _quickRange = mode || 'month';
    const fEl = document.getElementById('orFrom');
    const tEl = document.getElementById('orTo');
    const rng = computeQuickDates(_quickRange);
    if (fEl) fEl.value = rng.from;
    if (tEl) tEl.value = rng.to;
    syncQuickBarUI(rng.from, rng.to);
    savePeriodState();
    render();
  }

  function onMonthPick(ym) {
    _initialized = true;
    const fEl = document.getElementById('orFrom');
    const tEl = document.getElementById('orTo');
    const clean = toAsciiDigits(ym).trim();
    if (!/^\d{4}-\d{2}$/.test(clean)) {
      setQuickRange('all');
      return;
    }
    const [y, m] = clean.split('-').map(Number);
    const r = monthRangeOf(y, m);
    const curYm = localDay().slice(0, 7);
    const pmYm = prevMonthRange().ym;
    _quickRange = clean === curYm ? 'month' : (clean === pmYm ? 'prev_month' : 'month_pick');
    if (fEl) fEl.value = r.from;
    if (tEl) tEl.value = r.to;
    syncQuickBarUI(r.from, r.to);
    savePeriodState();
    render();
  }

  function shiftPeriod(dir) {
    _initialized = true;
    const step = dir >= 0 ? 1 : -1;
    const fEl = document.getElementById('orFrom');
    const tEl = document.getElementById('orTo');
    let from = fEl?.value || '';
    let to = tEl?.value || '';
    const today = localDay();

    if (!from && !to) {
      const now = new Date();
      const r = monthRangeOf(now.getFullYear(), now.getMonth() + 1 + (step < 0 ? -1 : 0));
      from = r.from;
      to = r.to;
      _quickRange = step < 0 ? 'prev_month' : 'month';
    } else if (from && !to) {
      from = addDays(from, step * 30);
      _quickRange = 'custom';
    } else if (!from && to) {
      to = addDays(to, step * 30);
      _quickRange = 'custom';
    } else {
      if (from > to) {
        const tmp = from;
        from = to;
        to = tmp;
      }
      const a = parseYmd(from);
      if (isFullYearRange(from, to) || _quickRange === 'year') {
        const ny = a.getFullYear() + step;
        from = `${ny}-01-01`;
        to = `${ny}-12-31`;
        _quickRange = ny === new Date().getFullYear() ? 'year' : 'custom';
      } else if (
        isFullMonthRange(from, to) ||
        ((_quickRange === 'month' || _quickRange === 'prev_month' || _quickRange === 'month_pick') && a && a.getDate() === 1)
      ) {
        const r = monthRangeOf(a.getFullYear(), a.getMonth() + 1 + step);
        from = r.from;
        to = r.to;
        const curYm = today.slice(0, 7);
        const pmYm = prevMonthRange().ym;
        _quickRange = r.ym === curYm ? 'month' : (r.ym === pmYm ? 'prev_month' : 'month_pick');
      } else if (from === to) {
        const nd = addDays(from, step);
        from = nd;
        to = nd;
        _quickRange = nd === today ? 'today' : (nd === localDay(-1) ? 'yesterday' : 'custom');
      } else {
        const span = daysBetweenInclusive(from, to);
        from = addDays(from, step * span);
        to = addDays(to, step * span);
        _quickRange = 'custom';
      }
    }

    if (fEl) fEl.value = from;
    if (tEl) tEl.value = to;
    syncQuickBarUI(from, to);
    savePeriodState();
    render();
  }

  function resetFilters() {
    const colSel = document.getElementById('orCollector');
    const grpSel = document.getElementById('orGroup');
    const pkSel = document.getElementById('orPayKind');
    const dmSel = document.getElementById('orDateMode');
    const qEl = document.getElementById('orSearch');
    const zEl = document.getElementById('orShowZero');
    if (colSel) colSel.value = 'all';
    if (grpSel) grpSel.value = 'all';
    if (pkSel) pkSel.value = 'all';
    if (dmSel) dmSel.value = 'date';
    if (qEl) qEl.value = '';
    if (zEl) zEl.checked = false;
    _showZero = false;
    _drillCollector = '';
    _sortCol = 'total';
    _sortDir = 'desc';
    closeReportMenu();
    setQuickRange('month');
  }

  function showMenu() {
    _viewScreen = 'menu';
    _drillCollector = '';
    _debtShowResults = false;
    closeReportMenu();
    render({ force: true });
  }

  function openReportScreen(screen) {
    _subTab = screen || 'readings_summary';
    _viewScreen = _subTab;
    _drillCollector = '';
    _debtShowResults = _subTab === 'overdue' ? false : true;
    const sel = document.getElementById('orCollector');
    if (sel) sel.value = 'all';
    closeReportMenu();
    render({ force: true });
  }

  function backToDebtFilter() {
    _drillCollector = '';
    _debtShowResults = false;
    const sel = document.getElementById('orCollector');
    if (sel) sel.value = 'all';
    render({ force: true });
  }

  function showDebtReport() {
    syncDebtDatesFromPanel();
    _subTab = 'overdue';
    _viewScreen = 'overdue';
    _drillCollector = '';
    _debtShowResults = true;
    render({ force: true });
  }

  function syncDebtDatesFromPanel() {
    const df = document.getElementById('orDebtFrom');
    const dt = document.getElementById('orDebtTo');
    const f = document.getElementById('orFrom');
    const t = document.getElementById('orTo');
    if (df && f) f.value = df.value;
    if (dt && t) t.value = dt.value;
    _initialized = true;
    _quickRange = (!f?.value && !t?.value) ? 'all' : 'custom';
    savePeriodState();
  }

  function onDebtStatusChange() {
    const actEl = document.getElementById('orDebtStatusActive');
    const clsEl = document.getElementById('orDebtStatusClosed');
    _debtStatusActive = actEl ? Boolean(actEl.checked) : true;
    _debtStatusClosed = clsEl ? Boolean(clsEl.checked) : false;
    if (_debtShowResults) render({ force: true });
  }

  function resetDebtFilters() {
    _debtGroups = new Set(['1', '2', '3', '4', 'none']);
    _debtCycle = '';
    _debtCustomerId = '';
    _debtStatusActive = true;
    _debtStatusClosed = false;
    _drillCollector = '';
    const actEl = document.getElementById('orDebtStatusActive');
    const clsEl = document.getElementById('orDebtStatusClosed');
    if (actEl) actEl.checked = true;
    if (clsEl) clsEl.checked = false;
    _quickRange = 'month';
    const rng = computeQuickDates('month');
    const f = document.getElementById('orFrom');
    const t = document.getElementById('orTo');
    const df = document.getElementById('orDebtFrom');
    const dt = document.getElementById('orDebtTo');
    if (f) f.value = rng.from;
    if (t) t.value = rng.to;
    if (df) df.value = rng.from;
    if (dt) dt.value = rng.to;
    savePeriodState();
    syncDebtFilterLabels();
    if (_debtShowResults) render({ force: true });
  }

  function formatDebtGroupsLabel() {
    const allKeys = ['1', '2', '3', '4', 'none'];
    if (_debtGroups.size === 0 || allKeys.every((k) => _debtGroups.has(k))) return 'الكل';
    const numbered = ['1', '2', '3', '4'].filter((k) => _debtGroups.has(k));
    if (_debtGroups.has('none')) numbered.push('غير مصنّف');
    return numbered.join(' , ') || 'بدون';
  }

  function syncDebtFilterLabels() {
    const df = document.getElementById('orDebtFrom');
    const dt = document.getElementById('orDebtTo');
    const f = document.getElementById('orFrom');
    const t = document.getElementById('orTo');
    if (df && f && df.value !== f.value) df.value = f.value;
    if (dt && t && dt.value !== t.value) dt.value = t.value;

    const grpEl = document.getElementById('orDebtGroupsText');
    if (grpEl) grpEl.textContent = formatDebtGroupsLabel();

    const cycEl = document.getElementById('orDebtCycleText');
    if (cycEl) cycEl.textContent = _debtCycle ? arabicMonthLabel(_debtCycle) : 'الكل';

    const custEl = document.getElementById('orDebtCustomerText');
    if (custEl) {
      const s = _debtCustomerId ? (global.D?.customers || []).find((x) => String(x.id) === String(_debtCustomerId)) : null;
      custEl.textContent = s ? s.name : 'لم يتم الاختيار';
      custEl.classList.toggle('is-empty', !s);
    }
    const actEl = document.getElementById('orDebtStatusActive');
    const clsEl = document.getElementById('orDebtStatusClosed');
    if (actEl) actEl.checked = _debtStatusActive;
    if (clsEl) clsEl.checked = _debtStatusClosed;
  }

  function openDebtGroupsModal() {
    const opts = [
      { key: '1', label: 'مجموعة 1' },
      { key: '2', label: 'مجموعة 2' },
      { key: '3', label: 'مجموعة 3' },
      { key: '4', label: 'مجموعة 4' },
      { key: 'none', label: 'غير مصنّف' },
    ];
    const allChecked = opts.every((o) => _debtGroups.has(o.key));
    const html = `
      <div class="or-pick-list">
        <label class="or-pick-opt">
          <span><b>تحديد كل المجموعات</b></span>
          <input type="checkbox" id="orGrpAllCb" ${allChecked ? 'checked' : ''} onchange="document.querySelectorAll('.or-grp-cb').forEach(c=>{c.checked=this.checked})">
        </label>
        ${opts.map((o) => `<label class="or-pick-opt">
          <span>${esc(o.label)}</span>
          <input type="checkbox" class="or-grp-cb" value="${esc(o.key)}" ${_debtGroups.has(o.key) ? 'checked' : ''}>
        </label>`).join('')}
      </div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="good" onclick="AlmunirOwnerReports._applyDebtGroupsModal()">موافق</button>
        <button type="button" class="secondary" onclick="closeModal()">إلغاء</button>
      </div>
    `;
    global.openModal?.('اختر المجموعات', html);
  }

  function _applyDebtGroupsModal() {
    const cbs = Array.from(document.querySelectorAll('.or-grp-cb'));
    const next = new Set(cbs.filter((c) => c.checked).map((c) => c.value));
    _debtGroups = next;
    global.closeModal?.();
    syncDebtFilterLabels();
  }

  function openDebtCycleModal() {
    const bills = global.D?.bills || [];
    const set = new Set();
    const curYm = localDay().slice(0, 7);
    if (curYm) set.add(curYm);
    for (const b of bills) {
      const cy = billCycleOf(b);
      if (cy) set.add(cy);
    }
    const cycles = Array.from(set).sort((a, b) => b.localeCompare(a));
    const html = `
      <div class="or-pick-list">
        <button type="button" class="or-pick-opt" onclick="AlmunirOwnerReports._pickDebtCycle('')" style="justify-content:space-between">
          <span><b>الكل (جميع الدورات)</b></span>
          <span>${_debtCycle === '' ? '✓' : ''}</span>
        </button>
        ${cycles.map((cy) => `<button type="button" class="or-pick-opt" onclick="AlmunirOwnerReports._pickDebtCycle(${jsStr(cy)})" style="justify-content:space-between">
          <span>${esc(arabicMonthLabel(cy))} <small class="muted num">(${esc(cy)})</small></span>
          <span>${_debtCycle === cy ? '✓' : ''}</span>
        </button>`).join('')}
      </div>
      <div class="actions" style="margin-top:10px">
        <button type="button" class="secondary" onclick="closeModal()">إغلاق</button>
      </div>
    `;
    global.openModal?.('اختر الدور', html);
  }

  function _pickDebtCycle(cy) {
    _debtCycle = cy || '';
    global.closeModal?.();
    syncDebtFilterLabels();
  }

  function openDebtCustomerModal() {
    const html = `
      <label for="orDebtCustSearch">بحث عن مشترك (الاسم / العداد / الهاتف)</label>
      <input id="orDebtCustSearch" type="search" aria-label="بحث عن مشترك" oninput="AlmunirOwnerReports._filterDebtCustList()" autocomplete="off" style="margin-bottom:8px">
      <div id="orDebtCustPickList" class="or-pick-list"></div>
      <div class="actions" style="margin-top:10px">
        <button type="button" class="secondary" onclick="closeModal()">إغلاق</button>
      </div>
    `;
    global.openModal?.('اختر المشترك', html);
    _filterDebtCustList();
    setTimeout(() => document.getElementById('orDebtCustSearch')?.focus(), 40);
  }

  function _filterDebtCustList() {
    const wrap = document.getElementById('orDebtCustPickList');
    if (!wrap) return;
    const q = (document.getElementById('orDebtCustSearch')?.value || '').trim();
    const list = getSortedCustomers();
    const filtered = q
      ? list.filter((s) => matchSearch(`${s.name || ''} ${s.meterNo || ''} ${s.phone || ''} ${s.accountNo || ''} ${s.address || ''}`, q))
      : list;
    const clearRow = `<button type="button" class="or-pick-opt" onclick="AlmunirOwnerReports._pickDebtCustomer('')" style="justify-content:space-between">
      <span><b>لم يتم الاختيار (جميع المشتركين)</b></span>
      <span>${!_debtCustomerId ? '✓' : ''}</span>
    </button>`;
    const rows = filtered.slice(0, 120).map((s) => {
      const g = normGroup(s.group);
      return `<button type="button" class="or-pick-opt" onclick="AlmunirOwnerReports._pickDebtCustomer(${jsStr(s.id)})" style="justify-content:space-between">
        <span>${esc(s.name)}${g ? ` <small class="muted">· م${esc(g)}</small>` : ''}</span>
        <span class="num ${(Number(s.balance) || 0) > 0 ? 'red' : 'green'}">${esc(numFmt(s.balance))}</span>
      </button>`;
    }).join('');
    wrap.innerHTML = clearRow + (rows || '<div class="empty">لا توجد نتائج مطابقة.</div>');
  }

  function _pickDebtCustomer(cid) {
    _debtCustomerId = cid ? String(cid) : '';
    global.closeModal?.();
    syncDebtFilterLabels();
  }

  function setSubTab(tab) {
    _subTab = tab || 'readings_summary';
    _viewScreen = _subTab;
    if (_subTab === 'overdue') _debtShowResults = true;
    if (_subTab === 'summary' || _subTab === 'readings_summary' || _subTab === 'overdue') {
      const sel = document.getElementById('orCollector');
      if (_drillCollector && sel && sel.value === _drillCollector) {
        sel.value = 'all';
      }
      _drillCollector = '';
    }
    closeReportMenu();
    document.querySelectorAll('#orSubTabs button, #customersReportTabs button, #cashMergedTabs button[data-ortab]').forEach((b) => {
      const t = b.dataset.ortab;
      const isMatch =
        t === _subTab ||
        (t === 'summary' && _subTab === 'payments') ||
        (t === 'readings_summary' && _subTab === 'readings');
      b.classList.toggle('active', isMatch);
    });
    render();
  }

  function toggleSort(col) {
    if (_sortCol === col) {
      _sortDir = _sortDir === 'desc' ? 'asc' : 'desc';
    } else {
      _sortCol = col;
      _sortDir = col === 'name' ? 'asc' : 'desc';
    }
    render();
  }

  function toggleShowZero(val) {
    _showZero = typeof val === 'boolean' ? val : !_showZero;
    const el = document.getElementById('orShowZero');
    if (el) el.checked = _showZero;
    render();
  }

  function drillIntoCollector(key) {
    _drillCollector = key || '';
    const sel = document.getElementById('orCollector');
    if (sel) sel.value = _drillCollector || 'all';
    closeReportMenu();
    render();
  }

  function handleBackBtn() {
    closeReportMenu();
    if (_drillCollector) {
      _drillCollector = '';
      const sel = document.getElementById('orCollector');
      if (sel) sel.value = 'all';
      render({ force: true });
      return;
    }
    if (_subTab === 'payments') {
      openReportScreen('summary');
      return;
    }
    if (_subTab === 'readings') {
      openReportScreen('readings_summary');
      return;
    }
    if (_subTab === 'overdue' && _debtShowResults) {
      backToDebtFilter();
      return;
    }
    showMenu();
  }

  function toggleAdvFilters(force) {
    const panel = document.getElementById('orAdvPanel');
    const btn = document.getElementById('orAdvToggleBtn');
    if (!panel) return;
    const open = typeof force === 'boolean' ? force : panel.style.display === 'none' || !panel.style.display;
    panel.style.display = open ? 'flex' : 'none';
    if (btn) btn.classList.toggle('is-open', open);
    closeReportMenu();
  }

  function closeReportMenu() {
    const menu = document.getElementById('orReportMenu');
    if (menu) menu.classList.remove('open');
  }

  function toggleReportMenu(ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const menu = document.getElementById('orReportMenu');
    if (!menu) return;
    menu.classList.toggle('open');
  }

  function bindMenuDismiss() {
    if (_menuBound || typeof document === 'undefined' || !document.addEventListener) return;
    _menuBound = true;
    document.addEventListener('click', (e) => {
      const wrap = document.getElementById('orReportWrap');
      if (wrap && !wrap.contains(e.target)) closeReportMenu();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeReportMenu();
    });
  }

  function selectCollector(key) {
    const sel = document.getElementById('orCollector');
    if (sel) sel.value = key || 'all';
    _drillCollector = key && key !== 'all' ? key : '';
    render();
  }

  function openForCollector(key) {
    ensureDefaults();
    const sec = document.getElementById('ownerReports');
    const parentPage = sec?.closest('.page');
    if (parentPage && parentPage.id) {
      if (!parentPage.classList.contains('active')) global.show?.(parentPage.id);
    } else {
      global.show?.('customers');
    }
    setSubTab('summary');
    const sel = document.getElementById('orCollector');
    if (sel) sel.value = key || 'all';
    _drillCollector = key && key !== 'all' ? key : '';
    render();
  }

  function buildDataset() {
    ensureDefaults();
    const D = global.D || { customers: [], bills: [], payments: [], settings: {} };
    const members = global.AlmunirCloudSync?.getMembersList?.() || [];
    const mMap = new Map(members.map((m) => [String(m.uid), m]));
    const customers = D.customers || [];
    const cMap = new Map(customers.map((c) => [String(c.id), c]));

    let from = normDateStr(document.getElementById('orFrom')?.value || '');
    let to = normDateStr(document.getElementById('orTo')?.value || '');
    let swapped = false;
    if (from && to && from > to) {
      const tmp = from;
      from = to;
      to = tmp;
      swapped = true;
    }
    const cf = document.getElementById('orCollector')?.value || 'all';
    const gf = document.getElementById('orGroup')?.value || 'all';
    const payKind = document.getElementById('orPayKind')?.value || 'all'; // 'all' | 'cash' | 'discount'
    const dateMode = document.getElementById('orDateMode')?.value || 'date'; // 'date' | 'cycle'
    const searchQ = (document.getElementById('orSearch')?.value || '').trim();

    const fromYm = from ? from.slice(0, 7) : '';
    const toYm = to ? to.slice(0, 7) : '';

    const inRange = (dt) => {
      if (!from && !to) return true;
      const s = normDateStr(dt);
      if (!s) return false;
      if (from && s < from) return false;
      if (to && s > to) return false;
      return true;
    };

    const billInPeriod = (b) => {
      if (!from && !to) return true;
      if (dateMode === 'cycle') {
        const cy = billCycleOf(b);
        if (!cy) return false;
        if (fromYm && cy < fromYm) return false;
        if (toYm && cy > toYm) return false;
        return true;
      }
      return inRange(billDateOf(b));
    };

    const groupPass = (g) => {
      if (gf === 'all') return true;
      if (gf === 'none') return g === '';
      return g === gf;
    };

    // Collector catalog
    const actorCatalog = new Map();
    for (const m of members) {
      const nm = memberDisplayName(m);
      const cd = initialsOf(nm, m.collectorCode || '');
      const ag = normGroup(m.assignedGroup);
      actorCatalog.set(`u:${m.uid}`, {
        key: `u:${m.uid}`,
        uid: String(m.uid),
        name: nm,
        code: cd,
        assignedGroup: ag,
        role: m.role || '',
      });
    }
    for (const p of D.payments || []) {
      const a = resolveActor(p._updatedBy, p.collectorName, p.collectorCode, p.collectorGroup, cMap.get(String(p.customerId)), mMap);
      if (!actorCatalog.has(a.key)) {
        actorCatalog.set(a.key, {
          key: a.key,
          uid: a.uid,
          name: a.name,
          code: a.code,
          assignedGroup: a.assignedGroup || a.group,
          role: a.role,
        });
      }
    }
    for (const b of D.bills || []) {
      const a = resolveActor(b._updatedBy, '', '', '', cMap.get(String(b.customerId)), mMap);
      if (!actorCatalog.has(a.key)) {
        actorCatalog.set(a.key, {
          key: a.key,
          uid: a.uid,
          name: a.name,
          code: a.code,
          assignedGroup: a.assignedGroup || a.group,
          role: a.role,
        });
      }
    }

    // Payments & discounts in date range + group + kind + optional search
    const paymentsInPeriod = (D.payments || []).filter((p) => {
      if (!inRange(payDateOf(p))) return false;
      if (payKind === 'cash' && isDiscount(p)) return false;
      if (payKind === 'discount' && !isDiscount(p)) return false;
      const c = cMap.get(String(p.customerId));
      const a = resolveActor(p._updatedBy, p.collectorName, p.collectorCode, p.collectorGroup, c, mMap);
      if (!groupPass(a.group)) return false;
      if (searchQ) {
        const hay = `${p.customerName || ''} ${c?.meterNo || ''} ${c?.phone || ''} ${c?.accountNo || ''} ${c?.address || ''} ${p.receipt || ''} ${p.note || ''} ${p.amount ?? ''} ${a.name} ${a.code}`;
        if (!matchSearch(hay, searchQ)) return false;
      }
      return true;
    });

    const filteredAllPayments = cf === 'all'
      ? paymentsInPeriod
      : paymentsInPeriod.filter((p) => {
          const c = cMap.get(String(p.customerId));
          return resolveActor(p._updatedBy, p.collectorName, p.collectorCode, p.collectorGroup, c, mMap).key === cf;
        });

    const filteredCashPayments = filteredAllPayments.filter((p) => !isDiscount(p));
    const filteredDiscounts = filteredAllPayments.filter((p) => isDiscount(p));

    // Readings (bills) in date range (or billing cycle) + group + optional search
    const billsInPeriod = (D.bills || []).filter((b) => {
      if (!billInPeriod(b)) return false;
      const c = cMap.get(String(b.customerId));
      const a = resolveActor(b._updatedBy, '', '', '', c, mMap);
      if (!groupPass(a.group)) return false;
      if (searchQ) {
        const hay = `${b.customerName || ''} ${b.meterNo || c?.meterNo || ''} ${c?.phone || ''} ${c?.accountNo || ''} ${c?.address || ''} ${b.cycle || ''} ${b.amount ?? ''} ${b.units ?? ''} ${a.name} ${a.code}`;
        if (!matchSearch(hay, searchQ)) return false;
      }
      return true;
    });

    const filteredReadings = cf === 'all'
      ? billsInPeriod
      : billsInPeriod.filter((b) => {
          const c = cMap.get(String(b.customerId));
          return resolveActor(b._updatedBy, '', '', '', c, mMap).key === cf;
        });

    const billMatchesDebtCycle = (b) => {
      if (_subTab === 'overdue' && _debtCycle) {
        return billCycleOf(b) === _debtCycle;
      }
      return billInPeriod(b);
    };

    const debtCustomerPass = (s) => {
      if (!s) return false;
      if (_subTab !== 'overdue') return true;
      if (_debtCustomerId && String(s.id) !== String(_debtCustomerId)) return false;
      const gKey = normGroup(s.group) || 'none';
      if (!_debtGroups.has(gKey)) return false;
      const isClosed = String(s.status || '').trim() === 'suspended';
      if (isClosed && !_debtStatusClosed) return false;
      if (!isClosed && !_debtStatusActive) return false;
      return true;
    };

    // Scoped customers (for total overall debt & period debt)
    const selectedActor = cf !== 'all' ? actorCatalog.get(cf) : null;
    const effectiveGroupForCust = gf !== 'all' ? gf : (selectedActor?.assignedGroup || 'all');

    const scopedCustomers = customers.filter((s) => {
      const g = normGroup(s.group);
      if (effectiveGroupForCust === 'none' && g !== '') return false;
      if (['1', '2', '3', '4'].includes(effectiveGroupForCust) && g !== effectiveGroupForCust) return false;
      if (!debtCustomerPass(s)) return false;
      if (searchQ) {
        const hay = `${s.name || ''} ${s.meterNo || ''} ${s.phone || ''} ${s.accountNo || ''} ${s.legacyCode || ''} ${s.address || ''} ${s.balance ?? ''}`;
        if (!matchSearch(hay, searchQ)) return false;
      }
      return true;
    });

    const scopedCustIds = new Set(scopedCustomers.map((s) => String(s.id)));

    // Per-customer period movement (billed, paid+disc, net in [from..to] or selected debt cycle)
    const periodBilledByCustC = new Map();
    const periodPaidByCustC = new Map();
    const periodNetByCustC = new Map();
    for (const b of D.bills || []) {
      const cid = String(b.customerId);
      if (!billMatchesDebtCycle(b)) continue;
      const amtC = cents(b.amount);
      periodBilledByCustC.set(cid, (periodBilledByCustC.get(cid) || 0) + amtC);
      if (scopedCustIds.has(cid)) {
        periodNetByCustC.set(cid, (periodNetByCustC.get(cid) || 0) + amtC);
      }
    }
    for (const p of D.payments || []) {
      const cid = String(p.customerId);
      if (!inRange(payDateOf(p))) continue;
      const amtC = cents(p.amount);
      periodPaidByCustC.set(cid, (periodPaidByCustC.get(cid) || 0) + amtC);
      if (scopedCustIds.has(cid)) {
        periodNetByCustC.set(cid, (periodNetByCustC.get(cid) || 0) - amtC);
      }
    }

    const overdueCustomers = scopedCustomers
      .filter((s) => (Number(s.balance) || 0) > 0)
      .sort((a, b) => (Number(b.balance) || 0) - (Number(a.balance) || 0));

    // Per-collector summary table
    const summaryMap = new Map();
    const ensureRow = (actor) => {
      let row = summaryMap.get(actor.key);
      if (!row) {
        row = {
          key: actor.key,
          name: actor.name,
          code: actor.code || '—',
          role: actor.role || '',
          assignedGroup: normGroup(actor.assignedGroup || ''),
          payCount: 0,
          payTotalC: 0,
          discCount: 0,
          discTotalC: 0,
          readCount: 0,
          readUnits: 0,
          readBilledC: 0,
          groupCustCount: 0,
          groupDebtCount: 0,
          groupDebtC: 0,
          periodDebtC: 0,
          debtBilledC: 0,
          debtPaidC: 0,
          touchedCustIds: new Set(),
          groupCustomers: [],
        };
        summaryMap.set(actor.key, row);
      }
      return row;
    };

    for (const m of members) {
      if (m.role === 'collector') {
        const a = actorCatalog.get(`u:${m.uid}`);
        if (a && groupPass(a.assignedGroup || '')) ensureRow(a);
      }
    }

    for (const p of paymentsInPeriod) {
      const c = cMap.get(String(p.customerId));
      const a = resolveActor(p._updatedBy, p.collectorName, p.collectorCode, p.collectorGroup, c, mMap);
      const row = ensureRow(a);
      if (p.customerId !== undefined && p.customerId !== null) row.touchedCustIds.add(String(p.customerId));
      if (isDiscount(p)) {
        row.discCount++;
        row.discTotalC += cents(p.amount);
      } else {
        row.payCount++;
        row.payTotalC += cents(p.amount);
      }
      if (_subTab === 'overdue' && debtCustomerPass(c)) {
        row.debtPaidC += cents(p.amount);
      }
    }

    for (const b of D.bills || []) {
      if (_subTab === 'overdue' ? !billMatchesDebtCycle(b) : !billsInPeriod.includes(b)) continue;
      if (_subTab === 'overdue') {
        const c = cMap.get(String(b.customerId));
        if (!debtCustomerPass(c)) continue;
        const a = resolveActor(b._updatedBy, '', '', '', c, mMap);
        if (!groupPass(a.group)) continue;
        const row = ensureRow(a);
        row.debtBilledC += cents(b.amount);
      }
    }

    for (const b of billsInPeriod) {
      const c = cMap.get(String(b.customerId));
      const a = resolveActor(b._updatedBy, '', '', '', c, mMap);
      const row = ensureRow(a);
      if (b.customerId !== undefined && b.customerId !== null) row.touchedCustIds.add(String(b.customerId));
      row.readCount++;
      row.readUnits += Number(b.units) || 0;
      row.readBilledC += cents(b.amount);
    }

    // Unread meters in selected range (or current month when viewing 'all')
    const hasRange = Boolean(from || to);
    const activeCycle = (to || from || localDay()).slice(0, 7);
    const readCustIdsForProgress = new Set();
    for (const b of D.bills || []) {
      if (hasRange) {
        if (billInPeriod(b)) readCustIdsForProgress.add(String(b.customerId));
      } else if (billCycleOf(b) === activeCycle || billDateOf(b).startsWith(activeCycle)) {
        readCustIdsForProgress.add(String(b.customerId));
      }
    }
    const activeScopedCustomers = scopedCustomers.filter(
      (s) => String(s.status || '').trim() !== 'suspended'
    );
    const unreadCustomers = activeScopedCustomers.filter(
      (s) => !readCustIdsForProgress.has(String(s.id))
    );

    const hasCollectorMembers = members.some((m) => m.role === 'collector');
    for (const row of summaryMap.values()) {
      const rawGrpCusts = row.assignedGroup
        ? customers.filter((s) => normGroup(s.group) === row.assignedGroup)
        : (!hasCollectorMembers && row.key === 'unassigned'
            ? customers
            : customers.filter((s) => row.touchedCustIds.has(String(s.id)) || (!normGroup(s.group) && row.key === 'unassigned')));
      const grpCusts = _subTab === 'overdue' ? rawGrpCusts.filter(debtCustomerPass) : rawGrpCusts;
      row.groupCustomers = grpCusts;
      const activeGrpCusts = grpCusts.filter(
        (s) => String(s.status || '').trim() !== 'suspended'
      );
      row.groupCustCount = activeGrpCusts.length;
      row.groupReadCount = activeGrpCusts.filter((s) => readCustIdsForProgress.has(String(s.id))).length;
      row.groupUnreadCount = Math.max(0, row.groupCustCount - row.groupReadCount);
      row.readPct = row.groupCustCount > 0 ? Math.round((row.groupReadCount / row.groupCustCount) * 100) : 0;
      const debtors = grpCusts.filter((s) => (Number(s.balance) || 0) > 0);
      row.groupDebtCount = debtors.length;
      row.groupDebtC = sumCents(debtors, (s) => Math.max(0, Number(s.balance) || 0));
      row.periodDebtC = _subTab === 'overdue'
        ? (row.debtBilledC - row.debtPaidC)
        : (row.readBilledC - row.payTotalC - row.discTotalC);
    }

    const summaryRows = Array.from(summaryMap.values()).sort(
      (a, b) => b.payTotalC - a.payTotalC || b.readBilledC - a.readBilledC || a.name.localeCompare(b.name, 'ar')
    );

    const spanDays = from && to ? daysBetweenInclusive(from, to) : 0;
    const periodRangeText = !hasRange
      ? 'جميع الفترات'
      : (from && to
          ? `من ${from} إلى ${to}`
          : (from ? `من ${from} حتى الآن` : `حتى ${to}`));
    let periodLabel = 'جميع الفترات';
    if (hasRange) {
      if (from && to && from === to) {
        periodLabel = from;
      } else if (from && to && isFullMonthRange(from, to)) {
        periodLabel = `${arabicMonthLabel(from.slice(0, 7))} (${from} ← ${to})`;
      } else if (from && to) {
        periodLabel = `من ${from} إلى ${to}`;
      } else if (from) {
        periodLabel = `من ${from} حتى الآن`;
      } else {
        periodLabel = `حتى ${to}`;
      }
    }

    const totalPayC = sumCents(filteredCashPayments, (p) => p.amount);
    const totalDiscC = sumCents(filteredDiscounts, (p) => p.amount);
    const totalUnits = filteredReadings.reduce((s, b) => s + (Number(b.units) || 0), 0);
    const totalBilledC = sumCents(filteredReadings, (b) => b.amount);
    const totalOverdueC = sumCents(overdueCustomers, (c) => Math.max(0, Number(c.balance) || 0));
    const periodDebtC = totalBilledC - totalPayC - totalDiscC;
    const readDoneInScope = Math.max(0, scopedCustomers.length - unreadCustomers.length);
    const readPctInScope = scopedCustomers.length ? Math.round((readDoneInScope / scopedCustomers.length) * 100) : 0;

    return {
      mMap,
      cMap,
      actorCatalog,
      from,
      to,
      swapped,
      spanDays,
      hasRange,
      activeCycle,
      cf,
      gf,
      payKind,
      dateMode,
      searchQ,
      periodLabel,
      periodRangeText,
      selectedActor,
      filteredAllPayments,
      filteredCashPayments,
      filteredDiscounts,
      filteredReadings,
      scopedCustomers,
      unreadCustomers,
      readDoneInScope,
      readPctInScope,
      overdueCustomers,
      periodBilledByCustC,
      periodPaidByCustC,
      periodNetByCustC,
      summaryRows,
      totalPayC,
      totalDiscC,
      totalUnits,
      totalBilledC,
      totalOverdueC,
      periodDebtC,
    };
  }

  function setFooterBar(rightHtml, leftHtml) {
    const footEl = document.getElementById('orFooterBar');
    if (!footEl) return;
    footEl.innerHTML = `<div class="or-foot-lbl">${rightHtml}</div><div class="or-foot-val num">${leftHtml}</div>`;
  }

  function sortIndicator(col) {
    if (_sortCol !== col) return '';
    return _sortDir === 'desc' ? ' <span class="or-sort-ico">▾</span>' : ' <span class="or-sort-ico">▴</span>';
  }

  function renderPaymentsDetail(ds, bodyEl, showBackHeader) {
    const backBar = showBackHeader
      ? `<div class="or-drill-bar">
          <button type="button" class="small secondary" onclick="AlmunirOwnerReports.handleBackBtn()">‹ رجوع للمحصلين</button>
          <span class="or-drill-title">${ds.cf !== 'all' && ds.selectedActor ? esc(ds.selectedActor.name) : 'جميع السندات'} <span class="muted num">(${ds.filteredAllPayments.length})</span></span>
        </div>`
      : '';
    const isDiscOnly = ds.payKind === 'discount';
    const footSumC = isDiscOnly ? ds.totalDiscC : ds.totalPayC;
    const footCount = isDiscOnly ? ds.filteredDiscounts.length : ds.filteredCashPayments.length;
    const qTag = ds.searchQ ? ` <span class="or-foot-sub">· بحث «${esc(ds.searchQ)}»</span>` : '';
    const footTitle = ds.cf !== 'all' && ds.selectedActor
      ? `إجمالي ${esc(ds.selectedActor.name)}`
      : (isDiscOnly ? 'إجمالي الخصومات' : 'إجمالي التحصيل');
    setFooterBar(
      `${footTitle} <span class="or-foot-sub num">(${footCount} سند${!isDiscOnly && ds.totalDiscC > 0 ? ` · خصم ${esc(numFmt(fromCents(ds.totalDiscC)))}` : ''})</span>${qTag}`,
      `${esc(numFmt(fromCents(footSumC)))} <span class="or-foot-cur">ريال</span>`
    );

    if (!ds.filteredAllPayments.length) {
      bodyEl.innerHTML = `${backBar}<div class="empty" style="margin:18px 12px">لا توجد سندات تحصيل أو خصومات في الفترة المحددة.</div>`;
      return;
    }
    const rows = ds.filteredAllPayments.map((p) => {
      const c = ds.cMap.get(String(p.customerId));
      const a = resolveActor(p._updatedBy, p.collectorName, p.collectorCode, p.collectorGroup, c, ds.mMap);
      const disc = isDiscount(p);
      return [
        `<span class="num" style="font-weight:700">${esc(p.receipt || '—')}</span>`,
        `<span class="num">${esc(payDateOf(p) || p.date || '—')}</span>`,
        `<b>${esc(p.customerName || '—')}</b>${a.group ? ` <span class="muted">· م${esc(a.group)}</span>` : ''}`,
        `${esc(a.name)}`,
        disc
          ? `<span class="or-disc-lbl">خصم</span>${p.note ? `<div class="muted or-sub">${esc(p.note)}</div>` : ''}`
          : 'نقداً',
        `<b class="${disc ? 'or-disc-lbl' : 'green'} num">${esc(numFmt(p.amount))}</b>`,
        p.balanceAfter !== undefined
          ? `<span class="num ${Number(p.balanceAfter) > 0 ? 'red' : 'green'}">${esc(numFmt(p.balanceAfter))}</span>`
          : '—',
        `<div class="btn-row-act">
          <button type="button" class="small secondary" onclick="AlmunirOwnerReports.openStatementPicker(${jsStr(p.customerId)})">كشف</button>
          ${disc ? '' : `<button type="button" class="small good" onclick="AlmunirTools.openPostReceiptModal(${jsStr(p.id)},false)">رسالة</button>`}
          <button type="button" class="small secondary" onclick="openEditPayment(${jsStr(p.id)})">تعديل</button>
          <button type="button" class="small danger" onclick="deletePayment(${jsStr(p.id)})">حذف</button>
        </div>`,
      ];
    });
    bodyEl.innerHTML = `${backBar}${tableHtml(
      ['السند', 'التاريخ', 'المشترك', 'المحصل', 'النوع', 'المبلغ', 'المتبقي', 'إجراءات'],
      rows,
      null,
      (r, i) => {
        const p = ds.filteredAllPayments[i];
        return p ? `data-pay-id="${esc(String(p.id))}" data-pay-cid="${esc(String(p.customerId || ''))}"` : '';
      }
    )}`;
  }

  function renderReadingsDetail(ds, bodyEl, showBackHeader) {
    const backBar = showBackHeader
      ? `<div class="or-drill-bar">
          <button type="button" class="small secondary" onclick="AlmunirOwnerReports.handleBackBtn()">‹ رجوع للمحصلين</button>
          <span class="or-drill-title">${ds.cf !== 'all' && ds.selectedActor ? esc(ds.selectedActor.name) : 'جميع القراءات'} <span class="muted num">(${ds.filteredReadings.length})</span></span>
        </div>`
      : '';
    const qTagR = ds.searchQ ? ` <span class="or-foot-sub">· بحث «${esc(ds.searchQ)}»</span>` : '';
    const footTitle = ds.cf !== 'all' && ds.selectedActor
      ? `قراءات ${esc(ds.selectedActor.name)}`
      : 'إجمالي القراءات';
    setFooterBar(
      `${footTitle} <span class="or-foot-sub num">(${ds.filteredReadings.length} قراءة · ${esc(numFmt(ds.totalUnits))} K)</span>${qTagR}`,
      `${esc(numFmt(fromCents(ds.totalBilledC)))} <span class="or-foot-cur">ريال</span>`
    );

    if (!ds.filteredReadings.length) {
      bodyEl.innerHTML = `${backBar}<div class="empty" style="margin:18px 12px">لا توجد قراءات مسجلة في الفترة المحددة.</div>`;
      return;
    }
    const rows = ds.filteredReadings.map((b) => {
      const c = ds.cMap.get(String(b.customerId));
      const a = resolveActor(b._updatedBy, '', '', '', c, ds.mMap);
      return [
        `<span class="num">${esc(billDateOf(b) || '—')}</span>`,
        `<b>${esc(b.customerName || '—')}</b>${a.group ? ` <span class="muted">· م${esc(a.group)}</span>` : ''}`,
        `<span class="num">${esc(b.meterNo || c?.meterNo || '—')}</span>`,
        `<span class="num">${numFmt(b.previous)} ← ${numFmt(b.current)}</span>`,
        `<b class="blue num">${numFmt(b.units)} K</b>`,
        `<b class="navy num">${esc(numFmt(b.amount))}</b>`,
        `${esc(a.name)}`,
        `<div class="btn-row-act">
          <button type="button" class="small secondary" onclick="AlmunirOwnerReports.openStatementPicker(${jsStr(b.customerId)})">كشف</button>
          <button type="button" class="small secondary" onclick="openEditBill(${jsStr(b.id)})">تعديل</button>
          <button type="button" class="small" onclick="AlmunirTools.openPostReadingModal(${jsStr(b.id)},false)">تفاصيل القراءة</button>
          <button type="button" class="small good" onclick="sendInvoiceWhatsApp(${jsStr(b.id)})">واتساب</button>
        </div>`,
      ];
    });
    bodyEl.innerHTML = `${backBar}${tableHtml(
      ['التاريخ', 'المشترك', 'العداد', 'السابق ← الحالي', 'الاستهلاك', 'القيمة', 'المحصل', 'إجراءات'],
      rows,
      null,
      (r, i) => {
        const b = ds.filteredReadings[i];
        return b ? `data-card-cid="${esc(String(b.customerId || ''))}" data-bill-id="${esc(String(b.id))}" data-mode="meter"` : '';
      }
    )}`;
  }

  function render(opts) {
    const sec = document.getElementById('ownerReports');
    if (!sec) return;
    if (global.isCollectorMode?.()) return;
    if (!opts?.force) {
      const parentPage = sec.closest('.page');
      if (parentPage && !parentPage.classList.contains('active')) return;
      if (parentPage && parentPage.id === 'cash' && global._cashMergedTab === 'vouchers') return;
    }
    bindMenuDismiss();

    const menuEl = document.getElementById('orMainMenuScreen');
    if (_viewScreen === 'menu') {
      if (menuEl) menuEl.style.display = 'block';
      sec.style.display = 'none';
      return;
    }
    if (menuEl) menuEl.style.display = 'none';
    sec.style.display = 'block';

    const ds = buildDataset();
    syncQuickBarUI(ds.from, ds.to);
    syncDebtFilterLabels();

    const isDebtFilterForm = _subTab === 'overdue' && !_debtShowResults && !_drillCollector;
    const screenTitleEl = document.getElementById('orScreenTitle');
    if (screenTitleEl) {
      const titleMap = {
        readings_summary: 'القراءات',
        readings: 'القراءات',
        summary: 'المحصلين',
        payments: 'المحصلين',
        overdue: 'تقارير المديونية',
        unread: 'عدادات لم تُقرأ',
      };
      screenTitleEl.textContent = titleMap[_subTab] || 'بيانات وتقارير';
    }
    const pdfBtnEl = document.getElementById('orPdfBarBtn');
    const refBtnEl = document.getElementById('orRefreshBarBtn');
    const topFilterEl = document.getElementById('orTopFilterRow');
    const debtPanelEl = document.getElementById('orDebtFilterPanel');
    const debtResBarEl = document.getElementById('orDebtResultsBar');
    const bodyElCheck = document.getElementById('orBody');
    const footElCheck = document.getElementById('orFooterBar');

    if (pdfBtnEl) pdfBtnEl.style.display = isDebtFilterForm ? 'none' : 'inline-flex';
    if (refBtnEl) refBtnEl.style.display = isDebtFilterForm ? 'inline-flex' : 'none';
    if (topFilterEl) topFilterEl.style.display = _subTab === 'overdue' ? 'none' : 'flex';
    if (debtPanelEl) debtPanelEl.style.display = isDebtFilterForm ? 'flex' : 'none';
    if (debtResBarEl) debtResBarEl.style.display = _subTab === 'overdue' && !isDebtFilterForm ? 'flex' : 'none';
    if (bodyElCheck) bodyElCheck.style.display = isDebtFilterForm ? 'none' : 'block';
    if (footElCheck) footElCheck.style.display = isDebtFilterForm ? 'none' : 'flex';

    if (debtResBarEl && _subTab === 'overdue' && !isDebtFilterForm) {
      const sumEl = document.getElementById('orDebtResultsSummary');
      if (sumEl) {
        const bits = [];
        if (ds.from || ds.to) bits.push(`${ds.from || '...'} ← ${ds.to || '...'}`);
        if (formatDebtGroupsLabel() !== 'الكل') bits.push(`م: ${formatDebtGroupsLabel()}`);
        if (_debtCycle) bits.push(arabicMonthLabel(_debtCycle));
        if (_debtCustomerId) {
          const cs = (global.D?.customers || []).find((x) => String(x.id) === String(_debtCustomerId));
          if (cs) bits.push(cs.name);
        }
        const stTxt = _debtStatusActive && _debtStatusClosed ? 'الكل' : (_debtStatusClosed ? 'مغلق' : (_debtStatusActive ? 'شغال' : 'بدون'));
        bits.push(`الحالة: ${stTxt}`);
        sumEl.innerHTML = `<b>الفلاتر:</b> ${esc(bits.join(' · '))}`;
      }
    }

    // Update active period indicator badge (shown inside advanced panel + workspace header)
    const presetTitle = PRESET_TITLES[_quickRange] || (_quickRange === 'month_pick' && ds.from ? arabicMonthLabel(ds.from.slice(0, 7)) : 'فترة مخصصة');
    const scopeLabelEl = document.getElementById('orActiveScopeLabel');
    if (scopeLabelEl) {
      const rangeMeta = !ds.hasRange
        ? 'جميع الفترات'
        : (ds.from && ds.to && ds.from === ds.to
            ? `${presetTitle} (${ds.from})`
            : `${presetTitle} · ${ds.from || 'البداية'} ← ${ds.to || 'الآن'}`);
      const subBits = [rangeMeta];
      if (ds.gf !== 'all') subBits.push(ds.gf === 'none' ? 'غير مصنّف' : `مجموعة ${ds.gf}`);
      if (ds.cf !== 'all' && ds.selectedActor) subBits.push(ds.selectedActor.name);
      scopeLabelEl.textContent = subBits.join(' · ');
    }

    const badgeEl = document.getElementById('orPeriodBadge');
    if (badgeEl) {
      let mainTxt = '';
      if (!ds.hasRange) {
        mainTxt = '<b>جميع الفترات</b> <span class="muted">· كل السجلات</span>';
      } else if (ds.from && ds.to && ds.from === ds.to) {
        const wd = arabicWeekday(ds.from);
        mainTxt = `<b>${esc(presetTitle)}</b> · ${wd ? esc(wd) + ' ' : ''}<span class="num">${esc(ds.from)}</span> <span class="muted">(يوم واحد)</span>`;
      } else if (ds.from && ds.to) {
        mainTxt = `<b>${esc(presetTitle)}</b> · <span class="num">${esc(ds.from)}</span> ← <span class="num">${esc(ds.to)}</span> <span class="muted">(${esc(arabicDaysLabel(ds.spanDays))})</span>`;
      } else {
        mainTxt = `<b>${esc(ds.periodLabel)}</b>`;
      }
      const extras = [];
      if (ds.dateMode === 'cycle') extras.push('القراءات حسب دورة الفاتورة');
      if (ds.payKind === 'cash') extras.push('تحصيل نقدي فقط');
      if (ds.payKind === 'discount') extras.push('خصومات فقط');
      if (ds.gf !== 'all') extras.push(ds.gf === 'none' ? 'غير مصنّف' : `مجموعة ${ds.gf}`);
      if (ds.searchQ) extras.push(`بحث: «${ds.searchQ}»`);
      if (ds.swapped) extras.push('تم ترتيب التاريخين تلقائياً');
      badgeEl.innerHTML = mainTxt + (extras.length ? ` <span class="muted" style="font-size:11px">· ${esc(extras.join(' · '))}</span>` : '');
    }

    // Highlight active-filter indicator dot on filter button
    const advBtn = document.getElementById('orAdvToggleBtn');
    if (advBtn) {
      const hasAdv = ds.gf !== 'all' || ds.payKind !== 'all' || ds.dateMode === 'cycle' || Boolean(ds.searchQ) || _showZero;
      advBtn.classList.toggle('has-filter', hasAdv);
    }

    // Sync collector select options
    const colSel = document.getElementById('orCollector');
    if (colSel) {
      const prev = colSel.value || 'all';
      const opts = Array.from(ds.actorCatalog.values()).sort(
        (a, b) =>
          (a.key === 'unassigned' ? 1 : 0) - (b.key === 'unassigned' ? 1 : 0) ||
          (a.role === 'collector' ? 0 : 1) - (b.role === 'collector' ? 0 : 1) ||
          a.name.localeCompare(b.name, 'ar')
      );
      colSel.innerHTML =
        '<option value="all">جميع المتحصلين</option>' +
        opts
          .map((o) => {
            const lbl = `${o.code && o.code !== '—' ? `${o.code} · ` : ''}${o.name}${o.assignedGroup ? ` (م${o.assignedGroup})` : ''}`;
            return `<option value="${esc(o.key)}" ${o.key === prev ? 'selected' : ''}>${esc(lbl)}</option>`;
          })
          .join('');
      if (prev !== 'all' && !ds.actorCatalog.has(prev)) {
        colSel.value = 'all';
        _drillCollector = '';
      }
    }

    // Keep optional legacy #orKpis hidden/synced if present in tests
    const kpiEl = document.getElementById('orKpis');
    if (kpiEl) {
      kpiEl.innerHTML = '';
      kpiEl.style.display = 'none';
    }

    // Render unified 4-column executive summary KPI strip (#orSummaryStrip): القراءات -> التحصيل -> المديونية -> التغطية
    const summaryStrip = document.getElementById('orSummaryStrip');
    if (summaryStrip) {
      const allCust = global.D?.customers || [];
      const suspCount = allCust.filter((s) => typeof global.isCustomerSuspended === 'function' ? global.isCustomerSuspended(s) : String(s?.status || '') === 'suspended').length;
      const activeCust = Math.max(0, allCust.length - suspCount);
      const readPctTone = ds.unreadCustomers.length === 0 && ds.scopedCustomers.length > 0 ? 'tone-green' : (ds.readPctInScope < 50 ? 'tone-amber' : 'tone-blue');
      const debtPrimaryC = ds.hasRange ? ds.periodDebtC : ds.totalOverdueC;
      const debtTone = ds.hasRange ? (ds.periodDebtC > 0 ? 'tone-red' : 'tone-green') : (ds.totalOverdueC > 0 ? 'tone-red' : 'tone-green');
      const debtSign = ds.hasRange && ds.periodDebtC > 0 ? '+' : '';
      summaryStrip.innerHTML = `
        <div class="kpi-card tone-blue clickable" onclick="AlmunirOwnerReports.setSubTab('readings_summary')">
          <small>القراءات (${esc(ds.periodRangeText)})</small>
          <strong><span class="num">${esc(numFmt(fromCents(ds.totalBilledC)))}</span><span class="kpi-val-unit">ريال</span></strong>
          <div class="kpi-note">${numFmt(ds.filteredReadings.length)} قراءة · ${esc(numFmt(ds.totalUnits))} K</div>
        </div>
        <div class="kpi-card tone-green clickable" onclick="AlmunirOwnerReports.setSubTab('summary')">
          <small>التحصيل (${esc(ds.periodRangeText)})</small>
          <strong><span class="num">${esc(numFmt(fromCents(ds.totalPayC)))}</span><span class="kpi-val-unit">ريال</span></strong>
          <div class="kpi-note">${numFmt(ds.filteredCashPayments.length)} سند${ds.totalDiscC > 0 ? ` · خصم ${esc(numFmt(fromCents(ds.totalDiscC)))}` : ''}</div>
        </div>
        <div class="kpi-card ${debtTone} clickable" onclick="AlmunirOwnerReports.setSubTab('overdue')">
          <small>المديونية (${esc(ds.hasRange ? ds.periodRangeText : 'الإجمالية')})</small>
          <strong><span class="num">${debtSign}${esc(numFmt(fromCents(debtPrimaryC)))}</span><span class="kpi-val-unit">ريال</span></strong>
          <div class="kpi-note">القائم: ${esc(numFmt(fromCents(ds.totalOverdueC)))} ريال · ${numFmt(ds.overdueCustomers.length)} مشترك</div>
        </div>
        <div class="kpi-card ${readPctTone} clickable" onclick="AlmunirOwnerReports.setSubTab('unread')">
          <small>تغطية القراءات والمشتركين</small>
          <strong><span class="num">${ds.readPctInScope}%</span></strong>
          <div class="kpi-note">قُرئت ${numFmt(ds.readDoneInScope)} · متبقي ${numFmt(ds.unreadCustomers.length)} · المشتركون ${numFmt(allCust.length)} (${numFmt(activeCust)} مفعّل)</div>
        </div>
      `;
    }

    const bannerEl = document.getElementById('orPeriodBanner');
    if (bannerEl) {
      const reportTitleMap = {
        readings_summary: 'القراءات',
        summary: ds.payKind === 'discount' ? 'الخصومات' : 'التحصيل',
        overdue: 'المديونية',
        unread: 'عدادات لم تُقرأ',
        payments: 'سجل السندات',
        readings: 'سجل القراءات',
      };
      const rTitle = reportTitleMap[_subTab] || 'تقارير المحصلين';
      const isCollectorSummary = (_subTab === 'readings_summary' || _subTab === 'summary' || _subTab === 'overdue') && !(_drillCollector && ds.cf === _drillCollector);
      const actorPart = _drillCollector && ds.cf === _drillCollector && ds.selectedActor
        ? ` — ${esc(ds.selectedActor.name)}`
        : '';
      const rightHint = isCollectorSummary
        ? 'اضغط على اسم المحصل لعرض التفاصيل'
        : (ds.hasRange && ds.spanDays > 0 ? `${esc(arabicDaysLabel(ds.spanDays))}` : '');
      bannerEl.innerHTML = `<span><b>تقارير المحصلين · ${esc(rTitle)}${actorPart}</b> · ${esc(ds.periodRangeText)}</span>${rightHint ? `<span class="or-period-banner-hint">${rightHint}</span>` : ''}`;
    }

    const pageSubEl = document.getElementById('orPageSub');
    if (pageSubEl) {
      const totalC = (global.D?.customers || []).length;
      pageSubEl.textContent = totalC
        ? `${numFmt(totalC)} مشترك مسجل · تقارير المحصلين (القراءات، التحصيل، المديونية) وإدارة ملفات المشتركين`
        : 'تقارير المحصلين (القراءات، التحصيل، المديونية) وإدارة ملفات المشتركين';
    }

    // Update top mode tabs + #customersReportTabs cleanly
    const countMap = {
      summary: ds.payKind === 'discount' ? ds.filteredDiscounts.length : ds.filteredCashPayments.length,
      readings_summary: ds.filteredReadings.length,
      unread: ds.unreadCustomers.length,
      overdue: ds.overdueCustomers.length,
      payments: ds.filteredAllPayments.length,
      readings: ds.filteredReadings.length,
    };
    const cashMergedActive = global._cashMergedTab || 'vouchers';
    document.querySelectorAll('#orSubTabs button, #customersReportTabs button[data-ortab], #cashMergedTabs button[data-ortab]').forEach((b) => {
      const t = b.dataset.ortab;
      const base = b.dataset.label || b.textContent;
      if (!b.dataset.label) b.dataset.label = base;
      const isCusTab = Boolean(b.closest('#customersReportTabs'));
      const isMatch = isCusTab
        ? t === _subTab
        : (t === _subTab ||
           (t === 'summary' && _subTab === 'payments') ||
           (t === 'readings_summary' && _subTab === 'readings'));
      b.innerHTML = `<span>${esc(base)}</span> <span class="or-tab-cnt num">(${numFmt(countMap[t] ?? 0)})</span>`;
      if (b.closest('#cashMergedTabs')) {
        b.classList.toggle('active', cashMergedActive !== 'vouchers' && isMatch);
      } else {
        b.classList.toggle('active', isMatch);
      }
    });
    const qQuick = document.getElementById('orQuickSearch');
    const qAdv = document.getElementById('orSearch');
    if (qQuick && qAdv && qQuick.value !== qAdv.value && document.activeElement !== qQuick) {
      qQuick.value = qAdv.value;
    }
    const qClr = document.getElementById('orQuickSearchClear');
    if (qClr) qClr.style.display = ds.searchQ ? 'inline-flex' : 'none';

    // Update quiet back button title
    const backBtn = document.getElementById('orBackBtn');
    if (backBtn) {
      const isDrilled = Boolean(_drillCollector || _subTab === 'payments' || _subTab === 'readings');
      backBtn.title = isDrilled ? 'العودة لقائمة المحصلين' : 'رجوع';
      backBtn.classList.toggle('is-drill', isDrilled);
    }

    const focusBar = document.getElementById('orFocusBar');
    if (focusBar) {
      const activeChips = [];
      if (ds.cf !== 'all' && ds.selectedActor) activeChips.push(`المحصل: <b>${esc(ds.selectedActor.name)}</b>`);
      if (ds.gf !== 'all') activeChips.push(ds.gf === 'none' ? 'غير مصنّف' : `مجموعة ${esc(ds.gf)}`);
      if (ds.payKind === 'cash') activeChips.push('تحصيل نقدي فقط');
      if (ds.payKind === 'discount') activeChips.push('خصومات فقط');
      if (ds.dateMode === 'cycle') activeChips.push('حسب دورة الفاتورة');
      if (ds.searchQ) activeChips.push(`بحث: «<b>${esc(ds.searchQ)}</b>»`);
      if (activeChips.length) {
        focusBar.style.display = 'flex';
        focusBar.innerHTML = `<span>تصفية نشطة: ${activeChips.join(' · ')}</span><button type="button" class="or-focus-reset" onclick="AlmunirOwnerReports.resetFilters()">مسح التصفية</button>`;
      } else {
        focusBar.style.display = 'none';
        focusBar.innerHTML = '';
      }
    }

    const bodyEl = document.getElementById('orBody');
    if (!bodyEl) return;

    // 1. شاشة المحصلين / التحصيل (3 أعمدة مطابقة للصورة: اسم المحصل | العدد | المجموع)
    if (_subTab === 'summary') {
      if (_drillCollector && ds.cf === _drillCollector) {
        renderPaymentsDetail(ds, bodyEl, true);
        return;
      }
      const isDiscOnly = ds.payKind === 'discount';
      const baseRows = ds.cf !== 'all'
        ? ds.summaryRows.filter((r) => r.key === ds.cf)
        : ds.summaryRows;
      const mapped = baseRows.map((r) => ({
        row: r,
        count: isDiscOnly ? r.discCount : r.payCount,
        totalC: isDiscOnly ? r.discTotalC : r.payTotalC,
        extraDiscC: !isDiscOnly ? r.discTotalC : 0,
        extraDiscCount: !isDiscOnly ? r.discCount : 0,
      }));
      const zeroHidden = mapped.filter((x) => x.count === 0 && x.totalC === 0 && x.extraDiscCount === 0).length;
      const shown = mapped.filter((x) => {
        const hasOps = x.count > 0 || x.totalC > 0 || x.extraDiscCount > 0;
        if (hasOps) return true;
        if (!_showZero) return false;
        if (!ds.searchQ) return true;
        return matchSearch(`${x.row.name || ''} ${x.row.code || ''}`, ds.searchQ);
      });

      shown.sort((a, b) => {
        const mul = _sortDir === 'desc' ? -1 : 1;
        if (_sortCol === 'name') return a.row.name.localeCompare(b.row.name, 'ar') * mul;
        if (_sortCol === 'count') return ((a.count - b.count) || (a.totalC - b.totalC)) * mul;
        return ((a.totalC - b.totalC) || (a.count - b.count)) * mul;
      });

      const grandTotalC = shown.reduce((s, x) => s + x.totalC, 0);

      setFooterBar(
        isDiscOnly ? 'إجمالي الخصومات' : 'إجمالي التحصيل',
        `${esc(numFmt(fromCents(grandTotalC)))} <span class="or-foot-cur">ريال</span>`
      );

      if (!shown.length) {
        bodyEl.innerHTML = `<div class="empty" style="margin:26px 14px">
          <p style="margin:0 0 10px">لا توجد عمليات ${isDiscOnly ? 'خصم' : 'تحصيل'} في هذه الفترة.</p>
          <div class="actions" style="justify-content:center">
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.setQuickRange('all')">عرض كل الفترات</button>
            ${zeroHidden ? `<button type="button" class="small secondary" onclick="AlmunirOwnerReports.toggleShowZero(true)">إظهار كل المحصلين (${zeroHidden})</button>` : ''}
          </div>
        </div>`;
        return;
      }

      const rowsHtml = shown
        .map((x) => {
          const r = x.row;
          return `<tr class="or-clean-row" onclick="AlmunirOwnerReports.drillIntoCollector(${jsStr(r.key)})">
            <td class="or-col-name"><button type="button" class="or-name-link">${esc(r.name)}</button></td>
            <td class="or-col-cnt num">${numFmt(x.count)}</td>
            <td class="or-col-sum num">${esc(numFmt(fromCents(x.totalC)))}</td>
          </tr>`;
        })
        .join('');

      bodyEl.innerHTML = `<table class="or-clean-table" aria-label="تقرير المحصلين">
        <thead>
          <tr>
            <th class="or-col-name" onclick="AlmunirOwnerReports.toggleSort('name')">اسم المحصل${sortIndicator('name')}</th>
            <th class="or-col-cnt" onclick="AlmunirOwnerReports.toggleSort('count')">العدد${sortIndicator('count')}</th>
            <th class="or-col-sum" onclick="AlmunirOwnerReports.toggleSort('total')">المجموع${sortIndicator('total')}</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>`;
      return;
    }

    // 2. شاشة القراءات (3 أعمدة مطابقة للصورة: اسم المحصل | العدد | المجموع بالكيلو + إجمالي القراءات X كيلو)
    if (_subTab === 'readings_summary') {
      if (_drillCollector && ds.cf === _drillCollector) {
        renderReadingsDetail(ds, bodyEl, true);
        return;
      }
      const baseRows = ds.cf !== 'all'
        ? ds.summaryRows.filter((r) => r.key === ds.cf)
        : ds.summaryRows;
      const mapped = baseRows.map((r) => ({
        row: r,
        count: r.readCount,
        units: r.readUnits,
        totalC: r.readBilledC,
      }));
      const zeroHidden = mapped.filter((x) => x.count === 0 && x.totalC === 0 && x.units === 0).length;
      const shown = mapped.filter((x) => {
        if (x.count > 0 || x.totalC > 0 || x.units > 0) return true;
        if (!_showZero) return false;
        if (!ds.searchQ) return true;
        return matchSearch(`${x.row.name || ''} ${x.row.code || ''}`, ds.searchQ);
      });

      shown.sort((a, b) => {
        const mul = _sortDir === 'desc' ? -1 : 1;
        if (_sortCol === 'name') return a.row.name.localeCompare(b.row.name, 'ar') * mul;
        if (_sortCol === 'count') return ((a.count - b.count) || (a.units - b.units)) * mul;
        return ((a.units - b.units) || (a.count - b.count)) * mul;
      });

      const grandUnits = shown.reduce((s, x) => s + x.units, 0);

      setFooterBar(
        'إجمالي القراءات',
        `${esc(numFmt(grandUnits))} <span class="or-foot-cur">كيلو</span>`
      );

      if (!shown.length) {
        bodyEl.innerHTML = `<div class="empty" style="margin:26px 14px">
          <p style="margin:0 0 10px">لا توجد قراءات مسجلة في هذه الفترة.</p>
          <div class="actions" style="justify-content:center">
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.setQuickRange('all')">عرض كل الفترات</button>
            ${zeroHidden ? `<button type="button" class="small secondary" onclick="AlmunirOwnerReports.toggleShowZero(true)">إظهار كل المحصلين (${zeroHidden})</button>` : ''}
          </div>
        </div>`;
        return;
      }

      const rowsHtml = shown
        .map((x) => {
          const r = x.row;
          return `<tr class="or-clean-row" onclick="AlmunirOwnerReports.drillIntoCollector(${jsStr(r.key)})">
            <td class="or-col-name"><button type="button" class="or-name-link">${esc(r.name)}</button></td>
            <td class="or-col-cnt num">${numFmt(x.count)}</td>
            <td class="or-col-sum num">${esc(numFmt(x.units))}</td>
          </tr>`;
        })
        .join('');

      bodyEl.innerHTML = `<table class="or-clean-table" aria-label="تقرير القراءات حسب المحصل">
        <thead>
          <tr>
            <th class="or-col-name" onclick="AlmunirOwnerReports.toggleSort('name')">اسم المحصل${sortIndicator('name')}</th>
            <th class="or-col-cnt" onclick="AlmunirOwnerReports.toggleSort('count')">العدد${sortIndicator('count')}</th>
            <th class="or-col-sum" onclick="AlmunirOwnerReports.toggleSort('total')">المجموع${sortIndicator('total')}</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>`;
      return;
    }

    if (_subTab === 'payments') {
      renderPaymentsDetail(ds, bodyEl, true);
      return;
    }

    if (_subTab === 'readings') {
      renderReadingsDetail(ds, bodyEl, true);
      return;
    }

    if (_subTab === 'unread') {
      const unreadDebtC = ds.unreadCustomers.reduce((sum, s) => sum + Math.max(0, cents(s.balance)), 0);
      const qTagU = ds.searchQ ? ` <span class="or-foot-sub">· بحث «${esc(ds.searchQ)}»</span>` : '';
      setFooterBar(
        `لم تُقرأ <span class="or-foot-sub num">(${numFmt(ds.unreadCustomers.length)} عداد · إنجاز ${ds.readPctInScope}% · قُرئت ${ds.readDoneInScope})</span>${qTagU}`,
        `${esc(numFmt(fromCents(unreadDebtC)))} <span class="or-foot-cur">ريال مديونية</span>`
      );
      if (!ds.unreadCustomers.length) {
        bodyEl.innerHTML = `<div class="empty" style="margin:24px 12px"><p class="green" style="font-weight:700;margin:0">تمت قراءة جميع العدادات ضمن ${esc(ds.hasRange ? ds.periodLabel : 'دورة ' + ds.activeCycle)}.</p></div>`;
        return;
      }
      const rows = ds.unreadCustomers.map((s) => {
        const g = normGroup(s.group);
        const curr = Number(s.currentRead !== undefined ? s.currentRead : s.meter) || 0;
        const bal = Number(s.balance) || 0;
        return [
          `<b>${esc(s.name || '—')}</b>`,
          g ? `م${esc(g)}` : '—',
          `<span class="num">${esc(s.meterNo || '—')}</span>`,
          esc(s.address || '—'),
          `<span class="num">${esc(s.phone || '—')}</span>`,
          `<span class="num">${numFmt(curr)}</span>`,
          `<span class="num ${bal > 0 ? 'red' : 'green'}">${esc(numFmt(bal))}</span>`,
          `<div class="btn-row-act">
            <button type="button" class="small good" onclick="openMeter(${jsStr(s.id)})">قراءة</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.openStatementPicker(${jsStr(s.id)})">كشف</button>
          </div>`,
        ];
      });
      bodyEl.innerHTML = tableHtml(
        ['المشترك', 'المجموعة', 'العداد', 'العنوان', 'الهاتف', 'آخر قراءة', 'الرصيد', 'إجراءات'],
        rows,
        null,
        (r, i) => {
          const s = ds.unreadCustomers[i];
          return s ? `data-card-cid="${esc(String(s.id))}" data-mode="meter"` : '';
        }
      );
      return;
    }

    if (_subTab === 'overdue') {
      if (!_debtShowResults && !_drillCollector) {
        bodyEl.innerHTML = '';
        return;
      }

      // Single subscriber selected OR drill-down into collector's subscribers
      if ((_drillCollector && ds.cf === _drillCollector) || _debtCustomerId) {
        const actorRow = _drillCollector ? ds.summaryRows.find((r) => r.key === _drillCollector) : null;
        const actorName = _debtCustomerId
          ? ((global.D?.customers || []).find((x) => String(x.id) === String(_debtCustomerId))?.name || 'المشترك')
          : (ds.selectedActor?.name || actorRow?.name || 'المحصل');
        const sourcePool = _debtCustomerId
          ? ds.scopedCustomers
          : (actorRow ? actorRow.groupCustomers : ds.scopedCustomers);
        const pool = sourcePool.filter((s) => {
          if (ds.searchQ) {
            const hay = `${s.name || ''} ${s.meterNo || ''} ${s.phone || ''} ${s.accountNo || ''} ${s.legacyCode || ''} ${s.address || ''} ${s.balance ?? ''}`;
            if (!matchSearch(hay, ds.searchQ)) return false;
          }
          if (_debtCustomerId) return true;
          const cid = String(s.id);
          const pB = ds.periodBilledByCustC.get(cid) || 0;
          const pP = ds.periodPaidByCustC.get(cid) || 0;
          return (Number(s.balance) || 0) > 0 || (ds.hasRange && (pB > 0 || pP > 0));
        });
        pool.sort((a, b) => {
          const balDiff = (Number(b.balance) || 0) - (Number(a.balance) || 0);
          if (balDiff !== 0) return balDiff;
          const netA = (ds.periodBilledByCustC.get(String(a.id)) || 0) - (ds.periodPaidByCustC.get(String(a.id)) || 0);
          const netB = (ds.periodBilledByCustC.get(String(b.id)) || 0) - (ds.periodPaidByCustC.get(String(b.id)) || 0);
          return netB - netA;
        });

        const subBalC = sumCents(pool, (s) => Math.max(0, Number(s.balance) || 0));

        const backBar = `<div class="or-drill-bar">
          <button type="button" class="small secondary" onclick="AlmunirOwnerReports.handleBackBtn()">‹ رجوع</button>
          <span class="or-drill-title">${esc(actorName)} <span class="muted num">(${numFmt(pool.length)})</span></span>
        </div>`;

        setFooterBar(
          'إجمالي المديونية',
          `${esc(numFmt(fromCents(subBalC)))} <span class="or-foot-cur">ريال</span>`
        );

        if (!pool.length) {
          bodyEl.innerHTML = `${backBar}<div class="empty" style="margin:24px 12px">لا توجد مديونيات مطابقة للفلاتر المحددة.</div>`;
          return;
        }

        const rows = pool.map((s) => {
          const cid = String(s.id);
          const g = normGroup(s.group);
          const pBilledC = ds.periodBilledByCustC.get(cid) || 0;
          const pPaidC = ds.periodPaidByCustC.get(cid) || 0;
          const pNetC = pBilledC - pPaidC;
          return [
            `<b>${esc(s.name || '—')}</b>${g ? ` <span class="muted">· م${esc(g)}</span>` : ''}${s.meterNo ? `<div class="or-row-micro num">${esc(s.meterNo)}</div>` : ''}`,
            `<span class="num">${esc(numFmt(fromCents(pBilledC)))}</span>`,
            `<span class="green num">${esc(numFmt(fromCents(pPaidC)))}</span>`,
            `<span class="num ${pNetC > 0 ? 'red' : (pNetC < 0 ? 'green' : 'muted')}">${pNetC > 0 ? '+' : ''}${esc(numFmt(fromCents(pNetC)))}</span>`,
            `<b class="num ${(Number(s.balance) || 0) > 0 ? 'red' : 'green'}">${esc(numFmt(s.balance))}</b>`,
            `<div class="btn-row-act">
              <button type="button" class="small secondary" onclick="AlmunirOwnerReports.openStatementPicker(${jsStr(s.id)},true)">كشف</button>
              <button type="button" class="small secondary" onclick="AlmunirOwnerReports.openDiscountModal(${jsStr(s.id)},false)">خصم</button>
              <button type="button" class="small good" onclick="openPayment(${jsStr(s.id)})">تحصيل</button>
            </div>`,
          ];
        });
        bodyEl.innerHTML = `${backBar}${tableHtml(
          ['المشترك', 'فوترة الفترة', 'تحصيل الفترة', 'مديونية الفترة', 'المديونية القائمة', 'إجراءات'],
          rows,
          null,
          (r, i) => {
            const s = pool[i];
            return s ? `data-card-cid="${esc(String(s.id))}" data-mode="customers"` : '';
          }
        )}`;
        return;
      }

      // Per-collector Debt summary table
      const baseRows = ds.cf !== 'all'
        ? ds.summaryRows.filter((r) => r.key === ds.cf)
        : ds.summaryRows;
      const mapped = baseRows.map((r) => ({
        row: r,
        count: r.groupDebtCount,
        totalC: ds.hasRange ? r.periodDebtC : r.groupDebtC,
        outstandingC: r.groupDebtC,
      }));
      const zeroHidden = mapped.filter((x) => x.row.debtBilledC === 0 && x.row.debtPaidC === 0 && x.outstandingC === 0 && x.row.groupCustomers.length === 0).length;
      const shown = mapped.filter((x) => {
        const hasActivity = x.row.debtBilledC > 0 || x.row.debtPaidC > 0 || x.outstandingC > 0;
        if (hasActivity) return true;
        if (!_showZero) return false;
        if (!ds.searchQ) return true;
        return matchSearch(`${x.row.name || ''} ${x.row.code || ''}`, ds.searchQ);
      });

      shown.sort((a, b) => {
        const mul = _sortDir === 'desc' ? -1 : 1;
        if (_sortCol === 'name') return a.row.name.localeCompare(b.row.name, 'ar') * mul;
        if (_sortCol === 'count') return ((a.count - b.count) || (a.outstandingC - b.outstandingC)) * mul;
        return ((a.totalC - b.totalC) || (a.outstandingC - b.outstandingC)) * mul;
      });

      const grandOutstandingC = ds.totalOverdueC;

      setFooterBar(
        'إجمالي المديونية',
        `${esc(numFmt(fromCents(grandOutstandingC)))} <span class="or-foot-cur">ريال</span>`
      );

      if (!shown.length) {
        bodyEl.innerHTML = `<div class="empty" style="margin:26px 14px">
          <p style="margin:0 0 10px">لا توجد مديونيات مطابقة للفلاتر المحددة.</p>
          <div class="actions" style="justify-content:center">
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.backToDebtFilter()">تعديل الفلاتر</button>
            ${zeroHidden ? `<button type="button" class="small secondary" onclick="AlmunirOwnerReports.toggleShowZero(true)">إظهار كل المحصلين (${zeroHidden})</button>` : ''}
          </div>
        </div>`;
        return;
      }

      const rowsHtml = shown
        .map((x) => {
          const r = x.row;
          const colBilledC = r.debtBilledC;
          const colPaidC = r.debtPaidC;
          const pClass = r.periodDebtC > 0 ? 'or-debt-pos' : (r.periodDebtC < 0 ? 'or-debt-neg' : 'muted');
          const pSign = r.periodDebtC > 0 ? '+' : '';
          const metaBits = [];
          if (r.assignedGroup) metaBits.push(`مجموعة ${esc(r.assignedGroup)}`);
          metaBits.push(`${numFmt(r.groupDebtCount)} مشترك`);
          return `<tr class="or-clean-row" onclick="AlmunirOwnerReports.drillIntoCollector(${jsStr(r.key)})">
            <td class="or-col-name"><button type="button" class="or-name-link">${esc(r.name)}</button><div class="or-row-micro">${metaBits.join(' · ')}</div></td>
            <td class="or-col-move"><div>فوترة: <b class="num">${esc(numFmt(fromCents(colBilledC)))}</b></div><div>تحصيل: <b class="green num">${esc(numFmt(fromCents(colPaidC)))}</b></div></td>
            <td class="or-col-debt num ${pClass}">${pSign}${esc(numFmt(fromCents(r.periodDebtC)))}</td>
            <td class="or-col-sum num"><span class="${r.groupDebtC > 0 ? 'red' : 'green'}">${esc(numFmt(fromCents(r.groupDebtC)))}</span></td>
          </tr>`;
        })
        .join('');

      bodyEl.innerHTML = `<table class="or-clean-table" aria-label="تقرير مديونية المحصلين">
        <thead>
          <tr>
            <th class="or-col-name" onclick="AlmunirOwnerReports.toggleSort('name')">اسم المحصل${sortIndicator('name')}</th>
            <th class="or-col-move" onclick="AlmunirOwnerReports.toggleSort('count')">الحركة${sortIndicator('count')}</th>
            <th class="or-col-debt" onclick="AlmunirOwnerReports.toggleSort('total')">مديونية الفترة${sortIndicator('total')}</th>
            <th class="or-col-sum">القائم</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>`;
    }
  }

  // ── كشف حساب المشترك (مع بحث سريع وفترة اختيارية) ──────────────
  function getSortedCustomers() {
    const list = [...(global.D?.customers || [])];
    return list.sort((a, b) => (Number(b.balance) || 0) - (Number(a.balance) || 0) || String(a.name || '').localeCompare(String(b.name || ''), 'ar'));
  }

  function openStatementPicker(presetCustomerId, useReportRange = false) {
    if (global.denyCollector?.('كشف الحساب متاح لإدارة المحطة فقط.')) return;
    const list = getSortedCustomers();
    if (!list.length) return global.appNotice?.('لا يوجد مشتركون مسجلون بعد.');

    const selId = presetCustomerId !== undefined && presetCustomerId !== null && list.some((s) => String(s.id) === String(presetCustomerId))
      ? String(presetCustomerId)
      : String(list[0].id);

    const rf = useReportRange ? (document.getElementById('orFrom')?.value || '') : '';
    const rt = useReportRange ? (document.getElementById('orTo')?.value || '') : '';
    _stmtState = { customerId: selId, from: rf, to: rt };

    const optsHtml = list
      .map((s) => {
        const g = normGroup(s.group);
        return `<option value="${esc(String(s.id))}" ${String(s.id) === selId ? 'selected' : ''}>${esc(s.name)}${g ? ` — م${g}` : ''} (${esc(moneyFmt(s.balance))})</option>`;
      })
      .join('');

    const html = `
      <div class="or-stmt-controls">
        <div class="formgrid">
          <div>
            <label for="orStmtSearch">بحث عن مشترك</label>
            <input id="orStmtSearch" type="search" aria-label="بحث عن مشترك" oninput="AlmunirOwnerReports._filterStmtCustomers()" autocomplete="off">
          </div>
          <div>
            <label for="orStmtCust">المشترك</label>
            <select id="orStmtCust" onchange="AlmunirOwnerReports._renderStmtBody()">${optsHtml}</select>
          </div>
          <div>
            <label for="orStmtFrom">من تاريخ (اختياري)</label>
            <input id="orStmtFrom" type="date" value="${esc(rf)}" onchange="AlmunirOwnerReports._renderStmtBody()">
          </div>
          <div>
            <label for="orStmtTo">إلى تاريخ (اختياري)</label>
            <input id="orStmtTo" type="date" value="${esc(rt)}" onchange="AlmunirOwnerReports._renderStmtBody()">
          </div>
        </div>
        <div class="actions" style="margin-top:8px;justify-content:space-between;flex-wrap:wrap">
          <div class="actions">
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports._applyStmtRange('all')">الكل</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports._applyStmtRange('month')">هذا الشهر</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports._applyStmtRange('prev_month')">الشهر الماضي</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports._applyStmtRange('quarter')">3 أشهر</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports._applyStmtRange('year')">السنة</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports._applyStmtRange('report')">فترة التقرير</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports._openDiscountFromStmt()">+ خصم</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports._openPayFromStmt()">+ تحصيل</button>
          </div>
          <div class="actions">
            <button type="button" class="small secondary" onclick="closeModal()">إغلاق</button>
          </div>
        </div>
      </div>
      <div id="orStmtBody" style="margin-top:10px"></div>
    `;

    global.openModal?.('كشف حساب مشترك', html, true);
    _renderStmtBody();
    setTimeout(() => {
      if (!presetCustomerId) document.getElementById('orStmtSearch')?.focus();
    }, 40);
  }

  function _filterStmtCustomers() {
    const q = (document.getElementById('orStmtSearch')?.value || '').trim();
    const sel = document.getElementById('orStmtCust');
    if (!sel) return;
    const prev = sel.value;
    const all = getSortedCustomers();
    const matchQ = (txt) => (typeof global.matchesQuery === 'function' ? global.matchesQuery(txt, q) : txt.includes(q));
    const list = q
      ? all.filter((s) => matchQ(`${s.name || ''} ${s.meterNo || ''} ${s.phone || ''} ${s.accountNo || ''} ${s.legacyCode || ''} ${s.address || ''}`))
      : all;
    sel.innerHTML = list.length
      ? list
          .map((s) => {
            const g = normGroup(s.group);
            return `<option value="${esc(String(s.id))}" ${String(s.id) === String(prev) ? 'selected' : ''}>${esc(s.name)}${g ? ` — م${g}` : ''} (${esc(moneyFmt(s.balance))})</option>`;
          })
          .join('')
      : '<option value="">لا توجد نتائج مطابقة</option>';
    _renderStmtBody();
  }

  function _applyStmtRange(mode) {
    const fEl = document.getElementById('orStmtFrom');
    const tEl = document.getElementById('orStmtTo');
    if (mode === 'report') {
      if (fEl) fEl.value = document.getElementById('orFrom')?.value || '';
      if (tEl) tEl.value = document.getElementById('orTo')?.value || '';
    } else {
      const rng = computeQuickDates(mode || 'all');
      if (fEl) fEl.value = rng.from;
      if (tEl) tEl.value = rng.to;
    }
    _renderStmtBody();
  }

  function _computeStmtView() {
    const cid = document.getElementById('orStmtCust')?.value || _stmtState.customerId;
    let from = document.getElementById('orStmtFrom')?.value || '';
    let to = document.getElementById('orStmtTo')?.value || '';
    if (from && to && from > to) {
      const tmp = from;
      from = to;
      to = tmp;
    }
    _stmtState = { customerId: cid, from, to };
    const D = global.D || { customers: [], bills: [], payments: [], settings: {} };
    const s = (D.customers || []).find((x) => String(x.id) === String(cid));
    if (!s) return null;

    const allBills = (D.bills || []).filter((b) => String(b.customerId) === String(s.id));
    const allPays = (D.payments || []).filter((p) => String(p.customerId) === String(s.id));
    const fullTl = global.AlmunirPDF.buildCustomerTimeline(s, allBills, allPays);

    let openingBalance = fullTl.opening;
    let rows = fullTl.rows;
    if (from || to) {
      const beforeRows = from ? fullTl.rows.filter((r) => String(r.date || '') < from) : [];
      if (beforeRows.length) {
        openingBalance = beforeRows[beforeRows.length - 1].balance;
      }
      rows = fullTl.rows.filter((r) => {
        const dt = String(r.date || '');
        if (from && dt < from) return false;
        if (to && dt > to) return false;
        return true;
      });
    }

    const billedC = rows.reduce((sum, r) => sum + cents(r.debit), 0);
    const cashC = rows.filter((r) => r.kind !== 'discount').reduce((sum, r) => sum + cents(r.credit), 0);
    const discC = rows.filter((r) => r.kind === 'discount').reduce((sum, r) => sum + cents(r.credit), 0);
    const closingBalance = rows.length ? rows[rows.length - 1].balance : (to ? openingBalance : fullTl.currentBalance);

    return {
      s,
      from,
      to,
      hasRange: Boolean(from || to),
      allBills,
      allPays,
      openingBalance,
      closingBalance,
      currentBalance: fullTl.currentBalance,
      billed: fromCents(billedC),
      cash: fromCents(cashC),
      discount: fromCents(discC),
      billCount: rows.filter((r) => r.kind === 'bill').length,
      payCount: rows.filter((r) => r.kind === 'payment').length,
      discCount: rows.filter((r) => r.kind === 'discount').length,
      rows,
    };
  }

  function _renderStmtBody() {
    const body = document.getElementById('orStmtBody');
    if (!body) return;
    const v = _computeStmtView();
    if (!v) {
      body.innerHTML = '<div class="empty">اختر مشتركاً لعرض كشف حسابه.</div>';
      return;
    }

    // Also sync main reports select for print/share compatibility
    const mainSel = document.getElementById('statementCustomer');
    if (mainSel) mainSel.value = String(v.s.id);

    const g = normGroup(v.s.group);
    const meta = [
      `<b>${esc(v.s.name)}</b>`,
      g ? `مجموعة ${esc(g)}` : '',
      v.s.meterNo ? `عداد: <span class="num">${esc(v.s.meterNo)}</span>` : '',
      v.s.phone ? `هاتف: <span class="num">${esc(v.s.phone)}</span>` : '',
      v.s.address ? esc(v.s.address) : '',
    ].filter(Boolean).join(' · ');

    const tblRows = [];
    if (Math.abs(cents(v.openingBalance)) > 0 || v.hasRange) {
      tblRows.push([
        '<span class="muted">—</span>',
        `<b>${v.hasRange ? 'رصيد سابق قبل الفترة' : 'رصيد افتتاحي'}</b>`,
        '<span class="muted">رصيد مرحّل</span>',
        v.openingBalance > 0 ? `<span class="num red">${esc(moneyFmt(v.openingBalance))}</span>` : '—',
        v.openingBalance < 0 ? `<span class="num green">${esc(moneyFmt(Math.abs(v.openingBalance)))}</span>` : '—',
        `<b class="num ${v.openingBalance > 0 ? 'red' : 'green'}">${esc(moneyFmt(v.openingBalance))}</b>`,
      ]);
    }
    for (const r of v.rows) {
      const isDisc = r.kind === 'discount';
      tblRows.push([
        `<span class="num">${esc(r.date || '—')}</span>`,
        `<b>${esc(r.ref)}</b>`,
        isDisc ? `<span class="or-disc-lbl">${esc(r.desc)}</span>` : esc(r.desc),
        r.debit ? `<span class="num red">${esc(moneyFmt(r.debit))}</span>` : '—',
        r.credit ? `<span class="num ${isDisc ? 'or-disc-lbl' : 'green'}">${esc(moneyFmt(r.credit))}</span>` : '—',
        `<b class="num ${r.balance > 0 ? 'red' : 'green'}">${esc(moneyFmt(r.balance))}</b>`,
      ]);
    }

    body.innerHTML = `
      <div class="muted" style="font-size:12.5px;margin-bottom:8px;color:var(--ink-soft,#334155)">${meta}</div>
      <div class="calc-preview">
        <div><small>${v.hasRange ? 'رصيد سابق' : 'رصيد افتتاحي'}</small><b class="num">${esc(moneyFmt(v.openingBalance))}</b></div>
        <div><small>الفواتير (${v.billCount})</small><b class="red num">${esc(moneyFmt(v.billed))}</b></div>
        <div><small>السداد النقدي (${v.payCount})</small><b class="green num">${esc(moneyFmt(v.cash))}</b></div>
        ${v.discount > 0 ? `<div><small>الخصومات (${v.discCount})</small><b class="or-disc-lbl num">${esc(moneyFmt(v.discount))}</b></div>` : ''}
        <div><small>${v.hasRange && v.to ? 'الرصيد بنهاية الفترة' : 'الرصيد الحالي'}</small><b class="num ${v.closingBalance > 0 ? 'red' : 'green'}">${esc(moneyFmt(v.closingBalance))}</b></div>
      </div>
      ${tblRows.length
        ? tableHtml(['التاريخ', 'المرجع', 'البيان', 'عليه', 'له', 'الرصيد'], tblRows)
        : '<div class="empty">لا توجد حركات مسجلة لهذا المشترك ضمن الفترة المحددة.</div>'}
    `;
  }

  function _buildStmtHtml(v) {
    if (!v.hasRange) {
      return global.AlmunirPDF.buildCustomerStatementHTML(v.s, v.allBills, v.allPays, global.D?.settings || {});
    }
    const periodTxt = `${v.from || 'البداية'} إلى ${v.to || 'الآن'}`;
    const pdfRows = [];
    pdfRows.push([
      '—',
      '<b>رصيد سابق قبل الفترة</b>',
      'رصيد مرحّل',
      v.openingBalance > 0 ? `<span class="num red">${esc(moneyFmt(v.openingBalance))}</span>` : '—',
      v.openingBalance < 0 ? `<span class="num green">${esc(moneyFmt(Math.abs(v.openingBalance)))}</span>` : '—',
      `<b class="num ${v.openingBalance > 0 ? 'red' : 'green'}">${esc(moneyFmt(v.openingBalance))}</b>`,
    ]);
    for (const r of v.rows) {
      pdfRows.push([
        `<span class="num">${esc(r.date || '—')}</span>`,
        `<b>${esc(r.ref)}</b>`,
        esc(r.desc),
        r.debit ? `<span class="num red">${esc(moneyFmt(r.debit))}</span>` : '—',
        r.credit ? `<span class="num green">${esc(moneyFmt(r.credit))}</span>` : '—',
        `<b class="num ${r.balance > 0 ? 'red' : 'green'}">${esc(moneyFmt(r.balance))}</b>`,
      ]);
    }
    const kpis = [
      { label: 'رصيد سابق', value: moneyFmt(v.openingBalance) },
      { label: `الفواتير (${v.billCount})`, value: moneyFmt(v.billed), tone: 'red' },
      { label: `السداد (${v.payCount})`, value: moneyFmt(v.cash), tone: 'green' },
    ];
    if (v.discount > 0) kpis.push({ label: `الخصومات (${v.discCount})`, value: moneyFmt(v.discount) });
    kpis.push({ label: 'الرصيد النهائي', value: moneyFmt(v.closingBalance), tone: 'navy' });

    return global.AlmunirPDF.buildTableReportHTML({
      title: `${v.s.name} — كشف حساب مشترك`,
      subtitleLines: [
        `الفترة: <b>${esc(periodTxt)}</b>`,
        v.s.meterNo ? `رقم العداد: <b>${esc(v.s.meterNo)}</b>` : '',
        v.s.phone ? `الهاتف: <b>${esc(v.s.phone)}</b>` : '',
        normGroup(v.s.group) ? `المجموعة: <b>مجموعة ${esc(normGroup(v.s.group))}</b>` : '',
      ].filter(Boolean),
      kpis,
      columns: ['التاريخ', 'المرجع', 'البيان', 'عليه', 'له', 'الرصيد'],
      rows: pdfRows,
      footerCells: `<td colspan="3">الإجمالي خلال الفترة</td><td class="num-cell">${esc(moneyFmt(v.billed))}</td><td class="num-cell">${esc(moneyFmt(v.cash + v.discount))}</td><td class="num-cell">${esc(moneyFmt(v.closingBalance))}</td>`,
      settings: global.D?.settings || {},
    });
  }


  function _openDiscountFromStmt() {
    const cid = document.getElementById('orStmtCust')?.value || _stmtState.customerId;
    openDiscountModal(cid, true);
  }

  function _openPayFromStmt() {
    const cid = document.getElementById('orStmtCust')?.value || _stmtState.customerId;
    if (cid) global.openPayment?.(cid);
  }

  // ── إضافة خصم لمشترك (صلاحية الإدارة / المالك فقط) ──────────────
  function openDiscountModal(presetCustomerId, returnToStatement = false) {
    if (global.denyCollector?.('إضافة الخصومات متاحة لإدارة المحطة فقط.')) return;
    const list = getSortedCustomers();
    if (!list.length) return global.appNotice?.('لا يوجد مشتركون مسجلون بعد.');

    const selId = presetCustomerId !== undefined && presetCustomerId !== null && list.some((s) => String(s.id) === String(presetCustomerId))
      ? String(presetCustomerId)
      : String(list[0].id);

    const today = localDay();
    const optsHtml = list
      .map((s) => {
        const g = normGroup(s.group);
        return `<option value="${esc(String(s.id))}" ${String(s.id) === selId ? 'selected' : ''}>${esc(s.name)}${g ? ` — م${g}` : ''} (${esc(moneyFmt(s.balance))})</option>`;
      })
      .join('');

    const html = `
      <label for="orDiscSearch">بحث عن مشترك</label>
      <input id="orDiscSearch" type="search" aria-label="بحث عن مشترك" oninput="AlmunirOwnerReports._filterDiscCustomers()" autocomplete="off" style="margin-bottom:6px">
      <label for="orDiscCust">المشترك *</label>
      <select id="orDiscCust" onchange="AlmunirOwnerReports._updateDiscPreview()">${optsHtml}</select>
      <div class="formgrid" style="margin-top:4px">
        <div>
          <label for="orDiscAmount">مبلغ الخصم (ريال) *</label>
          <input id="orDiscAmount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="أدخل قيمة الخصم" oninput="AlmunirOwnerReports._updateDiscPreview()" onkeydown="if(event.key==='Enter'){event.preventDefault();AlmunirOwnerReports.saveDiscount(${returnToStatement ? 'true' : 'false'})}">
        </div>
        <div>
          <label for="orDiscDate">تاريخ الخصم</label>
          <input id="orDiscDate" type="date" value="${esc(today)}">
        </div>
      </div>
      <label for="orDiscNote">سبب الخصم (اختياري)</label>
      <input id="orDiscNote" type="text" maxlength="200" placeholder="مثال: تسوية فاتورة أو خصم إداري">
      <div id="orDiscPreview" class="calc-preview"></div>
      <div class="muted" style="font-size:11.5px;margin-top:6px">يُخصم المبلغ مباشرة من رصيد المشترك ويظهر في كشف حسابه كخصم إداري دون إضافته إلى النقد المحصّل.</div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="good" onclick="AlmunirOwnerReports.saveDiscount(${returnToStatement ? 'true' : 'false'})">حفظ الخصم</button>
        <button type="button" class="secondary" onclick="${returnToStatement ? `AlmunirOwnerReports.openStatementPicker(${jsStr(selId)})` : 'closeModal()'}">إلغاء</button>
      </div>
    `;

    global.openModal?.('إضافة خصم لمشترك', html);
    _updateDiscPreview();
    setTimeout(() => {
      const target = presetCustomerId ? document.getElementById('orDiscAmount') : document.getElementById('orDiscSearch');
      target?.focus();
    }, 40);
  }

  function _filterDiscCustomers() {
    const q = (document.getElementById('orDiscSearch')?.value || '').trim();
    const sel = document.getElementById('orDiscCust');
    if (!sel) return;
    const prev = sel.value;
    const all = getSortedCustomers();
    const matchQ = (txt) => (typeof global.matchesQuery === 'function' ? global.matchesQuery(txt, q) : txt.includes(q));
    const list = q
      ? all.filter((s) => matchQ(`${s.name || ''} ${s.meterNo || ''} ${s.phone || ''} ${s.accountNo || ''} ${s.address || ''}`))
      : all;
    sel.innerHTML = list.length
      ? list
          .map((s) => {
            const g = normGroup(s.group);
            return `<option value="${esc(String(s.id))}" ${String(s.id) === String(prev) ? 'selected' : ''}>${esc(s.name)}${g ? ` — م${g}` : ''} (${esc(moneyFmt(s.balance))})</option>`;
          })
          .join('')
      : '<option value="">لا توجد نتائج مطابقة</option>';
    _updateDiscPreview();
  }

  function _updateDiscPreview() {
    const cid = document.getElementById('orDiscCust')?.value;
    const s = (global.D?.customers || []).find((x) => String(x.id) === String(cid));
    const amt = Math.max(0, Number(document.getElementById('orDiscAmount')?.value) || 0);
    const box = document.getElementById('orDiscPreview');
    if (!box || !s) return;
    const before = Number(s.balance) || 0;
    const after = fromCents(cents(before) - cents(amt));
    box.innerHTML = `
      <div><small>الرصيد الحالي</small><b class="${before > 0 ? 'red' : 'green'} num">${esc(moneyFmt(before))}</b></div>
      <div><small>قيمة الخصم</small><b class="or-disc-lbl num">${esc(moneyFmt(amt))}</b></div>
      <div><small>الرصيد بعد الخصم</small><b class="${after > 0 ? 'red' : 'green'} num">${esc(moneyFmt(after))}</b></div>
    `;
  }

  function saveDiscount(returnToStatement = false) {
    if (_saveDiscountLock) return;
    if (global.denyCollector?.('إضافة الخصومات متاحة لإدارة المحطة فقط.')) return;
    const D = global.D;
    const cid = document.getElementById('orDiscCust')?.value;
    const s = (D?.customers || []).find((x) => String(x.id) === String(cid));
    const aC = cents(document.getElementById('orDiscAmount')?.value);
    const a = fromCents(aC);
    const dt = (document.getElementById('orDiscDate')?.value || '').trim();
    const note = (document.getElementById('orDiscNote')?.value || '').trim().slice(0, 200);

    if (!s) return global.appNotice?.('اختر مشتركاً صحيحاً.');
    if (aC <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(dt)) {
      return global.appNotice?.('أدخل مبلغ خصم صحيحاً أكبر من صفر وتاريخاً صالحاً.');
    }

    _saveDiscountLock = true;
    setTimeout(() => { _saveDiscountLock = false; }, 700);

    try {
      const cCode = typeof global.getMyCollectorCode === 'function' ? global.getMyCollectorCode() : 'AD';
      const cName = String(global.AlmunirCloudSync?.getUserDisplayName?.() || D.settings?.delegateName || 'الإدارة').trim();
      const cGroup = normGroup(s.group);
      const myUid = String(global.AlmunirCloudSync?.getUserUid?.() || '');

      let seq = 0;
      let receiptNo = 'DS-' + Date.now().toString().slice(-7);
      while ((D.payments || []).some((x) => String(x.receipt) === receiptNo)) {
        receiptNo = 'DS-' + String(Date.now() + (++seq)).slice(-7);
      }

      const balanceBefore = Number(s.balance) || 0;
      s.balance = fromCents(cents(balanceBefore) - aC);
      const entry = {
        id: typeof global.ID === 'function' ? global.ID() : String(Date.now()),
        receipt: receiptNo,
        customerId: s.id,
        customerName: s.name,
        amount: a,
        date: dt,
        method: 'خصم',
        refNo: '',
        note,
        balanceBefore,
        balanceAfter: s.balance,
        collectorCode: cCode,
        collectorName: cName,
        collectorGroup: cGroup,
        _updatedBy: myUid,
      };
      D.payments = D.payments || [];
      D.payments.unshift(entry);

      global.closeModal?.();
      global.AlmunirCloudSync?.recordFieldOperation?.({
        action: 'payment',
        payment: entry,
        customerId: s.id,
        customerName: s.name,
        deltaBalance: -a,
        refNo: entry.receipt,
        amount: a,
        summary: `خصم إداري${note ? ' · ' + note.slice(0, 80) : ''}${cGroup ? ' · م' + cGroup : ''}`,
        date: entry.date,
      });
      global.persist?.();
      global.showToast?.(`تم تسجيل خصم ${moneyFmt(a)} للمشترك ${s.name}`);

      if (returnToStatement) {
        openStatementPicker(s.id);
      }
    } catch (err) {
      _saveDiscountLock = false;
      throw err;
    }
  }


  async function exportExcel() {
    if (typeof global.XLSX === 'undefined' && typeof global.ensureXlsxLoaded === 'function') {
      try {
        await global.ensureXlsxLoaded();
      } catch (err) {
        return global.appNotice?.(err?.message || 'تعذر تحميل مكتبة Excel');
      }
    }
    const ds = buildDataset();
    if (typeof global.XLSX === 'undefined') {
      return global.appNotice?.('تعذر تحميل مكتبة Excel');
    }
    const wb = global.XLSX.utils.book_new();

    const sumSheet = global.XLSX.utils.aoa_to_sheet([
      ['الفترة', ds.periodLabel],
      ['إجمالي التحصيل النقدي', fromCents(ds.totalPayC)],
      ['إجمالي الخصومات', fromCents(ds.totalDiscC)],
      ['إجمالي القراءات', fromCents(ds.totalBilledC)],
      ['إجمالي المديونية القائمة', fromCents(ds.totalOverdueC)],
      ['صافي مديونية الفترة', fromCents(ds.periodDebtC)],
      [],
      ['المتحصل', 'الرمز', 'المجموعة', 'السندات', 'التحصيل النقدي', 'الخصومات', 'القراءات', 'الاستهلاك K', 'قيمة القراءات', 'المديونية (إجمالي)', 'مديونية الفترة'],
      ...ds.summaryRows.map((r) => [
        r.name,
        r.code,
        r.assignedGroup ? `مجموعة ${r.assignedGroup}` : 'الكل',
        r.payCount,
        fromCents(r.payTotalC),
        fromCents(r.discTotalC),
        r.readCount,
        r.readUnits,
        fromCents(r.readBilledC),
        fromCents(r.groupDebtC),
        fromCents(r.periodDebtC),
      ]),
    ]);
    global.XLSX.utils.book_append_sheet(wb, sumSheet, 'تقرير المتحصلين');

    const paySheet = global.XLSX.utils.aoa_to_sheet([
      ['رقم السند', 'التاريخ', 'المشترك', 'المتحصل', 'النوع', 'المبلغ', 'المتبقي', 'ملاحظة'],
      ...ds.filteredAllPayments.map((p) => {
        const c = ds.cMap.get(String(p.customerId));
        const a = resolveActor(p._updatedBy, p.collectorName, p.collectorCode, p.collectorGroup, c, ds.mMap);
        return [
          p.receipt || '',
          p.date || '',
          p.customerName || '',
          a.name,
          isDiscount(p) ? 'خصم' : 'نقداً',
          Number(p.amount) || 0,
          Number(p.balanceAfter) || 0,
          isDiscount(p) ? (p.note || '') : '',
        ];
      }),
    ]);
    global.XLSX.utils.book_append_sheet(wb, paySheet, 'التحصيل والخصومات');

    const readSheet = global.XLSX.utils.aoa_to_sheet([
      ['التاريخ', 'المشترك', 'العداد', 'السابق', 'الحالي', 'الاستهلاك K', 'القيمة', 'المسجّل'],
      ...ds.filteredReadings.map((b) => {
        const c = ds.cMap.get(String(b.customerId));
        const a = resolveActor(b._updatedBy, '', '', '', c, ds.mMap);
        return [
          billDateOf(b),
          b.customerName || '',
          b.meterNo || c?.meterNo || '',
          Number(b.previous) || 0,
          Number(b.current) || 0,
          Number(b.units) || 0,
          Number(b.amount) || 0,
          a.name,
        ];
      }),
    ]);
    global.XLSX.utils.book_append_sheet(wb, readSheet, 'القراءات');

    const unreadSheet = global.XLSX.utils.aoa_to_sheet([
      ['المشترك', 'المجموعة', 'العداد', 'العنوان', 'الهاتف', 'آخر قراءة', 'الرصيد'],
      ...ds.unreadCustomers.map((s) => [
        s.name || '',
        normGroup(s.group) ? `مجموعة ${normGroup(s.group)}` : '',
        s.meterNo || '',
        s.address || '',
        s.phone || '',
        Number(s.currentRead !== undefined ? s.currentRead : s.meter) || 0,
        Number(s.balance) || 0,
      ]),
    ]);
    global.XLSX.utils.book_append_sheet(wb, unreadSheet, 'لم تقرأ بعد');

    const debtSheet = global.XLSX.utils.aoa_to_sheet([
      ['المشترك', 'المجموعة', 'العداد', 'الهاتف', 'فوترة الفترة', 'تحصيل الفترة', 'صافي مديونية الفترة', 'المديونية الإجمالية'],
      ...ds.overdueCustomers.map((s) => {
        const cid = String(s.id);
        return [
          s.name || '',
          normGroup(s.group) ? `مجموعة ${normGroup(s.group)}` : '',
          s.meterNo || '',
          s.phone || '',
          ds.hasRange ? fromCents(ds.periodBilledByCustC.get(cid) || 0) : '',
          ds.hasRange ? fromCents(ds.periodPaidByCustC.get(cid) || 0) : '',
          ds.hasRange ? fromCents(ds.periodNetByCustC.get(cid) || 0) : '',
          Number(s.balance) || 0,
        ];
      }),
    ]);
    global.XLSX.utils.book_append_sheet(wb, debtSheet, 'المديونية');

    global.XLSX.writeFile(wb, `تقرير-المتحصلين-والقراءات-${localDay()}.xlsx`);
    global.showToast?.('تم تصدير ملف Excel بنجاح');
  }

  function printCurrentReport() {
    if (!global.AlmunirPDF?.renderTableReportCanvas || !global.AlmunirPDF?.canvasToPdfPackage) {
      return global.appNotice?.('تعذر تجهيز PDF للتقرير حالياً.');
    }
    const ds = buildDataset();
    const settings = global.D?.settings || {};
    let title = 'تقرير المحطة';
    let columns = [];
    let rows = [];
    let kpis = [];
    let footerText = '';
    let footerTotal = '';
    let fileBase = `تقرير-${localDay()}`;

    if (_subTab === 'summary') {
      const isDisc = ds.payKind === 'discount';
      title = isDisc ? 'تقرير الخصومات حسب المحصل' : 'تقرير تحصيل المحصلين';
      columns = ['اسم المحصل', 'المجموعة', 'السندات', 'الخصومات', 'الإجمالي'];
      const list = (ds.cf !== 'all' ? ds.summaryRows.filter((r) => r.key === ds.cf) : ds.summaryRows)
        .filter((r) => _showZero || r.payCount > 0 || r.payTotalC > 0 || r.discCount > 0);
      rows = list.map((r) => [
        r.name,
        r.assignedGroup ? `م${r.assignedGroup}` : 'الكل',
        numFmt(isDisc ? r.discCount : r.payCount),
        moneyFmt(fromCents(r.discTotalC)),
        moneyFmt(fromCents(isDisc ? r.discTotalC : r.payTotalC)),
      ]);
      const sumC = isDisc ? ds.totalDiscC : ds.totalPayC;
      kpis = [
        { label: 'المحصلون', value: numFmt(list.length) },
        { label: 'عدد السندات', value: numFmt(isDisc ? ds.filteredDiscounts.length : ds.filteredCashPayments.length) },
        { label: 'الإجمالي', value: moneyFmt(fromCents(sumC)), tone: 'green' },
      ];
      footerText = isDisc ? 'إجمالي الخصومات' : 'إجمالي التحصيل النقدي';
      footerTotal = moneyFmt(fromCents(sumC));
      fileBase = `تقرير-التحصيل-${localDay()}`;
    } else if (_subTab === 'readings_summary') {
      title = 'تقرير قراءات المحصلين';
      columns = ['اسم المحصل', 'المجموعة', 'القراءات', 'الاستهلاك K', 'الإجمالي'];
      const list = (ds.cf !== 'all' ? ds.summaryRows.filter((r) => r.key === ds.cf) : ds.summaryRows)
        .filter((r) => _showZero || r.readCount > 0 || r.readBilledC > 0);
      rows = list.map((r) => [
        r.name,
        r.assignedGroup ? `م${r.assignedGroup}` : 'الكل',
        numFmt(r.readCount),
        `${numFmt(r.readUnits)} K`,
        moneyFmt(fromCents(r.readBilledC)),
      ]);
      kpis = [
        { label: 'عدد القراءات', value: numFmt(ds.filteredReadings.length) },
        { label: 'إجمالي الاستهلاك', value: `${numFmt(ds.totalUnits)} K` },
        { label: 'إجمالي الفوترة', value: moneyFmt(fromCents(ds.totalBilledC)), tone: 'green' },
      ];
      footerText = 'إجمالي قيمة القراءات';
      footerTotal = moneyFmt(fromCents(ds.totalBilledC));
      fileBase = `تقرير-القراءات-${localDay()}`;
    } else if (_subTab === 'payments') {
      title = 'سجل سندات التحصيل التفصيلي';
      columns = ['السند', 'التاريخ', 'المشترك', 'المحصل', 'النوع', 'المبلغ'];
      rows = ds.filteredAllPayments.map((p) => {
        const c = ds.cMap.get(String(p.customerId));
        const a = resolveActor(p._updatedBy, p.collectorName, p.collectorCode, p.collectorGroup, c, ds.mMap);
        return [p.receipt || '—', payDateOf(p) || p.date || '—', p.customerName || '—', a.name, isDiscount(p) ? 'خصم' : 'نقداً', moneyFmt(p.amount)];
      });
      kpis = [
        { label: 'عدد السندات', value: numFmt(ds.filteredAllPayments.length) },
        { label: 'النقد المحصل', value: moneyFmt(fromCents(ds.totalPayC)), tone: 'green' },
        { label: 'الخصومات', value: moneyFmt(fromCents(ds.totalDiscC)) },
      ];
      footerText = 'إجمالي التحصيل النقدي';
      footerTotal = moneyFmt(fromCents(ds.totalPayC));
      fileBase = `سجل-السندات-${localDay()}`;
    } else if (_subTab === 'readings') {
      title = 'سجل القراءات التفصيلي';
      columns = ['التاريخ', 'المشترك', 'العداد', 'السابق ← الحالي', 'الاستهلاك K', 'القيمة'];
      rows = ds.filteredReadings.map((b) => {
        const c = ds.cMap.get(String(b.customerId));
        return [billDateOf(b) || '—', b.customerName || '—', b.meterNo || c?.meterNo || '—', `${numFmt(b.previous)} ← ${numFmt(b.current)}`, `${numFmt(b.units)} K`, moneyFmt(b.amount)];
      });
      kpis = [
        { label: 'القراءات', value: numFmt(ds.filteredReadings.length) },
        { label: 'الاستهلاك', value: `${numFmt(ds.totalUnits)} K` },
        { label: 'القيمة', value: moneyFmt(fromCents(ds.totalBilledC)), tone: 'green' },
      ];
      footerText = 'إجمالي الفوترة';
      footerTotal = moneyFmt(fromCents(ds.totalBilledC));
      fileBase = `سجل-القراءات-${localDay()}`;
    } else if (_subTab === 'unread') {
      title = 'العدادات التي لم تُقرأ بعد';
      columns = ['المشترك', 'المجموعة', 'العداد', 'الهاتف', 'آخر قراءة', 'الرصيد'];
      rows = ds.unreadCustomers.map((s) => [
        s.name || '—',
        normGroup(s.group) ? `م${normGroup(s.group)}` : '—',
        s.meterNo || '—',
        s.phone || '—',
        numFmt(s.currentRead !== undefined ? s.currentRead : s.meter),
        moneyFmt(s.balance),
      ]);
      const unreadDebtC = ds.unreadCustomers.reduce((sum, s) => sum + Math.max(0, cents(s.balance)), 0);
      kpis = [
        { label: 'لم تُقرأ', value: numFmt(ds.unreadCustomers.length) },
        { label: 'نسبة الإنجاز', value: `${ds.readPctInScope}%`, tone: 'green' },
        { label: 'مديونية القائمة', value: moneyFmt(fromCents(unreadDebtC)) },
      ];
      footerText = 'مديونية العدادات غير المقروءة';
      footerTotal = moneyFmt(fromCents(unreadDebtC));
      fileBase = `عدادات-لم-تقرأ-${localDay()}`;
    } else if ((_drillCollector && ds.cf === _drillCollector) || _debtCustomerId) {
      const actorRow = _drillCollector ? ds.summaryRows.find((r) => r.key === _drillCollector) : null;
      const actorName = _debtCustomerId
        ? ((global.D?.customers || []).find((x) => String(x.id) === String(_debtCustomerId))?.name || 'المشترك')
        : (ds.selectedActor?.name || actorRow?.name || 'المحصل');
      const pool = (_debtCustomerId ? ds.scopedCustomers : (actorRow ? actorRow.groupCustomers : ds.scopedCustomers)).filter((s) => {
        if (_debtCustomerId) return true;
        const cid = String(s.id);
        return (Number(s.balance) || 0) > 0 || (ds.hasRange && ((ds.periodBilledByCustC.get(cid) || 0) > 0 || (ds.periodPaidByCustC.get(cid) || 0) > 0));
      });
      title = `تقرير مديونية المشتركين — ${actorName}`;
      columns = ['المشترك', 'المجموعة', 'فوترة الفترة', 'تحصيل الفترة', 'مديونية الفترة', 'الرصيد القائم'];
      rows = pool.map((s) => {
        const cid = String(s.id);
        const pB = ds.periodBilledByCustC.get(cid) || 0;
        const pP = ds.periodPaidByCustC.get(cid) || 0;
        const pNet = pB - pP;
        return [
          s.name || '—',
          normGroup(s.group) ? `م${normGroup(s.group)}` : '—',
          moneyFmt(fromCents(pB)),
          moneyFmt(fromCents(pP)),
          `${pNet > 0 ? '+' : ''}${moneyFmt(fromCents(pNet))}`,
          moneyFmt(s.balance),
        ];
      });
      const subBalC = sumCents(pool, (s) => Math.max(0, Number(s.balance) || 0));
      kpis = [
        { label: 'المشتركون', value: numFmt(pool.length) },
        { label: 'المديونية القائمة', value: moneyFmt(fromCents(subBalC)) },
      ];
      footerText = 'إجمالي المديونية';
      footerTotal = moneyFmt(fromCents(subBalC));
      fileBase = `تقرير-المديونية-${localDay()}`;
    } else {
      title = 'تقارير المديونية';
      columns = ['اسم المحصل', 'المجموعة', 'فوترة الفترة', 'تحصيل الفترة', 'مديونية الفترة', 'الرصيد القائم'];
      const list = (ds.cf !== 'all' ? ds.summaryRows.filter((r) => r.key === ds.cf) : ds.summaryRows)
        .filter((r) => _showZero || r.debtBilledC > 0 || r.debtPaidC > 0 || r.groupDebtC > 0);
      rows = list.map((r) => [
        r.name,
        r.assignedGroup ? `م${r.assignedGroup}` : 'الكل',
        moneyFmt(fromCents(r.debtBilledC)),
        moneyFmt(fromCents(r.debtPaidC)),
        `${r.periodDebtC > 0 ? '+' : ''}${moneyFmt(fromCents(r.periodDebtC))}`,
        moneyFmt(fromCents(r.groupDebtC)),
      ]);
      const grandPeriodDebtC = list.reduce((s, r) => s + r.periodDebtC, 0);
      kpis = [
        { label: 'مديونية الفترة', value: `${grandPeriodDebtC > 0 ? '+' : ''}${moneyFmt(fromCents(grandPeriodDebtC))}` },
        { label: 'إجمالي المديونية', value: moneyFmt(fromCents(ds.totalOverdueC)) },
      ];
      footerText = 'إجمالي المديونية';
      footerTotal = moneyFmt(fromCents(ds.totalOverdueC));
      fileBase = `تقرير-المديونية-${localDay()}`;
    }

    const subtitleLines = [`الفترة: ${ds.periodRangeText}`];
    if (_subTab === 'overdue') {
      if (formatDebtGroupsLabel() !== 'الكل') subtitleLines.push(`المجموعات: ${formatDebtGroupsLabel()}`);
      if (_debtCycle) subtitleLines.push(`الدور: ${arabicMonthLabel(_debtCycle)}`);
      subtitleLines.push(`الحالة: ${_debtStatusActive && _debtStatusClosed ? 'شغال ومغلق' : (_debtStatusClosed ? 'مغلق' : 'شغال')}`);
    } else if (ds.gf !== 'all') {
      subtitleLines.push(ds.gf === 'none' ? 'المجموعة: غير مصنّف' : `المجموعة: م${ds.gf}`);
    }
    if (ds.cf !== 'all' && ds.selectedActor) subtitleLines.push(`المتحصل: ${ds.selectedActor.name}`);

    const canvas = global.AlmunirPDF.renderTableReportCanvas({
      title,
      subtitleLines,
      kpis,
      columns,
      rows,
      footerText,
      footerTotal,
      settings,
    });
    const pkg = global.AlmunirPDF.canvasToPdfPackage(canvas, `${fileBase}.pdf`);
    if (!pkg) return global.appNotice?.('تعذر إنشاء ملف PDF للتقرير.');
    if (global.AndroidApp && global.AndroidApp.saveFile && pkg.base64) {
      global.AndroidApp.saveFile(pkg.safeName, 'application/pdf', pkg.base64);
    } else if (global.AlmunirPDF.triggerBlobDownload) {
      global.AlmunirPDF.triggerBlobDownload(pkg.blob, pkg.safeName);
    }
    global.showToast?.('تم تجهيز ملف PDF للتقرير بنجاح');
  }

  global.AlmunirOwnerReports = {
    render,
    showMenu,
    openReportScreen,
    backToDebtFilter,
    showDebtReport,
    syncDebtDatesFromPanel,
    onDebtStatusChange,
    resetDebtFilters,
    openDebtGroupsModal,
    openDebtCycleModal,
    openDebtCustomerModal,
    _applyDebtGroupsModal,
    _pickDebtCycle,
    _filterDebtCustList,
    _pickDebtCustomer,
    setQuickRange,
    shiftPeriod,
    onMonthPick,
    resetFilters,
    onDateModeChange: () => {
      savePeriodState();
      render();
    },
    setSubTab,
    toggleSort,
    toggleShowZero,
    drillIntoCollector,
    handleBackBtn,
    toggleAdvFilters,
    toggleReportMenu,
    closeReportMenu,
    selectCollector,
    openForCollector,
    openStatementPicker,
    openDiscountModal,
    saveDiscount,
    exportExcel,
    printCurrentReport,
    onCustomDate: () => {
      _initialized = true;
      const f = document.getElementById('orFrom')?.value || '';
      const t = document.getElementById('orTo')?.value || '';
      const today = localDay();
      if (!f && !t) _quickRange = 'all';
      else if (f === today && t === today) _quickRange = 'today';
      else if (f === localDay(-1) && t === localDay(-1)) _quickRange = 'yesterday';
      else if (isFullMonthRange(f, t)) {
        const ym = f.slice(0, 7);
        _quickRange = ym === today.slice(0, 7) ? 'month' : (ym === prevMonthRange().ym ? 'prev_month' : 'month_pick');
      } else {
        _quickRange = 'custom';
      }
      syncQuickBarUI(f, t);
      savePeriodState();
      render();
    },
    _filterStmtCustomers,
    _applyStmtRange,
    _renderStmtBody,
    _openDiscountFromStmt,
    _openPayFromStmt,
    _filterDiscCustomers,
    _updateDiscPreview,
  };
})(window);

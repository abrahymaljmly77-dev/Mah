/* Al-Munir Owner Window: Compact Collectors, Readings, Debt, Statements & Discounts */
(function (global) {
  'use strict';

  let _subTab = 'summary'; // 'summary' | 'readings_summary' | 'payments' | 'readings' | 'unread' | 'overdue'
  let _quickRange = 'month'; // 'today' | 'yesterday' | 'week' | 'this_week' | 'last30' | 'month' | 'prev_month' | 'quarter' | 'year' | 'all' | 'month_pick' | 'custom'
  let _initialized = false;
  let _saveDiscountLock = false;
  let _stmtState = { customerId: '', from: '', to: '' };
  let _sortCol = 'total'; // 'total' | 'count' | 'name'
  let _sortDir = 'desc'; // 'desc' | 'asc'
  let _showZero = false;
  let _drillCollector = ''; // '' or actor key when tapped inside summary / readings_summary
  let _menuBound = false;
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

  function setSubTab(tab) {
    _subTab = tab || 'summary';
    if (_subTab === 'summary' || _subTab === 'readings_summary') {
      _drillCollector = '';
    }
    closeReportMenu();
    document.querySelectorAll('#orSubTabs button, #cashMergedTabs button[data-ortab]').forEach((b) => {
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
      render();
      return;
    }
    if (_subTab === 'payments') {
      setSubTab('summary');
      return;
    }
    if (_subTab === 'readings') {
      setSubTab('readings_summary');
      return;
    }
    if (typeof global.setCashMergedTab === 'function') {
      global.setCashMergedTab('vouchers');
      return;
    }
    if (typeof global.show === 'function') {
      global.show('cash');
    }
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
    global.show?.('cash');
    if (typeof global.setCashMergedTab === 'function') {
      global.setCashMergedTab('summary');
    }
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

    // Scoped customers (for total overall debt & period debt)
    const selectedActor = cf !== 'all' ? actorCatalog.get(cf) : null;
    const effectiveGroupForCust = gf !== 'all' ? gf : (selectedActor?.assignedGroup || 'all');

    const scopedCustomers = customers.filter((s) => {
      const g = normGroup(s.group);
      if (effectiveGroupForCust === 'none' && g !== '') return false;
      if (['1', '2', '3', '4'].includes(effectiveGroupForCust) && g !== effectiveGroupForCust) return false;
      if (searchQ) {
        const hay = `${s.name || ''} ${s.meterNo || ''} ${s.phone || ''} ${s.accountNo || ''} ${s.legacyCode || ''} ${s.address || ''} ${s.balance ?? ''}`;
        if (!matchSearch(hay, searchQ)) return false;
      }
      return true;
    });

    const scopedCustIds = new Set(scopedCustomers.map((s) => String(s.id)));

    // Per-customer period movement (billed - cash - discounts in [from..to])
    const periodNetByCustC = new Map();
    for (const b of D.bills || []) {
      const cid = String(b.customerId);
      if (!scopedCustIds.has(cid)) continue;
      if (!billInPeriod(b)) continue;
      periodNetByCustC.set(cid, (periodNetByCustC.get(cid) || 0) + cents(b.amount));
    }
    for (const p of D.payments || []) {
      const cid = String(p.customerId);
      if (!scopedCustIds.has(cid)) continue;
      if (!inRange(payDateOf(p))) continue;
      periodNetByCustC.set(cid, (periodNetByCustC.get(cid) || 0) - cents(p.amount));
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
      if (isDiscount(p)) {
        row.discCount++;
        row.discTotalC += cents(p.amount);
      } else {
        row.payCount++;
        row.payTotalC += cents(p.amount);
      }
    }

    for (const b of billsInPeriod) {
      const c = cMap.get(String(b.customerId));
      const a = resolveActor(b._updatedBy, '', '', '', c, mMap);
      const row = ensureRow(a);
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

    for (const row of summaryMap.values()) {
      const grpCusts = row.assignedGroup
        ? customers.filter((s) => normGroup(s.group) === row.assignedGroup)
        : customers;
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
      row.periodDebtC = row.readBilledC - row.payTotalC - row.discTotalC;
    }

    const summaryRows = Array.from(summaryMap.values()).sort(
      (a, b) => b.payTotalC - a.payTotalC || b.readBilledC - a.readBilledC || a.name.localeCompare(b.name, 'ar')
    );

    const spanDays = from && to ? daysBetweenInclusive(from, to) : 0;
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
          <span class="actions" style="gap:5px">
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.printThermal()">حراري</button>
          </span>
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
          <button type="button" class="small secondary" onclick="AlmunirTools.sharePaymentOperation(${jsStr(p.id)})">مشاركة</button>
          ${disc ? '' : `<button type="button" class="small good" onclick="AlmunirTools.openPostReceiptModal(${jsStr(p.id)},false)">رسالة</button>`}
          <button type="button" class="small secondary" onclick="openEditPayment(${jsStr(p.id)})">تعديل</button>
          <button type="button" class="small secondary" onclick="reprint(${jsStr(p.id)})">PDF</button>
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
          <span class="actions" style="gap:5px">
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.printReadingsPDF()">طباعة PDF</button>
          </span>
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
          <button type="button" class="small secondary" onclick="AlmunirTools.shareReadingOperation(${jsStr(b.id)})">مشاركة</button>
          <button type="button" class="small secondary" onclick="openEditBill(${jsStr(b.id)})">تعديل</button>
          <button type="button" class="small secondary" onclick="printThermalInvoice(${jsStr(b.id)})">حراري</button>
          <button type="button" class="small secondary" onclick="printInvoice(${jsStr(b.id)})">PDF</button>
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

  function render() {
    const sec = document.getElementById('ownerReports');
    if (!sec) return;
    if (global.isCollectorMode?.()) return;
    bindMenuDismiss();

    const ds = buildDataset();

    // Update active period indicator badge (shown inside advanced panel + tiny strip when non-default)
    const badgeEl = document.getElementById('orPeriodBadge');
    if (badgeEl) {
      const presetTitle = PRESET_TITLES[_quickRange] || (_quickRange === 'month_pick' && ds.from ? arabicMonthLabel(ds.from.slice(0, 7)) : 'فترة مخصصة');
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

    // Highlight active-filter indicator dot on eye/filter button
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

    // Update top mode tabs cleanly (no clutter)
    const countMap = {
      summary: ds.payKind === 'discount' ? ds.filteredDiscounts.length : ds.filteredCashPayments.length,
      readings_summary: ds.filteredReadings.length,
      unread: ds.unreadCustomers.length,
      overdue: ds.overdueCustomers.length,
    };
    const cashMergedActive = global._cashMergedTab || 'vouchers';
    document.querySelectorAll('#orSubTabs button, #cashMergedTabs button[data-ortab]').forEach((b) => {
      const t = b.dataset.ortab;
      const base = b.dataset.label || b.textContent;
      if (!b.dataset.label) b.dataset.label = base;
      const isMatch =
        t === _subTab ||
        (t === 'summary' && _subTab === 'payments') ||
        (t === 'readings_summary' && _subTab === 'readings');
      b.innerHTML = `${esc(base)} <span class="num" style="opacity:.72;font-size:11px">(${countMap[t] ?? 0})</span>`;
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
    if (focusBar) focusBar.style.display = 'none';

    const bodyEl = document.getElementById('orBody');
    if (!bodyEl) return;

    // 1. تقرير التحصيل (نفس تصميم الصورة: اسم المحصل | العدد | المجموع + شريط الإجمالي الكحلي)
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

      const grandCount = shown.reduce((s, x) => s + x.count, 0);
      const grandTotalC = shown.reduce((s, x) => s + x.totalC, 0);
      const grandDiscC = shown.reduce((s, x) => s + x.extraDiscC, 0);
      const qTagS = ds.searchQ ? ` <span class="or-foot-sub">· بحث «${esc(ds.searchQ)}»</span>` : '';

      setFooterBar(
        `${isDiscOnly ? 'إجمالي الخصومات' : 'إجمالي التحصيل'} <span class="or-foot-sub num">(${numFmt(shown.length)} محصّل · ${numFmt(grandCount)} سند)</span>${grandDiscC > 0 ? ` <span class="or-foot-sub num">· خصم ${esc(numFmt(fromCents(grandDiscC)))}</span>` : ''}${qTagS}`,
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
            <td class="or-col-name"><button type="button" class="or-name-link">${esc(r.name)}</button>${x.extraDiscC > 0 ? `<div class="or-row-micro">خصم: <span class="num">${esc(numFmt(fromCents(x.extraDiscC)))}</span> (${x.extraDiscCount})</div>` : ''}</td>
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

    // 2. تقرير القراءات (نفس تصميم الصورة بالضبط: اسم المحصل | العدد | المجموع + شريط الإجمالي الكحلي)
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
      const zeroHidden = mapped.filter((x) => x.count === 0 && x.totalC === 0).length;
      const shown = mapped.filter((x) => {
        if (x.count > 0 || x.totalC > 0) return true;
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

      const grandCount = shown.reduce((s, x) => s + x.count, 0);
      const grandUnits = shown.reduce((s, x) => s + x.units, 0);
      const grandTotalC = shown.reduce((s, x) => s + x.totalC, 0);
      const qTagRd = ds.searchQ ? ` <span class="or-foot-sub">· بحث «${esc(ds.searchQ)}»</span>` : '';

      setFooterBar(
        `إجمالي القراءات <span class="or-foot-sub num">(${numFmt(shown.length)} محصّل · ${numFmt(grandCount)} قراءة · ${esc(numFmt(grandUnits))} K)</span>${qTagRd}`,
        `${esc(numFmt(fromCents(grandTotalC)))} <span class="or-foot-cur">ريال</span>`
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
            <td class="or-col-cnt num">${numFmt(x.count)}<div class="or-row-micro">${esc(numFmt(x.units))} K</div></td>
            <td class="or-col-sum num">${esc(numFmt(fromCents(x.totalC)))}</td>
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
      const pDebtSign = ds.periodDebtC > 0 ? '+' : '';
      const qTagO = ds.searchQ ? ` <span class="or-foot-sub">· بحث «${esc(ds.searchQ)}»</span>` : '';
      setFooterBar(
        `إجمالي المديونية <span class="or-foot-sub num">(${numFmt(ds.overdueCustomers.length)} مشترك${ds.hasRange ? ` · صافي الفترة: ${pDebtSign}${esc(numFmt(fromCents(ds.periodDebtC)))}` : ''})</span>${qTagO}`,
        `${esc(numFmt(fromCents(ds.totalOverdueC)))} <span class="or-foot-cur">ريال</span>`
      );
      if (!ds.overdueCustomers.length) {
        bodyEl.innerHTML = '<div class="empty" style="margin:24px 12px">لا توجد مديونيات مستحقة ضمن التصفية الحالية.</div>';
        return;
      }
      const rows = ds.overdueCustomers.map((s) => {
        const g = normGroup(s.group);
        const pNetC = ds.periodNetByCustC.get(String(s.id)) || 0;
        return [
          `<b>${esc(s.name || '—')}</b>`,
          g ? `م${esc(g)}` : '—',
          `<span class="num">${esc(s.meterNo || '—')}</span>`,
          `<span class="num">${esc(s.phone || '—')}</span>`,
          `<b class="red num">${esc(numFmt(s.balance))}</b>`,
          ds.hasRange
            ? `<span class="num ${pNetC > 0 ? 'red' : (pNetC < 0 ? 'green' : 'muted')}">${pNetC > 0 ? '+' : ''}${esc(numFmt(fromCents(pNetC)))}</span>`
            : '<span class="muted">—</span>',
          `<div class="btn-row-act">
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.openStatementPicker(${jsStr(s.id)})">كشف</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.openDiscountModal(${jsStr(s.id)},false)">خصم</button>
            <button type="button" class="small good" onclick="openPayment(${jsStr(s.id)})">تحصيل</button>
          </div>`,
        ];
      });
      bodyEl.innerHTML = tableHtml(
        ['المشترك', 'المجموعة', 'العداد', 'الهاتف', 'المديونية الإجمالية', 'صافي الفترة', 'إجراءات'],
        rows,
        null,
        (r, i) => {
          const s = ds.overdueCustomers[i];
          return s ? `data-card-cid="${esc(String(s.id))}" data-mode="customers"` : '';
        }
      );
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
            <input id="orStmtSearch" type="search" placeholder="الاسم، العداد، الهاتف، الحساب…" oninput="AlmunirOwnerReports._filterStmtCustomers()" autocomplete="off">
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
            <button type="button" class="small good" onclick="AlmunirOwnerReports._printStmtPDF()">طباعة / PDF</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports._shareStmt()">مشاركة</button>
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

  function _printStmtPDF() {
    const v = _computeStmtView();
    if (!v) return global.appNotice?.('اختر مشتركاً أولاً.');
    const custName = String(v.s.name || 'المشترك').trim() || 'المشترك';
    const safe = custName.replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || 'المشترك';
    const html = _buildStmtHtml(v);
    if (typeof window !== 'undefined' && window.AndroidApp?.sharePdf) {
      window.AndroidApp.sharePdf(html, `${safe}.pdf`, custName);
      return;
    }
    global.openPdfOutput?.(custName, html, `${safe}.html`, { printTitle: custName });
  }

  function _shareStmt() {
    const v = _computeStmtView();
    if (!v) return global.appNotice?.('اختر مشتركاً أولاً.');
    const custName = String(v.s.name || 'المشترك').trim() || 'المشترك';
    const safe = custName.replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || 'المشترك';
    const periodTxt = v.hasRange ? ` (${v.from || 'البداية'} إلى ${v.to || 'الآن'})` : '';
    const txt = `كشف حساب: ${v.s.name}${periodTxt}\nالفواتير: ${moneyFmt(v.billed)}\nالسداد: ${moneyFmt(v.cash)}${v.discount > 0 ? `\nالخصومات: ${moneyFmt(v.discount)}` : ''}\nالرصيد الحالي: ${moneyFmt(v.currentBalance)}\n— ${global.D?.settings?.name || 'المنير'}`;
    if (typeof window !== 'undefined' && window.AndroidApp?.sharePdf) {
      const html = _buildStmtHtml(v);
      if (html) {
        window.AndroidApp.sharePdf(html, `${safe}.pdf`, custName);
        return;
      }
    }
    if (navigator.share) {
      navigator.share({ title: custName, text: txt }).catch(() => _printStmtPDF());
    } else {
      _printStmtPDF();
    }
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
      <input id="orDiscSearch" type="search" placeholder="الاسم أو رقم العداد أو الهاتف…" oninput="AlmunirOwnerReports._filterDiscCustomers()" autocomplete="off" style="margin-bottom:6px">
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

  // ── الطباعة والتصدير المختصر ────────────────────────────────────
  function printCollectionCompactPDF() {
    closeReportMenu();
    const ds = buildDataset();
    const isDiscOnly = ds.payKind === 'discount';
    const base = ds.cf !== 'all' ? ds.summaryRows.filter((r) => r.key === ds.cf) : ds.summaryRows;
    const rows = base
      .map((r) => ({
        name: r.name,
        count: isDiscOnly ? r.discCount : r.payCount,
        totalC: isDiscOnly ? r.discTotalC : r.payTotalC,
      }))
      .filter((x) => _showZero || x.count > 0 || x.totalC > 0)
      .sort((a, b) => b.totalC - a.totalC || b.count - a.count);

    const grandCount = rows.reduce((s, x) => s + x.count, 0);
    const grandTotalC = rows.reduce((s, x) => s + x.totalC, 0);

    const html = global.AlmunirPDF.buildTableReportHTML({
      title: isDiscOnly ? 'تقرير الخصومات حسب المحصل' : 'تقرير تحصيل المحصلين',
      subtitleLines: [
        `الفترة: <b>${esc(ds.periodLabel)}</b>${ds.spanDays ? ` (${esc(arabicDaysLabel(ds.spanDays))})` : ''}`,
        ds.gf !== 'all' ? `المجموعة: <b>${ds.gf === 'none' ? 'بدون مجموعة' : 'مجموعة ' + esc(ds.gf)}</b>` : '',
        ds.searchQ ? `تصفية بحث: <b>${esc(ds.searchQ)}</b>` : '',
      ].filter(Boolean),
      kpis: [
        { label: isDiscOnly ? 'إجمالي الخصومات' : 'إجمالي التحصيل', value: moneyFmt(fromCents(grandTotalC)), tone: 'green' },
        { label: 'إجمالي العدد', value: numFmt(grandCount), tone: 'navy' },
      ],
      columns: ['اسم المحصل', 'العدد', 'المجموع'],
      rows: rows.map((x) => [
        `<b style="color:#1b5e96">${esc(x.name)}</b>`,
        `<span class="num">${numFmt(x.count)}</span>`,
        `<b class="num">${esc(numFmt(fromCents(x.totalC)))}</b>`,
      ]),
      footerCells: `<td><b>${isDiscOnly ? 'إجمالي الخصومات' : 'إجمالي التحصيل'}</b></td><td class="num-cell"><b>${numFmt(grandCount)}</b></td><td class="num-cell"><b>${esc(moneyFmt(fromCents(grandTotalC)))}</b></td>`,
      settings: global.D?.settings || {},
    });
    global.openPdfOutput?.('تقرير التحصيل', html, `تقرير-التحصيل-${localDay()}.html`);
  }

  function printReadingsCompactPDF() {
    closeReportMenu();
    const ds = buildDataset();
    const base = ds.cf !== 'all' ? ds.summaryRows.filter((r) => r.key === ds.cf) : ds.summaryRows;
    const rows = base
      .map((r) => ({
        name: r.name,
        count: r.readCount,
        units: r.readUnits,
        totalC: r.readBilledC,
      }))
      .filter((x) => _showZero || x.count > 0 || x.totalC > 0)
      .sort((a, b) => b.totalC - a.totalC || b.count - a.count);

    const grandCount = rows.reduce((s, x) => s + x.count, 0);
    const grandUnits = rows.reduce((s, x) => s + x.units, 0);
    const grandTotalC = rows.reduce((s, x) => s + x.totalC, 0);

    const html = global.AlmunirPDF.buildTableReportHTML({
      title: 'تقرير القراءات حسب المحصل',
      subtitleLines: [
        `الفترة: <b>${esc(ds.periodLabel)}</b>${ds.spanDays ? ` (${esc(arabicDaysLabel(ds.spanDays))})` : ''}`,
        ds.dateMode === 'cycle' ? 'أساس القراءات: <b>دورة الفاتورة</b>' : '',
        ds.gf !== 'all' ? `المجموعة: <b>${ds.gf === 'none' ? 'بدون مجموعة' : 'مجموعة ' + esc(ds.gf)}</b>` : '',
        ds.searchQ ? `تصفية بحث: <b>${esc(ds.searchQ)}</b>` : '',
      ].filter(Boolean),
      kpis: [
        { label: 'إجمالي القراءات', value: moneyFmt(fromCents(grandTotalC)), tone: 'navy' },
        { label: 'العدد', value: numFmt(grandCount) },
        { label: 'الاستهلاك', value: `${numFmt(grandUnits)} K` },
      ],
      columns: ['اسم المحصل', 'العدد', 'الاستهلاك (K)', 'المجموع'],
      rows: rows.map((x) => [
        `<b style="color:#1b5e96">${esc(x.name)}</b>`,
        `<span class="num">${numFmt(x.count)}</span>`,
        `<span class="num">${esc(numFmt(x.units))}</span>`,
        `<b class="num">${esc(numFmt(fromCents(x.totalC)))}</b>`,
      ]),
      footerCells: `<td><b>إجمالي القراءات</b></td><td class="num-cell"><b>${numFmt(grandCount)}</b></td><td class="num-cell"><b>${esc(numFmt(grandUnits))} K</b></td><td class="num-cell"><b>${esc(moneyFmt(fromCents(grandTotalC)))}</b></td>`,
      settings: global.D?.settings || {},
    });
    global.openPdfOutput?.('تقرير القراءات', html, `تقرير-القراءات-مختصر-${localDay()}.html`);
  }

  function printSummaryPDF() {
    closeReportMenu();
    const ds = buildDataset();
    const rows = ds.summaryRows;
    const totalPays = rows.reduce((s, r) => s + r.payCount, 0);
    const totalReads = rows.reduce((s, r) => s + r.readCount, 0);
    const totalUnits = rows.reduce((s, r) => s + r.readUnits, 0);

    const kpis = [
      { label: 'إجمالي التحصيل', value: moneyFmt(fromCents(ds.totalPayC)), tone: 'green' },
      { label: 'إجمالي القراءات', value: `${moneyFmt(fromCents(ds.totalBilledC))} (${ds.filteredReadings.length})`, tone: 'navy' },
      { label: 'إجمالي المديونية', value: moneyFmt(fromCents(ds.totalOverdueC)), tone: 'red' },
    ];
    if (ds.hasRange) {
      kpis.push({
        label: 'صافي مديونية الفترة',
        value: `${ds.periodDebtC > 0 ? '+' : ''}${moneyFmt(fromCents(ds.periodDebtC))}`,
        tone: ds.periodDebtC > 0 ? 'red' : 'green',
      });
    }

    const html = global.AlmunirPDF.buildTableReportHTML({
      title: 'تقرير المتحصلين المختصر',
      subtitleLines: [
        `الفترة: <b>${esc(ds.periodLabel)}</b>${ds.spanDays ? ` (${esc(arabicDaysLabel(ds.spanDays))})` : ''}`,
        ds.dateMode === 'cycle' ? 'أساس القراءات: <b>دورة الفاتورة</b>' : '',
        ds.gf !== 'all' ? `المجموعة: <b>${ds.gf === 'none' ? 'بدون مجموعة' : 'مجموعة ' + esc(ds.gf)}</b>` : '',
        ds.cf !== 'all' && ds.selectedActor ? `المتحصل: <b>${esc(ds.selectedActor.name)} (${esc(ds.selectedActor.code)})</b>` : '',
        ds.payKind === 'cash' ? 'نوع السند: <b>تحصيل نقدي فقط</b>' : (ds.payKind === 'discount' ? 'نوع السند: <b>خصومات فقط</b>' : ''),
        ds.searchQ ? `تصفية بحث: <b>${esc(ds.searchQ)}</b>` : '',
        ds.totalDiscC > 0 ? `الخصومات خلال الفترة: <b>${esc(moneyFmt(fromCents(ds.totalDiscC)))}</b> (${ds.filteredDiscounts.length})` : '',
      ].filter(Boolean),
      kpis,
      columns: ['#', 'المتحصل', 'الرمز', 'المجموعة', 'السندات', 'التحصيل', 'القراءات', 'الاستهلاك', 'قيمة القراءات', 'المديونية (إجمالي)', 'مديونية الفترة'],
      rows: rows.map((r, i) => [
        String(i + 1),
        `<b>${esc(r.name)}</b>`,
        `<span class="num">${esc(r.code)}</span>`,
        r.assignedGroup ? `م${esc(r.assignedGroup)}` : 'الكل',
        `<span class="num">${r.payCount}</span>`,
        `<span class="num green">${esc(moneyFmt(fromCents(r.payTotalC)))}</span>`,
        `<span class="num">${r.readCount}</span>`,
        `<span class="num">${esc(numFmt(r.readUnits))}</span>`,
        `<span class="num navy">${esc(moneyFmt(fromCents(r.readBilledC)))}</span>`,
        `<span class="num red">${esc(moneyFmt(fromCents(r.groupDebtC)))}</span>`,
        `<span class="num ${r.periodDebtC > 0 ? 'red' : 'green'}">${r.periodDebtC > 0 ? '+' : ''}${esc(moneyFmt(fromCents(r.periodDebtC)))}</span>`,
      ]),
      footerCells: `<td colspan="4">الإجمالي</td><td class="num-cell">${totalPays}</td><td class="num-cell">${esc(moneyFmt(fromCents(sumCents(rows, (r) => fromCents(r.payTotalC)))))}</td><td class="num-cell">${totalReads}</td><td class="num-cell">${esc(numFmt(totalUnits))}</td><td class="num-cell">${esc(moneyFmt(fromCents(sumCents(rows, (r) => fromCents(r.readBilledC)))))}</td><td class="num-cell">${esc(moneyFmt(fromCents(ds.totalOverdueC)))}</td><td class="num-cell">${ds.periodDebtC > 0 ? '+' : ''}${esc(moneyFmt(fromCents(ds.periodDebtC)))}</td>`,
      settings: global.D?.settings || {},
    });
    global.openPdfOutput?.('تقرير المتحصلين', html, `تقرير-المتحصلين-${localDay()}.html`);
  }

  function printReadingsPDF() {
    const ds = buildDataset();
    const list = ds.filteredReadings;
    const html = global.AlmunirPDF.buildTableReportHTML({
      title: 'تقرير القراءات',
      subtitleLines: [
        `الفترة: <b>${esc(ds.periodLabel)}</b>${ds.spanDays ? ` (${esc(arabicDaysLabel(ds.spanDays))})` : ''}`,
        ds.dateMode === 'cycle' ? 'أساس القراءات: <b>دورة الفاتورة</b>' : '',
        ds.cf !== 'all' && ds.selectedActor ? `المتحصل / المسجّل: <b>${esc(ds.selectedActor.name)} (${esc(ds.selectedActor.code)})</b>` : '',
        ds.gf !== 'all' ? `المجموعة: <b>${ds.gf === 'none' ? 'بدون مجموعة' : 'مجموعة ' + esc(ds.gf)}</b>` : '',
        ds.searchQ ? `تصفية بحث: <b>${esc(ds.searchQ)}</b>` : '',
        `المتبقي دون قراءة: <b>${ds.unreadCustomers.length}</b> (${ds.readPctInScope}% إنجاز)`,
      ].filter(Boolean),
      kpis: [
        { label: 'عدد القراءات', value: String(list.length) },
        { label: 'إجمالي الاستهلاك', value: `${numFmt(ds.totalUnits)} K` },
        { label: 'إجمالي القراءات', value: moneyFmt(fromCents(ds.totalBilledC)), tone: 'navy' },
        { label: 'بانتظار القراءة', value: String(ds.unreadCustomers.length), tone: ds.unreadCustomers.length ? 'red' : 'green' },
      ],
      columns: ['#', 'التاريخ', 'الدورة', 'المشترك', 'العداد', 'سابق', 'حالي', 'الاستهلاك', 'القيمة', 'المسجّل'],
      rows: list.map((b, i) => {
        const c = ds.cMap.get(String(b.customerId));
        const a = resolveActor(b._updatedBy, '', '', '', c, ds.mMap);
        return [
          String(i + 1),
          `<span class="num">${esc(billDateOf(b) || '—')}</span>`,
          `<span class="num">${esc(b.cycle || '—')}</span>`,
          `<b>${esc(b.customerName || '—')}</b>`,
          `<span class="num">${esc(b.meterNo || c?.meterNo || '—')}</span>`,
          `<span class="num">${numFmt(b.previous)}</span>`,
          `<span class="num">${numFmt(b.current)}</span>`,
          `<span class="num">${numFmt(b.units)}</span>`,
          `<span class="num navy">${esc(moneyFmt(b.amount))}</span>`,
          esc(a.name),
        ];
      }),
      footerCells: `<td colspan="7">الإجمالي</td><td class="num-cell">${esc(numFmt(ds.totalUnits))} K</td><td class="num-cell">${esc(moneyFmt(fromCents(ds.totalBilledC)))}</td><td></td>`,
      settings: global.D?.settings || {},
    });
    global.openPdfOutput?.('تقرير القراءات', html, `تقرير-القراءات-${localDay()}.html`);
  }

  function printThermal() {
    const ds = buildDataset();
    if (!global.AlmunirThermal) return global.appNotice?.('وحدة الطابعة الحرارية غير محملة');
    const who = ds.cf !== 'all' && ds.selectedActor
      ? `${ds.selectedActor.code} · ${ds.selectedActor.name}`
      : 'جميع المتحصلين';
    global.AlmunirThermal.printDailyCollectionReport(ds.filteredCashPayments, ds.periodLabel, global.D?.settings || {}, who);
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
      ['المشترك', 'المجموعة', 'العداد', 'الهاتف', 'المديونية الإجمالية', 'صافي الفترة'],
      ...ds.overdueCustomers.map((s) => [
        s.name || '',
        normGroup(s.group) ? `مجموعة ${normGroup(s.group)}` : '',
        s.meterNo || '',
        s.phone || '',
        Number(s.balance) || 0,
        ds.hasRange ? fromCents(ds.periodNetByCustC.get(String(s.id)) || 0) : '',
      ]),
    ]);
    global.XLSX.utils.book_append_sheet(wb, debtSheet, 'المديونية');

    global.XLSX.writeFile(wb, `تقرير-المتحصلين-والقراءات-${localDay()}.xlsx`);
    global.showToast?.('تم تصدير ملف Excel بنجاح');
  }

  global.AlmunirOwnerReports = {
    render,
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
    printCollectionCompactPDF,
    printReadingsCompactPDF,
    printSummaryPDF,
    printReadingsPDF,
    printThermal,
    exportExcel,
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
    _printStmtPDF,
    _shareStmt,
    _openDiscountFromStmt,
    _openPayFromStmt,
    _filterDiscCustomers,
    _updateDiscPreview,
  };
})(window);

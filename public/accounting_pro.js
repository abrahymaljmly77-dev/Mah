/* Al-Munir Accounting Pro — Double-Entry, Multi-Currency Vouchers, Statements, Financial Reports & RBAC Audit */
(function (global) {
  'use strict';

  const ACCOUNT_CATEGORIES = [
    { key: 'cash', label: 'صندوق نقدي', nature: 'debit', prefix: '111' },
    { key: 'bank', label: 'بنك / محفظة', nature: 'debit', prefix: '112' },
    { key: 'customer', label: 'عميل', nature: 'debit', prefix: '121' },
    { key: 'asset', label: 'أصول وعهد', nature: 'debit', prefix: '131' },
    { key: 'supplier', label: 'مورد', nature: 'credit', prefix: '211' },
    { key: 'liability', label: 'التزامات', nature: 'credit', prefix: '221' },
    { key: 'equity', label: 'رأس المال وحقوق الملكية', nature: 'credit', prefix: '311' },
    { key: 'revenue', label: 'إيرادات', nature: 'credit', prefix: '411' },
    { key: 'expense', label: 'مصروفات', nature: 'debit', prefix: '511' },
    { key: 'general', label: 'حساب عام', nature: 'debit', prefix: '611' },
  ];

  const CATEGORY_MAP = new Map(ACCOUNT_CATEGORIES.map((c) => [c.key, c]));

  const VOUCHER_TYPES = {
    receipt: { label: 'سند قبض', prefix: 'REC', tone: 'green' },
    payment: { label: 'سند صرف', prefix: 'PAY', tone: 'red' },
    transfer: { label: 'سند تحويل', prefix: 'TRF', tone: 'blue' },
    journal: { label: 'قيد يومية مزدوج', prefix: 'JRN', tone: 'navy' },
    single: { label: 'حركة منفردة', prefix: 'SGL', tone: 'muted' },
  };

  const DEFAULT_CURRENCIES = [
    { id: 'cur_YER', code: 'YER', name: 'ريال يمني', symbol: 'ر.ي', rate: 1, isBase: true, isActive: true },
    { id: 'cur_SAR', code: 'SAR', name: 'ريال سعودي', symbol: 'ر.س', rate: 140, isBase: false, isActive: true },
    { id: 'cur_USD', code: 'USD', name: 'دولار أمريكي', symbol: '$', rate: 530, isBase: false, isActive: true },
  ];

  const state = {
    subTab: 'accounts', // 'accounts' | 'vouchers' | 'currencies' | 'reports' | 'governance'
    reportKind: 'statement', // 'statement' | 'trial_balance' | 'periodic' | 'income_statement' | 'balance_sheet'
    periodMode: 'monthly', // 'daily' | 'monthly' | 'annual'
    accCatFilter: 'all',
    showArchivedAccounts: false,
    voucherTypeFilter: 'all',
    voucherCurrFilter: 'all',
    voucherArchiveFilter: 'active', // 'active' | 'archived' | 'all'
    statementAccountId: '',
    statementCurrency: 'ALL',
    auditSearch: '',
    draftLines: [],
  };

  function getD() {
    return global.D || (global.almunirBackup && global.almunirBackup.getRawData && global.almunirBackup.getRawData()) || {
      settings: {},
      accounts: [],
      ledger: [],
      currencies: [],
      accountAudit: [],
    };
  }

  function escHtml(v) {
    if (typeof global.esc === 'function') return global.esc(v);
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function jsArg(v) {
    if (typeof global.jsStr === 'function') return global.jsStr(v);
    return JSON.stringify(String(v ?? '')).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '\\u003c');
  }

  function todayStr() {
    if (typeof global.localDay === 'function') return global.localDay();
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function nextId() {
    if (typeof global.ID === 'function') return global.ID();
    return Date.now() * 1000 + Math.floor(Math.random() * 1000);
  }

  function normSearchStr(s) {
    if (typeof global.normSearch === 'function') return global.normSearch(s);
    return String(s ?? '').trim().toLowerCase();
  }

  function matchSearchStr(hay, q) {
    if (typeof global.matchesQuery === 'function') return global.matchesQuery(hay, q);
    const nq = normSearchStr(q);
    if (!nq) return true;
    const nh = normSearchStr(hay);
    return nq.split(' ').every((t) => nh.includes(t));
  }

  function cents(n) {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round((v + Number.EPSILON) * 100) : 0;
  }

  function fromCents(c) {
    return Number(c || 0) / 100;
  }

  function roundRate(r) {
    const v = Number(r);
    if (!Number.isFinite(v) || v <= 0) return 1;
    return Math.round((v + Number.EPSILON) * 1000000) / 1000000;
  }

  function toBaseCents(foreignAmt, rate) {
    const fc = cents(foreignAmt);
    const r = roundRate(rate);
    return Math.round(fc * r);
  }

  function numFmt(n, maxDec = 2) {
    return (Number(n) || 0).toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxDec,
    });
  }

  function ensureCurrencies(D) {
    D = D || getD();
    if (!Array.isArray(D.currencies) || !D.currencies.length) {
      D.currencies = DEFAULT_CURRENCIES.map((c) => ({ ...c }));
    }
    const hasBase = D.currencies.some((c) => c && c.isBase);
    if (!hasBase && D.currencies.length) {
      D.currencies[0].isBase = true;
      D.currencies[0].rate = 1;
    }
    for (const c of D.currencies) {
      if (!c) continue;
      c.code = String(c.code || 'YER').toUpperCase();
      if (c.isBase) {
        c.rate = 1;
        c.isActive = true;
      } else {
        c.rate = roundRate(c.rate);
      }
      if (!c.id) c.id = `cur_${c.code}`;
    }
    return D.currencies;
  }

  function getCurrencyMap(D) {
    const list = ensureCurrencies(D);
    return new Map(list.map((c) => [String(c.code).toUpperCase(), c]));
  }

  function getBaseCurrency(D) {
    const list = ensureCurrencies(D);
    return list.find((c) => c.isBase) || list[0] || DEFAULT_CURRENCIES[0];
  }

  function fmtCurrency(amt, code, D) {
    const map = getCurrencyMap(D);
    const base = getBaseCurrency(D);
    const key = String(code || base.code || 'YER').toUpperCase();
    const cur = map.get(key) || { symbol: key, code: key };
    const unit = cur.symbol || cur.code || 'ريال';
    return `${numFmt(amt)} ${unit}`;
  }

  function getAccountPolicy(D) {
    D = D || getD();
    const p = (D.settings && D.settings.accountPolicy) || {};
    return {
      restrictAccountantDelete: Boolean(p.restrictAccountantDelete),
      requireDoubleEntry: Boolean(p.requireDoubleEntry),
      lockCurrencyRatesToAdmin: Boolean(p.lockCurrencyRatesToAdmin),
    };
  }

  function getActorContext() {
    const cs = global.AlmunirCloudSync;
    const role = String(cs?.getRole?.() || 'owner').trim() || 'owner';
    const isAdminOrOwner = role === 'owner' || role === 'admin' || !cs?.isConnected?.();
    const isAccountant = role === 'editor';
    const isCollector = role === 'collector' || (typeof global.isCollectorMode === 'function' && global.isCollectorMode());
    const name = String(cs?.getUserDisplayName?.() || getD()?.settings?.delegateName || 'المدير').trim() || 'المدير';
    const email = String(cs?.getUserEmail?.() || '').trim();
    const uid = String(cs?.getUserUid?.() || '').trim();
    const policy = getAccountPolicy();
    return {
      role,
      roleLabel: role === 'owner' ? 'المالك' : role === 'admin' ? 'المدير المشارك' : role === 'editor' ? 'المحاسب' : role === 'collector' ? 'المحصّل' : 'مستخدم',
      name,
      email,
      uid,
      isAdminOrOwner,
      isAccountant,
      isCollector,
      canEditAccounts: !isCollector && (isAdminOrOwner || isAccountant),
      canPostVouchers: !isCollector && (isAdminOrOwner || isAccountant),
      canArchiveVouchers: !isCollector && (isAdminOrOwner || isAccountant),
      canDeleteVouchers: !isCollector && (isAdminOrOwner || (isAccountant && !policy.restrictAccountantDelete)),
      canEditCurrencies: !isCollector && (isAdminOrOwner || (isAccountant && !policy.lockCurrencyRatesToAdmin)),
      canManagePolicy: !isCollector && isAdminOrOwner,
    };
  }

  function denyActionIf(cond, msg) {
    if (typeof global.denyCollector === 'function' && global.denyCollector()) return true;
    if (!cond) {
      if (typeof global.appNotice === 'function') global.appNotice(msg, 'تنبيه الصلاحيات');
      return true;
    }
    return false;
  }

  function logAudit(action, details) {
    const D = getD();
    const actor = getActorContext();
    const nowIso = new Date().toISOString();
    const day = details?.date || todayStr();
    D.accountAudit = Array.isArray(D.accountAudit) ? D.accountAudit : [];
    const rec = {
      id: `aud_${nextId()}`,
      action,
      date: day,
      at: nowIso,
      actorName: actor.name,
      actorRole: actor.role,
      refNo: String(details?.refNo || ''),
      targetName: String(details?.targetName || ''),
      amount: Number(details?.amount) || 0,
      currency: String(details?.currency || getBaseCurrency(D).code),
      summary: String(details?.summary || ''),
    };
    D.accountAudit.unshift(rec);
    if (D.accountAudit.length > 1000) D.accountAudit.length = 1000;

    if (global.AlmunirCloudSync?.isConnected?.() && typeof global.AlmunirCloudSync?.recordAccountingActivity === 'function') {
      try {
        global.AlmunirCloudSync.recordAccountingActivity({
          action,
          customerId: String(details?.targetId || ''),
          customerName: String(details?.targetName || ''),
          refNo: String(details?.refNo || ''),
          amount: Math.max(0, Number(details?.amount) || 0),
          summary: String(details?.summary || ''),
          date: /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : todayStr(),
        });
      } catch {}
    }
  }

  function normalizeAccountObj(a) {
    if (!a || typeof a !== 'object') return null;
    const cat = CATEGORY_MAP.has(a.category) ? a.category : 'general';
    const catDef = CATEGORY_MAP.get(cat);
    const nature = a.nature === 'debit' || a.nature === 'credit' ? a.nature : (catDef?.nature || 'debit');
    return {
      ...a,
      id: a.id,
      name: String(a.name || ''),
      note: String(a.note || ''),
      created: String(a.created || ''),
      code: String(a.code || ''),
      category: cat,
      categoryLabel: catDef?.label || 'حساب عام',
      nature,
      phone: String(a.phone || ''),
      address: String(a.address || ''),
      taxNo: String(a.taxNo || ''),
      currency: String(a.currency || '').toUpperCase(),
      creditLimit: Number(a.creditLimit) || 0,
      archived: Boolean(a.archived),
    };
  }

  function normalizeLedgerLine(x, D) {
    const baseCur = getBaseCurrency(D).code;
    const cur = String(x.currency || baseCur).toUpperCase();
    const rate = roundRate(x.exchangeRate || 1);
    const baseAmt = Number(x.baseAmount) > 0 ? Number(x.baseAmount) : Number(x.amount) || 0;
    const foreignAmt = Number(x.foreignAmount) > 0 ? Number(x.foreignAmount) : (cur === baseCur ? baseAmt : fromCents(Math.round(cents(baseAmt) / rate)));
    return {
      ...x,
      id: x.id,
      accountId: x.accountId,
      type: x.type === 'credit' ? 'credit' : 'debit',
      amount: baseAmt,
      baseAmount: baseAmt,
      baseCents: cents(baseAmt),
      foreignAmount: foreignAmt,
      foreignCents: cents(foreignAmt),
      currency: cur,
      exchangeRate: rate,
      date: String(x.date || ''),
      note: String(x.note || ''),
      voucherId: String(x.voucherId || ''),
      voucherNo: String(x.voucherNo || ''),
      voucherType: String(x.voucherType || (x.voucherId ? 'journal' : 'single')),
      reference: String(x.reference || ''),
      archived: Boolean(x.archived),
      actorName: String(x.actorName || ''),
      createdAtIso: String(x.createdAtIso || ''),
    };
  }

  function computeAccountStats(accountId, opts = {}, D = getD()) {
    const k = String(accountId);
    const includeArchived = Boolean(opts.includeArchived);
    const from = String(opts.from || '');
    const to = String(opts.to || '');
    const baseCur = getBaseCurrency(D).code;
    const byCurrency = new Map();
    let debitBaseC = 0;
    let creditBaseC = 0;
    let count = 0;

    for (const raw of D.ledger || []) {
      if (String(raw.accountId) !== k) continue;
      const x = normalizeLedgerLine(raw, D);
      if (!includeArchived && x.archived) continue;
      if (from && x.date < from) continue;
      if (to && x.date > to) continue;
      count++;
      if (x.type === 'debit') debitBaseC += x.baseCents;
      else creditBaseC += x.baseCents;

      const cCode = x.currency || baseCur;
      if (!byCurrency.has(cCode)) {
        byCurrency.set(cCode, { currency: cCode, debitForeignC: 0, creditForeignC: 0, debitBaseC: 0, creditBaseC: 0, count: 0 });
      }
      const bucket = byCurrency.get(cCode);
      bucket.count++;
      if (x.type === 'debit') {
        bucket.debitForeignC += x.foreignCents;
        bucket.debitBaseC += x.baseCents;
      } else {
        bucket.creditForeignC += x.foreignCents;
        bucket.creditBaseC += x.baseCents;
      }
    }

    const currencies = Array.from(byCurrency.values()).map((b) => ({
      ...b,
      netCreditForeignC: b.creditForeignC - b.debitForeignC,
      netDebitForeignC: b.debitForeignC - b.creditForeignC,
      netCreditBaseC: b.creditBaseC - b.debitBaseC,
      netDebitBaseC: b.debitBaseC - b.creditBaseC,
    }));

    return {
      count,
      debitBaseC,
      creditBaseC,
      netCreditBaseC: creditBaseC - debitBaseC,
      netDebitBaseC: debitBaseC - creditBaseC,
      currencies,
    };
  }

  function nextVoucherNo(voucherType, D = getD()) {
    const def = VOUCHER_TYPES[voucherType] || VOUCHER_TYPES.journal;
    const prefix = `${def.prefix}-`;
    let maxNum = 0;
    for (const raw of D.ledger || []) {
      const vn = String(raw.voucherNo || '');
      if (!vn.startsWith(prefix)) continue;
      const tail = Number.parseInt(vn.slice(prefix.length), 10);
      if (Number.isFinite(tail) && tail > maxNum) maxNum = tail;
    }
    return `${prefix}${String(maxNum + 1).padStart(4, '0')}`;
  }

  function suggestAccountCode(category, D = getD()) {
    const def = CATEGORY_MAP.get(category) || CATEGORY_MAP.get('general');
    const pref = def.prefix || '611';
    let maxSeq = 0;
    for (const a of D.accounts || []) {
      const code = String(a.code || '').trim();
      if (code.startsWith(pref)) {
        const tail = Number.parseInt(code.slice(pref.length), 10);
        if (Number.isFinite(tail) && tail > maxSeq) maxSeq = tail;
      }
    }
    return `${pref}${String(maxSeq + 1).padStart(2, '0')}`;
  }

  function validateBalancedVoucherLines(lines, D = getD()) {
    if (!Array.isArray(lines) || lines.length < 2) {
      return { ok: false, error: 'يتطلب القيد المزدوج سطرين على الأقل (طرف مدين وطرف دائن).', debitBaseC: 0, creditBaseC: 0, diffC: 0 };
    }
    const curMap = getCurrencyMap(D);
    const baseCode = getBaseCurrency(D).code;
    const accIds = new Set((D.accounts || []).map((a) => String(a.id)));
    let debitBaseC = 0;
    let creditBaseC = 0;
    const normalized = [];

    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i] || {};
      const accId = String(ln.accountId ?? '').trim();
      if (!accId || !accIds.has(accId)) {
        return { ok: false, error: `اختر الحساب في السطر رقم ${i + 1}`, debitBaseC, creditBaseC, diffC: 0 };
      }
      const side = ln.type === 'credit' ? 'credit' : (ln.type === 'debit' ? 'debit' : '');
      if (!side) {
        return { ok: false, error: `حدد نوع الحركة (مدين/دائن) في السطر ${i + 1}`, debitBaseC, creditBaseC, diffC: 0 };
      }
      const curCode = String(ln.currency || baseCode).toUpperCase();
      const curObj = curMap.get(curCode);
      const rate = curCode === baseCode ? 1 : roundRate(ln.exchangeRate || curObj?.rate || 1);
      if (!(rate > 0)) {
        return { ok: false, error: `سعر الصرف غير صالح في السطر ${i + 1}`, debitBaseC, creditBaseC, diffC: 0 };
      }
      const fAmt = fromCents(cents(ln.foreignAmount ?? ln.amount));
      if (!(fAmt > 0)) {
        return { ok: false, error: `أدخل مبلغاً أكبر من صفر في السطر ${i + 1}`, debitBaseC, creditBaseC, diffC: 0 };
      }
      const bCents = toBaseCents(fAmt, rate);
      if (bCents <= 0) {
        return { ok: false, error: `القيمة المعادلة بالعملة الأساسية يجب أن تتجاوز صفر في السطر ${i + 1}`, debitBaseC, creditBaseC, diffC: 0 };
      }
      if (side === 'debit') debitBaseC += bCents;
      else creditBaseC += bCents;
      normalized.push({
        accountId: ln.accountId,
        type: side,
        currency: curCode,
        exchangeRate: rate,
        foreignAmount: fAmt,
        baseAmount: fromCents(bCents),
        amount: fromCents(bCents),
        note: String(ln.note || '').trim(),
      });
    }

    const diffC = debitBaseC - creditBaseC;
    if (debitBaseC <= 0 || diffC !== 0) {
      return {
        ok: false,
        error: `القيد غير متوازن: إجمالي المدين (${fmtCurrency(fromCents(debitBaseC), baseCode, D)}) لا يساوي إجمالي الدائن (${fmtCurrency(fromCents(creditBaseC), baseCode, D)}). الفارق: ${fmtCurrency(fromCents(Math.abs(diffC)), baseCode, D)}`,
        debitBaseC,
        creditBaseC,
        diffC,
      };
    }

    return { ok: true, debitBaseC, creditBaseC, diffC: 0, lines: normalized };
  }

  function groupVouchers(D = getD()) {
    const accMap = new Map((D.accounts || []).map((a) => [String(a.id), normalizeAccountObj(a)]));
    const groups = new Map();
    const baseCur = getBaseCurrency(D).code;

    for (const raw of D.ledger || []) {
      const ln = normalizeLedgerLine(raw, D);
      const key = ln.voucherId ? `v:${ln.voucherId}` : `s:${ln.id}`;
      if (!groups.has(key)) {
        groups.set(key, {
          voucherId: ln.voucherId || String(ln.id),
          isGroupedVoucher: Boolean(ln.voucherId),
          voucherNo: ln.voucherNo || `SGL-${String(ln.id).slice(-4)}`,
          voucherType: ln.voucherId ? (ln.voucherType || 'journal') : 'single',
          date: ln.date,
          reference: ln.reference || '',
          archived: ln.archived,
          actorName: ln.actorName || '',
          createdAtIso: ln.createdAtIso || '',
          lines: [],
          currencies: new Set(),
          debitBaseC: 0,
          creditBaseC: 0,
          note: ln.note || '',
        });
      }
      const g = groups.get(key);
      const acc = accMap.get(String(ln.accountId));
      g.lines.push({ ...ln, accountName: acc?.name || 'حساب محذوف', accountCategory: acc?.category || 'general' });
      g.currencies.add(ln.currency || baseCur);
      if (ln.type === 'debit') g.debitBaseC += ln.baseCents;
      else g.creditBaseC += ln.baseCents;
      if (ln.archived) g.archived = true;
      if (!g.note && ln.note) g.note = ln.note;
    }

    const list = Array.from(groups.values()).map((g) => {
      const currencyList = Array.from(g.currencies);
      const primaryAmountC = Math.max(g.debitBaseC, g.creditBaseC);
      const isBalanced = g.isGroupedVoucher ? g.debitBaseC === g.creditBaseC : false;
      const summary = g.lines
        .map((l) => `${l.type === 'debit' ? 'مدين' : 'دائن'}: ${l.accountName} (${fmtCurrency(l.foreignAmount, l.currency, D)})`)
        .join(' | ');
      return {
        ...g,
        currencyList,
        primaryCurrency: currencyList[0] || baseCur,
        primaryAmount: fromCents(primaryAmountC),
        isBalanced,
        summary,
      };
    });

    list.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.voucherNo || '').localeCompare(String(a.voucherNo || ''), 'en', { numeric: true }));
    return list;
  }

  function computeFinancialReports(from = '', to = '', opts = {}, D = getD()) {
    if (from && to && from > to) {
      const t = from;
      from = to;
      to = t;
    }
    const includeArchived = Boolean(opts.includeArchived);
    const accounts = (D.accounts || []).map(normalizeAccountObj).filter(Boolean);
    const accStatsAll = new Map();
    const accStatsRange = new Map();
    const byCurrencyTotals = new Map();
    const periodMap = new Map();
    const baseCur = getBaseCurrency(D).code;
    ensureCurrencies(D).forEach((c) => {
      byCurrencyTotals.set(c.code, { code: c.code, name: c.name, symbol: c.symbol, rate: c.rate, debitForeignC: 0, creditForeignC: 0, count: 0 });
    });

    for (const a of accounts) {
      accStatsAll.set(String(a.id), { account: a, debitC: 0, creditC: 0, count: 0 });
      accStatsRange.set(String(a.id), { account: a, debitC: 0, creditC: 0, count: 0 });
    }

    let periodDebitC = 0;
    let periodCreditC = 0;
    let periodCount = 0;

    for (const raw of D.ledger || []) {
      const ln = normalizeLedgerLine(raw, D);
      if (!includeArchived && ln.archived) continue;
      const ak = String(ln.accountId);
      const inRange = (!from || ln.date >= from) && (!to || ln.date <= to);
      const upToEnd = !to || ln.date <= to;

      if (upToEnd) {
        if (!accStatsAll.has(ak)) {
          accStatsAll.set(ak, { account: normalizeAccountObj({ id: ln.accountId, name: 'حساب غير مصنف', category: 'general', nature: 'debit' }), debitC: 0, creditC: 0, count: 0 });
        }
        const sa = accStatsAll.get(ak);
        sa.count++;
        if (ln.type === 'debit') sa.debitC += ln.baseCents;
        else sa.creditC += ln.baseCents;
      }

      if (inRange) {
        periodCount++;
        if (ln.type === 'debit') periodDebitC += ln.baseCents;
        else periodCreditC += ln.baseCents;

        if (!accStatsRange.has(ak)) {
          accStatsRange.set(ak, { account: normalizeAccountObj({ id: ln.accountId, name: 'حساب غير مصنف', category: 'general', nature: 'debit' }), debitC: 0, creditC: 0, count: 0 });
        }
        const sr = accStatsRange.get(ak);
        sr.count++;
        if (ln.type === 'debit') sr.debitC += ln.baseCents;
        else sr.creditC += ln.baseCents;

        const cCode = ln.currency || baseCur;
        if (!byCurrencyTotals.has(cCode)) {
          byCurrencyTotals.set(cCode, { code: cCode, name: cCode, symbol: cCode, rate: ln.exchangeRate || 1, debitForeignC: 0, creditForeignC: 0, count: 0 });
        }
        const cb = byCurrencyTotals.get(cCode);
        cb.count++;
        if (ln.type === 'debit') cb.debitForeignC += ln.foreignCents;
        else cb.creditForeignC += ln.foreignCents;

        const pMode = opts.periodMode || state.periodMode || 'monthly';
        const pKey = pMode === 'daily' ? ln.date : pMode === 'annual' ? ln.date.slice(0, 4) : ln.date.slice(0, 7);
        if (!periodMap.has(pKey)) {
          periodMap.set(pKey, { period: pKey, debitC: 0, creditC: 0, receiptC: 0, paymentC: 0, transferC: 0, count: 0 });
        }
        const pm = periodMap.get(pKey);
        pm.count++;
        if (ln.type === 'debit') {
          pm.debitC += ln.baseCents;
          if (ln.voucherType === 'payment') pm.paymentC += ln.baseCents;
          if (ln.voucherType === 'transfer') pm.transferC += ln.baseCents;
        } else {
          pm.creditC += ln.baseCents;
          if (ln.voucherType === 'receipt') pm.receiptC += ln.baseCents;
        }
      }
    }

    // 1. Trial Balance (Cumulative as of `to` or range based; standard Trial Balance uses cumulative up to `to` when `from` empty, or filtered movements + closing balances)
    const trialRows = [];
    let tbMovDebitC = 0;
    let tbMovCreditC = 0;
    let tbBalDebitC = 0;
    let tbBalCreditC = 0;

    const tbSource = (from || to) ? accStatsRange : accStatsAll;
    for (const row of tbSource.values()) {
      if (!row.count) continue;
      const diffC = row.debitC - row.creditC;
      const balDebitC = diffC > 0 ? diffC : 0;
      const balCreditC = diffC < 0 ? Math.abs(diffC) : 0;
      tbMovDebitC += row.debitC;
      tbMovCreditC += row.creditC;
      tbBalDebitC += balDebitC;
      tbBalCreditC += balCreditC;
      trialRows.push({
        account: row.account,
        debitC: row.debitC,
        creditC: row.creditC,
        balDebitC,
        balCreditC,
        count: row.count,
      });
    }
    trialRows.sort((a, b) => String(a.account.code || '').localeCompare(String(b.account.code || ''), 'en', { numeric: true }) || a.account.name.localeCompare(b.account.name, 'ar'));

    // 2. Profit & Loss (Income Statement for selected range)
    const revRows = [];
    const expRows = [];
    let totalRevenueC = 0;
    let totalExpenseC = 0;
    for (const row of accStatsRange.values()) {
      if (!row.count) continue;
      if (row.account.category === 'revenue') {
        const netC = row.creditC - row.debitC;
        totalRevenueC += netC;
        revRows.push({ account: row.account, amountC: netC, count: row.count });
      } else if (row.account.category === 'expense') {
        const netC = row.debitC - row.creditC;
        totalExpenseC += netC;
        expRows.push({ account: row.account, amountC: netC, count: row.count });
      }
    }
    const netProfitC = totalRevenueC - totalExpenseC;

    // 3. Balance Sheet (Cumulative up to `to`)
    const assetCats = new Set(['cash', 'bank', 'customer', 'asset']);
    const liabCats = new Set(['supplier', 'liability']);
    const assetRows = [];
    const liabRows = [];
    const equityRows = [];
    let totalAssetsC = 0;
    let totalLiabC = 0;
    let totalEquityC = 0;
    let cumRevC = 0;
    let cumExpC = 0;

    for (const row of accStatsAll.values()) {
      if (!row.count) continue;
      const cat = row.account.category;
      if (cat === 'revenue') {
        cumRevC += row.creditC - row.debitC;
      } else if (cat === 'expense') {
        cumExpC += row.debitC - row.creditC;
      } else if (assetCats.has(cat)) {
        const netC = row.debitC - row.creditC;
        totalAssetsC += netC;
        assetRows.push({ account: row.account, amountC: netC });
      } else if (liabCats.has(cat)) {
        const netC = row.creditC - row.debitC;
        totalLiabC += netC;
        liabRows.push({ account: row.account, amountC: netC });
      } else if (cat === 'equity') {
        const netC = row.creditC - row.debitC;
        totalEquityC += netC;
        equityRows.push({ account: row.account, amountC: netC });
      } else {
        // general account classifies by its net balance side
        const diffC = row.debitC - row.creditC;
        if (diffC >= 0) {
          totalAssetsC += diffC;
          assetRows.push({ account: row.account, amountC: diffC });
        } else {
          totalLiabC += Math.abs(diffC);
          liabRows.push({ account: row.account, amountC: Math.abs(diffC) });
        }
      }
    }
    const retainedEarningsC = cumRevC - cumExpC;
    const totalLiabAndEquityC = totalLiabC + totalEquityC + retainedEarningsC;

    const periodicRows = Array.from(periodMap.values()).sort((a, b) => b.period.localeCompare(a.period));

    return {
      from,
      to,
      baseCurrency: baseCur,
      periodCount,
      periodDebitC,
      periodCreditC,
      trialBalance: {
        rows: trialRows,
        movDebitC: tbMovDebitC,
        movCreditC: tbMovCreditC,
        balDebitC: tbBalDebitC,
        balCreditC: tbBalCreditC,
        isBalanced: tbMovDebitC === tbMovCreditC && tbBalDebitC === tbBalCreditC,
        diffC: tbMovDebitC - tbMovCreditC,
      },
      incomeStatement: {
        revRows,
        expRows,
        totalRevenueC,
        totalExpenseC,
        netProfitC,
      },
      balanceSheet: {
        assetRows,
        liabRows,
        equityRows,
        totalAssetsC,
        totalLiabC,
        totalEquityC,
        retainedEarningsC,
        totalLiabAndEquityC,
        isBalanced: totalAssetsC === totalLiabAndEquityC,
        diffC: totalAssetsC - totalLiabAndEquityC,
      },
      periodicRows,
      currencyBreakdown: Array.from(byCurrencyTotals.values()),
    };
  }

  function renderSubTabs(actor, D) {
    const counts = {
      accounts: (D.accounts || []).length,
      vouchers: groupVouchers(D).filter((v) => !v.archived).length,
      currencies: ensureCurrencies(D).length,
    };
    const tabs = [
      { id: 'accounts', label: `دليل الحسابات (${counts.accounts})` },
      { id: 'vouchers', label: `السندات والقيود (${counts.vouchers})` },
      { id: 'currencies', label: `العملات (${counts.currencies})` },
      { id: 'reports', label: 'التقارير المالية' },
      { id: 'governance', label: 'الصلاحيات والرقابة' },
    ];
    return `
      <div class="seg-bar acc-pro-subtabs" role="tablist" aria-label="أقسام النظام المحاسبي">
        ${tabs.map((t) => `<button type="button" class="${state.subTab === t.id ? 'active' : ''}" onclick="AlmunirAccountingPro.setSubTab(${jsArg(t.id)})">${escHtml(t.label)}</button>`).join('')}
        <span class="acc-role-chip" title="الدور المحاسبي النشط">${escHtml(actor.roleLabel)}: ${escHtml(actor.name)}</span>
      </div>
    `;
  }

  function renderAccountsPane(D, actor) {
    const qRaw = document.getElementById('accountSearch')?.value || '';
    const from = document.getElementById('accountFrom')?.value || '';
    const to = document.getElementById('accountTo')?.value || '';
    const hasFilter = Boolean(normSearchStr(qRaw) || from || to || state.accCatFilter !== 'all');
    const allAccounts = (D.accounts || []).map(normalizeAccountObj).filter(Boolean);
    const baseCur = getBaseCurrency(D);

    let totalDebitBalC = 0;
    let totalCreditBalC = 0;
    const perCurrencyPortfolio = new Map();

    const visible = [];
    for (const a of allAccounts) {
      if (!state.showArchivedAccounts && a.archived) continue;
      const stats = computeAccountStats(a.id, { from, to, includeArchived: false }, D);
      if (a.nature === 'debit') {
        if (stats.netDebitBaseC >= 0) totalDebitBalC += stats.netDebitBaseC;
        else totalCreditBalC += Math.abs(stats.netDebitBaseC);
      } else {
        if (stats.netCreditBaseC >= 0) totalCreditBalC += stats.netCreditBaseC;
        else totalDebitBalC += Math.abs(stats.netCreditBaseC);
      }
      for (const c of stats.currencies) {
        if (!perCurrencyPortfolio.has(c.currency)) {
          perCurrencyPortfolio.set(c.currency, { code: c.currency, debitForeignC: 0, creditForeignC: 0 });
        }
        const pb = perCurrencyPortfolio.get(c.currency);
        pb.debitForeignC += c.debitForeignC;
        pb.creditForeignC += c.creditForeignC;
      }

      if (state.accCatFilter !== 'all' && a.category !== state.accCatFilter) continue;
      if (normSearchStr(qRaw)) {
        const hay = `${a.name} ${a.code} ${a.categoryLabel} ${a.phone} ${a.address} ${a.taxNo} ${a.note}`;
        if (!matchSearchStr(hay, qRaw)) continue;
      }
      visible.push({ a, stats });
    }

    const catButtons = [
      { key: 'all', label: 'الكل' },
      { key: 'cash', label: 'الصناديق' },
      { key: 'bank', label: 'البنوك' },
      { key: 'customer', label: 'العملاء' },
      { key: 'supplier', label: 'الموردون' },
      { key: 'revenue', label: 'الإيرادات' },
      { key: 'expense', label: 'المصروفات' },
      { key: 'asset', label: 'الأصول' },
      { key: 'liability', label: 'الالتزامات' },
      { key: 'equity', label: 'رأس المال' },
    ];

    const kpiHtml = `
      <div class="kpi-strip acc-pro-kpis">
        <div class="kpi-card tone-blue"><small>عدد الحسابات</small><strong>${allAccounts.filter((x) => !x.archived).length}</strong><div class="kpi-note">معروض: ${visible.length}</div></div>
        <div class="kpi-card tone-red"><small>إجمالي الأرصدة المدينة</small><strong>${escHtml(fmtCurrency(fromCents(totalDebitBalC), baseCur.code, D))}</strong><div class="kpi-note">مدين بطبيعته / عليه</div></div>
        <div class="kpi-card tone-green"><small>إجمالي الأرصدة الدائنة</small><strong>${escHtml(fmtCurrency(fromCents(totalCreditBalC), baseCur.code, D))}</strong><div class="kpi-note">دائن بطبيعته / له</div></div>
        <div class="kpi-card"><small>العملات النشطة</small><strong>${perCurrencyPortfolio.size || 1}</strong><div class="kpi-note">الأساس: ${escHtml(baseCur.code)}</div></div>
      </div>
    `;

    const catFilterHtml = `
      <div class="acc-cat-bar">
        ${catButtons.map((b) => `<button type="button" class="acc-cat-btn${state.accCatFilter === b.key ? ' active' : ''}" onclick="AlmunirAccountingPro.setCatFilter(${jsArg(b.key)})">${escHtml(b.label)}</button>`).join('')}
        <label class="acc-arch-toggle"><input type="checkbox" ${state.showArchivedAccounts ? 'checked' : ''} onchange="AlmunirAccountingPro.toggleShowArchivedAccounts(this.checked)"> عرض المؤرشف</label>
        ${!allAccounts.length ? `<button type="button" class="small good" onclick="AlmunirAccountingPro.seedStarterAccounts()">إنشاء دليل حسابات افتراضي</button>` : ''}
      </div>
    `;

    let cardsHtml = '';
    if (!allAccounts.length) {
      cardsHtml = `
        <div class="empty">
          <p>لا توجد حسابات حتى الآن. أضف حسابات العملاء والموردين والصناديق أو أنشئ الدليل الافتراضي.</p>
          <div class="actions" style="justify-content:center">
            <button type="button" class="good" onclick="openNewAccount()">＋ إضافة حساب</button>
            <button type="button" class="secondary" onclick="AlmunirAccountingPro.seedStarterAccounts()">تجهيز دليل حسابات قياسي</button>
          </div>
        </div>`;
    } else if (!visible.length) {
      cardsHtml = `
        <div class="empty">
          <p>لا توجد حسابات مطابقة للبحث أو التصنيف المحدد.</p>
          <div class="actions" style="justify-content:center">
            <button type="button" class="secondary" onclick="AlmunirAccountingPro.resetFilters()">إظهار كل الحسابات</button>
          </div>
        </div>`;
    } else {
      cardsHtml = `<div class="modern-list">${visible.map(({ a, stats }) => {
        const netC = stats.netCreditBaseC;
        const isPos = a.nature === 'debit' ? stats.netDebitBaseC >= 0 : stats.netCreditBaseC >= 0;
        const balText = `${fmtCurrency(Math.abs(fromCents(netC)), baseCur.code, D)} ${netC > 0 ? 'دائن (له)' : netC < 0 ? 'مدين (عليه)' : 'متوازن'}`;
        const overLimit = a.creditLimit > 0 && Math.abs(fromCents(netC)) > a.creditLimit;
        const currChips = stats.currencies
          .filter((c) => c.creditForeignC !== 0 || c.debitForeignC !== 0)
          .map((c) => {
            const cNet = c.netCreditForeignC;
            return `<span class="acc-curr-tag num">${escHtml(fmtCurrency(Math.abs(fromCents(cNet)), c.currency, D))} ${cNet >= 0 ? 'له' : 'عليه'}</span>`;
          }).join('');
        const selIds = global.selectedAccountIds || new Set();
        const isChk = selIds.has(String(a.id)) ? 'checked' : '';

        return `
          <div class="modern-card ${isPos ? 'positive' : 'negative'}${a.archived ? ' is-archived' : ''}">
            <p class="mc-name">
              <span class="mc-name-wrap">
                <input type="checkbox" class="mc-check" aria-label="تحديد ${escHtml(a.name)}" ${isChk} onchange="toggleAccountSelect(${jsArg(a.id)},this.checked)">
                <span>${a.code ? `<small class="acc-code-lbl num">[${escHtml(a.code)}]</small> ` : ''}${escHtml(a.name)}</span>
              </span>
              <span class="acc-nature-tag">${escHtml(a.categoryLabel)}${a.archived ? ' · مؤرشف' : ''}</span>
            </p>
            <div class="mc-balance">${escHtml(balText)}</div>
            ${currChips ? `<div class="acc-curr-row">${currChips}</div>` : ''}
            <p class="mc-meta">
              ${stats.count} حركة${a.phone ? ` · هاتف: ${escHtml(a.phone)}` : ''}${a.taxNo ? ` · ضريبي: ${escHtml(a.taxNo)}` : ''}${a.note ? ` · ${escHtml(a.note)}` : ''}${overLimit ? ` · <b class="red">تجاوز الحد (${numFmt(a.creditLimit)})</b>` : ''}
            </p>
            <div class="actions">
              ${actor.canPostVouchers ? `<button type="button" class="small good" onclick="AlmunirAccountingPro.openVoucherModal('receipt',null,${jsArg(a.id)})">سند قبض</button>` : ''}
              ${actor.canPostVouchers ? `<button type="button" class="small danger" onclick="AlmunirAccountingPro.openVoucherModal('payment',null,${jsArg(a.id)})">سند صرف</button>` : ''}
              <button type="button" class="small secondary" onclick="viewAccountStatement(${jsArg(a.id)})">كشف</button>
              ${actor.canEditAccounts ? `<button type="button" class="small secondary" onclick="editAccount(${jsArg(a.id)})">تعديل</button>` : ''}
            </div>
          </div>`;
      }).join('')}</div>`;
    }

    // Also render quick chronological ledger table below (preserves legacy compatibility & split ledger view)
    const rows = typeof global.accountExportRows === 'function' ? global.accountExportRows() : [];
    const activeRows = rows.filter((x) => !x.archived);
    const legacySplitHtml = activeRows.length && typeof global.renderSplitLedgerHtml === 'function'
      ? `<h3 class="accounts-section-title">الحركات النشطة (دائن «له» ومدين «عليه»)</h3>${global.renderSplitLedgerHtml(activeRows, { showAccountCol: true })}`
      : '';

    return `${kpiHtml}${catFilterHtml}${cardsHtml}${legacySplitHtml}`;
  }

  function renderVouchersPane(D, actor) {
    const qRaw = document.getElementById('accountSearch')?.value || '';
    const from = document.getElementById('accountFrom')?.value || '';
    const to = document.getElementById('accountTo')?.value || '';
    const baseCur = getBaseCurrency(D);
    const currencies = ensureCurrencies(D);
    const allVouchers = groupVouchers(D);

    const filtered = allVouchers.filter((v) => {
      if (state.voucherArchiveFilter === 'active' && v.archived) return false;
      if (state.voucherArchiveFilter === 'archived' && !v.archived) return false;
      if (state.voucherTypeFilter !== 'all' && v.voucherType !== state.voucherTypeFilter) return false;
      if (state.voucherCurrFilter !== 'all' && !v.currencyList.includes(state.voucherCurrFilter)) return false;
      if (from && v.date < from) return false;
      if (to && v.date > to) return false;
      if (normSearchStr(qRaw)) {
        const hay = `${v.voucherNo} ${v.reference} ${v.note} ${v.summary} ${v.actorName} ${v.date}`;
        if (!matchSearchStr(hay, qRaw)) return false;
      }
      return true;
    });

    const toolbarHtml = `
      <div class="card acc-voucher-toolbar">
        <div class="actions" style="justify-content:space-between;align-items:center;margin:0">
          <div class="actions" style="margin:0;gap:6px">
            ${actor.canPostVouchers ? `
              <button type="button" class="good" onclick="AlmunirAccountingPro.openVoucherModal('receipt')">＋ سند قبض</button>
              <button type="button" class="danger" onclick="AlmunirAccountingPro.openVoucherModal('payment')">＋ سند صرف</button>
              <button type="button" onclick="AlmunirAccountingPro.openVoucherModal('transfer')">＋ سند تحويل</button>
              <button type="button" class="secondary" onclick="AlmunirAccountingPro.openVoucherModal('journal')">＋ قيد يومية مزدوج</button>
            ` : ''}
          </div>
          <div class="actions" style="margin:0;gap:6px">
            <select aria-label="نوع السند" onchange="AlmunirAccountingPro.setVoucherFilter('type',this.value)" style="width:auto;min-width:130px;padding:6px 10px">
              <option value="all" ${state.voucherTypeFilter === 'all' ? 'selected' : ''}>كل السندات</option>
              <option value="receipt" ${state.voucherTypeFilter === 'receipt' ? 'selected' : ''}>سندات القبض</option>
              <option value="payment" ${state.voucherTypeFilter === 'payment' ? 'selected' : ''}>سندات الصرف</option>
              <option value="transfer" ${state.voucherTypeFilter === 'transfer' ? 'selected' : ''}>سندات التحويل</option>
              <option value="journal" ${state.voucherTypeFilter === 'journal' ? 'selected' : ''}>القيود اليومية</option>
              <option value="single" ${state.voucherTypeFilter === 'single' ? 'selected' : ''}>الحركات المنفردة</option>
            </select>
            <select aria-label="العملة" onchange="AlmunirAccountingPro.setVoucherFilter('currency',this.value)" style="width:auto;min-width:110px;padding:6px 10px">
              <option value="all" ${state.voucherCurrFilter === 'all' ? 'selected' : ''}>كل العملات</option>
              ${currencies.map((c) => `<option value="${escHtml(c.code)}" ${state.voucherCurrFilter === c.code ? 'selected' : ''}>${escHtml(c.name)} (${escHtml(c.code)})</option>`).join('')}
            </select>
            <select aria-label="الأرشفة" onchange="AlmunirAccountingPro.setVoucherFilter('archive',this.value)" style="width:auto;min-width:110px;padding:6px 10px">
              <option value="active" ${state.voucherArchiveFilter === 'active' ? 'selected' : ''}>النشطة فقط</option>
              <option value="archived" ${state.voucherArchiveFilter === 'archived' ? 'selected' : ''}>المؤرشفة فقط</option>
              <option value="all" ${state.voucherArchiveFilter === 'all' ? 'selected' : ''}>النشطة والمؤرشفة</option>
            </select>
          </div>
        </div>
      </div>
    `;

    if (!filtered.length) {
      return `${toolbarHtml}<div class="empty"><p>لا توجد سندات أو قيود مطابقة للبحث أو المرشحات الحالية.</p></div>`;
    }

    const rowsHtml = filtered.map((v) => {
      const vt = VOUCHER_TYPES[v.voucherType] || VOUCHER_TYPES.journal;
      const linesTxt = v.lines.map((l) => {
        const sideLbl = l.type === 'debit' ? '<b class="red">مدين</b>' : '<b class="green">دائن</b>';
        return `<div class="acc-vline">${sideLbl}: <b>${escHtml(l.accountName)}</b> <span class="num">(${escHtml(fmtCurrency(l.foreignAmount, l.currency, D))}${l.currency !== baseCur.code ? ` = ${escHtml(fmtCurrency(l.baseAmount, baseCur.code, D))}` : ''})</span></div>`;
      }).join('');
      const balBadge = v.isGroupedVoucher
        ? (v.isBalanced ? '<span class="acc-bal-ok">متوازن ✓</span>' : '<span class="acc-bal-err">غير متوازن</span>')
        : '<span class="muted" style="font-size:11px">قيد بسيط</span>';

      return `
        <tr class="${v.archived ? 'is-archived-row' : ''}">
          <td><b class="num">${escHtml(v.voucherNo)}</b><div class="muted" style="font-size:10.5px">${escHtml(vt.label)}</div>${balBadge}</td>
          <td class="num" style="white-space:nowrap">${escHtml(v.date || '—')}${v.reference ? `<div class="muted" style="font-size:10.5px">مرجع: ${escHtml(v.reference)}</div>` : ''}</td>
          <td>${linesTxt}${v.note ? `<div class="muted" style="font-size:11px;margin-top:2px">${escHtml(v.note)}</div>` : ''}</td>
          <td class="num"><b>${escHtml(fmtCurrency(v.primaryAmount, baseCur.code, D))}</b>${v.archived ? '<div class="muted" style="font-size:10.5px">مؤرشف</div>' : ''}</td>
          <td>
            <div class="btn-row-act">
              <button type="button" class="small" onclick="AlmunirAccountingPro.printThermalVoucher(${jsArg(v.voucherId)})">حرارية</button>
              <button type="button" class="small secondary" onclick="AlmunirAccountingPro.exportVoucherPdf(${jsArg(v.voucherId)})">PDF</button>
              ${v.isGroupedVoucher && actor.canPostVouchers ? `<button type="button" class="small secondary" onclick="AlmunirAccountingPro.openVoucherModal(${jsArg(v.voucherType)},${jsArg(v.voucherId)})">تعديل</button>` : ''}
              ${actor.canArchiveVouchers ? `<button type="button" class="small secondary" onclick="AlmunirAccountingPro.toggleArchiveVoucher(${jsArg(v.voucherId)},${v.archived ? 'false' : 'true'})">${v.archived ? 'استرجاع' : 'أرشفة'}</button>` : ''}
              ${actor.canDeleteVouchers ? `<button type="button" class="small danger" onclick="AlmunirAccountingPro.deleteVoucher(${jsArg(v.voucherId)})">حذف</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');

    return `${toolbarHtml}
      <div class="tablewrap ruled-table">
        <table>
          <thead><tr><th>رقم السند</th><th>التاريخ والمرجع</th><th>الأطراف والبيان (مدين / دائن)</th><th>الإجمالي بالأساس</th><th>إجراءات</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderCurrenciesPane(D, actor) {
    const currencies = ensureCurrencies(D);
    const base = getBaseCurrency(D);
    const report = computeFinancialReports('', '', { includeArchived: false }, D);
    const curStatsMap = new Map(report.currencyBreakdown.map((c) => [c.code, c]));

    return `
      <div class="card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          <div>
            <h3 style="margin:0">إدارة العملات وأسعار الصرف</h3>
            <p class="muted" style="margin:3px 0 0;font-size:12px">العملة الأساسية للتقارير الموحدة: <b>${escHtml(base.name)} (${escHtml(base.code)})</b> — تظهر الأرصدة لكل عملة مستقلة وبالمعادل الأساسي.</p>
          </div>
          ${actor.canEditCurrencies ? `<button type="button" class="good" onclick="AlmunirAccountingPro.openCurrencyModal(null)">＋ عملة جديدة</button>` : ''}
        </div>
        <div class="tablewrap ruled-table">
          <table>
            <thead><tr><th>الرمز</th><th>الاسم</th><th>الشارة</th><th>سعر الصرف (مقابل ${escHtml(base.code)})</th><th>حجم الدائن</th><th>حجم المدين</th><th>الصافي بالعملة</th><th>إجراء</th></tr></thead>
            <tbody>
              ${currencies.map((c) => {
                const st = curStatsMap.get(c.code) || { creditForeignC: 0, debitForeignC: 0, count: 0 };
                const netC = st.creditForeignC - st.debitForeignC;
                return `
                  <tr>
                    <td><b class="num">${escHtml(c.code)}</b>${c.isBase ? ' <span class="acc-bal-ok">أساسية</span>' : ''}</td>
                    <td><b>${escHtml(c.name)}</b></td>
                    <td>${escHtml(c.symbol || '—')}</td>
                    <td class="num"><b>${c.isBase ? '1 (الأساس)' : numFmt(c.rate, 4)}</b></td>
                    <td class="num green">${escHtml(fmtCurrency(fromCents(st.creditForeignC), c.code, D))}</td>
                    <td class="num red">${escHtml(fmtCurrency(fromCents(st.debitForeignC), c.code, D))}</td>
                    <td class="num"><b>${escHtml(fmtCurrency(Math.abs(fromCents(netC)), c.code, D))} ${netC >= 0 ? 'له' : 'عليه'}</b></td>
                    <td>
                      <div class="btn-row-act">
                        ${actor.canEditCurrencies ? `<button type="button" class="small secondary" onclick="AlmunirAccountingPro.openCurrencyModal(${jsArg(c.code)})">تعديل الصرف</button>` : '—'}
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderReportsPane(D) {
    const from = document.getElementById('accountFrom')?.value || '';
    const to = document.getElementById('accountTo')?.value || '';
    const rep = computeFinancialReports(from, to, { includeArchived: false, periodMode: state.periodMode }, D);
    const baseCur = rep.baseCurrency;
    const currencies = ensureCurrencies(D);
    const accounts = (D.accounts || []).map(normalizeAccountObj).filter(Boolean);
    if (!state.statementAccountId && accounts.length) {
      state.statementAccountId = String(accounts[0].id);
    }

    const repKinds = [
      { id: 'statement', label: 'كشف حساب تفصيلي' },
      { id: 'trial_balance', label: 'ميزان المراجعة' },
      { id: 'periodic', label: 'التقارير الدورية' },
      { id: 'income_statement', label: 'الأرباح والخسائر' },
      { id: 'balance_sheet', label: 'الميزانية العمومية' },
    ];

    const quickPeriodsHtml = `
      <div class="card acc-rep-controls">
        <div class="seg-bar" style="margin-bottom:10px">
          ${repKinds.map((k) => `<button type="button" class="${state.reportKind === k.id ? 'active' : ''}" onclick="AlmunirAccountingPro.setReportKind(${jsArg(k.id)})">${escHtml(k.label)}</button>`).join('')}
        </div>
        <div class="actions" style="justify-content:space-between;align-items:center;margin:0">
          <div class="actions" style="margin:0;gap:6px">
            <button type="button" class="small secondary" onclick="AlmunirAccountingPro.setReportDatePreset('today')">اليوم</button>
            <button type="button" class="small secondary" onclick="AlmunirAccountingPro.setReportDatePreset('month')">هذا الشهر</button>
            <button type="button" class="small secondary" onclick="AlmunirAccountingPro.setReportDatePreset('year')">هذه السنة</button>
            <button type="button" class="small secondary" onclick="AlmunirAccountingPro.setReportDatePreset('all')">كل الفترات</button>
          </div>
          <div class="actions" style="margin:0;gap:6px">
            <button type="button" class="small" onclick="AlmunirAccountingPro.exportCurrentReportPdf()">تصدير PDF</button>
            <button type="button" class="small good" onclick="AlmunirAccountingPro.exportCurrentReportExcel()">تصدير Excel</button>
          </div>
        </div>
      </div>
    `;

    let bodyHtml = '';
    if (state.reportKind === 'statement') {
      const targetAcc = accounts.find((a) => String(a.id) === String(state.statementAccountId)) || accounts[0];
      if (!targetAcc) {
        bodyHtml = '<div class="empty">أضف حساباً لعرض كشف حسابه التفصيلي.</div>';
      } else {
        const stLines = buildStatementData(targetAcc.id, from, to, state.statementCurrency, D);
        bodyHtml = `
          <div class="card">
            <div class="formgrid" style="align-items:end;margin-bottom:12px">
              <div><label>الحساب</label><select onchange="AlmunirAccountingPro.setStatementAccount(this.value)">${accounts.map((a) => `<option value="${escHtml(a.id)}" ${String(a.id) === String(targetAcc.id) ? 'selected' : ''}>${a.code ? `[${escHtml(a.code)}] ` : ''}${escHtml(a.name)}</option>`).join('')}</select></div>
              <div><label>العملة</label><select onchange="AlmunirAccountingPro.setStatementCurrency(this.value)"><option value="ALL" ${state.statementCurrency === 'ALL' ? 'selected' : ''}>كل العملات (بالمعادل الأساسي ${escHtml(baseCur)})</option>${currencies.map((c) => `<option value="${escHtml(c.code)}" ${state.statementCurrency === c.code ? 'selected' : ''}>${escHtml(c.name)} (${escHtml(c.code)}) مستقلة</option>`).join('')}</select></div>
              <div class="actions" style="margin:0"><button type="button" class="small secondary" onclick="AlmunirAccountingPro.printThermalStatement(${jsArg(targetAcc.id)})">طباعة حرارية للكشف</button></div>
            </div>
            <div class="kpi-strip">
              <div class="kpi-card"><small>الرصيد الافتتاحي</small><strong>${escHtml(fmtCurrency(Math.abs(fromCents(stLines.openingC)), stLines.displayCurrency, D))}</strong><div class="kpi-note">${stLines.openingC >= 0 ? 'له' : 'عليه'}</div></div>
              <div class="kpi-card tone-red"><small>إجمالي المدين (عليه)</small><strong>${escHtml(fmtCurrency(fromCents(stLines.debitC), stLines.displayCurrency, D))}</strong></div>
              <div class="kpi-card tone-green"><small>إجمالي الدائن (له)</small><strong>${escHtml(fmtCurrency(fromCents(stLines.creditC), stLines.displayCurrency, D))}</strong></div>
              <div class="kpi-card tone-blue"><small>الرصيد الختامي</small><strong>${escHtml(fmtCurrency(Math.abs(fromCents(stLines.closingC)), stLines.displayCurrency, D))}</strong><div class="kpi-note">${stLines.closingC >= 0 ? 'دائن (له)' : 'مدين (عليه)'}</div></div>
            </div>
            ${stLines.rows.length ? `
              <div class="tablewrap ruled-table">
                <table>
                  <thead><tr><th>التاريخ</th><th>السند</th><th>العملة</th><th>مدين (عليه)</th><th>دائن (له)</th><th>الرصيد الجاري</th><th>البيان</th></tr></thead>
                  <tbody>
                    ${stLines.rows.map((r) => `
                      <tr>
                        <td class="num" style="white-space:nowrap">${escHtml(r.date)}</td>
                        <td class="num">${escHtml(r.voucherNo || '—')}</td>
                        <td class="num">${escHtml(r.currency)}</td>
                        <td class="num red">${r.debitDisplay ? escHtml(fmtCurrency(r.debitDisplay, stLines.displayCurrency, D)) : '—'}</td>
                        <td class="num green">${r.creditDisplay ? escHtml(fmtCurrency(r.creditDisplay, stLines.displayCurrency, D)) : '—'}</td>
                        <td class="num"><b>${escHtml(fmtCurrency(Math.abs(fromCents(r.runningC)), stLines.displayCurrency, D))} ${r.runningC >= 0 ? 'له' : 'عليه'}</b></td>
                        <td>${escHtml(r.note || '—')}</td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>
            ` : '<div class="empty">لا توجد حركات في هذه الفترة أو العملة.</div>'}
          </div>
        `;
      }
    } else if (state.reportKind === 'trial_balance') {
      const tb = rep.trialBalance;
      bodyHtml = `
        <div class="card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px">
            <h3 style="margin:0">ميزان المراجعة (بالعملة الأساسية ${escHtml(baseCur)})</h3>
            <span class="${tb.isBalanced ? 'acc-bal-ok' : 'acc-bal-err'}">${tb.isBalanced ? 'ميزان المراجعة متوازن 100% ✓' : `فارق قيود منفردة: ${escHtml(fmtCurrency(Math.abs(fromCents(tb.diffC)), baseCur, D))}`}</span>
          </div>
          ${tb.rows.length ? `
            <div class="tablewrap ruled-table">
              <table>
                <thead><tr><th>الكود</th><th>الحساب</th><th>التصنيف</th><th>مجموع مدين</th><th>مجموع دائن</th><th>رصيد مدين</th><th>رصيد دائن</th></tr></thead>
                <tbody>
                  ${tb.rows.map((r) => `
                    <tr>
                      <td class="num">${escHtml(r.account.code || '—')}</td>
                      <td><b>${escHtml(r.account.name)}</b></td>
                      <td>${escHtml(r.account.categoryLabel)}</td>
                      <td class="num red">${escHtml(numFmt(fromCents(r.debitC)))}</td>
                      <td class="num green">${escHtml(numFmt(fromCents(r.creditC)))}</td>
                      <td class="num red"><b>${r.balDebitC ? escHtml(numFmt(fromCents(r.balDebitC))) : '—'}</b></td>
                      <td class="num green"><b>${r.balCreditC ? escHtml(numFmt(fromCents(r.balCreditC))) : '—'}</b></td>
                    </tr>`).join('')}
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="3">الإجمالي الكلي (${tb.rows.length} حساب)</td>
                    <td class="num red">${escHtml(numFmt(fromCents(tb.movDebitC)))}</td>
                    <td class="num green">${escHtml(numFmt(fromCents(tb.movCreditC)))}</td>
                    <td class="num red">${escHtml(numFmt(fromCents(tb.balDebitC)))}</td>
                    <td class="num green">${escHtml(numFmt(fromCents(tb.balCreditC)))}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ` : '<div class="empty">لا توجد حركات لعرض ميزان المراجعة.</div>'}
        </div>
      `;
    } else if (state.reportKind === 'periodic') {
      const pRows = rep.periodicRows;
      bodyHtml = `
        <div class="card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px">
            <h3 style="margin:0">التقرير الدوري المالي</h3>
            <div class="seg-bar">
              <button type="button" class="${state.periodMode === 'daily' ? 'active' : ''}" onclick="AlmunirAccountingPro.setPeriodMode('daily')">يومي</button>
              <button type="button" class="${state.periodMode === 'monthly' ? 'active' : ''}" onclick="AlmunirAccountingPro.setPeriodMode('monthly')">شهري</button>
              <button type="button" class="${state.periodMode === 'annual' ? 'active' : ''}" onclick="AlmunirAccountingPro.setPeriodMode('annual')">سنوي</button>
            </div>
          </div>
          ${pRows.length ? `
            <div class="tablewrap ruled-table">
              <table>
                <thead><tr><th>الفترة</th><th>عدد الأسطر</th><th>المقبوضات (سند قبض)</th><th>المصروفات (سند صرف)</th><th>التحويلات</th><th>إجمالي المدين</th><th>إجمالي الدائن</th></tr></thead>
                <tbody>
                  ${pRows.map((p) => `
                    <tr>
                      <td class="num"><b>${escHtml(p.period)}</b></td>
                      <td class="num">${p.count}</td>
                      <td class="num green">${escHtml(fmtCurrency(fromCents(p.receiptC), baseCur, D))}</td>
                      <td class="num red">${escHtml(fmtCurrency(fromCents(p.paymentC), baseCur, D))}</td>
                      <td class="num">${escHtml(fmtCurrency(fromCents(p.transferC), baseCur, D))}</td>
                      <td class="num">${escHtml(numFmt(fromCents(p.debitC)))}</td>
                      <td class="num">${escHtml(numFmt(fromCents(p.creditC)))}</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>
          ` : '<div class="empty">لا توجد حركات في النطاق المحدد.</div>'}
        </div>
      `;
    } else if (state.reportKind === 'income_statement') {
      const inc = rep.incomeStatement;
      bodyHtml = `
        <div class="card">
          <h3 style="margin:0 0 10px">قائمة الأرباح والخسائر (${escHtml(from || 'البداية')} إلى ${escHtml(to || 'الآن')})</h3>
          <div class="kpi-strip">
            <div class="kpi-card tone-green"><small>إجمالي الإيرادات</small><strong>${escHtml(fmtCurrency(fromCents(inc.totalRevenueC), baseCur, D))}</strong></div>
            <div class="kpi-card tone-red"><small>إجمالي المصروفات</small><strong>${escHtml(fmtCurrency(fromCents(inc.totalExpenseC), baseCur, D))}</strong></div>
            <div class="kpi-card ${inc.netProfitC >= 0 ? 'tone-blue' : 'tone-red'}"><small>${inc.netProfitC >= 0 ? 'صافي الربح' : 'صافي الخسارة'}</small><strong>${escHtml(fmtCurrency(Math.abs(fromCents(inc.netProfitC)), baseCur, D))}</strong></div>
          </div>
          <div class="acc-two-col">
            <div class="tablewrap ruled-table">
              <table>
                <thead><tr><th>الإيرادات</th><th>المبلغ (${escHtml(baseCur)})</th></tr></thead>
                <tbody>${inc.revRows.length ? inc.revRows.map((r) => `<tr><td>${escHtml(r.account.name)}</td><td class="num green"><b>${escHtml(numFmt(fromCents(r.amountC)))}</b></td></tr>`).join('') : '<tr><td colspan="2" class="muted">لا توجد حسابات إيرادات مسجلة في الفترة</td></tr>'}</tbody>
                <tfoot><tr><td>إجمالي الإيرادات</td><td class="num green">${escHtml(numFmt(fromCents(inc.totalRevenueC)))}</td></tr></tfoot>
              </table>
            </div>
            <div class="tablewrap ruled-table">
              <table>
                <thead><tr><th>المصروفات</th><th>المبلغ (${escHtml(baseCur)})</th></tr></thead>
                <tbody>${inc.expRows.length ? inc.expRows.map((r) => `<tr><td>${escHtml(r.account.name)}</td><td class="num red"><b>${escHtml(numFmt(fromCents(r.amountC)))}</b></td></tr>`).join('') : '<tr><td colspan="2" class="muted">لا توجد حسابات مصروفات مسجلة في الفترة</td></tr>'}</tbody>
                <tfoot><tr><td>إجمالي المصروفات</td><td class="num red">${escHtml(numFmt(fromCents(inc.totalExpenseC)))}</td></tr></tfoot>
              </table>
            </div>
          </div>
        </div>
      `;
    } else if (state.reportKind === 'balance_sheet') {
      const bs = rep.balanceSheet;
      bodyHtml = `
        <div class="card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px">
            <h3 style="margin:0">الميزانية العمومية حتى تاريخ ${escHtml(to || todayStr())}</h3>
            <span class="${bs.isBalanced ? 'acc-bal-ok' : 'acc-bal-err'}">${bs.isBalanced ? 'الأصول = الخصوم + حقوق الملكية ✓' : `فارق: ${escHtml(fmtCurrency(Math.abs(fromCents(bs.diffC)), baseCur, D))}`}</span>
          </div>
          <div class="kpi-strip">
            <div class="kpi-card tone-blue"><small>إجمالي الأصول</small><strong>${escHtml(fmtCurrency(fromCents(bs.totalAssetsC), baseCur, D))}</strong></div>
            <div class="kpi-card tone-red"><small>إجمالي الالتزامات</small><strong>${escHtml(fmtCurrency(fromCents(bs.totalLiabC), baseCur, D))}</strong></div>
            <div class="kpi-card tone-green"><small>حقوق الملكية + صافي الفترة</small><strong>${escHtml(fmtCurrency(fromCents(bs.totalEquityC + bs.retainedEarningsC), baseCur, D))}</strong></div>
          </div>
          <div class="acc-two-col">
            <div class="tablewrap ruled-table">
              <table>
                <thead><tr><th>الأصول (Assets)</th><th>الرصيد (${escHtml(baseCur)})</th></tr></thead>
                <tbody>${bs.assetRows.length ? bs.assetRows.map((r) => `<tr><td>${escHtml(r.account.name)}</td><td class="num">${escHtml(numFmt(fromCents(r.amountC)))}</td></tr>`).join('') : '<tr><td colspan="2" class="muted">لا توجد أصول مسجلة</td></tr>'}</tbody>
                <tfoot><tr><td>إجمالي الأصول</td><td class="num">${escHtml(numFmt(fromCents(bs.totalAssetsC)))}</td></tr></tfoot>
              </table>
            </div>
            <div class="tablewrap ruled-table">
              <table>
                <thead><tr><th>الالتزامات وحقوق الملكية</th><th>الرصيد (${escHtml(baseCur)})</th></tr></thead>
                <tbody>
                  ${bs.liabRows.map((r) => `<tr><td>${escHtml(r.account.name)} <small class="muted">(التزام)</small></td><td class="num">${escHtml(numFmt(fromCents(r.amountC)))}</td></tr>`).join('')}
                  ${bs.equityRows.map((r) => `<tr><td>${escHtml(r.account.name)} <small class="muted">(ملكية)</small></td><td class="num">${escHtml(numFmt(fromCents(r.amountC)))}</td></tr>`).join('')}
                  <tr><td><b>صافي أرباح / خسائر الفترة المرحّلة</b></td><td class="num ${bs.retainedEarningsC >= 0 ? 'green' : 'red'}"><b>${escHtml(numFmt(fromCents(bs.retainedEarningsC)))}</b></td></tr>
                </tbody>
                <tfoot><tr><td>إجمالي الالتزامات وحقوق الملكية</td><td class="num">${escHtml(numFmt(fromCents(bs.totalLiabAndEquityC)))}</td></tr></tfoot>
              </table>
            </div>
          </div>
        </div>
      `;
    }

    return `${quickPeriodsHtml}${bodyHtml}`;
  }

  function buildStatementData(accountId, from, to, curFilter, D = getD()) {
    const baseCur = getBaseCurrency(D).code;
    const isAllCur = !curFilter || curFilter === 'ALL';
    const displayCurrency = isAllCur ? baseCur : curFilter;
    const accMap = new Map((D.accounts || []).map((a) => [String(a.id), a]));
    const rowsAll = (D.ledger || [])
      .filter((x) => String(x.accountId) === String(accountId))
      .map((x) => normalizeLedgerLine(x, D))
      .filter((x) => !x.archived && (isAllCur || x.currency === curFilter))
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || Number(a.id) - Number(b.id));

    let openingC = 0;
    let debitC = 0;
    let creditC = 0;
    const outRows = [];

    for (const r of rowsAll) {
      const valC = isAllCur ? r.baseCents : r.foreignCents;
      if (from && r.date < from) {
        openingC += r.type === 'credit' ? valC : -valC;
        continue;
      }
      if (to && r.date > to) continue;
      if (r.type === 'debit') debitC += valC;
      else creditC += valC;
      const runSoFar = openingC + creditC - debitC;
      outRows.push({
        ...r,
        accountName: accMap.get(String(r.accountId))?.name || '',
        debitDisplay: r.type === 'debit' ? fromCents(valC) : 0,
        creditDisplay: r.type === 'credit' ? fromCents(valC) : 0,
        runningC: runSoFar,
      });
    }

    return {
      displayCurrency,
      openingC,
      debitC,
      creditC,
      closingC: openingC + creditC - debitC,
      rows: outRows,
    };
  }

  function renderGovernancePane(D, actor) {
    const policy = getAccountPolicy(D);
    const localAudit = Array.isArray(D.accountAudit) ? D.accountAudit : [];
    const cloudAudit = (global.AlmunirCloudSync?.getActivityLog?.() || [])
      .filter((ev) => ['account_save', 'voucher_save', 'voucher_archive', 'voucher_delete', 'currency_save'].includes(ev.action))
      .map((ev) => ({
        id: ev.id,
        action: ev.action,
        date: ev.date,
        at: ev.clientAt || '',
        actorName: ev.actorName || ev.actorEmail || '',
        actorRole: ev.actorRole || '',
        refNo: ev.refNo || '',
        targetName: ev.customerName || '',
        amount: ev.amount || 0,
        summary: ev.summary || '',
      }));

    const seen = new Set();
    const mergedAudit = [];
    for (const item of [...cloudAudit, ...localAudit]) {
      const k = `${item.action}|${item.date}|${item.refNo}|${item.summary}`;
      if (seen.has(k)) continue;
      seen.add(k);
      mergedAudit.push(item);
    }
    mergedAudit.sort((a, b) => String(b.at || b.date || '').localeCompare(String(a.at || a.date || '')));
    const filteredAudit = mergedAudit.filter((ev) => !state.auditSearch || matchSearchStr(`${ev.actorName} ${ev.refNo} ${ev.targetName} ${ev.summary} ${ev.date}`, state.auditSearch)).slice(0, 120);

    const actionAr = (act) => ({
      account_save: 'إدارة حساب',
      voucher_save: 'حفظ سند / قيد',
      voucher_archive: 'أرشفة / استرجاع',
      voucher_delete: 'حذف سند / قيد',
      currency_save: 'عملة / سعر صرف',
    }[act] || 'عملية');

    const members = global.AlmunirCloudSync?.getMembersList?.() || [];
    const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    const isConnected = Boolean(global.AlmunirCloudSync?.isConnected?.());

    return `
      <div class="card">
        <h3 style="margin:0 0 8px">صلاحيات المستخدمين والسياسة المحاسبية</h3>
        <div class="kpi-strip" style="margin-bottom:10px">
          <div class="kpi-card tone-blue"><small>المستخدم الحالي</small><strong>${escHtml(actor.roleLabel)}</strong><div class="kpi-note">${escHtml(actor.name)}</div></div>
          <div class="kpi-card ${isOnline && isConnected ? 'tone-green' : ''}"><small>المزامنة والعمل المحلي</small><strong>${isOnline ? (isConnected ? 'متصل ومتزامن' : 'محلي (أوفلاين)') : 'أوفلاين نشط'}</strong><div class="kpi-note">يعمل بدون إنترنت بالكامل</div></div>
          <div class="kpi-card"><small>عدد العمليات المسجلة</small><strong>${mergedAudit.length}</strong><div class="kpi-note">سجل رقابي غير قابل للتزوير</div></div>
        </div>
        <div class="tablewrap ruled-table" style="margin-bottom:12px">
          <table>
            <thead><tr><th>الصلاحية</th><th>المدير / المالك</th><th>المحاسب</th><th>المستخدم / المحصّل</th></tr></thead>
            <tbody>
              <tr><td>إنشاء وتعديل الحسابات والعملات</td><td class="green">نعم</td><td class="${policy.lockCurrencyRatesToAdmin ? 'muted' : 'green'}">${policy.lockCurrencyRatesToAdmin ? 'الحسابات فقط' : 'نعم'}</td><td class="red">ممنوع</td></tr>
              <tr><td>إصدار سندات القبض والصرف والتحويل والقيود</td><td class="green">نعم</td><td class="green">نعم</td><td class="red">ممنوع</td></tr>
              <tr><td>أرشفة السندات وكشوف والتقارير المالية</td><td class="green">نعم</td><td class="green">نعم</td><td class="red">ممنوع</td></tr>
              <tr><td>حذف السندات والقيود</td><td class="green">نعم</td><td class="${policy.restrictAccountantDelete ? 'red' : 'green'}">${policy.restrictAccountantDelete ? 'مقيّد' : 'نعم'}</td><td class="red">ممنوع</td></tr>
              <tr><td>إدارة المستخدمين وحذف قاعدة البيانات</td><td class="green">نعم</td><td class="red">ممنوع</td><td class="red">ممنوع</td></tr>
            </tbody>
          </table>
        </div>
        ${actor.canManagePolicy ? `
          <div class="set-box" style="margin-bottom:12px">
            <b style="display:block;margin-bottom:6px;font-size:13px">ضبط قيود الحماية المحاسبية للمحاسب والنظام:</b>
            <label style="display:flex;align-items:center;gap:8px;margin:4px 0;cursor:pointer"><input type="checkbox" style="width:auto" ${policy.restrictAccountantDelete ? 'checked' : ''} onchange="AlmunirAccountingPro.setPolicy('restrictAccountantDelete',this.checked)"><span>منع المحاسب من الحذف النهائي للسندات (يسمح بالأرشفة فقط)</span></label>
            <label style="display:flex;align-items:center;gap:8px;margin:4px 0;cursor:pointer"><input type="checkbox" style="width:auto" ${policy.requireDoubleEntry ? 'checked' : ''} onchange="AlmunirAccountingPro.setPolicy('requireDoubleEntry',this.checked)"><span>إلزام القيد المزدوج المتوازن دائماً لجميع الحركات الجديدة</span></label>
            <label style="display:flex;align-items:center;gap:8px;margin:4px 0;cursor:pointer"><input type="checkbox" style="width:auto" ${policy.lockCurrencyRatesToAdmin ? 'checked' : ''} onchange="AlmunirAccountingPro.setPolicy('lockCurrencyRatesToAdmin',this.checked)"><span>حصر تعديل العملات وأسعار الصرف على المدير والمالك فقط</span></label>
            ${members.length ? `<div class="actions" style="margin-top:8px"><button type="button" class="small secondary" onclick="AlmunirCloudSync?.openPanel?.()">إدارة أعضاء الفريق (${members.length})</button></div>` : ''}
          </div>
        ` : ''}
        <div class="actions" style="justify-content:space-between;align-items:center;margin-bottom:10px">
          <div class="actions" style="margin:0;gap:6px">
            <button type="button" class="small secondary" onclick="AlmunirAccountingPro.exportFullWorkbookExcel()">تصدير الدفتر والتقارير Excel</button>
            ${isConnected ? `<button type="button" class="small" onclick="AlmunirCloudSync?.pushAllLocalNow?.()">مزامنة بين الأجهزة الآن</button>` : ''}
          </div>
          <input type="search" aria-label="بحث في سجل العمليات المحاسبية" value="${escHtml(state.auditSearch)}" oninput="AlmunirAccountingPro.setAuditSearch(this.value)" style="max-width:240px;padding:6px 10px">
        </div>
        <h3 style="margin:8px 0">سجل العمليات والتعديلات المحاسبية (${filteredAudit.length})</h3>
        ${filteredAudit.length ? `
          <div class="tablewrap ruled-table">
            <table>
              <thead><tr><th>التاريخ والوقت</th><th>المستخدم</th><th>العملية</th><th>المرجع</th><th>التفاصيل</th></tr></thead>
              <tbody>
                ${filteredAudit.map((ev) => `
                  <tr>
                    <td class="num" style="white-space:nowrap">${escHtml(ev.date || '')}<div class="muted" style="font-size:10.5px">${ev.at ? escHtml(new Date(ev.at).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' })) : ''}</div></td>
                    <td><b>${escHtml(ev.actorName || '—')}</b><div class="muted" style="font-size:10.5px">${escHtml(ev.actorRole || '')}</div></td>
                    <td><b>${escHtml(actionAr(ev.action))}</b></td>
                    <td class="num">${escHtml(ev.refNo || '—')}</td>
                    <td>${escHtml(ev.summary || ev.targetName || '—')}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        ` : '<div class="empty">لا توجد عمليات مسجلة في سجل الرقابة المحاسبي بعد.</div>'}
      </div>
    `;
  }

  function render() {
    const D = getD();
    ensureCurrencies(D);
    const actor = getActorContext();
    const tabsHost = document.getElementById('accProTabsHost');
    const bodyHost = document.getElementById('accProWorkspaceHost');
    const countEl = document.getElementById('modernAccountCount');
    const entryEl = document.getElementById('modernEntryCount');

    if (countEl) countEl.textContent = String((D.accounts || []).filter((x) => !x.archived).length);
    if (entryEl) {
      const vCnt = groupVouchers(D).filter((v) => !v.archived).length;
      entryEl.textContent = `— ${vCnt} سند/قيد · ${(D.ledger || []).length} سطر حركة`;
    }
    if (typeof global.updateAccountSelectHint === 'function') global.updateAccountSelectHint();

    if (tabsHost) tabsHost.innerHTML = renderSubTabs(actor, D);
    if (!bodyHost) return;

    if (state.subTab === 'vouchers') {
      bodyHost.innerHTML = renderVouchersPane(D, actor);
    } else if (state.subTab === 'currencies') {
      bodyHost.innerHTML = renderCurrenciesPane(D, actor);
    } else if (state.subTab === 'reports') {
      bodyHost.innerHTML = renderReportsPane(D);
    } else if (state.subTab === 'governance') {
      bodyHost.innerHTML = renderGovernancePane(D, actor);
    } else {
      bodyHost.innerHTML = renderAccountsPane(D, actor);
    }
  }

  // ── Account Modals (Create / Edit) ──
  function openAccountModal(editId) {
    const actor = getActorContext();
    if (denyActionIf(actor.canEditAccounts, 'صلاحية إدارة الحسابات متاحة للمدير أو المحاسب فقط.')) return;
    const D = getD();
    const currencies = ensureCurrencies(D);
    const edit = editId !== null && editId !== undefined
      ? normalizeAccountObj((D.accounts || []).find((a) => String(a.id) === String(editId)))
      : null;
    if (editId && !edit) return;

    const cat = edit?.category || 'customer';
    const nature = edit?.nature || (CATEGORY_MAP.get(cat)?.nature || 'debit');
    const code = edit?.code || suggestAccountCode(cat, D);

    global.openModal(edit ? `تعديل الحساب: ${edit.name}` : 'إنشاء حساب جديد', `
      <div class="formgrid">
        <div><label>اسم الحساب *</label><input id="accProName" value="${escHtml(edit?.name || '')}" placeholder="مثلاً: شركة التوريد / صندوق المحطة"></div>
        <div><label>التصنيف *</label><select id="accProCat" onchange="AlmunirAccountingPro.onAccCategorySelect(this.value)">${ACCOUNT_CATEGORIES.map((c) => `<option value="${c.key}" ${cat === c.key ? 'selected' : ''}>${escHtml(c.label)}</option>`).join('')}</select></div>
        <div><label>طبيعة الحساب *</label><select id="accProNature"><option value="debit" ${nature === 'debit' ? 'selected' : ''}>مدين بطبيعته (أصول/صناديق/عملاء/مصروفات)</option><option value="credit" ${nature === 'credit' ? 'selected' : ''}>دائن بطبيعته (موردون/التزامات/ملكية/إيرادات)</option></select></div>
        <div><label>رقم / كود الحساب</label><input id="accProCode" value="${escHtml(code)}"></div>
        <div><label>الهاتف (للعملاء والموردين)</label><input id="accProPhone" type="tel" value="${escHtml(edit?.phone || '')}"></div>
        <div><label>العنوان</label><input id="accProAddr" value="${escHtml(edit?.address || '')}"></div>
        <div><label>الرقم الضريبي / المرجعي</label><input id="accProTaxNo" value="${escHtml(edit?.taxNo || '')}"></div>
        <div><label>العملة الافتراضية للحساب</label><select id="accProCurrency"><option value="" ${!edit?.currency ? 'selected' : ''}>متعدد العملات</option>${currencies.map((c) => `<option value="${escHtml(c.code)}" ${edit?.currency === c.code ? 'selected' : ''}>${escHtml(c.name)} (${escHtml(c.code)})</option>`).join('')}</select></div>
        <div><label>حد الائتمان (اختياري)</label><input id="accProCreditLimit" type="number" min="0" step="any" value="${edit?.creditLimit || 0}"></div>
        ${edit ? `<div style="display:flex;align-items:flex-end"><label style="display:flex;align-items:center;gap:6px;margin:0;padding:8px 0"><input id="accProArchived" type="checkbox" style="width:auto" ${edit.archived ? 'checked' : ''}><span>أرشفة الحساب</span></label></div>` : ''}
      </div>
      <label>ملاحظات</label>
      <input id="accProNote" value="${escHtml(edit?.note || '')}">
      <div class="actions" style="margin-top:12px">
        <button type="button" class="good" onclick="AlmunirAccountingPro.saveAccount(${edit ? jsArg(edit.id) : 'null'})">${edit ? 'حفظ التعديل' : 'إنشاء الحساب'}</button>
        <button type="button" class="secondary" onclick="closeModal()">إلغاء</button>
      </div>
    `);
  }

  function onAccCategorySelect(cat) {
    const def = CATEGORY_MAP.get(cat);
    const natEl = document.getElementById('accProNature');
    const codeEl = document.getElementById('accProCode');
    if (natEl && def) natEl.value = def.nature;
    if (codeEl && (!codeEl.value || /^\d{5}$/.test(codeEl.value))) codeEl.value = suggestAccountCode(cat);
  }

  function saveAccount(editId) {
    const actor = getActorContext();
    if (denyActionIf(actor.canEditAccounts, 'صلاحية إدارة الحسابات متاحة للمدير أو المحاسب فقط.')) return;
    const D = getD();
    const name = String(document.getElementById('accProName')?.value || '').trim();
    if (!name) return global.appNotice?.('أدخل اسم الحساب');
    const nKey = normSearchStr(name);
    if ((D.accounts || []).some((a) => String(a.id) !== String(editId ?? '') && normSearchStr(a.name) === nKey)) {
      return global.appNotice?.('يوجد حساب آخر بنفس الاسم.', 'معلومات مكررة');
    }

    const cat = document.getElementById('accProCat')?.value || 'general';
    const nature = document.getElementById('accProNature')?.value === 'credit' ? 'credit' : 'debit';
    const data = {
      name,
      category: CATEGORY_MAP.has(cat) ? cat : 'general',
      nature,
      code: String(document.getElementById('accProCode')?.value || '').trim().slice(0, 32),
      phone: String(document.getElementById('accProPhone')?.value || '').trim().slice(0, 60),
      address: String(document.getElementById('accProAddr')?.value || '').trim().slice(0, 200),
      taxNo: String(document.getElementById('accProTaxNo')?.value || '').trim().slice(0, 64),
      currency: String(document.getElementById('accProCurrency')?.value || '').trim().toUpperCase().slice(0, 12),
      creditLimit: Math.max(0, Number(document.getElementById('accProCreditLimit')?.value) || 0),
      note: String(document.getElementById('accProNote')?.value || '').trim().slice(0, 500),
      archived: Boolean(document.getElementById('accProArchived')?.checked),
    };

    D.accounts = D.accounts || [];
    const existingAcc = editId !== null && editId !== undefined
      ? D.accounts.find((a) => String(a.id) === String(editId))
      : null;

    if (existingAcc) {
      Object.assign(existingAcc, data);
      logAudit('account_save', {
        targetId: existingAcc.id,
        targetName: data.name,
        refNo: data.code,
        summary: `تعديل حساب «${data.name}» (${CATEGORY_MAP.get(data.category)?.label || ''})`,
      });
    } else {
      const created = { id: nextId(), ...data, created: todayStr() };
      D.accounts.unshift(created);
      logAudit('account_save', {
        targetId: created.id,
        targetName: created.name,
        refNo: created.code,
        summary: `إنشاء حساب جديد «${created.name}» (${CATEGORY_MAP.get(created.category)?.label || ''})`,
      });
    }

    global.closeModal?.();
    global.persist?.();
    global.AlmunirAutoBackup?.notifyLedgerChanged?.();
    global.showToast?.(existingAcc ? 'تم تحديث الحساب بنجاح' : 'تم إنشاء الحساب بنجاح');
  }

  function seedStarterAccounts() {
    const actor = getActorContext();
    if (denyActionIf(actor.canEditAccounts, 'صلاحية إدارة الحسابات متاحة للمدير أو المحاسب فقط.')) return;
    const D = getD();
    D.accounts = D.accounts || [];
    const starter = [
      { name: 'الصندوق الرئيسي', code: '11101', category: 'cash', nature: 'debit', note: 'النقدية بالصندوق' },
      { name: 'الحساب البنكي', code: '11201', category: 'bank', nature: 'debit', note: 'التحويلات البنكية والمحافظ' },
      { name: 'مورد الوقود والتشغيل', code: '21101', category: 'supplier', nature: 'credit', note: 'موردي الديزل والزيوت' },
      { name: 'رأس المال الافتتاحي', code: '31101', category: 'equity', nature: 'credit', note: 'الأرصدة الافتتاحية ورأس المال' },
      { name: 'إيرادات المحطة والمبيعات', code: '41101', category: 'revenue', nature: 'credit', note: 'إيرادات التشغيل والمبيعات' },
      { name: 'مصروفات التشغيل والصيانة', code: '51101', category: 'expense', nature: 'debit', note: 'الرواتب والصيانة والوقود' },
    ];
    let added = 0;
    for (const s of starter) {
      if (D.accounts.some((a) => normSearchStr(a.name) === normSearchStr(s.name))) continue;
      D.accounts.push({ id: nextId(), ...s, phone: '', address: '', taxNo: '', currency: '', creditLimit: 0, archived: false, created: todayStr() });
      added++;
    }
    if (added) {
      logAudit('account_save', { summary: `تهيئة دليل الحسابات الافتراضي (${added} حساب)` });
      global.persist?.();
      global.showToast?.(`تمت إضافة ${added} حساب قياسي بنجاح`);
    } else {
      global.showToast?.('الحسابات القياسية موجودة مسبقاً');
    }
  }

  // ── Voucher & Double-Entry Journal Modal ──
  function openVoucherModal(type = 'receipt', editVoucherId = null, presetAccountId = null) {
    const actor = getActorContext();
    if (denyActionIf(actor.canPostVouchers, 'صلاحية إصدار السندات والقيود متاحة للمدير أو المحاسب فقط.')) return;
    const D = getD();
    const accounts = (D.accounts || []).map(normalizeAccountObj).filter((a) => a && !a.archived);
    if (accounts.length < 2) {
      return global.appNotice?.('يلزم وجود حسابين نشطين على الأقل لإصدار سند أو قيد مزدوج (مثلاً: الصندوق وحساب الطرف الآخر).');
    }
    const currencies = ensureCurrencies(D);
    const baseCur = getBaseCurrency(D);

    const existingVoucher = editVoucherId
      ? groupVouchers(D).find((v) => String(v.voucherId) === String(editVoucherId))
      : null;

    const vType = existingVoucher ? existingVoucher.voucherType : (VOUCHER_TYPES[type] ? type : 'receipt');
    const vNo = existingVoucher ? existingVoucher.voucherNo : nextVoucherNo(vType, D);
    const vDate = existingVoucher ? existingVoucher.date : todayStr();
    const vRef = existingVoucher ? existingVoucher.reference : '';
    const vNote = existingVoucher ? existingVoucher.note : '';

    // Initialize draft lines for Journal OR simple 2-account pickers for Receipt/Payment/Transfer
    const cashBoxes = accounts.filter((a) => a.category === 'cash' || a.category === 'bank');
    const defaultBox = cashBoxes[0] || accounts[0];
    const defaultParty = accounts.find((a) => String(a.id) === String(presetAccountId)) || accounts.find((a) => String(a.id) !== String(defaultBox.id)) || accounts[1];

    if (vType === 'journal') {
      if (existingVoucher && existingVoucher.lines.length >= 2) {
        state.draftLines = existingVoucher.lines.map((l) => ({
          accountId: l.accountId,
          type: l.type,
          currency: l.currency,
          exchangeRate: l.exchangeRate,
          foreignAmount: l.foreignAmount,
          note: l.note,
        }));
      } else {
        state.draftLines = [
          { accountId: presetAccountId || defaultBox.id, type: 'debit', currency: baseCur.code, exchangeRate: 1, foreignAmount: '', note: '' },
          { accountId: defaultParty.id, type: 'credit', currency: baseCur.code, exchangeRate: 1, foreignAmount: '', note: '' },
        ];
      }
      renderJournalModal(vType, vNo, vDate, vRef, vNote, existingVoucher?.voucherId || null, D);
      return;
    }

    // Simple 2-side Voucher (Receipt / Payment / Transfer)
    let debitLine = existingVoucher?.lines.find((l) => l.type === 'debit');
    let creditLine = existingVoucher?.lines.find((l) => l.type === 'credit');
    let selBoxId = vType === 'receipt' ? (debitLine?.accountId || defaultBox.id) : vType === 'payment' ? (creditLine?.accountId || defaultBox.id) : (creditLine?.accountId || cashBoxes[0]?.id || accounts[0].id);
    let selOtherId = vType === 'receipt' ? (creditLine?.accountId || defaultParty.id) : vType === 'payment' ? (debitLine?.accountId || defaultParty.id) : (debitLine?.accountId || cashBoxes[1]?.id || accounts[1].id);
    if (String(selBoxId) === String(selOtherId)) {
      const alt = accounts.find((a) => String(a.id) !== String(selBoxId));
      if (alt) selOtherId = alt.id;
    }
    const selCur = (debitLine?.currency || baseCur.code);
    const selRate = (debitLine?.exchangeRate || 1);
    const selAmt = (debitLine?.foreignAmount || '');

    const boxLabel = vType === 'receipt' ? 'إلى حساب الصندوق / البنك (مدين)' : vType === 'payment' ? 'من حساب الصندوق / البنك (دائن)' : 'من حساب الصندوق / البنك المحوّل منه (دائن)';
    const otherLabel = vType === 'receipt' ? 'من حساب العميل / الإيراد (دائن)' : vType === 'payment' ? 'إلى حساب المورد / المصروف (مدين)' : 'إلى حساب الصندوق / البنك المستلم (مدين)';
    const accOpts = (chosenId) => accounts.map((a) => `<option value="${escHtml(a.id)}" ${String(a.id) === String(chosenId) ? 'selected' : ''}>${a.code ? `[${escHtml(a.code)}] ` : ''}${escHtml(a.name)}</option>`).join('');

    global.openModal(`${existingVoucher ? 'تعديل' : 'إنشاء'} ${VOUCHER_TYPES[vType].label}`, `
      <div class="formgrid">
        <div><label>رقم السند (تلقائي)</label><input id="vpNo" value="${escHtml(vNo)}" readonly class="num"></div>
        <div><label>التاريخ *</label><input id="vpDate" type="date" value="${escHtml(vDate)}"></div>
        <div><label>${boxLabel}</label><select id="vpBoxAcc">${accOpts(selBoxId)}</select></div>
        <div><label>${otherLabel}</label><select id="vpOtherAcc">${accOpts(selOtherId)}</select></div>
        <div><label>العملة</label><select id="vpCurrency" onchange="AlmunirAccountingPro.onVoucherCurrencyChange(this.value)">${currencies.map((c) => `<option value="${escHtml(c.code)}" ${c.code === selCur ? 'selected' : ''}>${escHtml(c.name)} (${escHtml(c.code)})</option>`).join('')}</select></div>
        <div><label>سعر الصرف (مقابل ${escHtml(baseCur.code)})</label><input id="vpRate" type="number" min="0.0001" step="any" value="${selRate}" oninput="AlmunirAccountingPro.updateVoucherEquiv()"></div>
        <div><label>المبلغ *</label><input id="vpAmount" type="number" min="0.01" step="any" inputmode="decimal" value="${selAmt}" oninput="AlmunirAccountingPro.updateVoucherEquiv()"></div>
        <div><label>المرجع / رقم الشيك / الحوالة</label><input id="vpRef" value="${escHtml(vRef)}"></div>
      </div>
      <div id="vpEquivHint" class="notice" style="margin:6px 0;padding:8px 10px;font-size:12px">القيد المزدوج سيُسجل متوازناً بالعملة الأساسية تلقائياً.</div>
      <label>البيان</label>
      <input id="vpNote" value="${escHtml(vNote)}">
      <div class="actions" style="margin-top:12px">
        <button type="button" class="good" onclick="AlmunirAccountingPro.saveSimpleVoucher(${jsArg(vType)},${existingVoucher ? jsArg(existingVoucher.voucherId) : 'null'})">${existingVoucher ? 'حفظ التعديل' : 'حفظ واعتماد السند'}</button>
        <button type="button" class="secondary" onclick="closeModal()">إلغاء</button>
      </div>
    `);
    setTimeout(updateVoucherEquiv, 10);
  }

  function onVoucherCurrencyChange(code) {
    const D = getD();
    const cur = getCurrencyMap(D).get(String(code).toUpperCase());
    const rateEl = document.getElementById('vpRate');
    if (rateEl && cur) {
      rateEl.value = String(cur.isBase ? 1 : cur.rate);
      rateEl.readOnly = Boolean(cur.isBase);
    }
    updateVoucherEquiv();
  }

  function updateVoucherEquiv() {
    const D = getD();
    const baseCur = getBaseCurrency(D);
    const cur = document.getElementById('vpCurrency')?.value || baseCur.code;
    const rate = Number(document.getElementById('vpRate')?.value) || 1;
    const amt = Number(document.getElementById('vpAmount')?.value) || 0;
    const hint = document.getElementById('vpEquivHint');
    if (!hint) return;
    const eq = fromCents(toBaseCents(amt, rate));
    hint.textContent = amt > 0
      ? `القيمة بالعملة الأساسية: ${fmtCurrency(eq, baseCur.code, D)} (${numFmt(amt)} ${cur} × ${roundRate(rate)}) — متوازن ✓`
      : 'أدخل المبلغ لحساب المعادل وتوليد القيد المزدوج تلقائياً.';
  }

  function saveSimpleVoucher(vType, editVoucherId) {
    const D = getD();
    const boxAccId = document.getElementById('vpBoxAcc')?.value;
    const otherAccId = document.getElementById('vpOtherAcc')?.value;
    const date = String(document.getElementById('vpDate')?.value || '').trim();
    const vNo = String(document.getElementById('vpNo')?.value || nextVoucherNo(vType, D)).trim();
    const cur = String(document.getElementById('vpCurrency')?.value || getBaseCurrency(D).code).toUpperCase();
    const rate = Number(document.getElementById('vpRate')?.value) || 1;
    const amt = Number(document.getElementById('vpAmount')?.value);
    const ref = String(document.getElementById('vpRef')?.value || '').trim();
    const note = String(document.getElementById('vpNote')?.value || '').trim();

    if (!boxAccId || !otherAccId) return global.appNotice?.('اختر الحسابين المطلوبين');
    if (String(boxAccId) === String(otherAccId)) return global.appNotice?.('يجب أن يختلف الحساب المدين عن الحساب الدائن');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return global.appNotice?.('أدخل تاريخاً صحيحاً');

    const lines = vType === 'receipt'
      ? [
          { accountId: boxAccId, type: 'debit', currency: cur, exchangeRate: rate, foreignAmount: amt, note },
          { accountId: otherAccId, type: 'credit', currency: cur, exchangeRate: rate, foreignAmount: amt, note },
        ]
      : [
          { accountId: otherAccId, type: 'debit', currency: cur, exchangeRate: rate, foreignAmount: amt, note },
          { accountId: boxAccId, type: 'credit', currency: cur, exchangeRate: rate, foreignAmount: amt, note },
        ];

    commitVoucherLines({ voucherId: editVoucherId, voucherNo: vNo, voucherType: vType, date, reference: ref, lines }, D);
  }

  function renderJournalModal(vType, vNo, vDate, vRef, vNote, editVoucherId, D = getD()) {
    const accounts = (D.accounts || []).map(normalizeAccountObj).filter((a) => a && !a.archived);
    const currencies = ensureCurrencies(D);
    const baseCur = getBaseCurrency(D);

    const buildRowsHtml = () => state.draftLines.map((ln, idx) => `
      <tr>
        <td><select data-jidx="${idx}" data-jfield="accountId" onchange="AlmunirAccountingPro.updateDraftLine(${idx},'accountId',this.value)">${accounts.map((a) => `<option value="${escHtml(a.id)}" ${String(a.id) === String(ln.accountId) ? 'selected' : ''}>${a.code ? `[${escHtml(a.code)}] ` : ''}${escHtml(a.name)}</option>`).join('')}</select></td>
        <td><select data-jidx="${idx}" data-jfield="type" onchange="AlmunirAccountingPro.updateDraftLine(${idx},'type',this.value)"><option value="debit" ${ln.type === 'debit' ? 'selected' : ''}>مدين</option><option value="credit" ${ln.type === 'credit' ? 'selected' : ''}>دائن</option></select></td>
        <td><select data-jidx="${idx}" data-jfield="currency" onchange="AlmunirAccountingPro.updateDraftLineCurrency(${idx},this.value)">${currencies.map((c) => `<option value="${escHtml(c.code)}" ${c.code === (ln.currency || baseCur.code) ? 'selected' : ''}>${escHtml(c.code)}</option>`).join('')}</select></td>
        <td><input type="number" min="0.0001" step="any" value="${ln.exchangeRate || 1}" oninput="AlmunirAccountingPro.updateDraftLine(${idx},'exchangeRate',this.value)" style="min-width:70px"></td>
        <td><input type="number" min="0.01" step="any" value="${ln.foreignAmount ?? ''}" oninput="AlmunirAccountingPro.updateDraftLine(${idx},'foreignAmount',this.value)" style="min-width:95px"></td>
        <td><input type="text" value="${escHtml(ln.note || '')}" oninput="AlmunirAccountingPro.updateDraftLine(${idx},'note',this.value)"></td>
        <td>${state.draftLines.length > 2 ? `<button type="button" class="small danger" onclick="AlmunirAccountingPro.removeDraftLine(${idx})">×</button>` : ''}</td>
      </tr>
    `).join('');

    global.openModal(editVoucherId ? `تعديل قيد يومية: ${vNo}` : 'إنشاء قيد يومية مزدوج', `
      <div class="formgrid">
        <div><label>رقم القيد</label><input id="jrnNo" value="${escHtml(vNo)}" readonly class="num"></div>
        <div><label>التاريخ *</label><input id="jrnDate" type="date" value="${escHtml(vDate)}"></div>
        <div><label>المرجع</label><input id="jrnRef" value="${escHtml(vRef)}"></div>
        <div><label>البيان العام</label><input id="jrnNote" value="${escHtml(vNote)}"></div>
      </div>
      <div class="tablewrap ruled-table" style="margin-top:8px">
        <table>
          <thead><tr><th>الحساب</th><th>الجانب</th><th>العملة</th><th>الصرف</th><th>المبلغ</th><th>بيان السطر</th><th></th></tr></thead>
          <tbody id="jrnDraftBody">${buildRowsHtml()}</tbody>
        </table>
      </div>
      <div id="jrnBalanceBar" class="notice" style="margin:8px 0;font-weight:700"></div>
      <div class="actions">
        <button type="button" class="secondary small" onclick="AlmunirAccountingPro.addDraftLine()">＋ إضافة سطر</button>
        <button type="button" class="secondary small" onclick="AlmunirAccountingPro.autoBalanceDraftLine()">موازنة السطر الأخير تلقائياً</button>
        <button type="button" class="good" onclick="AlmunirAccountingPro.saveJournalModal(${jsArg(vType)},${editVoucherId ? jsArg(editVoucherId) : 'null'})">حفظ القيد المتوازن</button>
        <button type="button" class="secondary" onclick="closeModal()">إلغاء</button>
      </div>
    `, true);
    refreshJournalBalanceBar();
  }

  function refreshJournalBalanceBar() {
    const D = getD();
    const bar = document.getElementById('jrnBalanceBar');
    if (!bar) return;
    const baseCur = getBaseCurrency(D).code;
    let dbC = 0;
    let crC = 0;
    for (const ln of state.draftLines) {
      const b = toBaseCents(ln.foreignAmount, ln.exchangeRate || 1);
      if (ln.type === 'debit') dbC += b;
      else crC += b;
    }
    const diffC = dbC - crC;
    const isOk = dbC > 0 && diffC === 0;
    bar.className = `notice ${isOk ? 'acc-bal-ok-box' : ''}`;
    bar.innerHTML = `إجمالي المدين: <b class="red num">${escHtml(fmtCurrency(fromCents(dbC), baseCur, D))}</b> · إجمالي الدائن: <b class="green num">${escHtml(fmtCurrency(fromCents(crC), baseCur, D))}</b> · الفارق: <b class="num">${escHtml(fmtCurrency(Math.abs(fromCents(diffC)), baseCur, D))}</b> ${isOk ? '<span class="acc-bal-ok">متوازن ✓</span>' : '<span class="acc-bal-err">يجب التوازن قبل الحفظ</span>'}`;
  }

  function updateDraftLine(idx, field, val) {
    if (!state.draftLines[idx]) return;
    state.draftLines[idx][field] = val;
    refreshJournalBalanceBar();
  }

  function updateDraftLineCurrency(idx, code) {
    if (!state.draftLines[idx]) return;
    const D = getD();
    const cur = getCurrencyMap(D).get(String(code).toUpperCase());
    state.draftLines[idx].currency = String(code).toUpperCase();
    state.draftLines[idx].exchangeRate = cur ? (cur.isBase ? 1 : cur.rate) : 1;
    const vNo = document.getElementById('jrnNo')?.value || '';
    const vDate = document.getElementById('jrnDate')?.value || todayStr();
    const vRef = document.getElementById('jrnRef')?.value || '';
    const vNote = document.getElementById('jrnNote')?.value || '';
    const rowsBody = document.getElementById('jrnDraftBody');
    if (rowsBody) {
      const rateInput = rowsBody.querySelectorAll('tr')[idx]?.querySelector('input[oninput*="exchangeRate"]');
      if (rateInput) rateInput.value = String(state.draftLines[idx].exchangeRate);
    }
    refreshJournalBalanceBar();
    void vNo; void vDate; void vRef; void vNote;
  }

  function addDraftLine() {
    const D = getD();
    const accounts = (D.accounts || []).map(normalizeAccountObj).filter((a) => a && !a.archived);
    const baseCur = getBaseCurrency(D).code;
    state.draftLines.push({
      accountId: accounts[0]?.id || '',
      type: state.draftLines.length % 2 === 0 ? 'debit' : 'credit',
      currency: baseCur,
      exchangeRate: 1,
      foreignAmount: '',
      note: '',
    });
    const vNo = document.getElementById('jrnNo')?.value || '';
    const vDate = document.getElementById('jrnDate')?.value || todayStr();
    const vRef = document.getElementById('jrnRef')?.value || '';
    const vNote = document.getElementById('jrnNote')?.value || '';
    renderJournalModal('journal', vNo, vDate, vRef, vNote, null, D);
  }

  function removeDraftLine(idx) {
    if (state.draftLines.length <= 2) return;
    state.draftLines.splice(idx, 1);
    const vNo = document.getElementById('jrnNo')?.value || '';
    const vDate = document.getElementById('jrnDate')?.value || todayStr();
    const vRef = document.getElementById('jrnRef')?.value || '';
    const vNote = document.getElementById('jrnNote')?.value || '';
    renderJournalModal('journal', vNo, vDate, vRef, vNote, null, getD());
  }

  function autoBalanceDraftLine() {
    if (state.draftLines.length < 2) return;
    const lastIdx = state.draftLines.length - 1;
    let dbC = 0;
    let crC = 0;
    for (let i = 0; i < lastIdx; i++) {
      const b = toBaseCents(state.draftLines[i].foreignAmount, state.draftLines[i].exchangeRate || 1);
      if (state.draftLines[i].type === 'debit') dbC += b;
      else crC += b;
    }
    const diffC = Math.abs(dbC - crC);
    if (!diffC) return;
    const last = state.draftLines[lastIdx];
    last.type = dbC >= crC ? 'credit' : 'debit';
    const rate = roundRate(last.exchangeRate || 1);
    last.foreignAmount = fromCents(Math.round(diffC / rate));
    const vNo = document.getElementById('jrnNo')?.value || '';
    const vDate = document.getElementById('jrnDate')?.value || todayStr();
    const vRef = document.getElementById('jrnRef')?.value || '';
    const vNote = document.getElementById('jrnNote')?.value || '';
    renderJournalModal('journal', vNo, vDate, vRef, vNote, null, getD());
  }

  function saveJournalModal(vType, editVoucherId) {
    const D = getD();
    const date = String(document.getElementById('jrnDate')?.value || '').trim();
    const vNo = String(document.getElementById('jrnNo')?.value || nextVoucherNo('journal', D)).trim();
    const ref = String(document.getElementById('jrnRef')?.value || '').trim();
    const commonNote = String(document.getElementById('jrnNote')?.value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return global.appNotice?.('أدخل تاريخاً صحيحاً');

    const lines = state.draftLines.map((l) => ({ ...l, note: l.note || commonNote }));
    commitVoucherLines({ voucherId: editVoucherId, voucherNo: vNo, voucherType: vType || 'journal', date, reference: ref, lines }, D);
  }

  function commitVoucherLines(payload, D = getD()) {
    const actor = getActorContext();
    const check = validateBalancedVoucherLines(payload.lines, D);
    if (!check.ok) {
      global.appNotice?.(check.error, 'تحقق من توازن القيد');
      return false;
    }
    D.ledger = D.ledger || [];
    const isEdit = Boolean(payload.voucherId);
    const vId = payload.voucherId || `v_${nextId()}`;
    const vNo = payload.voucherNo || nextVoucherNo(payload.voucherType, D);
    const nowIso = new Date().toISOString();

    if (isEdit) {
      D.ledger = D.ledger.filter((x) => String(x.voucherId) !== String(vId) && String(x.id) !== String(vId));
    }

    const createdRows = check.lines.map((ln) => ({
      id: nextId(),
      accountId: ln.accountId,
      type: ln.type,
      amount: ln.baseAmount,
      baseAmount: ln.baseAmount,
      foreignAmount: ln.foreignAmount,
      currency: ln.currency,
      exchangeRate: ln.exchangeRate,
      date: payload.date,
      note: ln.note,
      reference: payload.reference || '',
      voucherId: vId,
      voucherNo: vNo,
      voucherType: payload.voucherType || 'journal',
      archived: false,
      createdAtIso: nowIso,
      actorName: actor.name,
    }));

    for (let i = createdRows.length - 1; i >= 0; i--) {
      D.ledger.unshift(createdRows[i]);
    }

    logAudit('voucher_save', {
      refNo: vNo,
      amount: fromCents(check.debitBaseC),
      date: payload.date,
      summary: `${isEdit ? 'تعديل' : 'إصدار'} ${VOUCHER_TYPES[payload.voucherType]?.label || 'قيد'} #${vNo} بقيمة ${fmtCurrency(fromCents(check.debitBaseC), getBaseCurrency(D).code, D)}`,
    });

    global.closeModal?.();
    global.persist?.();
    global.AlmunirAutoBackup?.notifyLedgerChanged?.();
    global.showToast?.(`تم ${isEdit ? 'تحديث' : 'اعتماد'} ${VOUCHER_TYPES[payload.voucherType]?.label || 'القيد'} ${vNo} بنجاح`);
    return true;
  }

  function toggleArchiveVoucher(voucherId, archiveState) {
    const actor = getActorContext();
    if (denyActionIf(actor.canArchiveVouchers, 'صلاحية الأرشفة متاحة للمدير أو المحاسب فقط.')) return;
    const D = getD();
    let vNo = '';
    let count = 0;
    for (const x of D.ledger || []) {
      if (String(x.voucherId) === String(voucherId) || String(x.id) === String(voucherId)) {
        x.archived = Boolean(archiveState);
        vNo = x.voucherNo || vNo;
        count++;
      }
    }
    if (!count) return;
    logAudit('voucher_archive', {
      refNo: vNo,
      summary: `${archiveState ? 'أرشفة' : 'استرجاع'} السند/الحركة ${vNo || voucherId}`,
    });
    global.persist?.();
    global.showToast?.(archiveState ? 'تمت أرشفة السند بنجاح' : 'تم استرجاع السند من الأرشيف');
  }

  function deleteVoucher(voucherId) {
    const actor = getActorContext();
    if (denyActionIf(actor.canDeleteVouchers, 'صلاحية حذف السندات مقيّدة حالياً — استخدم الأرشفة أو تواصل مع المدير.')) return;
    const D = getD();
    const v = groupVouchers(D).find((g) => String(g.voucherId) === String(voucherId));
    if (!v) return;
    global.appConfirm?.(`حذف ${VOUCHER_TYPES[v.voucherType]?.label || 'السند'} (${v.voucherNo}) نهائياً؟`, () => {
      D.ledger = (D.ledger || []).filter((x) => String(x.voucherId) !== String(voucherId) && String(x.id) !== String(voucherId));
      logAudit('voucher_delete', {
        refNo: v.voucherNo,
        amount: v.primaryAmount,
        date: v.date,
        summary: `حذف ${v.voucherNo} بقيمة ${fmtCurrency(v.primaryAmount, getBaseCurrency(D).code, D)}`,
      });
      global.persist?.();
      global.AlmunirAutoBackup?.notifyLedgerChanged?.();
      global.showToast?.('تم حذف السند بنجاح');
    }, 'تأكيد حذف السند', true);
  }

  // ── Currency Modal ──
  function openCurrencyModal(editCode) {
    const actor = getActorContext();
    if (denyActionIf(actor.canEditCurrencies, 'صلاحية إدارة العملات وأسعار الصرف مقتصرة على المخوّلين.')) return;
    const D = getD();
    const currencies = ensureCurrencies(D);
    const edit = editCode ? currencies.find((c) => c.code === String(editCode).toUpperCase()) : null;
    const base = getBaseCurrency(D);

    global.openModal(edit ? `تعديل عملة: ${edit.name}` : 'إضافة عملة جديدة', `
      <div class="formgrid">
        <div><label>رمز العملة (مثال: USD / SAR) *</label><input id="curCodeIn" value="${escHtml(edit?.code || '')}" ${edit ? 'readonly' : ''} maxlength="12" dir="ltr"></div>
        <div><label>اسم العملة *</label><input id="curNameIn" value="${escHtml(edit?.name || '')}" placeholder="مثال: دينار أردني"></div>
        <div><label>الشارة المختصرة</label><input id="curSymIn" value="${escHtml(edit?.symbol || '')}" placeholder="مثال: $ أو ر.س"></div>
        <div><label>سعر الصرف (مقابل 1 ${escHtml(base.code)}) *</label><input id="curRateIn" type="number" min="0.0001" step="any" value="${edit ? (edit.isBase ? 1 : edit.rate) : 1}" ${edit?.isBase ? 'readonly' : ''}></div>
      </div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="good" onclick="AlmunirAccountingPro.saveCurrency(${edit ? jsArg(edit.code) : 'null'})">حفظ العملة</button>
        <button type="button" class="secondary" onclick="closeModal()">إلغاء</button>
      </div>
    `);
  }

  function saveCurrency(editCode) {
    const actor = getActorContext();
    if (denyActionIf(actor.canEditCurrencies, 'صلاحية إدارة العملات مقتصرة على المخوّلين.')) return;
    const D = getD();
    const currencies = ensureCurrencies(D);
    const code = String(editCode || document.getElementById('curCodeIn')?.value || '').trim().toUpperCase().replace(/[^A-Z0-9_\-]/g, '');
    const name = String(document.getElementById('curNameIn')?.value || '').trim();
    const symbol = String(document.getElementById('curSymIn')?.value || code).trim();
    const rate = roundRate(document.getElementById('curRateIn')?.value);

    if (code.length < 2) return global.appNotice?.('أدخل رمز عملة صحيح (حرفان على الأقل بالإنجليزية مثل USD)');
    if (!name) return global.appNotice?.('أدخل اسم العملة');
    if (!(rate > 0)) return global.appNotice?.('أدخل سعر صرف صحيح أكبر من صفر');

    const existing = currencies.find((c) => c.code === code);
    if (existing) {
      existing.name = name;
      existing.symbol = symbol;
      if (!existing.isBase) existing.rate = rate;
    } else {
      currencies.push({ id: `cur_${code}`, code, name, symbol, rate, isBase: false, isActive: true });
    }
    D.currencies = currencies;

    logAudit('currency_save', {
      refNo: code,
      amount: rate,
      targetName: name,
      summary: `${existing ? 'تحديث' : 'إضافة'} عملة ${name} (${code}) بسعر صرف ${rate}`,
    });

    global.closeModal?.();
    global.persist?.();
    global.showToast?.('تم حفظ العملة وسعر الصرف');
  }

  // ── Exports (Thermal, PDF, Multi-sheet Excel Workbook) ──
  function printThermalVoucher(voucherId) {
    const D = getD();
    const v = groupVouchers(D).find((g) => String(g.voucherId) === String(voucherId));
    if (!v) return global.appNotice?.('تعذر العثور على السند');
    const printer = global.AlmunirThermal || global.AlmunirPrinter;
    if (typeof printer?.printVoucher === 'function') {
      return printer.printVoucher(v, D.settings || {});
    }
    return global.appNotice?.('وحدة الطباعة الحرارية غير جاهزة');
  }

  function printThermalStatement(accountId) {
    const D = getD();
    const acc = normalizeAccountObj((D.accounts || []).find((a) => String(a.id) === String(accountId)));
    if (!acc) return;
    const from = document.getElementById('accountFrom')?.value || '';
    const to = document.getElementById('accountTo')?.value || '';
    const st = buildStatementData(acc.id, from, to, state.statementCurrency, D);
    const printer = global.AlmunirThermal || global.AlmunirPrinter;
    if (typeof printer?.printAccountStatement === 'function') {
      return printer.printAccountStatement(acc, st, D.settings || {});
    }
    return global.appNotice?.('وحدة الطباعة الحرارية غير جاهزة');
  }

  function exportVoucherPdf(voucherId) {
    const D = getD();
    const v = groupVouchers(D).find((g) => String(g.voucherId) === String(voucherId));
    if (!v) return;
    const baseCur = getBaseCurrency(D);
    const headers = ['الجانب', 'الحساب', 'العملة', 'المبلغ بالعملة', 'الصرف', `المعادل (${baseCur.code})`, 'البيان'];
    const rows = v.lines.map((l) => [
      l.type === 'debit' ? 'مدين' : 'دائن',
      l.accountName,
      l.currency,
      numFmt(l.foreignAmount),
      numFmt(l.exchangeRate, 4),
      numFmt(l.baseAmount),
      l.note || '—',
    ]);
    const title = `${VOUCHER_TYPES[v.voucherType]?.label || 'سند مالي'} #${v.voucherNo}`;
    const canvas = global.AlmunirPDF?.renderTableReportCanvas?.({
      title,
      subtitleLines: [`التاريخ: ${v.date}`, v.reference ? `المرجع: ${v.reference}` : '', v.actorName ? `المسؤول: ${v.actorName}` : ''].filter(Boolean),
      kpis: [
        { label: 'رقم السند', value: v.voucherNo },
        { label: 'الإجمالي', value: fmtCurrency(v.primaryAmount, baseCur.code, D), tone: 'navy' },
        { label: 'الحالة', value: v.isBalanced ? 'متوازن' : 'بسيط', tone: 'green' },
      ],
      columns: headers,
      rows,
      footerText: v.note || title,
      footerTotal: fmtCurrency(v.primaryAmount, baseCur.code, D),
      settings: D.settings,
    });
    if (canvas && global.AlmunirPDF?.canvasToPdfPackage) {
      const pkg = global.AlmunirPDF.canvasToPdfPackage(canvas, `${v.voucherNo}.pdf`);
      if (pkg) {
        if (global.AndroidApp?.saveFile && pkg.base64) global.AndroidApp.saveFile(pkg.safeName, 'application/pdf', pkg.base64);
        else global.AlmunirPDF.triggerBlobDownload(pkg.blob, pkg.safeName);
        global.showToast?.('تم تصدير السند PDF بنجاح');
        return;
      }
    }
    global.appNotice?.('تعذر إنشاء PDF للسند');
  }

  function exportCurrentReportPdf() {
    const D = getD();
    const from = document.getElementById('accountFrom')?.value || '';
    const to = document.getElementById('accountTo')?.value || '';
    const rep = computeFinancialReports(from, to, { includeArchived: false, periodMode: state.periodMode }, D);
    const baseCur = rep.baseCurrency;
    let payload = null;

    if (state.reportKind === 'statement' && state.statementAccountId) {
      const acc = (D.accounts || []).find((a) => String(a.id) === String(state.statementAccountId));
      const st = buildStatementData(state.statementAccountId, from, to, state.statementCurrency, D);
      payload = {
        title: `كشف حساب: ${acc?.name || ''}`,
        subtitleLines: [`العملة: ${st.displayCurrency}`, `الفترة: ${from || 'البداية'} إلى ${to || 'الآن'}`],
        kpis: [
          { label: 'الافتتاحي', value: fmtCurrency(fromCents(st.openingC), st.displayCurrency, D) },
          { label: 'إجمالي المدين', value: fmtCurrency(fromCents(st.debitC), st.displayCurrency, D), tone: 'red' },
          { label: 'إجمالي الدائن', value: fmtCurrency(fromCents(st.creditC), st.displayCurrency, D), tone: 'green' },
          { label: 'الختامي', value: fmtCurrency(Math.abs(fromCents(st.closingC)), st.displayCurrency, D), tone: 'navy' },
        ],
        columns: ['التاريخ', 'السند', 'العملة', 'مدين', 'دائن', 'الرصيد', 'البيان'],
        rows: st.rows.map((r) => [r.date, r.voucherNo || '—', r.currency, numFmt(r.debitDisplay), numFmt(r.creditDisplay), numFmt(fromCents(r.runningC)), r.note || '—']),
      };
    } else if (state.reportKind === 'trial_balance') {
      const tb = rep.trialBalance;
      payload = {
        title: 'ميزان المراجعة',
        subtitleLines: [`العملة الأساسية: ${baseCur}`, tb.isBalanced ? 'الحالة: متوازن 100%' : 'الحالة: يوجد فارق'],
        columns: ['الكود', 'الحساب', 'التصنيف', 'مجموع مدين', 'مجموع دائن', 'رصيد مدين', 'رصيد دائن'],
        rows: tb.rows.map((r) => [r.account.code || '—', r.account.name, r.account.categoryLabel, numFmt(fromCents(r.debitC)), numFmt(fromCents(r.creditC)), numFmt(fromCents(r.balDebitC)), numFmt(fromCents(r.balCreditC))]),
        footerTotal: `مدين ${numFmt(fromCents(tb.balDebitC))} / دائن ${numFmt(fromCents(tb.balCreditC))}`,
      };
    } else if (state.reportKind === 'income_statement') {
      const inc = rep.incomeStatement;
      payload = {
        title: 'قائمة الأرباح والخسائر',
        subtitleLines: [`الفترة: ${from || 'البداية'} إلى ${to || 'الآن'}`, `العملة: ${baseCur}`],
        kpis: [
          { label: 'الإيرادات', value: fmtCurrency(fromCents(inc.totalRevenueC), baseCur, D), tone: 'green' },
          { label: 'المصروفات', value: fmtCurrency(fromCents(inc.totalExpenseC), baseCur, D), tone: 'red' },
          { label: 'الصافي', value: fmtCurrency(fromCents(inc.netProfitC), baseCur, D), tone: 'navy' },
        ],
        columns: ['البند', 'النوع', `القيمة (${baseCur})`],
        rows: [
          ...inc.revRows.map((r) => [r.account.name, 'إيراد', numFmt(fromCents(r.amountC))]),
          ...inc.expRows.map((r) => [r.account.name, 'مصروف', numFmt(fromCents(r.amountC))]),
        ],
      };
    } else if (state.reportKind === 'balance_sheet') {
      const bs = rep.balanceSheet;
      payload = {
        title: 'الميزانية العمومية',
        subtitleLines: [`حتى تاريخ: ${to || todayStr()}`, `العملة: ${baseCur}`],
        columns: ['البند', 'القسم', `الرصيد (${baseCur})`],
        rows: [
          ...bs.assetRows.map((r) => [r.account.name, 'أصول', numFmt(fromCents(r.amountC))]),
          ...bs.liabRows.map((r) => [r.account.name, 'التزامات', numFmt(fromCents(r.amountC))]),
          ...bs.equityRows.map((r) => [r.account.name, 'حقوق ملكية', numFmt(fromCents(r.amountC))]),
          ['صافي أرباح / خسائر الفترة', 'حقوق ملكية', numFmt(fromCents(bs.retainedEarningsC))],
        ],
      };
    } else {
      payload = {
        title: 'التقرير الدوري المالي',
        subtitleLines: [`التجميع: ${state.periodMode}`, `العملة: ${baseCur}`],
        columns: ['الفترة', 'الأسطر', 'المقبوضات', 'المصروفات', 'التحويلات', 'مدين', 'دائن'],
        rows: rep.periodicRows.map((p) => [p.period, p.count, numFmt(fromCents(p.receiptC)), numFmt(fromCents(p.paymentC)), numFmt(fromCents(p.transferC)), numFmt(fromCents(p.debitC)), numFmt(fromCents(p.creditC))]),
      };
    }

    const canvas = global.AlmunirPDF?.renderTableReportCanvas?.({ ...payload, settings: D.settings });
    if (canvas && global.AlmunirPDF?.canvasToPdfPackage) {
      const pkg = global.AlmunirPDF.canvasToPdfPackage(canvas, `تقرير-مالي-${todayStr()}.pdf`);
      if (pkg) {
        if (global.AndroidApp?.saveFile && pkg.base64) global.AndroidApp.saveFile(pkg.safeName, 'application/pdf', pkg.base64);
        else global.AlmunirPDF.triggerBlobDownload(pkg.blob, pkg.safeName);
        global.showToast?.('تم تصدير التقرير PDF بنجاح');
        return;
      }
    }
    global.appNotice?.('تعذر إنشاء ملف PDF');
  }

  async function exportFullWorkbookExcel() {
    if (typeof global.XLSX === 'undefined' && typeof global.ensureXlsxLoaded === 'function') {
      try { await global.ensureXlsxLoaded(); } catch (e) { return global.appNotice?.(e?.message || 'تعذر تحميل مكتبة Excel'); }
    }
    if (typeof global.XLSX === 'undefined') return global.appNotice?.('مكتبة Excel غير متوفرة');
    const D = getD();
    const from = document.getElementById('accountFrom')?.value || '';
    const to = document.getElementById('accountTo')?.value || '';
    const rep = computeFinancialReports(from, to, { includeArchived: false, periodMode: state.periodMode }, D);
    const wb = global.XLSX.utils.book_new();

    const accRows = [['الكود', 'اسم الحساب', 'التصنيف', 'الطبيعة', 'الهاتف', 'العنوان', 'مدين (أساس)', 'دائن (أساس)', 'الرصيد الصافي']];
    for (const a of (D.accounts || []).map(normalizeAccountObj).filter(Boolean)) {
      const s = computeAccountStats(a.id, {}, D);
      accRows.push([a.code, a.name, a.categoryLabel, a.nature === 'debit' ? 'مدين' : 'دائن', a.phone, a.address, fromCents(s.debitBaseC), fromCents(s.creditBaseC), fromCents(s.netCreditBaseC)]);
    }
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.aoa_to_sheet(accRows), 'دليل الحسابات');

    const ledRows = [['التاريخ', 'رقم السند', 'النوع', 'الحساب', 'الجانب', 'العملة', 'سعر الصرف', 'المبلغ بالعملة', `المعادل (${rep.baseCurrency})`, 'البيان', 'مؤرشف']];
    const accMap = new Map((D.accounts || []).map((a) => [String(a.id), a.name]));
    for (const raw of D.ledger || []) {
      const l = normalizeLedgerLine(raw, D);
      ledRows.push([l.date, l.voucherNo || '—', VOUCHER_TYPES[l.voucherType]?.label || 'حركة', accMap.get(String(l.accountId)) || '', l.type === 'debit' ? 'مدين' : 'دائن', l.currency, l.exchangeRate, l.foreignAmount, l.baseAmount, l.note, l.archived ? 'نعم' : 'لا']);
    }
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.aoa_to_sheet(ledRows), 'السندات والقيود');

    const tbRows = [['الكود', 'الحساب', 'مجموع مدين', 'مجموع دائن', 'رصيد مدين', 'رصيد دائن']];
    for (const r of rep.trialBalance.rows) {
      tbRows.push([r.account.code, r.account.name, fromCents(r.debitC), fromCents(r.creditC), fromCents(r.balDebitC), fromCents(r.balCreditC)]);
    }
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.aoa_to_sheet(tbRows), 'ميزان المراجعة');

    const plRows = [['البند', 'القسم', `القيمة (${rep.baseCurrency})`], ...rep.incomeStatement.revRows.map((r) => [r.account.name, 'إيراد', fromCents(r.amountC)]), ...rep.incomeStatement.expRows.map((r) => [r.account.name, 'مصروف', fromCents(r.amountC)]), ['صافي الربح/الخسارة', 'ملخص', fromCents(rep.incomeStatement.netProfitC)]];
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.aoa_to_sheet(plRows), 'الأرباح والخسائر');

    const curRows = [['الرمز', 'الاسم', 'الشارة', 'سعر الصرف', 'أساسية']];
    for (const c of ensureCurrencies(D)) curRows.push([c.code, c.name, c.symbol, c.rate, c.isBase ? 'نعم' : 'لا']);
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.aoa_to_sheet(curRows), 'العملات');

    const fname = `النظام-المحاسبي-${todayStr()}.xlsx`;
    if (global.AndroidApp?.saveFile) {
      const b64 = global.XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
      global.AndroidApp.saveFile(fname, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', b64);
    } else {
      global.XLSX.writeFile(wb, fname);
    }
    global.showToast?.('تم تصدير المصنف المحاسبي Excel بنجاح');
  }

  const api = {
    ACCOUNT_CATEGORIES,
    VOUCHER_TYPES,
    DEFAULT_CURRENCIES,
    ensureCurrencies,
    getBaseCurrency,
    getCurrencyMap,
    fmtCurrency,
    computeAccountStats,
    nextVoucherNo,
    suggestAccountCode,
    validateBalancedVoucherLines,
    groupVouchers,
    computeFinancialReports,
    buildStatementData,
    render,
    setSubTab: (tab) => { state.subTab = tab || 'accounts'; render(); },
    setReportKind: (k) => { state.reportKind = k || 'statement'; render(); },
    setPeriodMode: (m) => { state.periodMode = m || 'monthly'; render(); },
    setCatFilter: (k) => { state.accCatFilter = k || 'all'; render(); },
    toggleShowArchivedAccounts: (v) => { state.showArchivedAccounts = Boolean(v); render(); },
    setVoucherFilter: (which, val) => {
      if (which === 'type') state.voucherTypeFilter = val || 'all';
      else if (which === 'currency') state.voucherCurrFilter = val || 'all';
      else if (which === 'archive') state.voucherArchiveFilter = val || 'active';
      render();
    },
    setStatementAccount: (id) => { state.statementAccountId = String(id || ''); render(); },
    setStatementCurrency: (c) => { state.statementCurrency = c || 'ALL'; render(); },
    setAuditSearch: (q) => { state.auditSearch = String(q || ''); render(); },
    setPolicy: (k, v) => {
      const actor = getActorContext();
      if (!actor.canManagePolicy) return;
      const D = getD();
      D.settings = D.settings || {};
      D.settings.accountPolicy = { ...(D.settings.accountPolicy || {}), [k]: Boolean(v) };
      logAudit('account_save', { summary: `تحديث سياسة الحماية المحاسبية: ${k} = ${Boolean(v)}` });
      global.persist?.();
    },
    setReportDatePreset: (preset) => {
      const fEl = document.getElementById('accountFrom');
      const tEl = document.getElementById('accountTo');
      const td = todayStr();
      if (fEl && tEl) {
        if (preset === 'today') { fEl.value = td; tEl.value = td; }
        else if (preset === 'month') { fEl.value = td.slice(0, 7) + '-01'; tEl.value = td; }
        else if (preset === 'year') { fEl.value = td.slice(0, 4) + '-01-01'; tEl.value = td; }
        else { fEl.value = ''; tEl.value = ''; }
      }
      render();
    },
    resetFilters: () => {
      state.accCatFilter = 'all';
      state.voucherTypeFilter = 'all';
      state.voucherCurrFilter = 'all';
      if (typeof global.clearAccountFilters === 'function') global.clearAccountFilters();
      else render();
    },
    openAccountModal,
    onAccCategorySelect,
    saveAccount,
    seedStarterAccounts,
    openVoucherModal,
    onVoucherCurrencyChange,
    updateVoucherEquiv,
    saveSimpleVoucher,
    updateDraftLine,
    updateDraftLineCurrency,
    addDraftLine,
    removeDraftLine,
    autoBalanceDraftLine,
    saveJournalModal,
    toggleArchiveVoucher,
    deleteVoucher,
    openCurrencyModal,
    saveCurrency,
    printThermalVoucher,
    printThermalStatement,
    exportVoucherPdf,
    exportCurrentReportPdf,
    exportCurrentReportExcel: exportFullWorkbookExcel,
    exportFullWorkbookExcel,
  };

  global.AlmunirAccountingPro = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* Al-Munir Owner Window: Compact Collectors, Readings, Debt, Statements & Discounts */
(function (global) {
  'use strict';

  let _subTab = 'summary'; // 'summary' | 'payments' | 'readings' | 'overdue'
  let _quickRange = 'month'; // 'today' | 'month' | 'prev_month' | 'all' | 'custom'
  let _initialized = false;
  let _saveDiscountLock = false;
  let _stmtState = { customerId: '', from: '', to: '' };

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

  function localDay(offsetDays = 0) {
    const d = new Date();
    if (offsetDays) d.setDate(d.getDate() + offsetDays);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function prevMonthRange() {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const last = new Date(y, m, 0).getDate();
    const p = (n) => String(n).padStart(2, '0');
    return {
      from: `${y}-${p(m)}-01`,
      to: `${y}-${p(m)}-${p(last)}`,
    };
  }

  function billDateOf(b) {
    const dt = String(b?.date || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(dt)) return dt.slice(0, 10);
    const slashYmd = dt.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/);
    if (slashYmd) {
      return `${slashYmd[1]}-${String(slashYmd[2]).padStart(2, '0')}-${String(slashYmd[3]).padStart(2, '0')}`;
    }
    const slashDmy = dt.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (slashDmy) {
      return `${slashDmy[3]}-${String(slashDmy[2]).padStart(2, '0')}-${String(slashDmy[1]).padStart(2, '0')}`;
    }
    const cy = String(b?.cycle || '').trim();
    if (/^\d{4}-\d{2}$/.test(cy)) return cy + '-01';
    return dt;
  }

  function initialsOf(name, code) {
    if (typeof global.deriveCollectorInitials === 'function') {
      return global.deriveCollectorInitials(name, code, 'MN');
    }
    const clean = String(code || '').replace(/[^a-zA-Z]/g, '').toUpperCase();
    return (clean + 'MN').slice(0, 2);
  }

  function tableHtml(headers, rows, footerRow) {
    const foot = footerRow
      ? `<tfoot><tr>${footerRow.map((c) => `<td>${c}</td>`).join('')}</tr></tfoot>`
      : '';
    return `<div class="tablewrap"><table class="or-table"><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>${foot}</table></div>`;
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
    const today = localDay();
    const fEl = document.getElementById('orFrom');
    const tEl = document.getElementById('orTo');
    if (fEl && !fEl.value) fEl.value = today.slice(0, 7) + '-01';
    if (tEl && !tEl.value) tEl.value = today;
  }

  function setQuickRange(mode) {
    _quickRange = mode;
    const fEl = document.getElementById('orFrom');
    const tEl = document.getElementById('orTo');
    const today = localDay();
    if (mode === 'today') {
      if (fEl) fEl.value = today;
      if (tEl) tEl.value = today;
    } else if (mode === 'yesterday') {
      const y = localDay(-1);
      if (fEl) fEl.value = y;
      if (tEl) tEl.value = y;
    } else if (mode === 'week') {
      if (fEl) fEl.value = localDay(-6);
      if (tEl) tEl.value = today;
    } else if (mode === 'month') {
      if (fEl) fEl.value = today.slice(0, 7) + '-01';
      if (tEl) tEl.value = today;
    } else if (mode === 'prev_month') {
      const pm = prevMonthRange();
      if (fEl) fEl.value = pm.from;
      if (tEl) tEl.value = pm.to;
    } else if (mode === 'all') {
      if (fEl) fEl.value = '';
      if (tEl) tEl.value = '';
    }
    document.querySelectorAll('#orQuickBar button').forEach((b) => {
      b.classList.toggle('active', b.dataset.orq === mode);
    });
    render();
  }

  function setSubTab(tab) {
    _subTab = tab || 'summary';
    document.querySelectorAll('#orSubTabs button').forEach((b) => {
      b.classList.toggle('active', b.dataset.ortab === _subTab);
    });
    render();
  }

  function selectCollector(key) {
    const sel = document.getElementById('orCollector');
    if (sel) sel.value = key || 'all';
    render();
  }

  function openForCollector(key) {
    ensureDefaults();
    global.show?.('ownerReports');
    const sel = document.getElementById('orCollector');
    if (sel) sel.value = key || 'all';
    render();
  }

  function buildDataset() {
    ensureDefaults();
    const D = global.D || { customers: [], bills: [], payments: [], settings: {} };
    const members = global.AlmunirCloudSync?.getMembersList?.() || [];
    const mMap = new Map(members.map((m) => [String(m.uid), m]));
    const customers = D.customers || [];
    const cMap = new Map(customers.map((c) => [String(c.id), c]));

    let from = document.getElementById('orFrom')?.value || '';
    let to = document.getElementById('orTo')?.value || '';
    if (from && to && from > to) {
      const tmp = from;
      from = to;
      to = tmp;
    }
    const cf = document.getElementById('orCollector')?.value || 'all';
    const gf = document.getElementById('orGroup')?.value || 'all';

    const inRange = (dt) => {
      const s = String(dt || '');
      if (from && s < from) return false;
      if (to && s > to) return false;
      return true;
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

    // Payments & discounts in date range + group
    const paymentsInPeriod = (D.payments || []).filter((p) => {
      if (!inRange(p.date)) return false;
      const c = cMap.get(String(p.customerId));
      const a = resolveActor(p._updatedBy, p.collectorName, p.collectorCode, p.collectorGroup, c, mMap);
      return groupPass(a.group);
    });

    const filteredAllPayments = cf === 'all'
      ? paymentsInPeriod
      : paymentsInPeriod.filter((p) => {
          const c = cMap.get(String(p.customerId));
          return resolveActor(p._updatedBy, p.collectorName, p.collectorCode, p.collectorGroup, c, mMap).key === cf;
        });

    const filteredCashPayments = filteredAllPayments.filter((p) => !isDiscount(p));
    const filteredDiscounts = filteredAllPayments.filter((p) => isDiscount(p));

    // Readings (bills) in date range + group
    const billsInPeriod = (D.bills || []).filter((b) => {
      if (!inRange(billDateOf(b))) return false;
      const c = cMap.get(String(b.customerId));
      const a = resolveActor(b._updatedBy, '', '', '', c, mMap);
      return groupPass(a.group);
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
      return true;
    });

    const scopedCustIds = new Set(scopedCustomers.map((s) => String(s.id)));

    // Per-customer period movement (billed - cash - discounts in [from..to])
    const periodNetByCustC = new Map();
    for (const b of D.bills || []) {
      const cid = String(b.customerId);
      if (!scopedCustIds.has(cid)) continue;
      if (!inRange(billDateOf(b))) continue;
      periodNetByCustC.set(cid, (periodNetByCustC.get(cid) || 0) + cents(b.amount));
    }
    for (const p of D.payments || []) {
      const cid = String(p.customerId);
      if (!scopedCustIds.has(cid)) continue;
      if (!inRange(p.date)) continue;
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
      const bdt = billDateOf(b);
      if (hasRange) {
        if (inRange(bdt)) readCustIdsForProgress.add(String(b.customerId));
      } else if (String(b.cycle || '') === activeCycle || bdt.startsWith(activeCycle)) {
        readCustIdsForProgress.add(String(b.customerId));
      }
    }
    const unreadCustomers = scopedCustomers.filter((s) => !readCustIdsForProgress.has(String(s.id)));

    for (const row of summaryMap.values()) {
      const grpCusts = row.assignedGroup
        ? customers.filter((s) => normGroup(s.group) === row.assignedGroup)
        : customers;
      row.groupCustCount = grpCusts.length;
      row.groupReadCount = grpCusts.filter((s) => readCustIdsForProgress.has(String(s.id))).length;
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

    const periodLabel = hasRange
      ? (from === to ? from : `من ${from || 'البداية'} إلى ${to || 'الآن'}`)
      : 'جميع الفترات';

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
      hasRange,
      activeCycle,
      cf,
      gf,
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

  function render() {
    const sec = document.getElementById('ownerReports');
    if (!sec) return;
    if (global.isCollectorMode?.()) return;

    const ds = buildDataset();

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
      if (prev !== 'all' && !ds.actorCatalog.has(prev)) colSel.value = 'all';
    }

    // 3 core KPI cards matching user brief verbatim
    const kpiEl = document.getElementById('orKpis');
    if (kpiEl) {
      const periodDebtAmt = fromCents(ds.periodDebtC);
      const periodDebtCls = ds.periodDebtC > 0 ? 'red' : 'green';
      const periodDebtSign = ds.periodDebtC > 0 ? '+' : '';
      kpiEl.innerHTML = `
        <div class="kpi-card tone-green clickable" onclick="AlmunirOwnerReports.setSubTab('payments')">
          <small>إجمالي التحصيل · <span class="num">${esc(ds.periodLabel)}</span></small>
          <strong class="num">${esc(moneyFmt(fromCents(ds.totalPayC)))}</strong>
          <div class="kpi-note">${ds.filteredCashPayments.length} سند نقدي${ds.totalDiscC > 0 ? ` · خصومات: <span class="num">${esc(moneyFmt(fromCents(ds.totalDiscC)))}</span> (${ds.filteredDiscounts.length})` : ''}</div>
        </div>
        <div class="kpi-card tone-blue clickable" onclick="AlmunirOwnerReports.setSubTab('readings')">
          <small>إجمالي القراءات · <span class="num">${esc(ds.periodLabel)}</span></small>
          <strong class="num">${esc(moneyFmt(fromCents(ds.totalBilledC)))}</strong>
          <div class="kpi-note">${ds.filteredReadings.length} قراءة · <span class="num">${esc(numFmt(ds.totalUnits))}</span> kWh · متبقي <span class="num">${ds.unreadCustomers.length}</span> (${ds.readPctInScope}%)</div>
          <div class="prog-bar" style="margin-top:4px"><div class="prog-fill" style="width:${ds.readPctInScope}%;background:#156589"></div></div>
        </div>
        <div class="kpi-card tone-red clickable" onclick="AlmunirOwnerReports.setSubTab('overdue')">
          <small>المديونية (إجمالي قائم)</small>
          <strong class="num">${esc(moneyFmt(fromCents(ds.totalOverdueC)))}</strong>
          <div class="kpi-note">${ds.overdueCustomers.length} مديون${ds.hasRange ? ` · صافي الفترة: <b class="${periodDebtCls} num">${periodDebtSign}${esc(moneyFmt(periodDebtAmt))}</b>` : ''}</div>
        </div>
      `;
    }

    // Update sub-tab counts (clean unboxed count)
    const countMap = {
      summary: ds.summaryRows.length,
      payments: ds.filteredAllPayments.length,
      readings: ds.filteredReadings.length,
      unread: ds.unreadCustomers.length,
      overdue: ds.overdueCustomers.length,
    };
    document.querySelectorAll('#orSubTabs button').forEach((b) => {
      const t = b.dataset.ortab;
      const base = b.dataset.label || b.textContent;
      if (!b.dataset.label) b.dataset.label = base;
      b.innerHTML = `${esc(base)} <span class="num" style="opacity:.7">(${countMap[t] ?? 0})</span>`;
      b.classList.toggle('active', t === _subTab);
    });

    // Quiet focus bar when a single collector is selected
    const focusBar = document.getElementById('orFocusBar');
    if (focusBar) {
      if (ds.cf !== 'all' && ds.selectedActor) {
        focusBar.style.display = 'flex';
        focusBar.innerHTML = `
          <span>المتحصل: <b>${esc(ds.selectedActor.name)}</b>${ds.selectedActor.code && ds.selectedActor.code !== '—' ? ` · <span class="num">${esc(ds.selectedActor.code)}</span>` : ''}${ds.selectedActor.assignedGroup ? ` · مجموعة ${esc(ds.selectedActor.assignedGroup)}` : ''}</span>
          <button type="button" class="small secondary" onclick="AlmunirOwnerReports.selectCollector('all')">إظهار الكل</button>
        `;
      } else {
        focusBar.style.display = 'none';
      }
    }

    const bodyEl = document.getElementById('orBody');
    if (!bodyEl) return;

    if (_subTab === 'summary') {
      if (!ds.summaryRows.length) {
        bodyEl.innerHTML = '<div class="empty">لا توجد عمليات للمتحصلين في الفترة المحددة.</div>';
        return;
      }
      const rows = ds.summaryRows.map((r) => {
        const active = ds.cf === r.key;
        const pDebtCls = r.periodDebtC > 0 ? 'red' : 'green';
        return [
          `<b>${esc(r.name)}</b>${r.code && r.code !== '—' ? ` <span class="muted num">· ${esc(r.code)}</span>` : ''}`,
          r.assignedGroup ? `مجموعة ${esc(r.assignedGroup)}` : '<span class="muted">الكل</span>',
          `<b class="green num">${esc(moneyFmt(fromCents(r.payTotalC)))}</b><div class="muted or-sub">${r.payCount} سند${r.discTotalC > 0 ? ` · خصم ${esc(numFmt(fromCents(r.discTotalC)))}` : ''}</div>`,
          `<b class="blue num">${esc(moneyFmt(fromCents(r.readBilledC)))}</b><div class="muted or-sub">${r.readCount} قراءة · <span class="num">${esc(numFmt(r.readUnits))}</span> kWh · متبقي <span class="num">${r.groupUnreadCount}</span> (${r.readPct}%)</div>`,
          `<b class="${r.groupDebtC > 0 ? 'red' : 'green'} num">${esc(moneyFmt(fromCents(r.groupDebtC)))}</b><div class="muted or-sub">${r.groupDebtCount} من ${r.groupCustCount}</div>`,
          `<span class="${pDebtCls} num">${r.periodDebtC > 0 ? '+' : ''}${esc(moneyFmt(fromCents(r.periodDebtC)))}</span>`,
          `<button type="button" class="small ${active ? 'good' : 'secondary'}" onclick="AlmunirOwnerReports.selectCollector(${jsStr(active ? 'all' : r.key)})">${active ? 'الكل' : 'تحديد'}</button>`,
        ];
      });

      const sumReadCount = ds.summaryRows.reduce((s, r) => s + r.readCount, 0);
      const sumReadUnits = ds.summaryRows.reduce((s, r) => s + r.readUnits, 0);
      const sumPayCount = ds.summaryRows.reduce((s, r) => s + r.payCount, 0);
      const foot = ds.summaryRows.length > 1
        ? [
            '<b>الإجمالي</b>',
            '—',
            `<b class="green num">${esc(moneyFmt(fromCents(sumCents(ds.summaryRows, (r) => fromCents(r.payTotalC)))))}</b><div class="muted or-sub">${sumPayCount} سند</div>`,
            `<b class="blue num">${esc(moneyFmt(fromCents(sumCents(ds.summaryRows, (r) => fromCents(r.readBilledC)))))}</b><div class="muted or-sub">${sumReadCount} قراءة · <span class="num">${esc(numFmt(sumReadUnits))}</span> kWh</div>`,
            `<b class="red num">${esc(moneyFmt(fromCents(ds.totalOverdueC)))}</b>`,
            `<b class="${ds.periodDebtC > 0 ? 'red' : 'green'} num">${ds.periodDebtC > 0 ? '+' : ''}${esc(moneyFmt(fromCents(ds.periodDebtC)))}</b>`,
            '',
          ]
        : null;

      bodyEl.innerHTML = tableHtml(
        ['المتحصل', 'المجموعة', 'إجمالي التحصيل', 'إجمالي القراءات', 'المديونية (إجمالي)', 'مديونية الفترة', 'عرض'],
        rows,
        foot
      );
      return;
    }

    if (_subTab === 'payments') {
      if (!ds.filteredAllPayments.length) {
        bodyEl.innerHTML = '<div class="empty">لا توجد سندات تحصيل أو خصومات في الفترة المحددة.</div>';
        return;
      }
      const rows = ds.filteredAllPayments.map((p) => {
        const c = ds.cMap.get(String(p.customerId));
        const a = resolveActor(p._updatedBy, p.collectorName, p.collectorCode, p.collectorGroup, c, ds.mMap);
        const disc = isDiscount(p);
        return [
          `<span class="num" style="font-weight:700">${esc(p.receipt || '—')}</span>`,
          `<span class="num">${esc(p.date || '—')}</span>`,
          `<b>${esc(p.customerName || '—')}</b>${a.group ? ` <span class="muted">· م${esc(a.group)}</span>` : ''}`,
          `${esc(a.name)}${a.code && a.code !== '—' ? ` <span class="muted num">· ${esc(a.code)}</span>` : ''}`,
          disc
            ? `<span class="or-disc-lbl">خصم</span>${p.note ? `<div class="muted or-sub">${esc(p.note)}</div>` : ''}`
            : 'نقداً',
          `<b class="${disc ? 'or-disc-lbl' : 'green'} num">${esc(moneyFmt(p.amount))}</b>`,
          p.balanceAfter !== undefined
            ? `<span class="num ${Number(p.balanceAfter) > 0 ? 'red' : 'green'}">${esc(moneyFmt(p.balanceAfter))}</span>`
            : '—',
          `<div class="btn-row-act">
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.openStatementPicker(${jsStr(p.customerId)})">كشف حساب</button>
            ${disc ? '' : `<button type="button" class="small good" onclick="AlmunirTools.openPostReceiptModal(${jsStr(p.id)},false)">رسالة</button>`}
            <button type="button" class="small secondary" onclick="reprint(${jsStr(p.id)})">PDF</button>
            <button type="button" class="small danger" onclick="deletePayment(${jsStr(p.id)})">حذف</button>
          </div>`,
        ];
      });
      bodyEl.innerHTML = tableHtml(
        ['السند', 'التاريخ', 'المشترك', 'المتحصل', 'النوع', 'المبلغ', 'المتبقي', 'إجراءات'],
        rows
      );
      return;
    }

    if (_subTab === 'readings') {
      if (!ds.filteredReadings.length) {
        bodyEl.innerHTML = '<div class="empty">لا توجد قراءات مسجلة في الفترة المحددة.</div>';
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
          `<b class="blue num">${numFmt(b.units)} kWh</b>`,
          `<b class="navy num">${esc(moneyFmt(b.amount))}</b>`,
          `${esc(a.name)}${a.code && a.code !== '—' ? ` <span class="muted num">· ${esc(a.code)}</span>` : ''}`,
          `<div class="btn-row-act">
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.openStatementPicker(${jsStr(b.customerId)})">كشف حساب</button>
            <button type="button" class="small secondary" onclick="printThermalInvoice(${jsStr(b.id)})">حراري</button>
            <button type="button" class="small secondary" onclick="printInvoice(${jsStr(b.id)})">PDF</button>
            <button type="button" class="small good" onclick="sendInvoiceWhatsApp(${jsStr(b.id)})">واتساب</button>
          </div>`,
        ];
      });
      const rFoot = [
        '<b>الإجمالي</b>',
        `<span class="num">${ds.filteredReadings.length} قراءة</span>`,
        '',
        '',
        `<b class="blue num">${esc(numFmt(ds.totalUnits))} kWh</b>`,
        `<b class="navy num">${esc(moneyFmt(fromCents(ds.totalBilledC)))}</b>`,
        '',
        '',
      ];
      bodyEl.innerHTML = tableHtml(
        ['التاريخ', 'المشترك', 'العداد', 'السابق ← الحالي', 'الاستهلاك', 'القيمة', 'المسجّل', 'إجراءات'],
        rows,
        rFoot
      );
      return;
    }

    if (_subTab === 'unread') {
      if (!ds.unreadCustomers.length) {
        bodyEl.innerHTML = `<div class="empty"><p class="green" style="font-weight:700">تمت قراءة جميع العدادات ضمن ${esc(ds.hasRange ? ds.periodLabel : 'دورة ' + ds.activeCycle)}.</p></div>`;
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
          `<span class="num ${bal > 0 ? 'red' : 'green'}">${esc(moneyFmt(bal))}</span>`,
          `<div class="btn-row-act">
            <button type="button" class="small good" onclick="openMeter(${jsStr(s.id)})">إدخال قراءة</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.openStatementPicker(${jsStr(s.id)})">كشف حساب</button>
          </div>`,
        ];
      });
      bodyEl.innerHTML = tableHtml(
        ['المشترك', 'المجموعة', 'العداد', 'العنوان', 'الهاتف', 'آخر قراءة', 'الرصيد', 'إجراءات'],
        rows
      );
      return;
    }

    if (_subTab === 'overdue') {
      if (!ds.overdueCustomers.length) {
        bodyEl.innerHTML = '<div class="empty">لا توجد مديونيات مستحقة ضمن التصفية الحالية.</div>';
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
          `<b class="red num">${esc(moneyFmt(s.balance))}</b>`,
          ds.hasRange
            ? `<span class="num ${pNetC > 0 ? 'red' : (pNetC < 0 ? 'green' : 'muted')}">${pNetC > 0 ? '+' : ''}${esc(moneyFmt(fromCents(pNetC)))}</span>`
            : '<span class="muted">—</span>',
          `<div class="btn-row-act">
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.openStatementPicker(${jsStr(s.id)})">كشف حساب</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports.openDiscountModal(${jsStr(s.id)},false)">خصم</button>
            <button type="button" class="small good" onclick="openPayment(${jsStr(s.id)})">تحصيل</button>
            <button type="button" class="small secondary" onclick="AlmunirTools.sendQuickWaReminderDirect(${jsStr(s.id)})">واتساب</button>
          </div>`,
        ];
      });
      bodyEl.innerHTML = tableHtml(
        ['المشترك', 'المجموعة', 'العداد', 'الهاتف', 'المديونية الإجمالية', 'صافي الفترة', 'إجراءات'],
        rows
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
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports._applyStmtRange('all')">كل الحركات</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports._applyStmtRange('report')">نفس فترة التقرير</button>
            <button type="button" class="small secondary" onclick="AlmunirOwnerReports._openDiscountFromStmt()">+ إضافة خصم</button>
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
    if (mode === 'all') {
      if (fEl) fEl.value = '';
      if (tEl) tEl.value = '';
    } else if (mode === 'report') {
      if (fEl) fEl.value = document.getElementById('orFrom')?.value || '';
      if (tEl) tEl.value = document.getElementById('orTo')?.value || '';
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
      <div class="muted" style="font-size:12.5px;margin-bottom:8px;color:#334155">${meta}</div>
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

  function _printStmtPDF() {
    const v = _computeStmtView();
    if (!v) return global.appNotice?.('اختر مشتركاً أولاً.');
    const safe = String(v.s.name || 'مشترك').replace(/[\/:*?"<>|]/g, '_');
    if (!v.hasRange) {
      const html = global.AlmunirPDF.buildCustomerStatementHTML(v.s, v.allBills, v.allPays, global.D?.settings || {});
      global.openPdfOutput?.(`كشف حساب — ${v.s.name}`, html, `كشف-حساب-${safe}-${localDay()}.html`);
      return;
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

    const html = global.AlmunirPDF.buildTableReportHTML({
      title: `كشف حساب مشترك — ${v.s.name}`,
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
    global.openPdfOutput?.(`كشف حساب — ${v.s.name}`, html, `كشف-حساب-${safe}-${localDay()}.html`);
  }

  function _shareStmt() {
    const v = _computeStmtView();
    if (!v) return global.appNotice?.('اختر مشتركاً أولاً.');
    const periodTxt = v.hasRange ? ` (${v.from || 'البداية'} إلى ${v.to || 'الآن'})` : '';
    const txt = `كشف حساب: ${v.s.name}${periodTxt}\nالفواتير: ${moneyFmt(v.billed)}\nالسداد: ${moneyFmt(v.cash)}${v.discount > 0 ? `\nالخصومات: ${moneyFmt(v.discount)}` : ''}\nالرصيد الحالي: ${moneyFmt(v.currentBalance)}\n— ${global.D?.settings?.name || 'المنير'}`;
    if (navigator.share) {
      navigator.share({ title: `كشف حساب ${v.s.name}`, text: txt }).catch(() => _printStmtPDF());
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
      <label for="orDiscSearch">بحث سريع عن مشترك</label>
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
  function printSummaryPDF() {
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
        `الفترة: <b>${esc(ds.periodLabel)}</b>`,
        ds.gf !== 'all' ? `المجموعة: <b>${ds.gf === 'none' ? 'بدون مجموعة' : 'مجموعة ' + esc(ds.gf)}</b>` : '',
        ds.cf !== 'all' && ds.selectedActor ? `المتحصل: <b>${esc(ds.selectedActor.name)} (${esc(ds.selectedActor.code)})</b>` : '',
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
        `الفترة: <b>${esc(ds.periodLabel)}</b>`,
        ds.cf !== 'all' && ds.selectedActor ? `المتحصل / المسجّل: <b>${esc(ds.selectedActor.name)} (${esc(ds.selectedActor.code)})</b>` : '',
        ds.gf !== 'all' ? `المجموعة: <b>${ds.gf === 'none' ? 'بدون مجموعة' : 'مجموعة ' + esc(ds.gf)}</b>` : '',
        `المتبقي دون قراءة: <b>${ds.unreadCustomers.length}</b> (${ds.readPctInScope}% إنجاز)`,
      ].filter(Boolean),
      kpis: [
        { label: 'عدد القراءات', value: String(list.length) },
        { label: 'إجمالي الاستهلاك', value: `${numFmt(ds.totalUnits)} kWh` },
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
      footerCells: `<td colspan="7">الإجمالي</td><td class="num-cell">${esc(numFmt(ds.totalUnits))} kWh</td><td class="num-cell">${esc(moneyFmt(fromCents(ds.totalBilledC)))}</td><td></td>`,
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

  function exportExcel() {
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
      ['المتحصل', 'الرمز', 'المجموعة', 'السندات', 'التحصيل النقدي', 'الخصومات', 'القراءات', 'الاستهلاك kWh', 'قيمة القراءات', 'المديونية (إجمالي)', 'مديونية الفترة'],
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
      ['التاريخ', 'المشترك', 'العداد', 'السابق', 'الحالي', 'الاستهلاك kWh', 'القيمة', 'المسجّل'],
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
    setSubTab,
    selectCollector,
    openForCollector,
    openStatementPicker,
    openDiscountModal,
    saveDiscount,
    printSummaryPDF,
    printReadingsPDF,
    printThermal,
    exportExcel,
    onCustomDate: () => {
      _quickRange = 'custom';
      document.querySelectorAll('#orQuickBar button').forEach((b) => b.classList.remove('active'));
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

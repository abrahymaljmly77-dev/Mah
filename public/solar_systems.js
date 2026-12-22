/* global AlmunirPDF, esc, localDay, openModal, closeModal, appNotice, appConfirm, showToast, table, persist, denyCollector, isCollectorMode, matchesQuery */
(function initAlmunirSolar(global) {
  'use strict';

  const round2 = (n) => {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round((v + Number.EPSILON) * 100) / 100 : 0;
  };

  const fmtNum = (n) =>
    round2(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  const fmtKwh = (n) => `${fmtNum(n)} kWh`;

  const fmtSignedKwh = (n) => {
    const v = round2(n);
    const sign = v > 0 ? '+' : '';
    return `${sign}${fmtNum(v)} kWh`;
  };

  const todayStr = () =>
    typeof global.localDay === 'function' ? global.localDay() : new Date().toISOString().slice(0, 10);

  const curCycleStr = () => todayStr().slice(0, 7);

  const getData = () => {
    const d = global.almunirBackup?.getRawData?.() || global.D;
    if (!d) return { solarSystems: [], solarReadings: [], settings: {} };
    if (!Array.isArray(d.solarSystems)) d.solarSystems = [];
    if (!Array.isArray(d.solarReadings)) d.solarReadings = [];
    return d;
  };

  const genId = (prefix) =>
    `${prefix}_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

  const escHtml = (s) =>
    typeof global.esc === 'function'
      ? global.esc(s)
      : String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const jsArg = (v) =>
    `'${String(v ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/["<>&\r\n]/g, (c) => ({ '"': '&quot;', '<': '&lt;', '>': '&gt;', '&': '&amp;', '\r': '', '\n': '' }[c]))}'`;

  const cycleLabel = (cy) =>
    global.AlmunirPDF?.cycleLabelAr ? global.AlmunirPDF.cycleLabelAr(cy) : String(cy || '');

  const EDIT_SVG =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';

  const TRASH_SVG =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';

  const PLUS_SVG =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

  function canAccess() {
    if (typeof global.isCollectorMode === 'function' && global.isCollectorMode()) return false;
    return true;
  }

  function guardAccess() {
    if (typeof global.denyCollector === 'function') {
      return global.denyCollector('متابعة وإدارة المنظومات متاحة لإدارة المحطة فقط.');
    }
    return !canAccess();
  }

  function sortAsc(list) {
    return list.slice().sort((a, b) => {
      const dc = String(a.date || '').localeCompare(String(b.date || ''));
      if (dc !== 0) return dc;
      // If a legacy monthly baseline shares a date with a daily entry, place monthly baseline first
      if ((a.kind || 'daily') !== (b.kind || 'daily')) {
        return a.kind === 'monthly' ? -1 : 1;
      }
      return String(a.id || '').localeCompare(String(b.id || ''), undefined, { numeric: true });
    });
  }

  function getMonthlyBaseline(readings, systemId, cycle) {
    const cy = cycle || curCycleStr();
    const list = (readings || []).filter(
      (r) =>
        String(r.systemId) === String(systemId) &&
        r.kind === 'monthly' &&
        (r.cycle || String(r.date || '').slice(0, 7)) === cy
    );
    if (!list.length) return null;
    const asc = sortAsc(list);
    return asc[asc.length - 1];
  }

  /**
   * Computes chronological reading rows with direct difference from previous reading
   * and from the pinned monthly reference reading (when set).
   */
  function computeDailyRows(readings, systems, cycle, filterSystemId = 'all') {
    const sysMap = new Map((systems || []).map((s) => [String(s.id), s]));
    const bySys = new Map();

    for (const r of readings || []) {
      const k = String(r.systemId);
      if (filterSystemId && filterSystemId !== 'all' && k !== String(filterSystemId)) continue;
      if (!bySys.has(k)) bySys.set(k, []);
      bySys.get(k).push(r);
    }

    const enriched = [];
    for (const [sysId, list] of bySys.entries()) {
      const asc = sortAsc(list);
      const sysName = sysMap.get(sysId)?.name || 'منظومة محذوفة';
      const baseRec = getMonthlyBaseline(list, sysId, cycle);
      const baseVal = baseRec ? round2(baseRec.reading) : null;
      let prevVal = null;

      for (const r of asc) {
        const val = round2(r.reading);
        const rCycle = r.cycle || String(r.date || '').slice(0, 7);
        const diffFromPrev = prevVal !== null ? round2(val - prevVal) : null;
        const diffFromBaseline = baseVal !== null ? round2(val - baseVal) : diffFromPrev;
        if (r.kind !== 'monthly' && (!cycle || rCycle === cycle)) {
          enriched.push({
            ...r,
            systemName: sysName,
            prevReadingValue: prevVal,
            baselineValue: baseVal,
            diffFromPrev,
            diffFromBaseline,
          });
        }
        prevVal = val;
      }
    }

    enriched.sort((a, b) => {
      const dc = String(b.date || '').localeCompare(String(a.date || ''));
      if (dc !== 0) return dc;
      return String(b.id || '').localeCompare(String(a.id || ''), undefined, { numeric: true });
    });

    return enriched;
  }

  function selectedCycle() {
    const el = document.getElementById('solarCycle');
    if (el && !el.value) el.value = curCycleStr();
    return el?.value || curCycleStr();
  }

  function selectedSystemFilter() {
    return document.getElementById('solarSystemFilter')?.value || 'all';
  }

  function setSystemFilter(sysId, scrollToTable = false) {
    const sel = document.getElementById('solarSystemFilter');
    if (sel) sel.value = String(sysId);
    render();
    if (scrollToTable) {
      setTimeout(() => {
        document.getElementById('solarDailyCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    }
  }

  // ── Simple System Modal (Name + optional Note) ──
  function openSystemModal(editId = null) {
    if (guardAccess()) return;
    const d = getData();
    const existing = editId ? d.solarSystems.find((s) => String(s.id) === String(editId)) : null;
    if (editId && !existing) return;

    openModal(
      existing ? 'تعديل المنظومة' : 'إضافة منظومة جديدة',
      `
        <label for="solSysName">اسم المنظومة *</label>
        <input id="solSysName" value="${escHtml(existing?.name || '')}" autocomplete="off">
        <label for="solSysNote">ملاحظة (اختياري)</label>
        <input id="solSysNote" value="${escHtml(existing?.note || '')}" autocomplete="off">
        <div class="actions" style="margin-top:12px">
          <button type="button" class="good" onclick="AlmunirSolar.saveSystem(${existing ? jsArg(existing.id) : 'null'})">${existing ? 'حفظ التعديل' : 'إضافة'}</button>
          <button type="button" class="secondary" onclick="closeModal()">إلغاء</button>
        </div>
      `
    );
    setTimeout(() => document.getElementById('solSysName')?.focus(), 40);
  }

  function saveSystem(editId = null) {
    if (guardAccess()) return;
    const d = getData();
    const name = (document.getElementById('solSysName')?.value || '').trim();
    const note = (document.getElementById('solSysNote')?.value || '').trim();

    if (!name) return appNotice('أدخل اسم المنظومة.');
    const dup = d.solarSystems.some(
      (s) => String(s.id) !== String(editId ?? '') && String(s.name || '').trim().toLowerCase() === name.toLowerCase()
    );
    if (dup) return appNotice('توجد منظومة أخرى مسجّلة بهذا الاسم.');

    if (editId) {
      const target = d.solarSystems.find((s) => String(s.id) === String(editId));
      if (!target) return appNotice('المنظومة غير موجودة.');
      target.name = name;
      target.note = note;
      closeModal();
      persist();
      showToast(`تم تحديث «${name}»`);
    } else {
      d.solarSystems.push({
        id: genId('ss'),
        name,
        note,
        created: todayStr(),
      });
      closeModal();
      persist();
      showToast(`تمت إضافة «${name}»`);
    }
  }

  function deleteSystem(sysId) {
    if (guardAccess()) return;
    const d = getData();
    const sys = d.solarSystems.find((s) => String(s.id) === String(sysId));
    if (!sys) return;

    const totalReads = d.solarReadings.filter((r) => String(r.systemId) === String(sysId)).length;
    appConfirm(
      `حذف المنظومة «${sys.name}»${totalReads ? ` وجميع قراءاتها (${totalReads})` : ''}؟`,
      () => {
        d.solarSystems = d.solarSystems.filter((s) => String(s.id) !== String(sysId));
        d.solarReadings = d.solarReadings.filter((r) => String(r.systemId) !== String(sysId));
        const sel = document.getElementById('solarSystemFilter');
        if (sel && sel.value === String(sysId)) sel.value = 'all';
        persist();
        showToast(`تم حذف «${sys.name}»`);
      },
      'حذف المنظومة',
      true
    );
  }

  // ── One-click Monthly Reference Baseline Modal ──
  function openBaselineModal(sysId) {
    if (guardAccess()) return;
    const d = getData();
    const sys = d.solarSystems.find((s) => String(s.id) === String(sysId));
    if (!sys) return;
    const cy = selectedCycle();
    const curBase = getMonthlyBaseline(d.solarReadings, sys.id, cy);

    openModal(
      `القراءة المرجعية — ${sys.name}`,
      `
        <p class="muted" style="margin:0 0 8px;font-size:12px">ثبّت قراءة بداية شهر <b>${escHtml(cycleLabel(cy))}</b> لحساب الفارق تلقائياً عند إدخال أي قراءة جديدة.</p>
        <label for="solBaseVal">القراءة المرجعية للشهر (kWh) *</label>
        <input id="solBaseVal" type="number" min="0" step="any" inputmode="decimal" value="${curBase ? Number(curBase.reading) : ''}" onkeydown="if(event.key==='Enter'){event.preventDefault();AlmunirSolar.saveBaseline(${jsArg(sys.id)})}">
        <div class="actions" style="margin-top:12px">
          <button type="button" class="good" onclick="AlmunirSolar.saveBaseline(${jsArg(sys.id)})">تثبيت القراءة المرجعية</button>
          <button type="button" class="secondary" onclick="closeModal()">إلغاء</button>
        </div>
      `
    );
    setTimeout(() => document.getElementById('solBaseVal')?.focus(), 40);
  }

  function saveBaseline(sysId) {
    if (guardAccess()) return;
    const d = getData();
    const sys = d.solarSystems.find((s) => String(s.id) === String(sysId));
    if (!sys) return;
    const rawVal = document.getElementById('solBaseVal')?.value;
    const val = Number(rawVal);
    if (rawVal === '' || !Number.isFinite(val) || val < 0) {
      return appNotice('أدخل قراءة مرجعية صحيحة (0 فأكثر).');
    }
    const cy = selectedCycle();
    const rounded = round2(val);
    const existing = getMonthlyBaseline(d.solarReadings, sys.id, cy);
    if (existing) {
      existing.reading = rounded;
      existing.date = `${cy}-01`;
      existing.cycle = cy;
    } else {
      d.solarReadings.unshift({
        id: genId('sm'),
        systemId: sys.id,
        kind: 'monthly',
        cycle: cy,
        date: `${cy}-01`,
        reading: rounded,
        note: 'قراءة مرجعية للشهر',
      });
    }
    closeModal();
    persist();
    showToast(`تم تثبيت القراءة المرجعية (${fmtKwh(rounded)}) لـ «${sys.name}»`);
  }

  // ── Simple Reading Modal (System + Reading + Date) ──
  function updateDailyPreview(editId = null) {
    const box = document.getElementById('solDailyPreview');
    if (!box) return;
    const d = getData();
    const sysId = document.getElementById('solDaySys')?.value || '';
    const date = document.getElementById('solDayDate')?.value || todayStr();
    const cy = date.slice(0, 7);
    const rawVal = document.getElementById('solDayVal')?.value;

    const baseRec = getMonthlyBaseline(d.solarReadings, sysId, cy);
    const baseVal = baseRec ? round2(baseRec.reading) : null;

    const earlier = sortAsc(
      (d.solarReadings || []).filter(
        (r) =>
          String(r.systemId) === String(sysId) &&
          String(r.id) !== String(editId ?? '') &&
          String(r.date || '') <= date
      )
    );
    const prevRec = earlier.length ? earlier[earlier.length - 1] : null;
    const prevVal = prevRec ? round2(prevRec.reading) : null;
    const refVal = baseVal !== null ? baseVal : prevVal;
    const refLabel = baseVal !== null ? 'القراءة المرجعية' : 'القراءة السابقة';

    if (rawVal === '' || rawVal === undefined || !Number.isFinite(Number(rawVal))) {
      box.innerHTML = `
        <div><small>${refLabel}</small><b class="num">${refVal !== null ? fmtKwh(refVal) : '—'}</b></div>
        <div><small>الفارق التلقائي</small><b>—</b></div>
      `;
      return;
    }

    const val = round2(rawVal);
    const diff = refVal !== null ? round2(val - refVal) : null;
    const tone = diff === null ? '' : diff < 0 ? 'red' : 'green';

    box.innerHTML = `
      <div><small>${refLabel}</small><b class="num">${refVal !== null ? fmtKwh(refVal) : 'أول قراءة'}</b></div>
      <div><small>الفارق التلقائي</small><b class="${tone} num">${diff !== null ? fmtSignedKwh(diff) : '—'}</b></div>
    `;
  }

  function openDailyModal(presetSysId = null, editId = null) {
    if (guardAccess()) return;
    const d = getData();
    if (!d.solarSystems.length) {
      return appNotice('أضف منظومة أولاً قبل تسجيل القراءة.');
    }
    const existing = editId
      ? d.solarReadings.find((r) => String(r.id) === String(editId))
      : null;
    if (editId && !existing) return;

    const curFilter = selectedSystemFilter();
    const selSysId = existing
      ? existing.systemId
      : presetSysId || (curFilter !== 'all' ? curFilter : d.solarSystems[0].id);
    const cy = selectedCycle();
    const defaultDate = existing?.date || (cy === curCycleStr() ? todayStr() : `${cy}-01`);

    openModal(
      existing ? 'تعديل قراءة' : 'تسجيل قراءة',
      `
        <label for="solDaySys">المنظومة *</label>
        <select id="solDaySys" onchange="AlmunirSolar.updateDailyPreview(${existing ? jsArg(existing.id) : 'null'})">
          ${d.solarSystems
            .map(
              (s) =>
                `<option value="${escHtml(String(s.id))}" ${String(s.id) === String(selSysId) ? 'selected' : ''}>${escHtml(s.name)}</option>`
            )
            .join('')}
        </select>
        <div class="formgrid">
          <div>
            <label for="solDayVal">القراءة (kWh) *</label>
            <input id="solDayVal" type="number" min="0" step="any" inputmode="decimal" value="${existing ? Number(existing.reading) : ''}" oninput="AlmunirSolar.updateDailyPreview(${existing ? jsArg(existing.id) : 'null'})">
          </div>
          <div>
            <label for="solDayDate">التاريخ *</label>
            <input id="solDayDate" type="date" value="${escHtml(defaultDate)}" onchange="AlmunirSolar.updateDailyPreview(${existing ? jsArg(existing.id) : 'null'})">
          </div>
        </div>
        <label for="solDayNote">ملاحظة (اختياري)</label>
        <input id="solDayNote" value="${escHtml(existing?.note || '')}" autocomplete="off">
        <div id="solDailyPreview" class="calc-preview" style="margin-top:10px"></div>
        <div class="actions" style="margin-top:12px">
          <button type="button" class="good" onclick="AlmunirSolar.saveDaily(${existing ? jsArg(existing.id) : 'null'})">${existing ? 'حفظ التعديل' : 'حفظ القراءة'}</button>
          <button type="button" class="secondary" onclick="closeModal()">إلغاء</button>
        </div>
      `
    );
    updateDailyPreview(existing ? String(existing.id) : null);
    setTimeout(() => document.getElementById('solDayVal')?.focus(), 40);
  }

  function saveDaily(editId = null) {
    if (guardAccess()) return;
    const d = getData();
    const sysId = document.getElementById('solDaySys')?.value || '';
    const sys = d.solarSystems.find((s) => String(s.id) === String(sysId));
    const rawVal = document.getElementById('solDayVal')?.value;
    const val = Number(rawVal);
    const date = (document.getElementById('solDayDate')?.value || '').trim();
    const note = (document.getElementById('solDayNote')?.value || '').trim();

    if (!sys) return appNotice('اختر المنظومة.');
    if (rawVal === '' || !Number.isFinite(val) || val < 0) {
      return appNotice('أدخل قراءة صحيحة (0 فأكثر).');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return appNotice('أدخل تاريخاً صحيحاً.');
    }

    const cycle = date.slice(0, 7);
    const rounded = round2(val);

    if (editId) {
      const target = d.solarReadings.find((r) => String(r.id) === String(editId));
      if (!target) return appNotice('القراءة غير موجودة.');
      target.systemId = sys.id;
      target.kind = 'daily';
      target.date = date;
      target.cycle = cycle;
      target.reading = rounded;
      target.note = note;
      closeModal();
      persist();
      showToast(`تم تعديل القراءة لمنظومة «${sys.name}»`);
    } else {
      d.solarReadings.unshift({
        id: genId('sr'),
        systemId: sys.id,
        kind: 'daily',
        cycle,
        date,
        reading: rounded,
        note,
      });
      closeModal();
      const cyEl = document.getElementById('solarCycle');
      if (cyEl && cyEl.value !== cycle) cyEl.value = cycle;
      persist();
      showToast(`تم حفظ القراءة (${fmtKwh(rounded)})`);
    }
  }

  function deleteDaily(readingId) {
    if (guardAccess()) return;
    const d = getData();
    const rec = d.solarReadings.find((r) => String(r.id) === String(readingId));
    if (!rec) return;
    const sys = d.solarSystems.find((s) => String(s.id) === String(rec.systemId));

    appConfirm(
      `حذف القراءة بتاريخ ${rec.date} (${fmtKwh(rec.reading)}) لمنظومة «${sys?.name || 'المنظومة'}»؟`,
      () => {
        d.solarReadings = d.solarReadings.filter((r) => String(r.id) !== String(readingId));
        persist();
        showToast('تم حذف القراءة');
      },
      'حذف القراءة',
      true
    );
  }

  // ── Simple Page Renderer ──
  function render() {
    const solarPage = document.getElementById('solar');
    if (solarPage && !solarPage.classList.contains('active')) return;
    const kpiEl = document.getElementById('solarKpis');
    const gridEl = document.getElementById('solarSystemsGrid');
    const dailyEl = document.getElementById('solarDailyList');
    const selEl = document.getElementById('solarSystemFilter');
    const lblEl = document.getElementById('solarCycleLabel');
    if (!gridEl || !dailyEl) return;

    const d = getData();
    const systems = d.solarSystems || [];
    const readings = d.solarReadings || [];
    const cy = selectedCycle();

    if (lblEl) lblEl.textContent = cycleLabel(cy);

    if (selEl) {
      const prevVal = selEl.value || 'all';
      selEl.innerHTML =
        '<option value="all">كل المنظومات</option>' +
        systems
          .map(
            (s) =>
              `<option value="${escHtml(String(s.id))}" ${String(s.id) === prevVal ? 'selected' : ''}>${escHtml(s.name)}</option>`
          )
          .join('');
      if (prevVal !== 'all' && !systems.some((s) => String(s.id) === prevVal)) {
        selEl.value = 'all';
      }
    }

    const filterSys = selectedSystemFilter();
    const visibleSystems =
      filterSys === 'all' ? systems : systems.filter((s) => String(s.id) === String(filterSys));

    let totalMonthProd = 0;

    const sysCardsHtml = visibleSystems.map((sys) => {
      const baseRec = getMonthlyBaseline(readings, sys.id, cy);
      const sysDaily = computeDailyRows(readings, systems, cy, sys.id);
      const latest = sysDaily[0] || null;
      const monthProd = baseRec && latest
        ? round2(latest.reading - baseRec.reading)
        : round2(
            sysDaily.reduce((acc, r) => acc + (r.diffFromPrev !== null && r.diffFromPrev > 0 ? r.diffFromPrev : 0), 0)
          );
      totalMonthProd = round2(totalMonthProd + (monthProd > 0 ? monthProd : 0));

      const baseValHtml = baseRec
        ? `<b class="num" dir="ltr">${fmtNum(baseRec.reading)} <span class="sol-unit">kWh</span></b>`
        : '<b>غير مثبّتة</b>';
      const latestValHtml = latest
        ? `<b class="num" dir="ltr">${fmtNum(latest.reading)} <span class="sol-unit">kWh</span></b>`
        : '<b>—</b>';
      const hasDiff = Boolean((baseRec && latest) || sysDaily.some((r) => r.diffFromPrev !== null));
      const prodValHtml = hasDiff
        ? `<b class="num ${monthProd < 0 ? 'red' : 'green'}" dir="ltr">${monthProd > 0 ? '+' : ''}${fmtNum(monthProd)} <span class="sol-unit">kWh</span></b>`
        : '<b>—</b>';

      return `
        <article class="solar-card">
          <div class="sol-mini-head">
            <div class="sol-mini-id">
              <button type="button" class="solar-card-name-btn" onclick="AlmunirSolar.setSystemFilter(${jsArg(sys.id)},true)" title="عرض قراءات ${escHtml(sys.name)}">${escHtml(sys.name)}</button>
            </div>
            <div class="sol-mini-acts">
              <button type="button" class="sol-mini-btn" onclick="AlmunirSolar.openBaselineModal(${jsArg(sys.id)})">${baseRec ? 'تعديل المرجع' : 'تثبيت المرجع'}</button>
              <button type="button" class="sol-mini-btn is-add" onclick="AlmunirSolar.openDailyModal(${jsArg(sys.id)})">${PLUS_SVG}<span>قراءة</span></button>
              <button type="button" class="sol-mini-btn is-ico" onclick="AlmunirSolar.openSystemModal(${jsArg(sys.id)})" title="تعديل" aria-label="تعديل ${escHtml(sys.name)}">${EDIT_SVG}</button>
              <button type="button" class="sol-mini-btn is-ico is-del" onclick="AlmunirSolar.deleteSystem(${jsArg(sys.id)})" title="حذف" aria-label="حذف ${escHtml(sys.name)}">${TRASH_SVG}</button>
            </div>
          </div>
          <div class="sol-mini-stats">
            <span class="sol-mini-stat">المرجع الشهري: ${baseValHtml}</span>
            <span class="sol-mini-stat">آخر قراءة: ${latestValHtml}</span>
            <span class="sol-mini-stat">الفارق التلقائي: ${prodValHtml}</span>
          </div>
        </article>
      `;
    });

    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="kpi-card tone-amber">
          <small>المنظومات</small>
          <strong><span class="num">${visibleSystems.length}</span></strong>
        </div>
        <div class="kpi-card tone-green">
          <small>إنتاج الشهر</small>
          <strong><span class="sol-unit-ltr" dir="ltr">${fmtNum(totalMonthProd)} <span class="sol-kpi-unit">kWh</span></span></strong>
        </div>
      `;
    }

    if (!systems.length) {
      gridEl.innerHTML = `
        <div class="empty sol-empty-box">
          <p style="margin:0">لا توجد منظومات مسجّلة.</p>
          <button type="button" class="good small" onclick="AlmunirSolar.openSystemModal()">+ منظومة</button>
        </div>
      `;
    } else {
      gridEl.innerHTML = `<div class="solar-grid">${sysCardsHtml.join('')}</div>`;
    }

    const allDailyRows = computeDailyRows(readings, systems, cy, filterSys);
    const q = document.getElementById('solarSearch')?.value || '';
    const matchFn =
      typeof global.matchesQuery === 'function'
        ? global.matchesQuery
        : (h, query) => !query || String(h).toLowerCase().includes(String(query).toLowerCase());
    const shownDaily = allDailyRows.filter((r) =>
      matchFn(`${r.systemName} ${r.date} ${r.reading} ${r.note || ''}`, q)
    );

    if (shownDaily.length) {
      dailyEl.innerHTML = table(
        ['التاريخ', 'المنظومة', 'القراءة', 'الفارق', ''],
        shownDaily.map((r) => {
          const dVal = r.baselineValue !== null ? r.diffFromBaseline : r.diffFromPrev;
          const diffCell =
            dVal !== null
              ? `<b class="sol-tbl-val ${dVal < 0 ? 'red' : 'green'}" dir="ltr">${dVal > 0 ? '+' : ''}${fmtNum(dVal)} <span class="sol-unit">kWh</span></b>`
              : '—';
          return [
            `<span class="num">${escHtml(r.date)}</span>`,
            `<b>${escHtml(r.systemName)}</b>${r.note ? ` <span class="muted" style="font-size:11px">· ${escHtml(r.note)}</span>` : ''}`,
            `<b class="num navy" dir="ltr">${fmtNum(r.reading)} <span class="sol-unit">kWh</span></b>`,
            diffCell,
            `<div class="sol-tbl-acts"><button type="button" class="sol-act-btn is-sm is-icon" onclick="AlmunirSolar.openDailyModal(${jsArg(r.systemId)},${jsArg(r.id)})" title="تعديل" aria-label="تعديل قراءة ${escHtml(r.date)}">${EDIT_SVG}</button><button type="button" class="sol-act-btn is-sm is-del is-icon" onclick="AlmunirSolar.deleteDaily(${jsArg(r.id)})" title="حذف" aria-label="حذف قراءة ${escHtml(r.date)}">${TRASH_SVG}</button></div>`,
          ];
        })
      );
    } else {
      dailyEl.innerHTML = `
        <div class="empty" style="padding:20px">
          <p style="margin:0 0 10px">${allDailyRows.length ? 'لا توجد قراءات مطابقة.' : `لا توجد قراءات لشهر ${escHtml(cycleLabel(cy))}.`}</p>
          ${
            systems.length && !allDailyRows.length
              ? '<button type="button" class="sol-act-primary" onclick="AlmunirSolar.openDailyModal()">' + PLUS_SVG + '<span>تسجيل قراءة</span></button>'
              : ''
          }
        </div>
      `;
    }
  }

  global.AlmunirSolar = {
    render,
    openSystemModal,
    saveSystem,
    deleteSystem,
    openBaselineModal,
    saveBaseline,
    openDailyModal,
    saveDaily,
    deleteDaily,
    updateDailyPreview,
    setSystemFilter,
    _computeDailyRows: computeDailyRows,
  };
})(window);

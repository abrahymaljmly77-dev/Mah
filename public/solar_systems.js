/* global AlmunirPDF, XLSX, esc, localDay, openModal, closeModal, appNotice, appConfirm, showToast, openPdfOutput, table, persist, denyCollector, isCollectorMode, matchesQuery */
(function initAlmunirSolar(global) {
  'use strict';

  const round2 = (n) => {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round((v + Number.EPSILON) * 100) / 100 : 0;
  };

  const fmtKwh = (n) =>
    `${round2(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} kWh`;

  const fmtNum = (n) =>
    round2(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  const fmtSignedKwh = (n) => {
    const v = round2(n);
    const sign = v > 0 ? '+' : '';
    return `${sign}${v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} kWh`;
  };

  const todayStr = () =>
    typeof global.localDay === 'function' ? global.localDay() : new Date().toISOString().slice(0, 10);

  const curCycleStr = () => todayStr().slice(0, 7);

  const getData = () => {
    const d = global.almunirBackup?.getRawData?.();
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

  const LOCK_SVG =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';

  const UNLOCK_SVG =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';

  const SUN_SVG =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';

  function canAccess() {
    if (typeof global.isCollectorMode === 'function' && global.isCollectorMode()) return false;
    return true;
  }

  function guardAccess() {
    if (typeof global.denyCollector === 'function') {
      return global.denyCollector('متابعة وإدارة المنظومات الشمسية متاحة لإدارة المحطة فقط.');
    }
    return !canAccess();
  }

  function prevCycleOf(cy) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(cy || ''));
    if (!m) return '';
    let y = Number(m[1]);
    let mo = Number(m[2]) - 1;
    if (mo <= 0) {
      mo = 12;
      y -= 1;
    }
    return `${y}-${String(mo).padStart(2, '0')}`;
  }

  // Sort daily readings ascending by date, then id
  function sortAsc(list) {
    return list.slice().sort((a, b) => {
      const dc = String(a.date || '').localeCompare(String(b.date || ''));
      if (dc !== 0) return dc;
      return String(a.id || '').localeCompare(String(b.id || ''), undefined, { numeric: true });
    });
  }

  function getMonthlyRecord(readings, systemId, cycle) {
    const key = String(systemId);
    return (
      readings.find(
        (r) => String(r.systemId) === key && r.kind === 'monthly' && String(r.cycle) === String(cycle)
      ) || null
    );
  }

  /**
   * Returns the effective pinned/baseline monthly reading for a system & cycle.
   * Priority:
   * 1. Exact cycle's monthly reading (exact: true)
   * 2. Most recent earlier locked monthly reading (fallback: true)
   * 3. Most recent earlier unlocked monthly reading (fallback: true)
   */
  function getEffectiveBaseline(readings, systemId, cycle) {
    const key = String(systemId);
    const exact = getMonthlyRecord(readings, key, cycle);
    if (exact) {
      return { record: exact, exact: true, fallback: false };
    }
    const earlier = readings
      .filter((r) => String(r.systemId) === key && r.kind === 'monthly' && String(r.cycle) < String(cycle))
      .sort((a, b) => {
        if (Boolean(b.locked) !== Boolean(a.locked)) return b.locked ? 1 : -1;
        return String(b.cycle).localeCompare(String(a.cycle));
      });
    if (earlier.length) {
      return { record: earlier[0], exact: false, fallback: true };
    }
    return { record: null, exact: false, fallback: false };
  }

  function getPrevMonthlyRecord(readings, systemId, cycle) {
    const key = String(systemId);
    const prev = readings
      .filter((r) => String(r.systemId) === key && r.kind === 'monthly' && String(r.cycle) < String(cycle))
      .sort((a, b) => String(b.cycle).localeCompare(String(a.cycle)));
    return prev[0] || null;
  }

  /**
   * Computes enriched daily rows for a given system & cycle with:
   * - baselineRecord, baselineValue, baselineLocked, baselineFallback
   * - diffFromBaseline = reading - baselineValue (primary diff requested by user)
   * - prevReadingValue (previous daily reading in cycle, or baselineValue if first day)
   * - diffFromPrev = reading - prevReadingValue (single-day increment)
   */
  function computeDailyRows(readings, systems, cycle, filterSystemId = 'all') {
    const sysMap = new Map(systems.map((s) => [String(s.id), s]));
    const filteredDaily = readings.filter((r) => {
      if (r.kind !== 'daily') return false;
      const rCycle = r.cycle || String(r.date || '').slice(0, 7);
      if (cycle && rCycle !== cycle) return false;
      if (filterSystemId && filterSystemId !== 'all' && String(r.systemId) !== String(filterSystemId)) {
        return false;
      }
      return true;
    });

    // Group by systemId so we compute chronological previous-day diffs accurately per system
    const bySys = new Map();
    for (const r of filteredDaily) {
      const k = String(r.systemId);
      if (!bySys.has(k)) bySys.set(k, []);
      bySys.get(k).push(r);
    }

    const enriched = [];
    for (const [sysId, list] of bySys.entries()) {
      const asc = sortAsc(list);
      const baseInfo = getEffectiveBaseline(readings, sysId, cycle);
      const baseRec = baseInfo.record;
      const baseVal = baseRec ? round2(baseRec.reading) : null;
      const sysName = sysMap.get(sysId)?.name || 'منظومة محذوفة';

      let prevVal = baseVal;
      for (const r of asc) {
        const val = round2(r.reading);
        const diffFromBaseline = baseVal !== null ? round2(val - baseVal) : null;
        const diffFromPrev = prevVal !== null ? round2(val - prevVal) : null;
        enriched.push({
          ...r,
          systemName: sysName,
          baselineRecord: baseRec,
          baselineValue: baseVal,
          baselineLocked: Boolean(baseRec?.locked),
          baselineFallback: baseInfo.fallback,
          baselineCycle: baseRec?.cycle || '',
          diffFromBaseline,
          prevReadingValue: prevVal,
          diffFromPrev,
        });
        prevVal = val;
      }
    }

    // Display newest date first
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

  // ── System CRUD Modals ──
  function openSystemModal(editId = null) {
    if (guardAccess()) return;
    const d = getData();
    const existing = editId ? d.solarSystems.find((s) => String(s.id) === String(editId)) : null;
    if (editId && !existing) return;

    openModal(
      existing ? 'تعديل بيانات المنظومة الشمسية' : 'إضافة منظومة شمسية جديدة',
      `
        <label for="solSysName">اسم المنظومة *</label>
        <input id="solSysName" value="${escHtml(existing?.name || '')}" placeholder="مثال: منظومة السطح الرئيسية / المنظومة الشرقية" autocomplete="off">
        <div class="formgrid">
          <div>
            <label for="solSysCap">القدرة الاسمية kW (اختياري)</label>
            <input id="solSysCap" type="number" min="0" step="any" inputmode="decimal" value="${existing && existing.capacityKw ? Number(existing.capacityKw) : ''}" placeholder="مثال: 50">
          </div>
          <div>
            <label for="solSysLoc">الموقع / رقم الإنفرتر (اختياري)</label>
            <input id="solSysLoc" value="${escHtml(existing?.location || '')}" placeholder="مثال: المبنى الشمالي">
          </div>
        </div>
        <label for="solSysNote">ملاحظات (اختياري)</label>
        <input id="solSysNote" value="${escHtml(existing?.note || '')}" placeholder="عدد الألواح أو تفاصيل إضافية">
        <div class="actions" style="margin-top:12px">
          <button type="button" class="good" onclick="AlmunirSolar.saveSystem(${existing ? jsArg(existing.id) : 'null'})">${existing ? 'حفظ التعديل' : 'إضافة المنظومة'}</button>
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
    const capRaw = document.getElementById('solSysCap')?.value;
    const capacityKw = capRaw === '' || capRaw === undefined ? 0 : Math.max(0, round2(capRaw));
    const location = (document.getElementById('solSysLoc')?.value || '').trim();
    const note = (document.getElementById('solSysNote')?.value || '').trim();

    if (!name) return appNotice('أدخل اسم المنظومة الشمسية.');
    const dup = d.solarSystems.some(
      (s) => String(s.id) !== String(editId ?? '') && String(s.name || '').trim().toLowerCase() === name.toLowerCase()
    );
    if (dup) return appNotice('توجد منظومة أخرى مسجّلة بهذا الاسم.');

    if (editId) {
      const target = d.solarSystems.find((s) => String(s.id) === String(editId));
      if (!target) return appNotice('المنظومة غير موجودة.');
      target.name = name;
      target.capacityKw = capacityKw;
      target.location = location;
      target.note = note;
      closeModal();
      persist();
      showToast(`تم تحديث اسم/بيانات «${name}»`);
    } else {
      const sys = {
        id: genId('ss'),
        name,
        capacityKw,
        location,
        note,
        created: todayStr(),
      };
      d.solarSystems.push(sys);
      closeModal();
      persist();
      showToast(`تمت إضافة المنظومة «${name}»`);
    }
  }

  function deleteSystem(sysId) {
    if (guardAccess()) return;
    const d = getData();
    const sys = d.solarSystems.find((s) => String(s.id) === String(sysId));
    if (!sys) return;

    const lockedCount = d.solarReadings.filter(
      (r) => String(r.systemId) === String(sysId) && r.kind === 'monthly' && r.locked
    ).length;
    if (lockedCount > 0) {
      return appNotice(
        `لا يمكن حذف المنظومة «${sys.name}» لأنها تحتوي على ${lockedCount} قراءة شهرية مثبّتة. قم بفك تثبيت القراءات الشهرية أولاً إذا كنت متأكداً من رغبتك بالحذف.`,
        'المنظومة محمية بقراءة مثبّتة'
      );
    }

    const totalReads = d.solarReadings.filter((r) => String(r.systemId) === String(sysId)).length;
    appConfirm(
      `حذف المنظومة «${sys.name}»${totalReads ? ` وجميع قراءاتها (${totalReads} قراءة)` : ''} نهائياً؟`,
      () => {
        d.solarSystems = d.solarSystems.filter((s) => String(s.id) !== String(sysId));
        d.solarReadings = d.solarReadings.filter((r) => String(r.systemId) !== String(sysId));
        const sel = document.getElementById('solarSystemFilter');
        if (sel && sel.value === String(sysId)) sel.value = 'all';
        persist();
        showToast(`تم حذف المنظومة «${sys.name}»`);
      },
      'تأكيد حذف المنظومة',
      true
    );
  }

  // ── Monthly Fixed / Pinned Baseline Modals ──
  function openMonthlyModal(sysId, cycleParam = null) {
    if (guardAccess()) return;
    const d = getData();
    const sys = d.solarSystems.find((s) => String(s.id) === String(sysId));
    if (!sys) return appNotice('اختر منظومة صالحة أولاً.');
    const cy = cycleParam || selectedCycle();
    const existing = getMonthlyRecord(d.solarReadings, sysId, cy);

    if (existing && existing.locked) {
      return openUnlockModal(existing.id);
    }

    const prevRec = getPrevMonthlyRecord(d.solarReadings, sysId, cy);
    const defaultDate = existing?.date || (cy === curCycleStr() ? todayStr() : `${cy}-01`);

    openModal(
      existing ? `تعديل القراءة الشهرية — ${sys.name}` : `إدخال القراءة الشهرية — ${sys.name}`,
      `
        <div class="muted" style="margin-bottom:10px">
          المنظومة: <b style="color:#0f2c44">${escHtml(sys.name)}</b> · الشهر: <b>${escHtml(cycleLabel(cy))} (${escHtml(cy)})</b>
          ${prevRec ? ` · تثبيت سابق (${escHtml(prevRec.cycle)}): <b class="num">${fmtKwh(prevRec.reading)}</b>` : ''}
        </div>
        <div class="notice" style="margin-bottom:10px;font-size:12.5px">
          القراءة الشهرية المثبّتة هي المرجع الأساسي الذي تُحتسب منه الفوارق لجميع القراءات اليومية في هذا الشهر، وبعد الضغط على <b>«تثبيت القراءة»</b> تُقفل ولا يمكن تعديلها أو حذفها إلا بفك التثبيت صراحةً.
        </div>
        <div class="formgrid">
          <div>
            <label for="solMonVal">قراءة عداد المنظومة (kWh) *</label>
            <input id="solMonVal" type="number" min="0" step="any" inputmode="decimal" value="${existing ? Number(existing.reading) : ''}" placeholder="${prevRec ? Number(prevRec.reading) : '0'}">
          </div>
          <div>
            <label for="solMonDate">تاريخ أخذ القراءة *</label>
            <input id="solMonDate" type="date" value="${escHtml(defaultDate)}">
          </div>
        </div>
        <label for="solMonNote">ملاحظة (اختياري)</label>
        <input id="solMonNote" value="${escHtml(existing?.note || '')}" placeholder="مثال: قراءة بداية الشهر الساعة 7 صباحاً">
        <div class="actions" style="margin-top:12px">
          <button type="button" class="good" onclick="AlmunirSolar.saveMonthly(${jsArg(sys.id)},${jsArg(cy)},true)">حفظ وتثبيت القراءة</button>
          <button type="button" class="secondary" onclick="AlmunirSolar.saveMonthly(${jsArg(sys.id)},${jsArg(cy)},false)">حفظ كمسودة (بدون تثبيت)</button>
          <button type="button" class="secondary" onclick="closeModal()">إلغاء</button>
        </div>
      `
    );
    setTimeout(() => document.getElementById('solMonVal')?.focus(), 40);
  }

  function saveMonthly(sysId, cycle, lockNow) {
    if (guardAccess()) return;
    const d = getData();
    const sys = d.solarSystems.find((s) => String(s.id) === String(sysId));
    if (!sys) return;

    const rawVal = document.getElementById('solMonVal')?.value;
    const val = Number(rawVal);
    const date = (document.getElementById('solMonDate')?.value || '').trim();
    const note = (document.getElementById('solMonNote')?.value || '').trim();

    if (rawVal === '' || !Number.isFinite(val) || val < 0) {
      return appNotice('أدخل قيمة قراءة صحيحة (0 فأكثر).');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return appNotice('أدخل تاريخ قراءة صحيح.');
    }

    const existing = getMonthlyRecord(d.solarReadings, sysId, cycle);
    if (existing && existing.locked) {
      return appNotice('هذه القراءة مثبّتة ولا يمكن تعديلها قبل فك التثبيت.');
    }

    const rounded = round2(val);
    const nowIso = new Date().toISOString();

    if (existing) {
      existing.reading = rounded;
      existing.date = date;
      existing.note = note;
      existing.locked = Boolean(lockNow);
      existing.lockedAt = lockNow ? nowIso : '';
    } else {
      d.solarReadings.unshift({
        id: genId('sr'),
        systemId: sys.id,
        kind: 'monthly',
        cycle,
        date,
        reading: rounded,
        locked: Boolean(lockNow),
        lockedAt: lockNow ? nowIso : '',
        note,
      });
    }

    closeModal();
    persist();
    showToast(
      lockNow
        ? `تم تثبيت القراءة الشهرية لمنظومة «${sys.name}» (${fmtKwh(rounded)})`
        : `تم حفظ القراءة الشهرية كمسودة لمنظومة «${sys.name}»`
    );
  }

  function pinMonthly(readingId) {
    if (guardAccess()) return;
    const d = getData();
    const rec = d.solarReadings.find((r) => String(r.id) === String(readingId) && r.kind === 'monthly');
    if (!rec) return;
    if (rec.locked) return;
    const sys = d.solarSystems.find((s) => String(s.id) === String(rec.systemId));

    appConfirm(
      `تثبيت القراءة الشهرية (${fmtKwh(rec.reading)}) لمنظومة «${sys?.name || 'المنظومة'}» لشهر ${cycleLabel(rec.cycle)}؟ بعد التثبيت ستُقفل القراءة ولن يمكن تعديلها أو حذفها بسهولة، وسيتم احتساب جميع الفوارق اليومية منها.`,
      () => {
        rec.locked = true;
        rec.lockedAt = new Date().toISOString();
        persist();
        showToast('تم تثبيت القراءة الشهرية وقفلها بنجاح');
      },
      'تأكيد تثبيت القراءة الشهرية'
    );
  }

  function openUnlockModal(readingId) {
    if (guardAccess()) return;
    const d = getData();
    const rec = d.solarReadings.find((r) => String(r.id) === String(readingId) && r.kind === 'monthly');
    if (!rec) return;
    const sys = d.solarSystems.find((s) => String(s.id) === String(rec.systemId));

    openModal(
      'فك تثبيت القراءة الشهرية',
      `
        <div class="notice" style="background:#fef3c7;border-color:#f59e0b;color:#78350f;margin-bottom:10px">
          <b>تنبيه حماية:</b> هذه القراءة الشهرية مثبّتة وتُستخدم كمرجع لحساب فوارق الإنتاج اليومية لشهر <b>${escHtml(cycleLabel(rec.cycle))}</b>.
        </div>
        <div class="calc-preview" style="margin-bottom:10px">
          <div><small>المنظومة</small><b>${escHtml(sys?.name || '—')}</b></div>
          <div><small>الشهر</small><b class="num">${escHtml(rec.cycle)}</b></div>
          <div><small>القراءة المثبّتة حالياً</small><b class="navy num">${fmtKwh(rec.reading)}</b></div>
        </div>
        <label style="display:flex;align-items:center;gap:8px;margin:10px 0 14px;font-weight:600;color:#0f2c44">
          <input id="solUnlockConfirmCb" type="checkbox" style="width:auto" onchange="const b=document.getElementById('solUnlockRunBtn');if(b)b.disabled=!this.checked;">
          <span>أؤكد أنني أرغب في فك تثبيت هذه القراءة الشهرية لتعديلها أو حذفها</span>
        </label>
        <div class="actions">
          <button id="solUnlockRunBtn" type="button" class="danger" disabled onclick="AlmunirSolar.confirmUnlock(${jsArg(rec.id)})">فك التثبيت الآن</button>
          <button type="button" class="secondary" onclick="closeModal()">إبقاء القراءة مثبّتة</button>
        </div>
      `
    );
  }

  function confirmUnlock(readingId) {
    if (guardAccess()) return;
    const cb = document.getElementById('solUnlockConfirmCb');
    if (!cb || !cb.checked) return;
    const d = getData();
    const rec = d.solarReadings.find((r) => String(r.id) === String(readingId) && r.kind === 'monthly');
    if (!rec) return;
    rec.locked = false;
    rec.lockedAt = '';
    closeModal();
    persist();
    showToast('تم فك تثبيت القراءة الشهرية — يمكنك تعديلها الآن ثم إعادة تثبيتها');
  }

  function deleteMonthlyDraft(readingId) {
    if (guardAccess()) return;
    const d = getData();
    const rec = d.solarReadings.find((r) => String(r.id) === String(readingId) && r.kind === 'monthly');
    if (!rec) return;
    if (rec.locked) {
      return appNotice('لا يمكن حذف قراءة شهرية مثبّتة. قم بفك التثبيت أولاً.');
    }
    appConfirm(
      `حذف مسودة القراءة الشهرية (${fmtKwh(rec.reading)}) لشهر ${rec.cycle}؟`,
      () => {
        d.solarReadings = d.solarReadings.filter((r) => String(r.id) !== String(readingId));
        persist();
        showToast('تم حذف مسودة القراءة الشهرية');
      },
      'تأكيد الحذف',
      true
    );
  }

  // ── Daily Reading CRUD Modals (freely editable & deletable) ──
  function updateDailyPreview(editId = null) {
    const box = document.getElementById('solDailyPreview');
    if (!box) return;
    const d = getData();
    const sysId = document.getElementById('solDaySys')?.value || '';
    const date = document.getElementById('solDayDate')?.value || todayStr();
    const rawVal = document.getElementById('solDayVal')?.value;
    const cycle = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.slice(0, 7) : selectedCycle();

    const baseInfo = getEffectiveBaseline(d.solarReadings, sysId, cycle);
    const baseRec = baseInfo.record;
    const baseVal = baseRec ? round2(baseRec.reading) : null;

    // Previous daily reading strictly earlier than this date (excluding editId)
    const earlierDaily = sortAsc(
      d.solarReadings.filter(
        (r) =>
          r.kind === 'daily' &&
          String(r.systemId) === String(sysId) &&
          String(r.id) !== String(editId ?? '') &&
          (r.cycle || String(r.date || '').slice(0, 7)) === cycle &&
          String(r.date || '') <= date
      )
    );
    const prevDaily = earlierDaily.length ? earlierDaily[earlierDaily.length - 1] : null;
    const prevRefVal = prevDaily ? round2(prevDaily.reading) : baseVal;

    const baseLabel = baseRec
      ? `${fmtKwh(baseVal)} ${baseRec.locked ? '(مثبّتة)' : '(مسودة)'}${baseInfo.fallback ? ` · ${baseRec.cycle}` : ''}`
      : 'غير مثبّتة بعد';

    if (rawVal === '' || rawVal === undefined || !Number.isFinite(Number(rawVal))) {
      box.innerHTML = `
        <div><small>القراءة المثبّتة</small><b class="num">${escHtml(baseLabel)}</b></div>
        <div><small>الفارق من المثبّتة</small><b>—</b></div>
        <div><small>فارق اليوم (عن السابقة)</small><b>—</b></div>
      `;
      return;
    }

    const val = round2(rawVal);
    const diffBase = baseVal !== null ? round2(val - baseVal) : null;
    const diffPrev = prevRefVal !== null ? round2(val - prevRefVal) : null;
    const baseTone = diffBase === null ? '' : diffBase < 0 ? 'red' : 'green';
    const prevTone = diffPrev === null ? '' : diffPrev < 0 ? 'red' : 'blue';

    box.innerHTML = `
      <div><small>القراءة المثبّتة</small><b class="num">${escHtml(baseLabel)}</b></div>
      <div><small>الفارق من المثبّتة</small><b class="${baseTone} num">${diffBase !== null ? fmtSignedKwh(diffBase) : 'ثبّت قراءة الشهر أولاً'}</b></div>
      <div><small>${prevDaily ? `عن قراءة ${escHtml(prevDaily.date)}` : 'فارق اليوم'}</small><b class="${prevTone} num">${diffPrev !== null ? fmtSignedKwh(diffPrev) : '—'}</b></div>
    `;
  }

  function openDailyModal(presetSysId = null, editId = null) {
    if (guardAccess()) return;
    const d = getData();
    if (!d.solarSystems.length) {
      return appNotice('أضف منظومة شمسية أولاً قبل تسجيل القراءات اليومية.');
    }
    const existing = editId
      ? d.solarReadings.find((r) => String(r.id) === String(editId) && r.kind === 'daily')
      : null;
    if (editId && !existing) return;

    const curFilter = selectedSystemFilter();
    const selSysId = existing
      ? existing.systemId
      : presetSysId || (curFilter !== 'all' ? curFilter : d.solarSystems[0].id);
    const cy = selectedCycle();
    const defaultDate = existing?.date || (cy === curCycleStr() ? todayStr() : `${cy}-01`);

    openModal(
      existing ? 'تعديل قراءة يومية' : 'تسجيل قراءة يومية للمنظومة',
      `
        <label for="solDaySys">المنظومة الشمسية *</label>
        <select id="solDaySys" onchange="AlmunirSolar.updateDailyPreview(${existing ? jsArg(existing.id) : 'null'})">
          ${d.solarSystems
            .map(
              (s) =>
                `<option value="${escHtml(String(s.id))}" ${String(s.id) === String(selSysId) ? 'selected' : ''}>${escHtml(s.name)}${s.capacityKw ? ` (${fmtNum(s.capacityKw)} kW)` : ''}</option>`
            )
            .join('')}
        </select>
        <div class="formgrid">
          <div>
            <label for="solDayVal">القراءة اليومية الحالية (kWh) *</label>
            <input id="solDayVal" type="number" min="0" step="any" inputmode="decimal" value="${existing ? Number(existing.reading) : ''}" placeholder="أدخل رقم العداد" oninput="AlmunirSolar.updateDailyPreview(${existing ? jsArg(existing.id) : 'null'})">
          </div>
          <div>
            <label for="solDayDate">تاريخ القراءة *</label>
            <input id="solDayDate" type="date" value="${escHtml(defaultDate)}" onchange="AlmunirSolar.updateDailyPreview(${existing ? jsArg(existing.id) : 'null'})">
          </div>
        </div>
        <label for="solDayNote">ملاحظات (اختياري)</label>
        <input id="solDayNote" value="${escHtml(existing?.note || '')}" placeholder="مثال: جو مشمس / غائم / تنظيف الألواح">
        <div id="solDailyPreview" class="calc-preview" style="margin-top:10px"></div>
        <div class="actions" style="margin-top:12px">
          <button type="button" class="good" onclick="AlmunirSolar.saveDaily(${existing ? jsArg(existing.id) : 'null'})">${existing ? 'حفظ التعديل' : 'حفظ القراءة اليومية'}</button>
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

    if (!sys) return appNotice('اختر المنظومة الشمسية.');
    if (rawVal === '' || !Number.isFinite(val) || val < 0) {
      return appNotice('أدخل قراءة صحيحة (0 فأكثر).');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return appNotice('أدخل تاريخاً صحيحاً.');
    }

    const cycle = date.slice(0, 7);
    const rounded = round2(val);

    if (editId) {
      const target = d.solarReadings.find((r) => String(r.id) === String(editId) && r.kind === 'daily');
      if (!target) return appNotice('القراءة غير موجودة.');
      target.systemId = sys.id;
      target.date = date;
      target.cycle = cycle;
      target.reading = rounded;
      target.note = note;
      closeModal();
      persist();
      showToast(`تم تعديل القراءة اليومية لمنظومة «${sys.name}»`);
    } else {
      d.solarReadings.unshift({
        id: genId('sr'),
        systemId: sys.id,
        kind: 'daily',
        cycle,
        date,
        reading: rounded,
        locked: false,
        lockedAt: '',
        note,
      });
      closeModal();
      const cyEl = document.getElementById('solarCycle');
      if (cyEl && cyEl.value !== cycle) cyEl.value = cycle;
      persist();
      showToast(`تم تسجيل قراءة يومية لمنظومة «${sys.name}» (${fmtKwh(rounded)})`);
    }
  }

  function deleteDaily(readingId) {
    if (guardAccess()) return;
    const d = getData();
    const rec = d.solarReadings.find((r) => String(r.id) === String(readingId) && r.kind === 'daily');
    if (!rec) return;
    const sys = d.solarSystems.find((s) => String(s.id) === String(rec.systemId));

    appConfirm(
      `حذف القراءة اليومية بتاريخ ${rec.date} (${fmtKwh(rec.reading)}) لمنظومة «${sys?.name || 'المنظومة'}»؟`,
      () => {
        d.solarReadings = d.solarReadings.filter((r) => String(r.id) !== String(readingId));
        persist();
        showToast('تم حذف القراءة اليومية');
      },
      'تأكيد حذف القراءة اليومية',
      true
    );
  }

  // ── System Monthly History Modal ──
  function openSystemHistoryModal(sysId) {
    if (guardAccess()) return;
    const d = getData();
    const sys = d.solarSystems.find((s) => String(s.id) === String(sysId));
    if (!sys) return;

    const monthly = d.solarReadings
      .filter((r) => String(r.systemId) === String(sysId) && r.kind === 'monthly')
      .sort((a, b) => String(a.cycle).localeCompare(String(b.cycle)));

    const rows = monthly
      .map((m, idx) => {
        const prev = idx > 0 ? monthly[idx - 1] : null;
        const diff = prev ? round2(Number(m.reading) - Number(prev.reading)) : null;
        const dailyInMonth = d.solarReadings.filter(
          (r) => String(r.systemId) === String(sysId) && r.kind === 'daily' && String(r.cycle) === String(m.cycle)
        );
        const latestDay = dailyInMonth.length ? sortAsc(dailyInMonth)[dailyInMonth.length - 1] : null;
        const prodToDate = latestDay ? round2(Number(latestDay.reading) - Number(m.reading)) : null;

        return [
          `<b>${escHtml(cycleLabel(m.cycle))}</b><br><span class="muted num" style="font-size:11px">${escHtml(m.cycle)}</span>`,
          `<span class="num">${escHtml(m.date)}</span>`,
          `<b class="num navy">${fmtKwh(m.reading)}</b>`,
          diff !== null ? `<span class="num ${diff < 0 ? 'red' : 'blue'}">${fmtSignedKwh(diff)}</span>` : '—',
          prodToDate !== null
            ? `<span class="num ${prodToDate < 0 ? 'red' : 'green'}">${fmtSignedKwh(prodToDate)}</span><br><span class="muted" style="font-size:10.5px">${dailyInMonth.length} قراءة يومية</span>`
            : '<span class="muted">—</span>',
          m.locked
            ? `<span class="solar-badge locked">${LOCK_SVG} مثبّتة</span>`
            : `<span class="solar-badge draft">${UNLOCK_SVG} مسودة</span>`,
          m.locked
            ? `<button type="button" class="small secondary" onclick="AlmunirSolar.openUnlockModal(${jsArg(m.id)})">فك التثبيت</button>`
            : `<div class="btn-row-act"><button type="button" class="small good" onclick="AlmunirSolar.pinMonthly(${jsArg(m.id)})">تثبيت</button><button type="button" class="small secondary" onclick="AlmunirSolar.openMonthlyModal(${jsArg(sys.id)},${jsArg(m.cycle)})">تعديل</button><button type="button" class="small danger" onclick="AlmunirSolar.deleteMonthlyDraft(${jsArg(m.id)})">حذف</button></div>`,
        ];
      })
      .reverse();

    openModal(
      `سجل القراءات الشهرية — ${sys.name}`,
      `
        <div class="actions" style="margin-bottom:10px;justify-content:space-between;flex-wrap:wrap">
          <span class="muted">${monthly.length} قراءة شهرية مسجّلة${sys.capacityKw ? ` · القدرة: ${fmtNum(sys.capacityKw)} kW` : ''}</span>
          <button type="button" class="small good" onclick="AlmunirSolar.openMonthlyModal(${jsArg(sys.id)},${jsArg(selectedCycle())})">+ قراءة شهر ${escHtml(selectedCycle())}</button>
        </div>
        ${
          rows.length
            ? table(['الشهر', 'التاريخ', 'القراءة', 'عن الشهر السابق', 'فارق اليومي بالشهر', 'الحالة', 'إجراء'], rows)
            : '<div class="empty">لا توجد قراءات شهرية مسجّلة لهذه المنظومة بعد.</div>'
        }
        <div class="actions" style="margin-top:12px"><button type="button" class="secondary" onclick="closeModal()">إغلاق</button></div>
      `,
      true
    );
  }

  // ── Main Page Renderer ──
  function render() {
    const kpiEl = document.getElementById('solarKpis');
    const gridEl = document.getElementById('solarSystemsGrid');
    const dailyEl = document.getElementById('solarDailyList');
    const histEl = document.getElementById('solarMonthlyList');
    const selEl = document.getElementById('solarSystemFilter');
    const lblEl = document.getElementById('solarCycleLabel');
    if (!gridEl || !dailyEl) return;

    const d = getData();
    const systems = d.solarSystems || [];
    const readings = d.solarReadings || [];
    const cy = selectedCycle();
    const prevCy = prevCycleOf(cy);

    if (lblEl) lblEl.textContent = `${cycleLabel(cy)} (${cy})`;

    // Sync system filter options preserving selection
    if (selEl) {
      const prevVal = selEl.value || 'all';
      selEl.innerHTML =
        '<option value="all">جميع المنظومات</option>' +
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

    // Per-system KPI aggregates
    let lockedCount = 0;
    let totalPinnedKwh = 0;
    let totalCumProd = 0;
    let totalLatestDayProd = 0;

    const cardsHtml = visibleSystems.map((sys) => {
      const exactMon = getMonthlyRecord(readings, sys.id, cy);
      const baseInfo = getEffectiveBaseline(readings, sys.id, cy);
      const baseRec = baseInfo.record;
      const prevMon = getPrevMonthlyRecord(readings, sys.id, cy);
      const sysDaily = computeDailyRows(readings, systems, cy, sys.id);
      const latest = sysDaily.length ? sysDaily[0] : null;

      if (exactMon?.locked) lockedCount++;
      if (baseRec) totalPinnedKwh = round2(totalPinnedKwh + Number(baseRec.reading || 0));
      if (latest && latest.diffFromBaseline !== null && latest.diffFromBaseline > 0) {
        totalCumProd = round2(totalCumProd + latest.diffFromBaseline);
      }
      if (latest && latest.diffFromPrev !== null && latest.diffFromPrev > 0) {
        totalLatestDayProd = round2(totalLatestDayProd + latest.diffFromPrev);
      }

      const monthVsPrev =
        exactMon && prevMon ? round2(Number(exactMon.reading) - Number(prevMon.reading)) : null;

      let baselineBoxHtml = '';
      if (exactMon && exactMon.locked) {
        baselineBoxHtml = `
          <div class="solar-base-box is-locked">
            <div class="solar-base-head">
              <span class="solar-base-title">القراءة الشهرية (${escHtml(cycleLabel(cy))})</span>
              <span class="solar-badge locked">${LOCK_SVG} مثبّتة</span>
            </div>
            <div class="solar-base-val num">${fmtKwh(exactMon.reading)}</div>
            <div class="solar-base-meta">
              <span>تاريخ: <b class="num">${escHtml(exactMon.date)}</b></span>
              ${monthVsPrev !== null ? ` · عن ${escHtml(prevMon.cycle)}: <b class="num">${fmtSignedKwh(monthVsPrev)}</b>` : ''}
              ${exactMon.note ? `<br>${escHtml(exactMon.note)}` : ''}
            </div>
            <div class="actions" style="margin-top:8px">
              <button type="button" class="small secondary" onclick="AlmunirSolar.openUnlockModal(${jsArg(exactMon.id)})">فك التثبيت</button>
            </div>
          </div>
        `;
      } else if (exactMon) {
        baselineBoxHtml = `
          <div class="solar-base-box is-draft">
            <div class="solar-base-head">
              <span class="solar-base-title">القراءة الشهرية (${escHtml(cycleLabel(cy))})</span>
              <span class="solar-badge draft">${UNLOCK_SVG} مسودة — غير مثبّتة</span>
            </div>
            <div class="solar-base-val num">${fmtKwh(exactMon.reading)}</div>
            <div class="solar-base-meta">
              <span>تاريخ: <b class="num">${escHtml(exactMon.date)}</b></span>
              ${exactMon.note ? ` · ${escHtml(exactMon.note)}` : ''}
            </div>
            <div class="actions" style="margin-top:8px">
              <button type="button" class="small good" onclick="AlmunirSolar.pinMonthly(${jsArg(exactMon.id)})">تثبيت القراءة</button>
              <button type="button" class="small secondary" onclick="AlmunirSolar.openMonthlyModal(${jsArg(sys.id)},${jsArg(cy)})">تعديل</button>
              <button type="button" class="small danger" onclick="AlmunirSolar.deleteMonthlyDraft(${jsArg(exactMon.id)})">حذف</button>
            </div>
          </div>
        `;
      } else {
        baselineBoxHtml = `
          <div class="solar-base-box is-empty">
            <div class="solar-base-head">
              <span class="solar-base-title">القراءة الشهرية (${escHtml(cycleLabel(cy))})</span>
              <span class="solar-badge empty">غير مسجّلة</span>
            </div>
            <p class="muted" style="margin:6px 0 8px;font-size:12px">
              ${
                baseRec
                  ? `يُحتسب الفارق مؤقتاً من قراءة ${escHtml(baseRec.cycle)} (${fmtKwh(baseRec.reading)}).`
                  : `أدخل وثبّت قراءة بداية شهر ${escHtml(cycleLabel(cy))} لاحتساب فوارق الإنتاج اليومية.`
              }
            </p>
            <button type="button" class="small good" onclick="AlmunirSolar.openMonthlyModal(${jsArg(sys.id)},${jsArg(cy)})">+ إدخال وتثبيت القراءة الشهرية</button>
          </div>
        `;
      }

      const cumDiffTxt =
        latest && latest.diffFromBaseline !== null ? fmtSignedKwh(latest.diffFromBaseline) : '—';
      const cumDiffCls =
        latest && latest.diffFromBaseline !== null
          ? latest.diffFromBaseline < 0
            ? 'red'
            : 'green'
          : 'muted';
      const dayDiffTxt =
        latest && latest.diffFromPrev !== null ? fmtSignedKwh(latest.diffFromPrev) : '—';

      return `
        <article class="solar-card">
          <div class="solar-card-head">
            <div class="solar-card-title-wrap">
              <span class="solar-icon">${SUN_SVG}</span>
              <div>
                <h3 class="solar-card-name">${escHtml(sys.name)}</h3>
                <div class="muted" style="font-size:11.5px">
                  ${[sys.capacityKw ? `${fmtNum(sys.capacityKw)} kW` : '', sys.location || ''].filter(Boolean).map(escHtml).join(' · ') || 'منظومة طاقة شمسية'}
                </div>
              </div>
            </div>
            <div class="btn-row-act">
              <button type="button" class="small secondary" onclick="AlmunirSolar.openSystemModal(${jsArg(sys.id)})">تسمية / تعديل</button>
              <button type="button" class="small danger" onclick="AlmunirSolar.deleteSystem(${jsArg(sys.id)})">حذف</button>
            </div>
          </div>
          ${baselineBoxHtml}
          <div class="solar-metrics">
            <div>
              <small>آخر قراءة يومية</small>
              <b class="num">${latest ? fmtKwh(latest.reading) : '—'}</b>
              <span class="muted num" style="font-size:10.5px;display:block">${latest ? escHtml(latest.date) : 'لا توجد قراءة'}</span>
            </div>
            <div>
              <small>الفارق من المثبّتة</small>
              <b class="num ${cumDiffCls}">${cumDiffTxt}</b>
              <span class="muted" style="font-size:10.5px;display:block">${sysDaily.length} قراءة يومية</span>
            </div>
            <div>
              <small>فارق آخر يوم</small>
              <b class="num blue">${dayDiffTxt}</b>
              <span class="muted" style="font-size:10.5px;display:block">عن السابقة</span>
            </div>
          </div>
          ${sys.note ? `<p class="muted" style="margin:8px 0 0;font-size:11.5px">${escHtml(sys.note)}</p>` : ''}
          <div class="actions" style="margin-top:10px;padding-top:9px;border-top:1px solid var(--line)">
            <button type="button" class="small good" onclick="AlmunirSolar.openDailyModal(${jsArg(sys.id)})">+ قراءة يومية</button>
            <button type="button" class="small secondary" onclick="AlmunirSolar.setSystemFilter(${jsArg(sys.id)},true)">القراءات اليومية</button>
            <button type="button" class="small secondary" onclick="AlmunirSolar.openSystemHistoryModal(${jsArg(sys.id)})">سجل الأشهر</button>
          </div>
        </article>
      `;
    });

    const allDailyRows = computeDailyRows(readings, systems, cy, filterSys);

    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="kpi-card">
          <small>المنظومات الشمسية</small>
          <strong>${visibleSystems.length.toLocaleString('en-US')}</strong>
          <div class="kpi-note">${lockedCount} من ${visibleSystems.length} مثبّتة لـ ${escHtml(cycleLabel(cy))}</div>
        </div>
        <div class="kpi-card tone-blue">
          <small>مجموع القراءات المثبّتة</small>
          <strong class="num">${fmtKwh(totalPinnedKwh)}</strong>
          <div class="kpi-note">المرجع الشهري (${escHtml(cy)})</div>
        </div>
        <div class="kpi-card tone-green">
          <small>الإنتاج منذ التثبيت</small>
          <strong class="num">${fmtKwh(totalCumProd)}</strong>
          <div class="kpi-note">مجموع الفوارق عن القراءة المثبّتة</div>
        </div>
        <div class="kpi-card">
          <small>آخر إنتاج يومي مسجّل</small>
          <strong class="num">${fmtKwh(totalLatestDayProd)}</strong>
          <div class="kpi-note">${allDailyRows.length} قراءة يومية في الشهر</div>
        </div>
      `;
    }

    if (!systems.length) {
      gridEl.innerHTML = `
        <div class="empty" style="grid-column:1/-1">
          <p>لا توجد منظومات شمسية مسجّلة بعد. أضف أول منظومة وسمّها ثم ثبّت قراءتها الشهرية لمتابعة الإنتاج اليومي تلقائياً.</p>
          <div class="actions" style="justify-content:center">
            <button type="button" class="good" onclick="AlmunirSolar.openSystemModal()">+ إضافة أول منظومة شمسية</button>
          </div>
        </div>
      `;
    } else {
      gridEl.innerHTML = cardsHtml.join('');
    }

    // Search filter for daily readings table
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
        ['التاريخ', 'المنظومة', 'القراءة اليومية', 'القراءة المثبّتة', 'الفارق من المثبّتة', 'فارق اليوم (عن السابقة)', 'ملاحظات', 'الإجراءات'],
        shownDaily.map((r) => {
          const baseCell =
            r.baselineValue !== null
              ? `<span class="num">${fmtKwh(r.baselineValue)}</span>${r.baselineLocked ? ` <span class="solar-inline-lock" title="قراءة مثبّتة">${LOCK_SVG}</span>` : ' <span class="muted" style="font-size:10.5px">(مسودة)</span>'}${r.baselineFallback ? `<br><span class="muted num" style="font-size:10.5px">من ${escHtml(r.baselineCycle)}</span>` : ''}`
              : '<span class="amber" style="font-size:11.5px">غير مثبّتة</span>';
          const diffBaseCell =
            r.diffFromBaseline !== null
              ? `<b class="num ${r.diffFromBaseline < 0 ? 'red' : 'green'}">${fmtSignedKwh(r.diffFromBaseline)}</b>`
              : '—';
          const diffDayCell =
            r.diffFromPrev !== null
              ? `<span class="num ${r.diffFromPrev < 0 ? 'red' : 'blue'}">${fmtSignedKwh(r.diffFromPrev)}</span>`
              : '—';
          return [
            `<span class="num">${escHtml(r.date)}</span>`,
            `<b>${escHtml(r.systemName)}</b>`,
            `<b class="num navy">${fmtKwh(r.reading)}</b>`,
            baseCell,
            diffBaseCell,
            diffDayCell,
            escHtml(r.note || '—'),
            `<div class="btn-row-act"><button type="button" class="small secondary" onclick="AlmunirSolar.openDailyModal(${jsArg(r.systemId)},${jsArg(r.id)})">تعديل</button><button type="button" class="small danger" onclick="AlmunirSolar.deleteDaily(${jsArg(r.id)})">حذف</button></div>`,
          ];
        })
      );
    } else {
      dailyEl.innerHTML = `
        <div class="empty">
          <p>${allDailyRows.length ? 'لا توجد قراءات مطابقة للبحث.' : `لا توجد قراءات يومية مسجّلة لشهر ${escHtml(cycleLabel(cy))} بعد.`}</p>
          ${
            systems.length && !allDailyRows.length
              ? '<div class="actions" style="justify-content:center"><button type="button" class="good small" onclick="AlmunirSolar.openDailyModal()">+ تسجيل أول قراءة يومية</button></div>'
              : ''
          }
        </div>
      `;
    }

    // All monthly pinned readings table (compact overview)
    if (histEl) {
      const sysMap = new Map(systems.map((s) => [String(s.id), s.name]));
      const monthlyAll = readings
        .filter((r) => {
          if (r.kind !== 'monthly') return false;
          if (filterSys !== 'all' && String(r.systemId) !== String(filterSys)) return false;
          return true;
        })
        .sort((a, b) => {
          const cc = String(b.cycle).localeCompare(String(a.cycle));
          if (cc !== 0) return cc;
          return String(sysMap.get(String(a.systemId)) || '').localeCompare(
            String(sysMap.get(String(b.systemId)) || ''),
            'ar'
          );
        });

      if (monthlyAll.length) {
        histEl.innerHTML = table(
          ['الشهر', 'المنظومة', 'تاريخ القراءة', 'القراءة الشهرية', 'الفارق عن التثبيت السابق', 'الحالة', 'ملاحظة', 'الإجراء'],
          monthlyAll.map((m) => {
            const prev = getPrevMonthlyRecord(readings, m.systemId, m.cycle);
            const diff = prev ? round2(Number(m.reading) - Number(prev.reading)) : null;
            const sName = sysMap.get(String(m.systemId)) || 'منظومة محذوفة';
            return [
              `<span class="num"><b>${escHtml(m.cycle)}</b></span> <span class="muted" style="font-size:11px">(${escHtml(cycleLabel(m.cycle))})</span>`,
              `<b>${escHtml(sName)}</b>`,
              `<span class="num">${escHtml(m.date)}</span>`,
              `<b class="num navy">${fmtKwh(m.reading)}</b>`,
              diff !== null
                ? `<span class="num ${diff < 0 ? 'red' : 'blue'}">${fmtSignedKwh(diff)}</span>`
                : '<span class="muted">—</span>',
              m.locked
                ? `<span class="solar-badge locked">${LOCK_SVG} مثبّتة</span>`
                : `<span class="solar-badge draft">${UNLOCK_SVG} مسودة</span>`,
              escHtml(m.note || '—'),
              m.locked
                ? `<button type="button" class="small secondary" onclick="AlmunirSolar.openUnlockModal(${jsArg(m.id)})">فك التثبيت</button>`
                : `<div class="btn-row-act"><button type="button" class="small good" onclick="AlmunirSolar.pinMonthly(${jsArg(m.id)})">تثبيت</button><button type="button" class="small secondary" onclick="AlmunirSolar.openMonthlyModal(${jsArg(m.systemId)},${jsArg(m.cycle)})">تعديل</button><button type="button" class="small danger" onclick="AlmunirSolar.deleteMonthlyDraft(${jsArg(m.id)})">حذف</button></div>`,
            ];
          })
        );
      } else {
        histEl.innerHTML = `<div class="empty">لا توجد قراءات شهرية مثبّتة بعد${prevCy ? '' : ''}.</div>`;
      }
    }
  }

  // ── PDF & Excel Reports for Solar Production ──
  function printReportPDF() {
    if (guardAccess()) return;
    const d = getData();
    const systems = d.solarSystems || [];
    const readings = d.solarReadings || [];
    const cy = selectedCycle();
    const filterSys = selectedSystemFilter();
    const rows = computeDailyRows(readings, systems, cy, filterSys);
    const visSys = filterSys === 'all' ? systems : systems.filter((s) => String(s.id) === String(filterSys));

    if (!visSys.length) return appNotice('لا توجد منظومات شمسية لطباعة تقريرها.');

    let totalCum = 0;
    const summaryLines = visSys.map((s) => {
      const b = getEffectiveBaseline(readings, s.id, cy).record;
      const sd = computeDailyRows(readings, systems, cy, s.id);
      const lat = sd[0] || null;
      const diff = lat && lat.diffFromBaseline !== null ? lat.diffFromBaseline : null;
      if (diff !== null && diff > 0) totalCum = round2(totalCum + diff);
      return `${escHtml(s.name)}: مثبّتة <b>${b ? fmtKwh(b.reading) : '—'}</b> · آخر إنتاج <b>${diff !== null ? fmtSignedKwh(diff) : '—'}</b>`;
    });

    const html = AlmunirPDF.buildTableReportHTML({
      title: `تقرير إنتاج المنظومات الشمسية — ${cycleLabel(cy)}`,
      subtitleLines: [
        `الشهر: <b>${escHtml(cy)}</b>`,
        `عدد المنظومات: <b>${visSys.length}</b>`,
        `عدد القراءات اليومية: <b>${rows.length}</b>`,
        ...summaryLines.slice(0, 6),
      ],
      kpis: [
        { label: 'عدد المنظومات', value: String(visSys.length) },
        { label: 'القراءات اليومية', value: String(rows.length) },
        { label: 'الإنتاج منذ التثبيت', value: fmtKwh(totalCum), tone: 'green' },
      ],
      columns: ['#', 'التاريخ', 'المنظومة', 'القراءة اليومية', 'القراءة المثبّتة', 'الفارق من المثبّتة', 'فارق اليوم', 'ملاحظات'],
      rows: rows.map((r, i) => [
        String(i + 1),
        `<span class="num">${escHtml(r.date)}</span>`,
        `<b>${escHtml(r.systemName)}</b>`,
        `<span class="num">${fmtKwh(r.reading)}</span>`,
        r.baselineValue !== null ? `<span class="num">${fmtKwh(r.baselineValue)}</span>` : '—',
        r.diffFromBaseline !== null
          ? `<span class="num ${r.diffFromBaseline < 0 ? 'red' : 'green'}">${fmtSignedKwh(r.diffFromBaseline)}</span>`
          : '—',
        r.diffFromPrev !== null
          ? `<span class="num ${r.diffFromPrev < 0 ? 'red' : 'blue'}">${fmtSignedKwh(r.diffFromPrev)}</span>`
          : '—',
        escHtml(r.note || '—'),
      ]),
      footerCells: `<td colspan="5">إجمالي الإنتاج التراكمي منذ التثبيت (${visSys.length} منظومة)</td><td class="num-cell">${fmtKwh(totalCum)}</td><td colspan="2"></td>`,
      settings: d.settings || {},
    });

    openPdfOutput(`تقرير المنظومات الشمسية ${cy}`, html, `تقرير-المنظومات-${cy}.html`);
  }

  function exportExcel() {
    if (guardAccess()) return;
    if (typeof XLSX === 'undefined') return appNotice('تعذر تحميل مكتبة Excel.');
    const d = getData();
    const systems = d.solarSystems || [];
    const readings = d.solarReadings || [];
    const cy = selectedCycle();
    const filterSys = selectedSystemFilter();
    const dailyRows = computeDailyRows(readings, systems, cy, filterSys);
    const visSys = filterSys === 'all' ? systems : systems.filter((s) => String(s.id) === String(filterSys));
    const sysMap = new Map(systems.map((s) => [String(s.id), s.name]));

    const wb = XLSX.utils.book_new();

    const sysSheetData = [
      ['اسم المنظومة', 'القدرة (kW)', 'الموقع', 'القراءة المثبّتة للشهر', 'حالة التثبيت', 'آخر قراءة يومية', 'تاريخ آخر قراءة', 'الفارق من المثبّتة (kWh)', 'ملاحظات'],
      ...visSys.map((s) => {
        const b = getMonthlyRecord(readings, s.id, cy);
        const sd = computeDailyRows(readings, systems, cy, s.id);
        const lat = sd[0] || null;
        return [
          s.name,
          Number(s.capacityKw) || 0,
          s.location || '',
          b ? round2(b.reading) : '',
          b ? (b.locked ? 'مثبّتة' : 'مسودة') : 'غير مسجّلة',
          lat ? round2(lat.reading) : '',
          lat ? lat.date : '',
          lat && lat.diffFromBaseline !== null ? round2(lat.diffFromBaseline) : '',
          s.note || '',
        ];
      }),
    ];
    const wsSys = XLSX.utils.aoa_to_sheet(sysSheetData);
    wsSys['!cols'] = [{ wch: 24 }, { wch: 12 }, { wch: 18 }, { wch: 18 }, { wch: 12 }, { wch: 16 }, { wch: 13 }, { wch: 20 }, { wch: 24 }];
    XLSX.utils.book_append_sheet(wb, wsSys, 'ملخص المنظومات');

    const dailySheetData = [
      ['التاريخ', 'المنظومة', 'القراءة اليومية (kWh)', 'القراءة المثبّتة (kWh)', 'الفارق من المثبّتة (kWh)', 'فارق اليوم عن السابقة (kWh)', 'ملاحظات'],
      ...dailyRows.map((r) => [
        r.date,
        r.systemName,
        round2(r.reading),
        r.baselineValue !== null ? round2(r.baselineValue) : '',
        r.diffFromBaseline !== null ? round2(r.diffFromBaseline) : '',
        r.diffFromPrev !== null ? round2(r.diffFromPrev) : '',
        r.note || '',
      ]),
    ];
    const wsDay = XLSX.utils.aoa_to_sheet(dailySheetData);
    wsDay['!cols'] = [{ wch: 13 }, { wch: 24 }, { wch: 18 }, { wch: 18 }, { wch: 20 }, { wch: 22 }, { wch: 26 }];
    XLSX.utils.book_append_sheet(wb, wsDay, 'القراءات اليومية');

    const monSheetData = [
      ['الشهر', 'المنظومة', 'التاريخ', 'القراءة الشهرية (kWh)', 'الحالة', 'ملاحظات'],
      ...readings
        .filter((r) => r.kind === 'monthly' && (filterSys === 'all' || String(r.systemId) === String(filterSys)))
        .sort((a, b) => String(b.cycle).localeCompare(String(a.cycle)))
        .map((m) => [
          m.cycle,
          sysMap.get(String(m.systemId)) || '',
          m.date,
          round2(m.reading),
          m.locked ? 'مثبّتة' : 'مسودة',
          m.note || '',
        ]),
    ];
    const wsMon = XLSX.utils.aoa_to_sheet(monSheetData);
    wsMon['!cols'] = [{ wch: 11 }, { wch: 24 }, { wch: 13 }, { wch: 18 }, { wch: 12 }, { wch: 26 }];
    XLSX.utils.book_append_sheet(wb, wsMon, 'القراءات الشهرية');

    const fileName = `المنظومات-الشمسية-${cy}.xlsx`;
    if (global.AndroidApp && global.AndroidApp.saveFile) {
      const b64 = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
      global.AndroidApp.saveFile(
        fileName,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        b64
      );
    } else {
      XLSX.writeFile(wb, fileName);
    }
  }

  global.AlmunirSolar = {
    render,
    openSystemModal,
    saveSystem,
    deleteSystem,
    openMonthlyModal,
    saveMonthly,
    pinMonthly,
    openUnlockModal,
    confirmUnlock,
    deleteMonthlyDraft,
    openDailyModal,
    saveDaily,
    deleteDaily,
    updateDailyPreview,
    openSystemHistoryModal,
    setSystemFilter,
    printReportPDF,
    exportExcel,
    // Exposed for automated unit verification
    _computeDailyRows: computeDailyRows,
    _getEffectiveBaseline: getEffectiveBaseline,
  };
})(window);

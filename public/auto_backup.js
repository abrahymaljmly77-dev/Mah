/* Al-Munir Scheduled Automatic Accounts Ledger Backup Engine (Offline-First) */
(function (global) {
  'use strict';

  const HISTORY_KEY = 'almunir_auto_backups_v1';
  const MAX_SNAPSHOTS = 10;
  let timerId = null;
  let running = false;

  const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function localDateKey(d = new Date()) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function localTimeStr(d = new Date()) {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function getConfig() {
    const s = global.almunirBackup?.getSettings?.() || {};
    const timeRaw = /^\d{2}:\d{2}$/.test(String(s.backupTime || '')) ? String(s.backupTime) : '23:00';
    const freq = ['daily', 'weekly', 'on_change'].includes(s.backupFreq) ? s.backupFreq : 'daily';
    const weekday = Number.isInteger(Number(s.backupWeekday)) && Number(s.backupWeekday) >= 0 && Number(s.backupWeekday) <= 6
      ? Number(s.backupWeekday)
      : 5; // Friday default
    const scope = s.backupScope === 'full' ? 'full' : 'ledger';
    return {
      enabled: Boolean(s.backupEnabled),
      time: timeRaw,
      freq,
      weekday,
      scope,
      destLocal: s.backupDestLocal !== false,
      destDrive: s.backupDestDrive !== false,
      destDownload: Boolean(s.backupDestDownload),
      lastRunAt: s.backupLastRunAt || '',
      lastRunKey: s.backupLastRunKey || '',
      lastRunStatus: s.backupLastRunStatus || '',
    };
  }

  function saveConfig(patch, silent = false) {
    if (!global.almunirBackup?.updateSettings) return;
    global.almunirBackup.updateSettings(patch);
    const cfg = getConfig();
    try {
      if (global.AndroidApp && typeof global.AndroidApp.scheduleLedgerBackup === 'function') {
        global.AndroidApp.scheduleLedgerBackup(JSON.stringify({
          enabled: cfg.enabled,
          time: cfg.time,
          freq: cfg.freq,
          weekday: cfg.weekday,
          scope: cfg.scope,
        }));
      }
    } catch {}
    renderUI();
    if (!silent && typeof global.showToast === 'function') {
      global.showToast(
        cfg.enabled
          ? `تم تفعيل النسخ الآلي الساعة ${cfg.time}`
          : 'تم حفظ إعدادات النسخ الآلي (متوقف حالياً)'
      );
    }
  }

  function readHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function writeHistory(list) {
    let items = list.slice(0, MAX_SNAPSHOTS);
    while (items.length > 0) {
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
        return true;
      } catch {
        items = items.slice(0, items.length - 1);
      }
    }
    try {
      localStorage.setItem(HISTORY_KEY, '[]');
    } catch {}
    return false;
  }

  function computeNextRunLabel(cfg, now = new Date()) {
    if (!cfg.enabled) return 'النسخ الآلي متوقف';
    const [hh, mm] = cfg.time.split(':').map((x) => Number(x) || 0);
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
    const todayKey = localDateKey(now);

    if (cfg.freq === 'weekly') {
      let diff = (cfg.weekday - now.getDay() + 7) % 7;
      if (diff === 0 && (now >= next || cfg.lastRunKey === todayKey)) diff = 7;
      next.setDate(next.getDate() + diff);
      return `النسخة القادمة: ${WEEKDAYS_AR[next.getDay()]} ${localDateKey(next)} الساعة ${cfg.time}`;
    }

    if (now >= next || cfg.lastRunKey === todayKey) {
      next.setDate(next.getDate() + 1);
    }
    const dayText = localDateKey(next) === todayKey ? 'اليوم' : localDateKey(next);
    const extra = cfg.freq === 'on_change' ? ' (وفوراً عند كل تعديل بالدفتر)' : '';
    return `النسخة القادمة: ${dayText} الساعة ${cfg.time}${extra}`;
  }

  function isScheduledBackupDue(cfg, now = new Date()) {
    if (!cfg.enabled) return false;
    const todayKey = localDateKey(now);
    if (cfg.lastRunKey === todayKey) return false;
    const [hh, mm] = cfg.time.split(':').map((x) => Number(x) || 0);
    const dueMins = hh * 60 + mm;
    const nowMins = now.getHours() * 60 + now.getMinutes();

    if (cfg.freq === 'weekly') {
      if (now.getDay() !== cfg.weekday) {
        // Catch-up if more than 7 days passed since last backup
        if (cfg.lastRunAt) {
          const elapsed = now.getTime() - new Date(cfg.lastRunAt).getTime();
          return Number.isFinite(elapsed) && elapsed >= 7 * 86400000;
        }
        return false;
      }
      return nowMins >= dueMins;
    }

    return nowMins >= dueMins;
  }

  async function runAutoBackup(reason = 'scheduled') {
    if (running) return { ok: false, skipped: true };
    const bridge = global.almunirBackup;
    if (!bridge) return { ok: false, error: 'بيانات التطبيق غير جاهزة' };

    running = true;
    try {
      const cfg = getConfig();
      const scope = cfg.scope === 'full' ? 'full' : 'ledger';
      const payload = scope === 'full' ? bridge.getFullPayload() : bridge.getAccountPayload();
      const jsonStr = JSON.stringify(payload);
      const bytes = typeof TextEncoder === 'function' ? new TextEncoder().encode(jsonStr).length : jsonStr.length;
      const now = new Date();
      const nowIso = now.toISOString();
      const stamp = `${localDateKey(now)}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
      const fileName = scope === 'full'
        ? `نسخة-آلية-كاملة-${stamp}.json`
        : `نسخة-آلية-دفتر-الحسابات-${stamp}.json`;

      const accCount = scope === 'full'
        ? (payload.data?.accounts?.length || 0)
        : (payload.accounts?.length || 0);
      const ledCount = scope === 'full'
        ? (payload.data?.ledger?.length || 0)
        : (payload.ledger?.length || 0);

      const destinations = [];

      // 1. Local rolling snapshot inside device storage (works 100% offline)
      if (cfg.destLocal || (!cfg.destDrive && !cfg.destDownload)) {
        const snap = {
          id: 'ab_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
          at: nowIso,
          fileName,
          scope,
          reason,
          accounts: accCount,
          ledger: ledCount,
          size: bytes,
          driveSynced: false,
          json: jsonStr,
        };
        const list = readHistory();
        list.unshift(snap);
        if (writeHistory(list)) {
          destinations.push('ذاكرة الجهاز');
        }
      }

      // 2. Optional Google Drive auto-upload when online & signed in
      let driveNote = '';
      if (cfg.destDrive) {
        if (navigator.onLine !== false && global.almunirDrive?.isConnected?.()) {
          try {
            const res = await global.almunirDrive.uploadAuto(scope, fileName);
            if (res && res.ok) {
              destinations.push('Google Drive');
              const list = readHistory();
              if (list[0] && list[0].fileName === fileName) {
                list[0].driveSynced = true;
                writeHistory(list);
              }
            } else {
              driveNote = ' (تعذر الرفع إلى Drive؛ حُفظت محلياً)';
            }
          } catch {
            driveNote = ' (تعذر الرفع إلى Drive؛ حُفظت محلياً)';
          }
        } else if (reason === 'manual') {
          driveNote = ' (Google Drive غير متصل حالياً)';
        }
      }

      // 3. Optional auto-download JSON file to device Downloads folder
      if (cfg.destDownload && typeof global.download === 'function' && reason !== 'on_change') {
        try {
          global.download(JSON.stringify(payload, null, 2), fileName, 'application/json;charset=utf-8');
          destinations.push('ملف تنزيلات');
        } catch {}
      }

      const statusText = `آخر نسخة: ${localDateKey(now)} ${localTimeStr(now)} (${destinations.join(' + ') || 'محلي'})${driveNote}`;
      const patch = {
        backupLastRunAt: nowIso,
        backupLastRunStatus: statusText,
      };
      if (reason === 'scheduled' || reason === 'manual') {
        patch.backupLastRunKey = localDateKey(now);
      }
      saveConfig(patch, true);

      if (typeof global.showToast === 'function' && reason !== 'on_change') {
        global.showToast(`تم حفظ نسخة احتياطية آلية (${destinations.join(' + ') || 'محلي'})`);
      }

      return { ok: true, fileName, destinations, statusText };
    } finally {
      running = false;
    }
  }

  let changeDebounce = null;
  function notifyLedgerChanged() {
    const cfg = getConfig();
    if (!cfg.enabled || cfg.freq !== 'on_change') return;
    if (changeDebounce) clearTimeout(changeDebounce);
    changeDebounce = setTimeout(() => {
      runAutoBackup('on_change');
    }, 2500);
  }

  function restoreSnapshot(id) {
    const snap = readHistory().find((x) => x.id === id);
    if (!snap) {
      global.appNotice?.('تعذر العثور على هذه النسخة');
      return;
    }
    try {
      const obj = JSON.parse(snap.json);
      if (obj.format === 'almunir-account-book-backup') {
        global.appConfirm?.(
          `استعادة ودمج ${snap.accounts} حساب و${snap.ledger} حركة من نسخة ${snap.fileName} دون حذف الحركات الحالية؟`,
          () => {
            global.almunirBackup.restoreAccountObject(obj, snap.fileName);
            global.showToast?.('تمت استعادة نسخة دفتر الحسابات بنجاح');
          },
          'استعادة نسخة آلية'
        );
      } else if (obj.format === 'almunir-full-backup') {
        global.appConfirm?.(
          `استبدال بيانات التطبيق الحالية بمحتوى النسخة الكاملة ${snap.fileName}؟`,
          () => {
            global.almunirBackup.restoreFullObject(obj);
            global.showToast?.('تمت استعادة النسخة الكاملة بنجاح');
          },
          'استعادة نسخة كاملة',
          true
        );
      }
    } catch {
      global.appNotice?.('ملف النسخة غير صالح أو تالف');
    }
  }

  function downloadSnapshot(id) {
    const snap = readHistory().find((x) => x.id === id);
    if (!snap || typeof global.download !== 'function') return;
    try {
      const pretty = JSON.stringify(JSON.parse(snap.json), null, 2);
      global.download(pretty, snap.fileName, 'application/json;charset=utf-8');
    } catch {
      global.download(snap.json, snap.fileName, 'application/json;charset=utf-8');
    }
  }

  function deleteSnapshot(id) {
    const list = readHistory().filter((x) => x.id !== id);
    writeHistory(list);
    renderUI();
    global.showToast?.('تم حذف النسخة من السجل المحلي');
  }

  function readFormAndSave() {
    const enabled = Boolean(document.getElementById('backupEnabled')?.checked);
    const time = document.getElementById('backupTime')?.value || '23:00';
    const freq = document.getElementById('backupFreq')?.value || 'daily';
    const weekday = Number(document.getElementById('backupWeekday')?.value ?? 5);
    const scope = document.getElementById('backupScope')?.value || 'ledger';
    const destLocal = document.getElementById('backupDestLocal')?.checked !== false;
    const destDrive = document.getElementById('backupDestDrive')?.checked !== false;
    const destDownload = Boolean(document.getElementById('backupDestDownload')?.checked);

    const prev = getConfig();
    const patch = {
      backupEnabled: enabled,
      backupTime: /^\d{2}:\d{2}$/.test(time) ? time : '23:00',
      backupFreq: freq,
      backupWeekday: weekday,
      backupScope: scope,
      backupDestLocal: destLocal,
      backupDestDrive: destDrive,
      backupDestDownload: destDownload,
    };
    // If user moves the scheduled time forward for today, allow running at the new time
    if (prev.time !== patch.backupTime && patch.backupTime > localTimeStr()) {
      patch.backupLastRunKey = '';
    }
    saveConfig(patch, false);
  }

  function renderUI() {
    const cfg = getConfig();
    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el && document.activeElement !== el) el.value = String(v);
    };
    const setChk = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.checked = Boolean(v);
    };

    setChk('backupEnabled', cfg.enabled);
    setVal('backupTime', cfg.time);
    setVal('backupFreq', cfg.freq);
    setVal('backupWeekday', cfg.weekday);
    setVal('backupScope', cfg.scope);
    setChk('backupDestLocal', cfg.destLocal);
    setChk('backupDestDrive', cfg.destDrive);
    setChk('backupDestDownload', cfg.destDownload);

    const wdWrap = document.getElementById('backupWeekdayWrap');
    if (wdWrap) wdWrap.style.display = cfg.freq === 'weekly' ? 'block' : 'none';

    const nextEl = document.getElementById('autoBackupNextLabel');
    if (nextEl) {
      nextEl.textContent = computeNextRunLabel(cfg);
      nextEl.style.color = cfg.enabled ? 'var(--green,#0f7653)' : 'var(--muted,#64748b)';
    }

    const lastEl = document.getElementById('autoBackupLastLabel');
    if (lastEl) {
      lastEl.textContent = cfg.lastRunStatus || 'لم تُنفّذ نسخة آلية بعد.';
    }

    const ledgerHint = document.getElementById('accountsAutoBackupHint');
    if (ledgerHint) {
      if (!cfg.enabled) {
        ledgerHint.textContent = 'النسخ الآلي غير مفعّل';
      } else if (cfg.freq === 'weekly') {
        ledgerHint.textContent = `النسخ الآلي مفعّل أسبوعياً (${WEEKDAYS_AR[cfg.weekday]}) الساعة ${cfg.time}`;
      } else if (cfg.freq === 'on_change') {
        ledgerHint.textContent = `النسخ الآلي مفعّل عند التعديل ويومياً الساعة ${cfg.time}`;
      } else {
        ledgerHint.textContent = `النسخ الآلي مفعّل يومياً الساعة ${cfg.time}`;
      }
    }

    const histEl = document.getElementById('autoBackupHistoryList');
    if (histEl) {
      const list = readHistory();
      if (!list.length) {
        histEl.innerHTML = '<p class="muted" style="margin:6px 0 0">لا توجد نسخ آلية محفوظة محلياً بعد. فعّل الموعد أو اضغط «نسخ آلي الآن».</p>';
      } else {
        histEl.innerHTML = list.map((s) => {
          const dt = new Date(s.at);
          const dtStr = Number.isNaN(dt.getTime()) ? s.at : `${localDateKey(dt)} · ${localTimeStr(dt)}`;
          const kind = s.scope === 'full' ? 'كاملة' : 'دفتر الحسابات';
          const reasonTxt = s.reason === 'manual' ? 'يدوي' : (s.reason === 'on_change' ? 'تلقائي عند التعديل' : 'مجدول');
          const syncTxt = s.driveSynced ? ' · مرفوعة لـ Drive' : '';
          const safeId = JSON.stringify(String(s.id ?? '')).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '\\u003c');
          return `
            <div class="rowline" style="align-items:center;flex-wrap:wrap">
              <div>
                <b style="font-size:12.5px">${esc(dtStr)}</b>
                <span class="muted"> — ${esc(kind)} · ${esc(reasonTxt)} · ${s.accounts} حساب / ${s.ledger} حركة · ${esc(formatBytes(s.size))}${esc(syncTxt)}</span>
              </div>
              <div class="actions">
                <button type="button" class="small good" onclick="AlmunirAutoBackup.restoreSnapshot(${safeId})">استعادة</button>
                <button type="button" class="small secondary" onclick="AlmunirAutoBackup.downloadSnapshot(${safeId})">تنزيل</button>
                <button type="button" class="small danger" onclick="AlmunirAutoBackup.deleteSnapshot(${safeId})">حذف</button>
              </div>
            </div>
          `;
        }).join('');
      }
    }
  }

  function openQuickModal() {
    if (typeof global.show === 'function' && typeof global.setSettingsTab === 'function') {
      global.show('settings');
      global.setSettingsTab('backup');
      setTimeout(() => {
        document.getElementById('autoBackupBox')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        document.getElementById('backupTime')?.focus();
      }, 80);
    }
  }

  function tick() {
    const cfg = getConfig();
    if (isScheduledBackupDue(cfg, new Date())) {
      runAutoBackup('scheduled');
    } else {
      const nextEl = document.getElementById('autoBackupNextLabel');
      if (nextEl) nextEl.textContent = computeNextRunLabel(cfg);
    }
  }

  function init() {
    renderUI();
    tick();
    if (timerId) clearInterval(timerId);
    timerId = setInterval(tick, 30000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') tick();
    });
    global.addEventListener('online', () => {
      tick();
    });
  }

  global.AlmunirAutoBackup = {
    init,
    tick,
    renderUI,
    getConfig,
    saveFromUI: readFormAndSave,
    runNow: () => runAutoBackup('manual'),
    notifyLedgerChanged,
    restoreSnapshot,
    downloadSnapshot,
    deleteSnapshot,
    openQuickModal,
    isScheduledBackupDue,
    computeNextRunLabel,
    readHistory,
  };
})(window);

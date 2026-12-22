import { initializeApp, getApps, getApp } from './vendor/firebase/firebase-app.js';
import {
  getAuth,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signOut,
} from './vendor/firebase/firebase-auth.js';

const SCOPES = ['https://www.googleapis.com/auth/drive.file'];
const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const BACKUP_FOLDER_NAME = 'AlMunir Backups';

let auth = null;
let provider = null;
let currentUser = null;
let cachedAccessToken = null;
let isSigningIn = false;
let isBusy = false;
let driveFiles = [];
let initPromise = null;

const $ = (id) => document.getElementById(id);

function isEmbeddedIframe() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function setStatusMsg(text, isError = false) {
  const el = $('googleBackupMsg');
  if (!el) return;
  el.textContent = text || '';
  el.style.color = isError ? 'var(--red,#bd3b32)' : 'var(--muted,#425466)';
}

function clearAuthFallback() {
  const box = $('googleAuthFallback');
  if (!box) return;
  box.style.display = 'none';
  box.innerHTML = '';
}

function showAuthFallback(reasonHtml, allowRedirectButton = false) {
  const box = $('googleAuthFallback');
  if (!box) return;
  const standaloneUrl = escHtml(window.location.href);
  const inFrame = isEmbeddedIframe();

  const actions = [];
  if (allowRedirectButton && !inFrame) {
    actions.push(
      '<button type="button" class="good small" id="googleRedirectSignInBtn">تسجيل الدخول عبر إعادة التوجيه</button>'
    );
  }
  if (inFrame) {
    actions.push(
      `<a href="${standaloneUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:8px 12px;border-radius:9px;background:#1769aa;color:#fff;text-decoration:none;font-size:12px;font-weight:bold">فتح التطبيق في تبويب مستقل لتسجيل الدخول</a>`
    );
  }

  box.innerHTML = `<div class="notice" style="margin-top:6px">
    <div>${reasonHtml}</div>
    ${actions.length ? `<div class="actions" style="margin-top:8px">${actions.join('')}</div>` : ''}
  </div>`;
  box.style.display = 'block';

  const redirectBtn = $('googleRedirectSignInBtn');
  if (redirectBtn) {
    redirectBtn.onclick = handleGoogleRedirectSignIn;
  }
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar');
  } catch {
    return iso;
  }
}

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function syncProviderHints() {
  if (!provider) return;
  const params = { prompt: 'consent select_account' };
  if (currentUser?.email) {
    params.login_hint = currentUser.email;
  }
  provider.setCustomParameters(params);
}

function renderDriveUI() {
  const pill = $('googleBackupStatus');
  const authBox = $('googleAuthBox');
  const actionsBox = $('googleDriveActions');
  const userInfo = $('googleUserInfo');
  const listEl = $('googleDriveList');

  const connected = Boolean(currentUser && cachedAccessToken);

  if (pill) {
    if (connected) {
      const label = currentUser.email || currentUser.displayName || 'متصل';
      pill.textContent = `Google Drive: متصل (${label})`;
      pill.style.background = 'transparent';
      pill.style.color = 'var(--green,#146c43)';
    } else if (currentUser) {
      const label = currentUser.email || currentUser.displayName || '';
      pill.textContent = label
        ? `Google Drive: اضغط لتفعيل الجلسة (${label})`
        : 'Google Drive: اضغط لتفعيل الجلسة';
      pill.style.background = 'transparent';
      pill.style.color = 'var(--amber,#8a641b)';
    } else {
      pill.textContent = 'Google Drive: غير متصل';
      pill.style.background = 'transparent';
      pill.style.color = 'var(--amber,#8a641b)';
    }
  }

  if (authBox) authBox.style.display = connected ? 'none' : 'block';
  if (actionsBox) actionsBox.style.display = connected ? 'block' : 'none';
  if (connected) clearAuthFallback();

  if (userInfo) {
    userInfo.textContent = connected
      ? `الحساب المتصل: ${currentUser.displayName ? currentUser.displayName + ' — ' : ''}${currentUser.email || ''}`
      : '';
  }

  if (listEl) {
    if (!connected) {
      listEl.innerHTML = '';
    } else if (!driveFiles.length) {
      listEl.innerHTML = '<p class="muted">لا توجد نسخ احتياطية محفوظة في Google Drive بعد.</p>';
    } else {
      listEl.innerHTML = driveFiles
        .map((f) => {
          const kind =
            f.appProperties?.backupType === 'full'
              ? 'نسخة كاملة للتطبيق'
              : 'نسخة دفتر الحسابات';
          const safeId = escHtml(f.id);
          const safeName = escHtml(f.name);
          return `<div class="rowline" style="align-items:center;flex-wrap:wrap">
            <div>
              <b>${safeName}</b>
              <div class="muted">${kind} • ${escHtml(formatDateTime(f.modifiedTime))} • ${escHtml(formatBytes(f.size))}</div>
            </div>
            <div class="actions">
              <button class="small good" data-drive-restore="${safeId}" data-drive-name="${safeName}">استعادة</button>
              <button class="small danger" data-drive-delete="${safeId}" data-drive-name="${safeName}">حذف</button>
            </div>
          </div>`;
        })
        .join('');
    }
  }
}

async function driveFetch(url, options = {}) {
  if (!cachedAccessToken) {
    throw new Error('AUTH_REQUIRED');
  }
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: `Bearer ${cachedAccessToken}`,
    },
  });
  if (res.status === 401 || res.status === 403) {
    const isPerm = res.status === 403;
    cachedAccessToken = null;
    driveFiles = [];
    syncProviderHints();
    renderDriveUI();
    throw new Error(
      isPerm
        ? 'لم يتم منح صلاحية الوصول إلى ملفات Google Drive. يرجى تسجيل الدخول مجدداً والموافقة على صلاحية Google Drive.'
        : 'انتهت صلاحية جلسة Google Drive. يرجى تسجيل الدخول مرة أخرى.'
    );
  }
  return res;
}

async function ensureBackupFolder() {
  const q = `name = '${BACKUP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchRes = await driveFetch(
    `${DRIVE_FILES_API}?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`
  );
  if (!searchRes.ok) {
    throw new Error('تعذر الوصول إلى مجلد النسخ في Google Drive');
  }
  const searchData = await searchRes.json();
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0].id;
  }

  const createRes = await driveFetch(DRIVE_FILES_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    throw new Error('تعذر إنشاء مجلد النسخ في Google Drive');
  }
  const created = await createRes.json();
  return created.id;
}

async function listDriveBackups() {
  if (!cachedAccessToken) return;
  setStatusMsg('جارٍ تحديث قائمة النسخ الاحتياطية من Google Drive…');
  try {
    const q = "trashed = false and mimeType = 'application/json'";
    const url = `${DRIVE_FILES_API}?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&pageSize=25&fields=files(id,name,modifiedTime,size,appProperties)`;
    const res = await driveFetch(url);
    if (!res.ok) {
      throw new Error('تعذر جلب قائمة الملفات من Google Drive');
    }
    const data = await res.json();
    driveFiles = data.files || [];
    setStatusMsg(
      driveFiles.length
        ? `تم العثور على ${driveFiles.length} نسخة احتياطية في Google Drive.`
        : 'متصل بـ Google Drive. لم يتم العثور على نسخ احتياطية سابقة.'
    );
  } catch (err) {
    setStatusMsg(err.message || 'تعذر تحديث القائمة', true);
  } finally {
    renderDriveUI();
  }
}

async function uploadBackupToDrive(type) {
  if (isBusy) return;
  if (!cachedAccessToken) {
    setStatusMsg('يرجى تفعيل الربط أولاً.', true);
    return;
  }
  const bridge = window.almunirBackup;
  if (!bridge) {
    setStatusMsg('بيانات التطبيق غير جاهزة بعد.', true);
    return;
  }

  isBusy = true;
  setStatusMsg('جارٍ رفع النسخة الاحتياطية إلى Google Drive…');

  try {
    const payload =
      type === 'full' ? bridge.getFullPayload() : bridge.getAccountPayload();
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
    const baseName =
      type === 'full'
        ? `نسخة-المنير-الكاملة-${stamp}`
        : `نسخة-دفتر-الحسابات-${stamp}`;

    const bridge = window.almunirBackup;
    const artifact = bridge?.buildCompressedBackup
      ? await bridge.buildCompressedBackup(payload, baseName)
      : (() => {
          const s = JSON.stringify(payload);
          const b = new TextEncoder().encode(s);
          return { bytes: b, size: b.length, gzipped: false, fileName: `${baseName}.json`, mimeType: 'application/json;charset=utf-8' };
        })();
    const fileName = artifact.fileName;

    const folderId = await ensureBackupFolder();
    const metadata = {
      name: fileName,
      mimeType: artifact.mimeType,
      parents: folderId ? [folderId] : undefined,
      appProperties: {
        app: 'almunir',
        backupType: type === 'full' ? 'full' : 'ledger',
        compressed: artifact.gzipped ? 'gzip' : 'none',
      },
    };

    const boundary = 'almunir_drive_boundary_' + Date.now();
    const multipartBody = new Blob(
      [
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
        `--${boundary}\r\nContent-Type: ${artifact.mimeType}\r\n\r\n`,
        artifact.bytes,
        `\r\n--${boundary}--`,
      ],
      { type: `multipart/related; boundary=${boundary}` }
    );

    const res = await driveFetch(
      `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,modifiedTime,size,appProperties`,
      {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      }
    );

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`فشل الرفع إلى Google Drive (${res.status}): ${errBody.slice(0, 120)}`);
    }

    const sizeTxt = bridge?.formatBytes ? ` (${bridge.formatBytes(artifact.size)})` : '';
    setStatusMsg(`تم رفع "${fileName}"${sizeTxt} إلى Google Drive بنجاح.`);
    await listDriveBackups();
  } catch (err) {
    setStatusMsg(err.message || 'حدث خطأ أثناء الرفع إلى Google Drive', true);
  } finally {
    isBusy = false;
  }
}

async function promptRestoreFromDrive(fileId, fileName) {
  if (isBusy) return;
  if (!cachedAccessToken) {
    setStatusMsg('يرجى تفعيل الربط أولاً.', true);
    return;
  }

  isBusy = true;
  setStatusMsg(`جارٍ قراءة "${fileName}" من Google Drive…`);

  try {
    const res = await driveFetch(
      `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`
    );
    if (!res.ok) {
      throw new Error('تعذر تنزيل النسخة من Google Drive');
    }
    const rawBuf = await res.arrayBuffer();
    const bridge = window.almunirBackup;
    if (!bridge) throw new Error('تعذر الوصول إلى نظام الاستعادة');
    const incoming = bridge.parseBackupBytes
      ? await bridge.parseBackupBytes(new Uint8Array(rawBuf))
      : JSON.parse(new TextDecoder('utf-8').decode(new Uint8Array(rawBuf)));

    if (incoming.format === 'almunir-account-book-backup') {
      const accCount = Array.isArray(incoming.accounts) ? incoming.accounts.length : 0;
      const ledCount = Array.isArray(incoming.ledger) ? incoming.ledger.length : 0;
      window.openModal(
        'تأكيد استعادة نسخة دفتر الحسابات',
        `<div class="notice">سيتم دمج <b>${accCount}</b> حساب و<b>${ledCount}</b> حركة من الملف <b>${escHtml(fileName)}</b> مع دفتر الحسابات الحالي دون حذف الحركات الموجودة.</div>
         <div class="actions">
           <button class="good" id="confirmDriveRestoreBtn">تأكيد الاستعادة والدمج</button>
           <button class="secondary" onclick="closeModal()">إلغاء</button>
         </div>`
      );
      const confirmBtn = $('confirmDriveRestoreBtn');
      if (confirmBtn) {
        confirmBtn.onclick = () => {
          window.closeModal();
          try {
            bridge.restoreAccountObject(incoming, fileName);
            setStatusMsg(`تمت استعادة ودمج "${fileName}" بنجاح.`);
          } catch (e) {
            setStatusMsg(e.message || 'تعذر تطبيق النسخة', true);
          }
        };
      }
    } else if (incoming.format === 'almunir-full-backup' && incoming.data) {
      const d = incoming.data;
      const custCount = Array.isArray(d.customers) ? d.customers.length : 0;
      const billCount = Array.isArray(d.bills) ? d.bills.length : 0;
      const payCount = Array.isArray(d.payments) ? d.payments.length : 0;
      const accCount = Array.isArray(d.accounts) ? d.accounts.length : 0;
      const ledCount = Array.isArray(d.ledger) ? d.ledger.length : 0;
      window.openModal(
        'تأكيد استعادة النسخة الكاملة',
        `<div class="notice">تحذير: سيؤدي هذا الإجراء إلى استبدال بيانات التطبيق الحالية على هذا المتصفح بمحتوى الملف <b>${escHtml(fileName)}</b> (${custCount} مشترك، ${billCount} فاتورة، ${payCount} سند، ${accCount} حساب، ${ledCount} حركة).</div>
         <div class="actions">
           <button class="danger" id="confirmDriveFullRestoreBtn">تأكيد الاستبدال والاستعادة</button>
           <button class="secondary" onclick="closeModal()">إلغاء</button>
         </div>`
      );
      const confirmBtn = $('confirmDriveFullRestoreBtn');
      if (confirmBtn) {
        confirmBtn.onclick = () => {
          window.closeModal();
          try {
            bridge.restoreFullObject(incoming);
            setStatusMsg(`تمت استعادة النسخة الكاملة "${fileName}" بنجاح.`);
          } catch (e) {
            setStatusMsg(e.message || 'تعذر تطبيق النسخة الكاملة', true);
          }
        };
      }
    } else {
      throw new Error('صيغة ملف النسخة غير معروفة');
    }
  } catch (err) {
    setStatusMsg(err.message || 'تعذر قراءة النسخة من Google Drive', true);
  } finally {
    isBusy = false;
  }
}

function promptDeleteFromDrive(fileId, fileName) {
  if (isBusy) return;
  if (!cachedAccessToken) {
    setStatusMsg('يرجى تفعيل الربط أولاً.', true);
    return;
  }

  window.openModal(
    'تأكيد حذف نسخة من Google Drive',
    `<div class="notice">هل أنت متأكد من حذف الملف <b>${escHtml(fileName)}</b> نهائياً من Google Drive؟ لا يمكن التراجع عن هذا الإجراء.</div>
     <div class="actions">
       <button class="danger" id="confirmDriveDeleteBtn">تأكيد الحذف</button>
       <button class="secondary" onclick="closeModal()">إلغاء</button>
     </div>`
  );

  const confirmBtn = $('confirmDriveDeleteBtn');
  if (confirmBtn) {
    confirmBtn.onclick = async () => {
      window.closeModal();
      isBusy = true;
      setStatusMsg(`جارٍ حذف "${fileName}" من Google Drive…`);
      try {
        const res = await driveFetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}`, {
          method: 'DELETE',
        });
        if (!res.ok) {
          throw new Error(`تعذر حذف الملف (${res.status})`);
        }
        setStatusMsg(`تم حذف "${fileName}" من Google Drive.`);
        await listDriveBackups();
      } catch (err) {
        setStatusMsg(err.message || 'تعذر حذف الملف', true);
      } finally {
        isBusy = false;
      }
    };
  }
}

async function handleGoogleRedirectSignIn() {
  if (!auth || !provider) {
    await ensureInitialized();
  }
  if (!auth || !provider) {
    setStatusMsg('لم يتم تهيئة خدمة تسجيل الدخول بعد.', true);
    return;
  }
  if (isEmbeddedIframe()) {
    showAuthFallback(
      'تسجيل الدخول عبر إعادة التوجيه يعمل فقط عند فتح التطبيق في تبويب مستقل.',
      false
    );
    return;
  }
  syncProviderHints();
  setStatusMsg('جارٍ التحويل إلى صفحة الربط…');
  try {
    await signInWithRedirect(auth, provider);
  } catch (err) {
    setStatusMsg(err?.message || 'تعذر بدء إعادة التوجيه لتسجيل الدخول.', true);
  }
}

async function handleGoogleSignIn() {
  if (isSigningIn) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setStatusMsg('أنت تعمل الآن دون اتصال بالإنترنت. يمكنك متابعة العمل محلياً والمزامنة مع Google Drive فور عودة الشبكة.', false);
    return;
  }

  if (!auth || !provider) {
    setStatusMsg('جارٍ تجهيز خدمة تسجيل الدخول…');
    initPromise = null;
    await ensureInitialized();
  }
  if (!auth || !provider) {
    setStatusMsg('تعذر تهيئة خدمة تسجيل الدخول. تحقق من الاتصال ثم أعد المحاولة.', true);
    return;
  }

  const btn = $('googleSignInBtn');
  if (btn) btn.disabled = true;
  isSigningIn = true;
  clearAuthFallback();
  syncProviderHints();
  setStatusMsg('جارٍ فتح نافذة الربط…');

  let safetyTimer = null;
  let focusTimer = null;
  let settled = false;

  const releaseLock = () => {
    isSigningIn = false;
    if (btn) btn.disabled = false;
    if (safetyTimer) {
      clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    if (focusTimer) {
      clearTimeout(focusTimer);
      focusTimer = null;
    }
    window.removeEventListener('focus', onWindowFocus);
  };

  const onWindowFocus = () => {
    if (settled || !isSigningIn) return;
    if (focusTimer) clearTimeout(focusTimer);
    // Give Firebase postMessage resolver 2.5s to complete after popup closes
    focusTimer = setTimeout(() => {
      if (!settled && isSigningIn) {
        releaseLock();
        setStatusMsg('لم تكتمل نافذة تسجيل الدخول. يمكنك المحاولة مرة أخرى أو استخدام البديل أدناه.');
        showAuthFallback(
          'إذا كانت النافذة المنبثقة لا تستجيب على هذا المتصفح، استخدم الخيار البديل:',
          true
        );
      }
    }, 2500);
  };

  window.addEventListener('focus', onWindowFocus);
  safetyTimer = setTimeout(() => {
    if (!settled && isSigningIn) {
      releaseLock();
      setStatusMsg('انتهت مهلة انتظار نافذة تسجيل الدخول. يمكنك المحاولة مجدداً.');
      showAuthFallback('تعذر إتمام النافذة المنبثقة ضمن المهلة.', true);
    }
  }, 45000);

  try {
    const result = await signInWithPopup(auth, provider);
    settled = true;
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential || !credential.accessToken) {
      throw new Error('تعذر الحصول على تصريح الوصول إلى Google Drive. يرجى الموافقة على صلاحية Google Drive.');
    }
    cachedAccessToken = credential.accessToken;
    currentUser = result.user;
    clearAuthFallback();
    renderDriveUI();
    await listDriveBackups();
  } catch (err) {
    settled = true;
    const code = err?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      setStatusMsg('تم إغلاق نافذة تسجيل الدخول قبل إتمام الربط. يمكنك المحاولة مرة أخرى.');
      showAuthFallback(
        'إذا أُغلقت النافذة تلقائياً بسبب إعدادات المتصفح أو المعاينة المدمجة، جرّب الخيار البديل:',
        true
      );
    } else if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      setStatusMsg('المتصفح منع النافذة المنبثقة لتسجيل الدخول.', true);
      showAuthFallback(
        'تم حظر النافذة المنبثقة من المتصفح. اسمح بالنوافذ المنبثقة أو استخدم الخيار البديل:',
        true
      );
    } else if (code === 'auth/unauthorized-domain') {
      setStatusMsg('هذا النطاق غير مصرح به لتسجيل الدخول.', true);
      showAuthFallback('افتح التطبيق عبر الرابط الرسمي المصرح به ثم أعد المحاولة.', false);
    } else {
      console.warn('Drive sign-in failed:', code || err?.message || err);
      setStatusMsg(err?.message || 'تعذر إتمام الربط السحابي', true);
      showAuthFallback('حدث تعذر مؤقت أثناء تسجيل الدخول عبر النافذة المنبثقة.', true);
    }
    renderDriveUI();
  } finally {
    releaseLock();
  }
}

async function handleGoogleSignOut() {
  if (!auth) return;
  try {
    await signOut(auth);
  } finally {
    cachedAccessToken = null;
    currentUser = null;
    driveFiles = [];
    clearAuthFallback();
    setStatusMsg('تم تسجيل الخروج من Google Drive.');
    renderDriveUI();
  }
}

function bindStaticListeners() {
  const signInBtn = $('googleSignInBtn');
  if (signInBtn && !signInBtn.dataset.bound) {
    signInBtn.dataset.bound = '1';
    signInBtn.addEventListener('click', handleGoogleSignIn);
  }

  const signOutBtn = $('googleSignOutBtn');
  if (signOutBtn && !signOutBtn.dataset.bound) {
    signOutBtn.dataset.bound = '1';
    signOutBtn.addEventListener('click', handleGoogleSignOut);
  }

  const uploadLedgerBtn = $('googleUploadLedgerBtn');
  if (uploadLedgerBtn && !uploadLedgerBtn.dataset.bound) {
    uploadLedgerBtn.dataset.bound = '1';
    uploadLedgerBtn.addEventListener('click', () => uploadBackupToDrive('ledger'));
  }

  const uploadFullBtn = $('googleUploadFullBtn');
  if (uploadFullBtn && !uploadFullBtn.dataset.bound) {
    uploadFullBtn.dataset.bound = '1';
    uploadFullBtn.addEventListener('click', () => uploadBackupToDrive('full'));
  }

  const refreshBtn = $('googleRefreshListBtn');
  if (refreshBtn && !refreshBtn.dataset.bound) {
    refreshBtn.dataset.bound = '1';
    refreshBtn.addEventListener('click', listDriveBackups);
  }

  const listEl = $('googleDriveList');
  if (listEl && !listEl.dataset.bound) {
    listEl.dataset.bound = '1';
    listEl.addEventListener('click', (e) => {
      const restoreBtn = e.target.closest('[data-drive-restore]');
      if (restoreBtn) {
        promptRestoreFromDrive(
          restoreBtn.getAttribute('data-drive-restore'),
          restoreBtn.getAttribute('data-drive-name') || 'نسخة احتياطية'
        );
        return;
      }
      const deleteBtn = e.target.closest('[data-drive-delete]');
      if (deleteBtn) {
        promptDeleteFromDrive(
          deleteBtn.getAttribute('data-drive-delete'),
          deleteBtn.getAttribute('data-drive-name') || 'نسخة احتياطية'
        );
      }
    });
  }
}

async function initGoogleDriveBackup() {
  bindStaticListeners();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setStatusMsg('', false);
    renderDriveUI();
    return;
  }
  try {
    let firebaseConfig = null;
    if (
      typeof window !== 'undefined' &&
      window.__ALMUNIR_FIREBASE_CONFIG__?.apiKey &&
      window.__ALMUNIR_FIREBASE_CONFIG__?.projectId
    ) {
      firebaseConfig = window.__ALMUNIR_FIREBASE_CONFIG__;
    } else {
      try {
        const cachedRaw = localStorage.getItem('almunir_cached_firebase_config_v1');
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw);
          if (parsed?.apiKey && parsed?.projectId) firebaseConfig = parsed;
        }
      } catch {}
      if (!firebaseConfig) {
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const tmr = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null;
        const res = await fetch('/api/firebase-config', ctrl ? { signal: ctrl.signal } : undefined).finally(() => {
          if (tmr) clearTimeout(tmr);
        });
        if (res.status === 503) {
          setStatusMsg('', false);
          renderDriveUI();
          return;
        }
        if (!res.ok) throw new Error('offline');
        firebaseConfig = await res.json();
      }
    }

    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
    provider = new GoogleAuthProvider();
    SCOPES.forEach((scope) => provider.addScope(scope));
    syncProviderHints();

    onAuthStateChanged(auth, (user) => {
      currentUser = user;
      if (!user) {
        cachedAccessToken = null;
        driveFiles = [];
      } else if (!cachedAccessToken && !isSigningIn) {
        cachedAccessToken = null;
      }
      syncProviderHints();
      renderDriveUI();
    });

    // Complete redirect flow if returning from signInWithRedirect
    try {
      const redirectResult = await getRedirectResult(auth);
      if (redirectResult) {
        const credential = GoogleAuthProvider.credentialFromResult(redirectResult);
        if (credential && credential.accessToken) {
          cachedAccessToken = credential.accessToken;
          currentUser = redirectResult.user;
          clearAuthFallback();
          renderDriveUI();
          await listDriveBackups();
        }
      }
    } catch (redirectErr) {
      const rCode = redirectErr?.code || '';
      if (rCode && rCode !== 'auth/no-auth-event') {
        setStatusMsg(redirectErr?.message || 'تعذر إكمال تسجيل الدخول عبر إعادة التوجيه.', true);
      }
    }

    renderDriveUI();
  } catch (err) {
    setStatusMsg('', false);
    renderDriveUI();
  }
}

function ensureInitialized() {
  if (!initPromise) {
    initPromise = initGoogleDriveBackup();
  }
  return initPromise;
}

window.addEventListener('online', () => {
  if (!auth) {
    initPromise = null;
    ensureInitialized();
  }
});

window.almunirDrive = {
  isConnected: () => Boolean(currentUser && cachedAccessToken),
  uploadAuto: async (type = 'ledger', customFileName = '') => {
    if (isBusy || !cachedAccessToken) return { ok: false };
    const bridge = window.almunirBackup;
    if (!bridge) return { ok: false };
    isBusy = true;
    try {
      const payload = type === 'full' ? bridge.getFullPayload() : bridge.getAccountPayload();
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
      const baseName = String(customFileName || (
        type === 'full'
          ? `نسخة-آلية-كاملة-${stamp}`
          : `نسخة-آلية-دفتر-الحسابات-${stamp}`
      )).replace(/\.json(\.gz)?$/i, '');
      const artifact = bridge.buildCompressedBackup
        ? await bridge.buildCompressedBackup(payload, baseName)
        : (() => {
            const s = JSON.stringify(payload);
            const b = new TextEncoder().encode(s);
            return { bytes: b, size: b.length, gzipped: false, fileName: `${baseName}.json`, mimeType: 'application/json;charset=utf-8' };
          })();
      const fileName = artifact.fileName;
      const folderId = await ensureBackupFolder();
      const metadata = {
        name: fileName,
        mimeType: artifact.mimeType,
        parents: folderId ? [folderId] : undefined,
        appProperties: {
          app: 'almunir',
          backupType: type === 'full' ? 'full' : 'ledger',
          compressed: artifact.gzipped ? 'gzip' : 'none',
          auto: '1',
        },
      };
      const boundary = 'almunir_drive_auto_' + Date.now();
      const multipartBody = new Blob(
        [
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
          `--${boundary}\r\nContent-Type: ${artifact.mimeType}\r\n\r\n`,
          artifact.bytes,
          `\r\n--${boundary}--`,
        ],
        { type: `multipart/related; boundary=${boundary}` }
      );
      const res = await driveFetch(
        `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,modifiedTime,size,appProperties`,
        {
          method: 'POST',
          headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
          body: multipartBody,
        }
      );
      if (!res.ok) return { ok: false };
      const sizeTxt = bridge.formatBytes ? ` (${bridge.formatBytes(artifact.size)})` : '';
      setStatusMsg(`تم رفع النسخة الآلية "${fileName}"${sizeTxt} إلى Google Drive.`);
      await listDriveBackups();
      return { ok: true, fileName, size: artifact.size };
    } catch {
      return { ok: false };
    } finally {
      isBusy = false;
    }
  },
};

bindStaticListeners();
ensureInitialized();

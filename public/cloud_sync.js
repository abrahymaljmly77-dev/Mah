import {
  initializeApp,
  getApps,
  getApp,
  deleteApp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  inMemoryPersistence,
  signInWithPopup,
  signInWithRedirect,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  getRedirectResult,
  onAuthStateChanged,
  signOut,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  doc,
  collection,
  query,
  where,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  writeBatch,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const BOOTSTRAP_ADMIN_EMAIL = 'abrahymaljmly77@gmail.com';
const PRIMARY_STATION_ID = 'almunir_main';
const LOCAL_ACTIVE_STATION_KEY = 'almunir_active_station_id_v1';
const LOCAL_LAST_ROLE_KEY = 'almunir_last_role_v1';
const LOCAL_OFFLINE_QUEUE_KEY = 'almunir_offline_queue_v1';
const LOCAL_PINNED_SESSION_KEY = 'almunir_pinned_session_v1';
const LOCAL_LAST_EMAIL_KEY = 'almunir_last_email_v1';
const LOCAL_FIREBASE_CFG_KEY = 'almunir_firebase_cfg_v1';
const LOCAL_PENDING_STATION_KEY = 'almunir_pending_station_v1';
const LOCAL_LAST_STAFF_NAME_KEY = 'almunir_last_staff_name_v1';
const STAFF_EMAIL_DOMAIN = 'almunir-staff.app';
const STAFF_EMAIL_RE = /^st_[0-9a-f]{24}@almunir-staff\.app$/;
const FIREBASE_AUTH_PROVIDERS_URL =
  'https://console.firebase.google.com/project/gen-lang-client-0406012233/authentication/providers';
const SAFE_ID_RE = /^[a-zA-Z0-9_\-]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BATCH_LIMIT = 350;
const PUSH_DEBOUNCE_MS = 900;

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

let firebaseApp = null;
let loadedFirebaseConfig = null;
let auth = null;
let db = null;
let googleProvider = null;
let initPromise = null;
let authStateResolved = false;
let loginGateDismissed = true;
let lastCreatedShareText = '';

let currentUser = null;
let isSigningIn = false;
let isBusy = false;
let isApplyingRemote = false;
let activeStationId = '';
let activeStationDoc = null;
let pinnedSession = readPinnedSession();
let isExplicitSignOut = false;
let myRole = readCachedRole() || pinnedSession?.role || '';
let myAssignedGroup = normalizeGroupCode(pinnedSession?.assignedGroup);
let myCollectorCode = normalizeCollectorCode(pinnedSession?.collectorCode);
let userStations = [];
let membersList = [];
let invitesList = [];
let activityList = [];
let seenActivityIds = new Set();
let activityInitialLoaded = false;
let pendingInvitesDetected = [];
let unsubscribers = [];
let invitesUnsub = null;
let activityUnsub = null;
let pushTimer = null;
let reconnectTimer = null;
let reconnectAttempts = 0;
let pushInFlight = false;
let pushQueued = false;
let flushInFlight = false;
let initialLoadFlags = {};
let remoteCollections = {
  customers: new Map(),
  bills: new Map(),
  payments: new Map(),
  accounts: new Map(),
  ledger: new Map(),
  energy: new Map(),
  solarSystems: new Map(),
  solarReadings: new Map(),
};
let lastSyncedHashes = {
  station: '',
  customers: new Map(),
  bills: new Map(),
  payments: new Map(),
  accounts: new Map(),
  ledger: new Map(),
  energy: new Map(),
  solarSystems: new Map(),
  solarReadings: new Map(),
};
let lastSyncAt = '';
let statusMessage = '';
let statusIsError = false;
let syncState = 'idle'; // 'idle' | 'connecting' | 'syncing' | 'synced' | 'offline' | 'error'

const $ = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);

function readCachedRole() {
  try {
    const r = localStorage.getItem(LOCAL_LAST_ROLE_KEY) || '';
    return ['owner', 'admin', 'editor', 'collector'].includes(r) ? r : '';
  } catch {
    return '';
  }
}

function writeCachedRole(role) {
  try {
    if (role) localStorage.setItem(LOCAL_LAST_ROLE_KEY, role);
    else localStorage.removeItem(LOCAL_LAST_ROLE_KEY);
  } catch {
    // ignore
  }
}

function normalizeGroupCode(v) {
  const s = String(v ?? '').trim();
  return ['1', '2', '3', '4'].includes(s) ? s : '';
}

function normalizeCollectorCode(v) {
  return String(v ?? '')
    .replace(/\s+/g, '')
    .trim()
    .slice(0, 24)
    .toUpperCase();
}

function groupLabelAr(g) {
  const n = normalizeGroupCode(g);
  return n ? `مجموعة ${n}` : 'كل المجموعات';
}

function suggestCollectorCode(role, assignedGroup, nameOrEmail = '') {
  if (typeof window !== 'undefined' && typeof window.deriveCollectorInitials === 'function') {
    const base = window.deriveCollectorInitials(nameOrEmail, '', role === 'collector' ? 'CL' : 'MN');
    return base;
  }
  const letters = String(nameOrEmail || '')
    .split('@')[0]
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase();
  if (letters.length >= 2) return letters.slice(0, 2);
  if (role !== 'collector') return '';
  const grp = normalizeGroupCode(assignedGroup);
  return grp ? `C${['A', 'B', 'C', 'D'][Number(grp) - 1] || 'L'}` : 'CL';
}

function readPinnedSession() {
  try {
    const raw = localStorage.getItem(LOCAL_PINNED_SESSION_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return null;
    const email = String(obj.email || '').trim().toLowerCase();
    const stationId = String(obj.stationId || '').trim();
    const role = String(obj.role || '').trim();
    if (!email || !stationId || stationId.length > 128 || !SAFE_ID_RE.test(stationId)) return null;
    if (!['owner', 'admin', 'editor', 'collector'].includes(role)) return null;
    return {
      uid: String(obj.uid || '').trim(),
      email,
      displayName: String(obj.displayName || '').trim().slice(0, 120),
      stationId,
      stationName: String(obj.stationName || 'المنير').trim().slice(0, 120) || 'المنير',
      role,
      assignedGroup: normalizeGroupCode(obj.assignedGroup),
      collectorCode: normalizeCollectorCode(obj.collectorCode),
      pinnedAt: String(obj.pinnedAt || ''),
    };
  } catch {
    return null;
  }
}

function writePinnedSession(session) {
  if (!session || typeof session !== 'object') return;
  const email = String(session.email || '').trim().toLowerCase();
  const stationId = String(session.stationId || '').trim();
  const role = String(session.role || '').trim();
  if (!email || !stationId || stationId.length > 128 || !SAFE_ID_RE.test(stationId)) return;
  if (!['owner', 'admin', 'editor', 'collector'].includes(role)) return;
  const normalized = {
    uid: String(session.uid || '').trim(),
    email,
    displayName: String(session.displayName || '').trim().slice(0, 120),
    stationId,
    stationName: String(session.stationName || 'المنير').trim().slice(0, 120) || 'المنير',
    role,
    assignedGroup: normalizeGroupCode(session.assignedGroup ?? myAssignedGroup),
    collectorCode: normalizeCollectorCode(session.collectorCode ?? myCollectorCode),
    pinnedAt: String(session.pinnedAt || new Date().toISOString()),
  };
  pinnedSession = normalized;
  myAssignedGroup = normalized.assignedGroup;
  myCollectorCode = normalized.collectorCode;
  try {
    localStorage.setItem(LOCAL_PINNED_SESSION_KEY, JSON.stringify(normalized));
    localStorage.setItem(LOCAL_LAST_EMAIL_KEY, email);
  } catch {
    // ignore
  }
}

function clearPinnedSession(forgetEmail = false) {
  pinnedSession = null;
  myAssignedGroup = '';
  myCollectorCode = '';
  try {
    localStorage.removeItem(LOCAL_PINNED_SESSION_KEY);
    if (forgetEmail) localStorage.removeItem(LOCAL_LAST_EMAIL_KEY);
  } catch {
    // ignore
  }
}

function readLastEmail() {
  try {
    return String(pinnedSession?.email || localStorage.getItem(LOCAL_LAST_EMAIL_KEY) || '')
      .trim()
      .toLowerCase();
  } catch {
    return String(pinnedSession?.email || '').trim().toLowerCase();
  }
}

function saveCachedFirebaseConfig(cfg) {
  if (!cfg || typeof cfg !== 'object' || !cfg.apiKey || !cfg.projectId) return;
  try {
    localStorage.setItem(LOCAL_FIREBASE_CFG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

function readCachedFirebaseConfig() {
  try {
    const raw = localStorage.getItem(LOCAL_FIREBASE_CFG_KEY);
    if (!raw) return null;
    const cfg = JSON.parse(raw);
    if (!cfg || typeof cfg !== 'object' || !cfg.apiKey || !cfg.projectId) return null;
    return cfg;
  } catch {
    return null;
  }
}

function savePendingStationParam(sid) {
  const clean = String(sid || '').trim();
  try {
    if (clean && clean.length <= 128 && SAFE_ID_RE.test(clean)) {
      localStorage.setItem(LOCAL_PENDING_STATION_KEY, clean);
    } else {
      localStorage.removeItem(LOCAL_PENDING_STATION_KEY);
    }
  } catch {
    // ignore
  }
}

function readPendingStationParam() {
  try {
    const s = String(localStorage.getItem(LOCAL_PENDING_STATION_KEY) || '').trim();
    return s && s.length <= 128 && SAFE_ID_RE.test(s) ? s : '';
  } catch {
    return '';
  }
}

function clearCollectorLocalCache() {
  if (typeof window === 'undefined' || typeof window.almunirBackup?.applyCloudSnapshot !== 'function') {
    return;
  }
  const prevApplying = isApplyingRemote;
  isApplyingRemote = true;
  try {
    window.almunirBackup.applyCloudSnapshot({
      customers: [],
      bills: [],
      payments: [],
      accounts: [],
      ledger: [],
      energy: [],
      solarSystems: [],
      solarReadings: [],
    });
  } catch {
    // ignore
  } finally {
    isApplyingRemote = prevApplying;
  }
}

async function ensureAuthPersistence() {
  if (!auth) return;
  try {
    await setPersistence(auth, indexedDBLocalPersistence);
  } catch {
    try {
      await setPersistence(auth, browserLocalPersistence);
    } catch {
      // ignore persistence fallback failure in restricted storage modes
    }
  }
}

function isStaffEmail(email) {
  return STAFF_EMAIL_RE.test(String(email || '').trim().toLowerCase());
}

function isAuthorizedAuthUser(user = currentUser) {
  return Boolean(user && (user.emailVerified || isStaffEmail(user.email)));
}

function normalizeStaffUsername(raw) {
  return String(raw || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function fallbackHexHash24(input) {
  const bytes = new TextEncoder().encode(input);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  let h3 = 0x85ebca6b;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (b + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (b ^ (i * 31)), 0xc2b2ae35) >>> 0;
  }
  return (
    h1.toString(16).padStart(8, '0') +
    h2.toString(16).padStart(8, '0') +
    h3.toString(16).padStart(8, '0')
  );
}

async function deriveStaffEmail(stationId, rawUsername) {
  const sid = String(stationId || PRIMARY_STATION_ID).trim();
  const norm = normalizeStaffUsername(rawUsername);
  if (!norm) return '';
  const payload = `${sid}:${norm}`;
  let hex24 = '';
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
      hex24 = Array.from(new Uint8Array(digest))
        .slice(0, 12)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    hex24 = '';
  }
  if (hex24.length !== 24) hex24 = fallbackHexHash24(payload);
  return `st_${hex24}@${STAFF_EMAIL_DOMAIN}`;
}

function readLastStaffName() {
  try {
    return String(localStorage.getItem(LOCAL_LAST_STAFF_NAME_KEY) || '').trim();
  } catch {
    return '';
  }
}

function writeLastStaffName(name) {
  const clean = String(name || '').trim().slice(0, 120);
  try {
    if (clean) localStorage.setItem(LOCAL_LAST_STAFF_NAME_KEY, clean);
    else localStorage.removeItem(LOCAL_LAST_STAFF_NAME_KEY);
  } catch {
    // ignore
  }
}

function formatUserIdentity(email, displayName = '') {
  const em = String(email || '').trim().toLowerCase();
  if (isStaffEmail(em)) {
    return displayName ? `${displayName} (دخول بكلمة سر)` : 'حساب بكلمة سر';
  }
  return em || displayName || '—';
}

function getFixedStationLink(stationId = '') {
  const sid = String(stationId || activeStationId || pinnedSession?.stationId || PRIMARY_STATION_ID).trim();
  if (typeof window === 'undefined') return `/?station=${encodeURIComponent(sid)}`;
  return `${window.location.origin}/?station=${encodeURIComponent(sid)}`;
}

function openEmailProviderHelpModal() {
  const url = FIREBASE_AUTH_PROVIDERS_URL;
  if (typeof window.openModal !== 'function') return;
  window.openModal(
    'تفعيل الدخول بكلمة السر (مرة واحدة فقط)',
    `<div class="notice" style="margin-bottom:10px;line-height:1.7">
      لتشغيل حسابات <b>اسم المستخدم + كلمة السر</b> على مشروعك السحابي، فعّل خيار <b>Email/Password</b> مرة واحدة من لوحة Firebase:
    </div>
    <ol style="margin:0 0 12px;padding-right:20px;line-height:1.9;font-size:13px;color:#0f2c44">
      <li>افتح صفحة طرق تسجيل الدخول عبر الزر أدناه (بحسابك <b>${escHtml(BOOTSTRAP_ADMIN_EMAIL)}</b>).</li>
      <li>اختر <b>Add new provider ← Email/Password</b>.</li>
      <li>فعّل الخيار الأول <b>Enable</b> ثم اضغط <b>Save</b>، وارجع هنا مباشرة.</li>
    </ol>
    <div class="actions" style="flex-wrap:wrap">
      <a href="${escHtml(url)}" target="_blank" rel="noopener noreferrer" class="btn good" style="text-decoration:none;display:inline-flex;align-items:center;padding:8px 14px;border-radius:8px">فتح صفحة التفعيل في Firebase</a>
      <button type="button" class="secondary" onclick="closeModal()">إغلاق</button>
    </div>`
  );
}

function setMyRole(nextRole) {
  myRole = nextRole || '';
  writeCachedRole(myRole);
  if (typeof window !== 'undefined' && typeof window.applyRoleUI === 'function') {
    window.applyRoleUI(myRole);
  }
}

function readOfflineQueue() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_OFFLINE_QUEUE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOfflineQueue(items) {
  try {
    localStorage.setItem(LOCAL_OFFLINE_QUEUE_KEY, JSON.stringify(items || []));
  } catch {
    // ignore
  }
  renderPendingQueueBadge();
}

function pendingCountForStation(sid = activeStationId) {
  const q = readOfflineQueue();
  if (!sid) return q.length;
  return q.filter((item) => !item.stationId || item.stationId === sid).length;
}

function renderPendingQueueBadge() {
  const count = pendingCountForStation();
  const text = count
    ? `${count} ${count === 1 ? 'عملية' : 'عمليات'} محفوظة محلياً بانتظار الإنترنت`
    : '';
  document.querySelectorAll('[data-pending-ops]').forEach((el) => {
    el.textContent = text;
    el.style.display = count ? 'inline-block' : 'none';
  });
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

function moneyAr(n) {
  return `${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ريال`;
}

function localDayStr() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function isEmbeddedIframe() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function authEmailLower(user = currentUser) {
  return String(user?.email || '').trim().toLowerCase();
}

function isBootstrappedAdmin(user = currentUser) {
  return Boolean(user?.emailVerified && authEmailLower(user) === BOOTSTRAP_ADMIN_EMAIL);
}

function isCollector() {
  return myRole === 'collector';
}

function isFullMember() {
  return myRole === 'owner' || myRole === 'admin' || myRole === 'editor';
}

function canManageStation() {
  return myRole === 'owner' || myRole === 'admin' || isBootstrappedAdmin();
}

function canChangeRoles() {
  return myRole === 'owner' || isBootstrappedAdmin();
}

function roleLabelAr(role) {
  if (role === 'owner') return 'مالك المحطة';
  if (role === 'admin') return 'مدير مشارك';
  if (role === 'editor') return 'محاسب / مشرف عام';
  if (role === 'collector') return 'متحصّل وقارئ عدادات (محدود)';
  return 'عضو';
}

function roleShortAr(role) {
  if (role === 'owner') return 'مالك';
  if (role === 'admin') return 'مدير';
  if (role === 'editor') return 'محاسب';
  if (role === 'collector') return 'متحصّل';
  return 'عضو';
}

function actionLabelAr(action) {
  if (action === 'payment') return 'تحصيل / سند قبض';
  if (action === 'reading') return 'قراءة عداد / فاتورة';
  if (action === 'bill_delete') return 'حذف فاتورة';
  if (action === 'payment_delete') return 'حذف سند قبض';
  return 'عملية';
}

function isOfflineFirestoreError(err) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('network error') ||
    msg.includes('failed to fetch')
  );
}

function clearAutoReconnect() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  reconnectAttempts = 0;
}

function scheduleAutoReconnect() {
  if (typeof window === 'undefined' || reconnectTimer) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (reconnectAttempts >= 6) return;
  const delayMs = Math.min(60000, Math.round(6000 * Math.pow(1.8, reconnectAttempts)));
  reconnectAttempts++;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (auth?.currentUser && !activeStationId) {
      handleSignedInUser(auth.currentUser);
    } else if (activeStationId && syncState === 'offline') {
      tryReconnectIfNeeded();
    }
  }, delayMs);
}

function createResilientFirestore(app, databaseId) {
  const dbId = String(databaseId || '').trim();
  const transportOpts = {
    experimentalAutoDetectLongPolling: true,
    useFetchStreams: false,
  };
  try {
    const opts = {
      ...transportOpts,
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    };
    return dbId ? initializeFirestore(app, opts, dbId) : initializeFirestore(app, opts);
  } catch (firstErr) {
    const msg = String(firstErr?.message || '');
    if (msg.includes('already been called') || msg.includes('already exists')) {
      return dbId ? getFirestore(app, dbId) : getFirestore(app);
    }
    try {
      const memOpts = { ...transportOpts, localCache: memoryLocalCache() };
      return dbId ? initializeFirestore(app, memOpts, dbId) : initializeFirestore(app, memOpts);
    } catch {
      return dbId ? getFirestore(app, dbId) : getFirestore(app);
    }
  }
}

function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function friendlyErrorAr(err) {
  const raw = String(err?.message || err || '');
  const code = String(err?.code || '');
  if (code === 'permission-denied' || raw.includes('Missing or insufficient permissions') || raw.includes('permission-denied')) {
    return 'لا تملك صلاحية تنفيذ هذه العملية على هذه المحطة.';
  }
  if (code === 'unavailable' || raw.includes('offline') || raw.includes('network')) {
    return 'تعذر الاتصال بالسحابة حالياً. العمليات محفوظة محلياً وستُرفع تلقائياً فور توفر الإنترنت.';
  }
  if (code === 'not-found') {
    return 'السجل المطلوب غير موجود في السحابة.';
  }
  return raw.startsWith('{') ? 'تعذر إتمام عملية المزامنة السحابية. تحقق من الاتصال والصلاحيات.' : (raw || 'حدث خطأ غير متوقع');
}

function setStatus(msg, isError = false) {
  statusMessage = msg || '';
  statusIsError = Boolean(isError);
  renderSyncUI();
}

function toast(msg) {
  if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
    window.showToast(msg);
  }
}

// ── Deterministic Pure-JS SHA-256 (matches crypto.subtle byte-for-byte) ──
function sha256HexSync(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const c2 = str.charCodeAt(++i);
      const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    } else {
      bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  bytes.push(
    (hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff,
    (lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff
  );
  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] =
        ((bytes[off + i * 4] << 24) |
          (bytes[off + i * 4 + 1] << 16) |
          (bytes[off + i * 4 + 2] << 8) |
          bytes[off + i * 4 + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('');
}

export async function emailToInviteId(email) {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return '';
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder === 'function') {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clean));
      const hex = Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `inv_${hex}`;
    }
  } catch {
    // fallback below
  }
  return `inv_${sha256HexSync(clean)}`;
}

// ── Strict Schema Sanitizers (1:1 with firestore.rules & firebase-blueprint.json) ──
function clampStr(v, maxLen, fallback = '') {
  const s = String(v ?? '').trim();
  const out = s || fallback;
  return out.length > maxLen ? out.slice(0, maxLen) : out;
}

function clampRawStr(v, maxLen) {
  const s = String(v ?? '');
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function finiteNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clampNonNeg(v, max = 1e14) {
  const n = finiteNum(v, 0);
  if (n < 0) return 0;
  return n > max ? max : n;
}

function toSafeDocId(raw, prefix = 'id') {
  const s = String(raw ?? '').trim();
  if (s && s.length <= 128 && SAFE_ID_RE.test(s)) return s;
  const cleaned = s.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 60);
  const hash = sha256HexSync(s || `${prefix}_${Date.now()}_${Math.random()}`).slice(0, 16);
  return `${prefix}_${cleaned ? cleaned + '_' : ''}${hash}`.slice(0, 128);
}

function fromFirestoreId(str) {
  const s = String(str ?? '');
  if (/^\d{1,16}$/.test(s)) {
    const n = Number(s);
    if (Number.isSafeInteger(n) && String(n) === s) return n;
  }
  return s;
}

function normalizeIsoDate(raw, fallback = '') {
  const s = String(raw ?? '').trim();
  if (DATE_RE.test(s)) return s;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m && DATE_RE.test(m[1])) return m[1];
  return fallback;
}

function sanitizeStationUpdate(settings, uid) {
  return {
    name: clampStr(settings?.name, 120, 'المنير'),
    rate: clampNonNeg(settings?.rate, 10000000),
    debtAlertThreshold: clampNonNeg(
      settings?.debtAlertThreshold === undefined || settings?.debtAlertThreshold === ''
        ? 50000
        : settings.debtAlertThreshold,
      100000000000
    ),
    phone: clampRawStr(settings?.phone, 60),
    address: clampRawStr(settings?.address, 200),
    emergencyPhone: clampRawStr(settings?.emergencyPhone, 60),
    delegateName: clampRawStr(settings?.delegateName, 120),
    delegatePhone: clampRawStr(settings?.delegatePhone, 60),
    note: clampRawStr(settings?.note, 400),
    updatedBy: uid,
  };
}

export function sanitizeCustomer(raw, stationId, uid) {
  if (!raw || typeof raw !== 'object') return null;
  const id = toSafeDocId(raw.id, 'c');
  const currentRead = clampNonNeg(raw.currentRead ?? raw.meter ?? 0);
  const meter = clampNonNeg(raw.meter ?? raw.currentRead ?? 0);
  return {
    id,
    stationId,
    name: clampStr(raw.name, 180, 'مشترك'),
    accountNo: clampRawStr(raw.accountNo, 80),
    legacyCode: clampRawStr(raw.legacyCode, 80),
    phone: clampRawStr(raw.phone, 60),
    meterNo: clampRawStr(raw.meterNo, 80),
    address: clampRawStr(raw.address, 240),
    group: normalizeGroupCode(raw.group),
    subscription: clampNonNeg(raw.subscription, 1000000000),
    previousRead: clampNonNeg(raw.previousRead),
    currentRead,
    meter,
    balance: finiteNum(raw.balance, 0),
    notes: clampRawStr(raw.notes, 600),
    created: clampRawStr(raw.created, 32),
    updatedBy: uid,
  };
}

export function sanitizeBill(raw, stationId, uid) {
  if (!raw || typeof raw !== 'object') return null;
  const id = toSafeDocId(raw.id, 'b');
  return {
    id,
    stationId,
    invoiceNumber: clampRawStr(raw.invoiceNumber, 64),
    accountNo: clampRawStr(raw.accountNo, 80),
    customerId: raw.customerId !== null && raw.customerId !== undefined ? clampRawStr(raw.customerId, 128) : '',
    customerName: clampRawStr(raw.customerName, 180),
    cycle: clampRawStr(raw.cycle, 24),
    previous: finiteNum(raw.previous, 0),
    current: finiteNum(raw.current, 0),
    units: finiteNum(raw.units, 0),
    rate: clampNonNeg(raw.rate),
    energyAmount: clampNonNeg(raw.energyAmount),
    subscription: clampNonNeg(raw.subscription),
    arrears: finiteNum(raw.arrears, 0),
    meterNo: clampRawStr(raw.meterNo, 80),
    address: clampRawStr(raw.address, 240),
    amount: clampNonNeg(raw.amount),
    date: clampRawStr(raw.date, 32),
    updatedBy: uid,
  };
}

export function sanitizePayment(raw, stationId, uid) {
  if (!raw || typeof raw !== 'object') return null;
  const amount = finiteNum(raw.amount, 0);
  if (amount <= 0) return null;
  const id = toSafeDocId(raw.id, 'p');
  return {
    id,
    stationId,
    receipt: clampRawStr(raw.receipt, 64),
    customerId: raw.customerId !== null && raw.customerId !== undefined ? clampRawStr(raw.customerId, 128) : '',
    customerName: clampRawStr(raw.customerName, 180),
    amount,
    date: clampRawStr(raw.date, 32),
    method: clampRawStr(raw.method || 'نقداً', 64),
    refNo: clampRawStr(raw.refNo, 120),
    note: clampRawStr(raw.note, 500),
    balanceBefore: finiteNum(raw.balanceBefore, 0),
    balanceAfter: finiteNum(raw.balanceAfter, 0),
    collectorCode: normalizeCollectorCode(raw.collectorCode),
    collectorName: clampRawStr(raw.collectorName, 120),
    collectorGroup: normalizeGroupCode(raw.collectorGroup),
    updatedBy: uid,
  };
}

export function sanitizeAccount(raw, stationId, uid) {
  if (!raw || typeof raw !== 'object') return null;
  const id = toSafeDocId(raw.id, 'a');
  return {
    id,
    stationId,
    name: clampStr(raw.name, 180, 'حساب'),
    note: clampRawStr(raw.note, 500),
    created: clampRawStr(raw.created, 32),
    updatedBy: uid,
  };
}

export function sanitizeLedgerEntry(raw, stationId, uid, accountIdMap) {
  if (!raw || typeof raw !== 'object') return null;
  const amount = finiteNum(raw.amount, 0);
  const type = raw.type === 'credit' || raw.type === 'debit' ? raw.type : '';
  const date = normalizeIsoDate(raw.date);
  if (!type || amount <= 0 || !date) return null;
  const rawAccKey = String(raw.accountId ?? '');
  const mappedAccId = accountIdMap?.get(rawAccKey) || toSafeDocId(raw.accountId, 'a');
  if (!SAFE_ID_RE.test(mappedAccId)) return null;
  const id = toSafeDocId(raw.id, 'l');
  return {
    id,
    stationId,
    accountId: mappedAccId,
    type,
    amount,
    date,
    note: clampRawStr(raw.note, 600),
    backupKey: clampRawStr(raw._backupKey ?? raw.backupKey ?? '', 200),
    updatedBy: uid,
  };
}

export function sanitizeEnergyRecord(raw, stationId, uid) {
  if (!raw || typeof raw !== 'object') return null;
  const id = toSafeDocId(raw.id, 'e');
  return {
    id,
    stationId,
    date: clampRawStr(raw.date, 32),
    production: clampNonNeg(raw.production),
    use: clampNonNeg(raw.use),
    note: clampRawStr(raw.note, 400),
    updatedBy: uid,
  };
}

export function sanitizeSolarSystem(raw, stationId, uid) {
  if (!raw || typeof raw !== 'object') return null;
  const name = clampStr(raw.name, 160);
  if (!name) return null;
  const id = toSafeDocId(raw.id, 'ss');
  const cap = Math.min(10000000, clampNonNeg(raw.capacityKw));
  return {
    id,
    stationId,
    name,
    capacityKw: cap,
    location: clampRawStr(raw.location, 180),
    note: clampRawStr(raw.note, 400),
    created: clampRawStr(raw.created, 32),
    updatedBy: uid,
  };
}

export function sanitizeSolarReading(raw, stationId, uid, sysIdMap) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind === 'monthly' ? 'monthly' : raw.kind === 'daily' ? 'daily' : '';
  if (!kind) return null;
  const rawSysKey = String(raw.systemId ?? '');
  const mappedSysId =
    (sysIdMap && sysIdMap.get(rawSysKey)) || toSafeDocId(raw.systemId, 'ss');
  if (!SAFE_ID_RE.test(mappedSysId)) return null;
  const date = normalizeIsoDate(raw.date, localDayStr());
  const rawCycle = String(raw.cycle || '').trim();
  const cycle = /^\d{4}-\d{2}$/.test(rawCycle) ? rawCycle : date.slice(0, 7);
  const reading = Math.min(100000000000, clampNonNeg(raw.reading));
  const locked = kind === 'monthly' ? Boolean(raw.locked) : false;
  const id = toSafeDocId(raw.id, 'sr');
  return {
    id,
    stationId,
    systemId: mappedSysId,
    kind,
    cycle,
    date,
    reading,
    locked,
    lockedAt: locked ? clampRawStr(raw.lockedAt || new Date().toISOString(), 40) : '',
    note: clampRawStr(raw.note, 400),
    updatedBy: uid,
  };
}

export function sanitizeActivityLog(raw, stationId, user, role) {
  if (!raw || typeof raw !== 'object' || !user?.uid) return null;
  const action = ['reading', 'payment', 'bill_delete', 'payment_delete'].includes(raw.action)
    ? raw.action
    : '';
  if (!action) return null;
  const actorRole = ['owner', 'admin', 'editor', 'collector'].includes(role) ? role : 'editor';
  const email = String(user.email || '').trim().toLowerCase();
  if (!email) return null;
  const id = toSafeDocId(raw.id || `act_${Date.now()}_${Math.floor(Math.random() * 100000)}`, 'act');
  const date = normalizeIsoDate(raw.date, localDayStr());
  return {
    id,
    stationId,
    action,
    actorUid: user.uid,
    actorEmail: clampRawStr(email, 200),
    actorName: clampRawStr(pinnedSession?.displayName || user.displayName || (isStaffEmail(email) ? 'موظف' : email.split('@')[0]) || '', 120),
    actorRole,
    customerId: clampRawStr(raw.customerId ?? '', 128),
    customerName: clampRawStr(raw.customerName ?? '', 180),
    refNo: clampRawStr(raw.refNo ?? '', 64),
    amount: clampNonNeg(raw.amount),
    summary: clampRawStr(raw.summary ?? '', 300),
    date,
    clientAt: clampRawStr(raw.clientAt || new Date().toISOString(), 40),
  };
}

function stableHash(obj) {
  const copy = {};
  Object.keys(obj)
    .filter((k) => k !== 'updatedAt' && k !== 'createdAt' && k !== 'updatedBy')
    .sort()
    .forEach((k) => {
      copy[k] = obj[k];
    });
  return JSON.stringify(copy);
}

// ── Convert Firestore docs back to local D shape ──
function docToLocalCustomer(d) {
  return {
    id: fromFirestoreId(d.id),
    name: d.name || '',
    accountNo: d.accountNo || '',
    legacyCode: d.legacyCode || '',
    phone: d.phone || '',
    meterNo: d.meterNo || '',
    address: d.address || '',
    group: normalizeGroupCode(d.group),
    subscription: Number(d.subscription) || 0,
    previousRead: Number(d.previousRead) || 0,
    currentRead: Number(d.currentRead) || 0,
    meter: Number(d.meter) || 0,
    balance: Number(d.balance) || 0,
    notes: d.notes || '',
    created: d.created || '',
  };
}

function docToLocalBill(d) {
  return {
    id: fromFirestoreId(d.id),
    invoiceNumber: d.invoiceNumber || '',
    accountNo: d.accountNo || '',
    customerId: d.customerId ? fromFirestoreId(d.customerId) : null,
    customerName: d.customerName || '',
    cycle: d.cycle || '',
    previous: Number(d.previous) || 0,
    current: Number(d.current) || 0,
    units: Number(d.units) || 0,
    rate: Number(d.rate) || 0,
    energyAmount: Number(d.energyAmount) || 0,
    subscription: Number(d.subscription) || 0,
    arrears: Number(d.arrears) || 0,
    meterNo: d.meterNo || '',
    address: d.address || '',
    amount: Number(d.amount) || 0,
    date: d.date || '',
    _updatedBy: d.updatedBy || '',
  };
}

function docToLocalPayment(d) {
  return {
    id: fromFirestoreId(d.id),
    receipt: d.receipt || '',
    customerId: d.customerId ? fromFirestoreId(d.customerId) : null,
    customerName: d.customerName || '',
    amount: Number(d.amount) || 0,
    date: d.date || '',
    method: d.method || 'نقداً',
    refNo: d.refNo || '',
    note: d.note || '',
    balanceBefore: Number(d.balanceBefore) || 0,
    balanceAfter: Number(d.balanceAfter) || 0,
    collectorCode: normalizeCollectorCode(d.collectorCode),
    collectorName: d.collectorName || '',
    collectorGroup: normalizeGroupCode(d.collectorGroup),
    _updatedBy: d.updatedBy || '',
  };
}

function docToLocalAccount(d) {
  return {
    id: fromFirestoreId(d.id),
    name: d.name || '',
    note: d.note || '',
    created: d.created || '',
  };
}

function docToLocalLedger(d) {
  const item = {
    id: fromFirestoreId(d.id),
    accountId: fromFirestoreId(d.accountId),
    type: d.type === 'credit' ? 'credit' : 'debit',
    amount: Number(d.amount) || 0,
    date: d.date || '',
    note: d.note || '',
  };
  if (d.backupKey) item._backupKey = d.backupKey;
  return item;
}

function docToLocalEnergy(d) {
  return {
    id: fromFirestoreId(d.id),
    date: d.date || '',
    source: '',
    production: Number(d.production) || 0,
    use: Number(d.use) || 0,
    note: d.note || '',
  };
}

function docToLocalSolarSystem(d) {
  return {
    id: fromFirestoreId(d.id),
    name: d.name || '',
    capacityKw: Number(d.capacityKw) || 0,
    location: d.location || '',
    note: d.note || '',
    created: d.created || '',
  };
}

function docToLocalSolarReading(d) {
  return {
    id: fromFirestoreId(d.id),
    systemId: fromFirestoreId(d.systemId),
    kind: d.kind === 'monthly' ? 'monthly' : 'daily',
    cycle: d.cycle || String(d.date || '').slice(0, 7),
    date: d.date || '',
    reading: Number(d.reading) || 0,
    locked: d.kind === 'monthly' ? Boolean(d.locked) : false,
    lockedAt: d.lockedAt || '',
    note: d.note || '',
  };
}

function sortByDateDescIdDesc(a, b) {
  const dc = String(b.date || '').localeCompare(String(a.date || ''));
  if (dc !== 0) return dc;
  return String(b.id ?? '').localeCompare(String(a.id ?? ''), undefined, { numeric: true });
}

function requiredCollectionsForRole() {
  if (isCollector()) {
    return ['station', 'customers', 'bills', 'payments'];
  }
  return [
    'station',
    'customers',
    'bills',
    'payments',
    'accounts',
    'ledger',
    'energy',
    'solarSystems',
    'solarReadings',
  ];
}

function roundMoney(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

function applyRemoteToApp() {
  const bridge = window.almunirBackup;
  if (!bridge || typeof bridge.applyCloudSnapshot !== 'function') return;
  const required = requiredCollectionsForRole();
  if (!required.every((k) => initialLoadFlags[k])) return;

  const custMap = new Map();
  for (const [id, d] of remoteCollections.customers.entries()) {
    custMap.set(id, docToLocalCustomer(d));
  }
  const billMap = new Map();
  for (const [id, d] of remoteCollections.bills.entries()) {
    billMap.set(id, docToLocalBill(d));
  }
  const payMap = new Map();
  for (const [id, d] of remoteCollections.payments.entries()) {
    payMap.set(id, docToLocalPayment(d));
  }

  // Overlay any pending offline operations so un-synced field readings/collections are NEVER wiped!
  const pending = readOfflineQueue().filter(
    (op) => !op.stationId || op.stationId === activeStationId
  );
  for (const op of pending) {
    if (op.action === 'reading' && op.bill) {
      const bid = toSafeDocId(op.bill.id, 'b');
      if (!billMap.has(bid)) {
        billMap.set(bid, { ...op.bill });
        const cid = toSafeDocId(op.bill.customerId, 'c');
        const c = custMap.get(cid);
        if (c) {
          c.previousRead = Number(op.customerPatch?.previousRead ?? op.bill.previous ?? c.previousRead);
          c.currentRead = Number(op.customerPatch?.currentRead ?? op.bill.current ?? c.currentRead);
          c.meter = Number(op.customerPatch?.meter ?? op.bill.current ?? c.meter);
          c.balance = roundMoney((Number(c.balance) || 0) + (Number(op.deltaBalance) || 0));
        }
      }
    } else if (op.action === 'payment' && op.payment) {
      const pid = toSafeDocId(op.payment.id, 'p');
      if (!payMap.has(pid)) {
        payMap.set(pid, { ...op.payment });
        const cid = toSafeDocId(op.payment.customerId, 'c');
        const c = custMap.get(cid);
        if (c) {
          c.balance = roundMoney((Number(c.balance) || 0) + (Number(op.deltaBalance) || 0));
        }
      }
    }
  }

  const patch = {};
  if (activeStationDoc) {
    patch.settings = {
      name: activeStationDoc.name || 'المنير',
      rate: Number(activeStationDoc.rate) || 0,
      debtAlertThreshold: Number(activeStationDoc.debtAlertThreshold) || 0,
      phone: activeStationDoc.phone || '',
      address: activeStationDoc.address || '',
      emergencyPhone: activeStationDoc.emergencyPhone || '',
      delegateName: activeStationDoc.delegateName || '',
      delegatePhone: activeStationDoc.delegatePhone || '',
      note: activeStationDoc.note || '',
    };
  }
  patch.customers = Array.from(custMap.values()).sort((a, b) =>
    String(b.id ?? '').localeCompare(String(a.id ?? ''), undefined, { numeric: true })
  );
  patch.bills = Array.from(billMap.values()).sort(sortByDateDescIdDesc);
  patch.payments = Array.from(payMap.values()).sort(sortByDateDescIdDesc);

  if (!isCollector()) {
    patch.accounts = Array.from(remoteCollections.accounts.values())
      .map(docToLocalAccount)
      .sort((a, b) => String(b.id ?? '').localeCompare(String(a.id ?? ''), undefined, { numeric: true }));
    patch.ledger = Array.from(remoteCollections.ledger.values())
      .map(docToLocalLedger)
      .sort(sortByDateDescIdDesc);
    patch.energy = Array.from(remoteCollections.energy.values())
      .map(docToLocalEnergy)
      .sort(sortByDateDescIdDesc);
    patch.solarSystems = Array.from(remoteCollections.solarSystems.values())
      .map(docToLocalSolarSystem)
      .sort((a, b) => String(a.id ?? '').localeCompare(String(b.id ?? ''), undefined, { numeric: true }));
    patch.solarReadings = Array.from(remoteCollections.solarReadings.values())
      .map(docToLocalSolarReading)
      .sort(sortByDateDescIdDesc);
  } else {
    // Never keep sensitive ledger/account/solar data on a collector device
    patch.accounts = [];
    patch.ledger = [];
    patch.energy = [];
    patch.solarSystems = [];
    patch.solarReadings = [];
  }

  isApplyingRemote = true;
  try {
    bridge.applyCloudSnapshot(patch);
  } finally {
    isApplyingRemote = false;
  }

  lastSyncAt = new Date().toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  syncState = 'synced';
  renderSyncUI();
}

function clearStationListeners() {
  unsubscribers.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore
    }
  });
  unsubscribers = [];
  if (invitesUnsub) {
    try { invitesUnsub(); } catch { /* ignore */ }
    invitesUnsub = null;
  }
  if (activityUnsub) {
    try { activityUnsub(); } catch { /* ignore */ }
    activityUnsub = null;
  }
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  activeStationDoc = null;
  membersList = [];
  invitesList = [];
  activityList = [];
  seenActivityIds = new Set();
  activityInitialLoaded = false;
  initialLoadFlags = {};
  remoteCollections = {
    customers: new Map(),
    bills: new Map(),
    payments: new Map(),
    accounts: new Map(),
    ledger: new Map(),
    energy: new Map(),
    solarSystems: new Map(),
    solarReadings: new Map(),
  };
  lastSyncedHashes = {
    station: '',
    customers: new Map(),
    bills: new Map(),
    payments: new Map(),
    accounts: new Map(),
    ledger: new Map(),
    energy: new Map(),
    solarSystems: new Map(),
    solarReadings: new Map(),
  };
}

// ── Offline-First Field Operations Queue (Readings, Payments, Audit Log) ──
function enqueueFieldOperation(entry) {
  if (!entry || !entry.action) return;
  const savedSid = activeStationId || (() => {
    try { return localStorage.getItem(LOCAL_ACTIVE_STATION_KEY) || ''; } catch { return ''; }
  })();
  // Only queue if user is connected to (or previously logged into) a cloud station
  if (!savedSid && !currentUser) return;

  const q = readOfflineQueue();
  const id = `op_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
  q.push({
    queueId: id,
    stationId: savedSid,
    action: entry.action,
    bill: entry.bill ? JSON.parse(JSON.stringify(entry.bill)) : null,
    payment: entry.payment ? JSON.parse(JSON.stringify(entry.payment)) : null,
    customerId: entry.customerId !== undefined && entry.customerId !== null ? String(entry.customerId) : '',
    customerPatch: entry.customerPatch ? { ...entry.customerPatch } : null,
    deltaBalance: Number(entry.deltaBalance) || 0,
    activity: {
      id: `act_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
      action: entry.action,
      customerId: String(entry.customerId ?? ''),
      customerName: String(entry.customerName || ''),
      refNo: String(entry.refNo || ''),
      amount: Math.max(0, Number(entry.amount) || 0),
      summary: String(entry.summary || ''),
      date: normalizeIsoDate(entry.date, localDayStr()),
      clientAt: new Date().toISOString(),
    },
  });
  writeOfflineQueue(q);

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    flushOfflineQueue();
  } else {
    syncState = 'offline';
    renderSyncUI();
  }
}

async function flushOfflineQueue() {
  if (flushInFlight || !db || !currentUser || !isAuthorizedAuthUser(currentUser) || !activeStationId || !myRole) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const all = readOfflineQueue();
  const mine = all.filter((item) => !item.stationId || item.stationId === activeStationId);
  if (!mine.length) return;

  flushInFlight = true;
  syncState = 'syncing';
  renderSyncUI();

  const sid = activeStationId;
  const uid = currentUser.uid;
  const completedIds = new Set();
  let uploadedCount = 0;

  try {
    for (const item of mine) {
      try {
        const batch = writeBatch(db);
        const ts = serverTimestamp();

        if (item.action === 'reading' && item.bill) {
          const cleanBill = sanitizeBill(item.bill, sid, uid);
          if (cleanBill) {
            const billRef = doc(db, 'stations', sid, 'bills', cleanBill.id);
            // Idempotency: check if already uploaded before applying balance delta again
            const billSnap = await getDoc(billRef).catch(() => null);
            if (!billSnap || !billSnap.exists()) {
              batch.set(billRef, { ...cleanBill, updatedAt: ts });
              const cid = toSafeDocId(item.customerId || item.bill.customerId, 'c');
              const custRef = doc(db, 'stations', sid, 'customers', cid);
              const custSnap = await getDoc(custRef).catch(() => null);
              if (custSnap && custSnap.exists()) {
                const liveBal = Number(custSnap.data()?.balance) || 0;
                const nextBal = roundMoney(liveBal + (Number(item.deltaBalance) || 0));
                batch.update(custRef, {
                  previousRead: clampNonNeg(item.customerPatch?.previousRead ?? cleanBill.previous),
                  currentRead: clampNonNeg(item.customerPatch?.currentRead ?? cleanBill.current),
                  meter: clampNonNeg(item.customerPatch?.meter ?? cleanBill.current),
                  balance: nextBal,
                  updatedAt: ts,
                  updatedBy: uid,
                });
              }
            }
          }
        } else if (item.action === 'payment' && item.payment) {
          const cleanPay = sanitizePayment(item.payment, sid, uid);
          if (cleanPay) {
            const payRef = doc(db, 'stations', sid, 'payments', cleanPay.id);
            const paySnap = await getDoc(payRef).catch(() => null);
            if (!paySnap || !paySnap.exists()) {
              batch.set(payRef, { ...cleanPay, updatedAt: ts });
              const cid = toSafeDocId(item.customerId || item.payment.customerId, 'c');
              const custRef = doc(db, 'stations', sid, 'customers', cid);
              const custSnap = await getDoc(custRef).catch(() => null);
              if (custSnap && custSnap.exists()) {
                const liveBal = Number(custSnap.data()?.balance) || 0;
                const nextBal = roundMoney(liveBal + (Number(item.deltaBalance) || 0));
                batch.update(custRef, {
                  balance: nextBal,
                  updatedAt: ts,
                  updatedBy: uid,
                });
              }
            }
          }
        }

        // Always append immutable audit log entry
        if (item.activity) {
          const cleanAct = sanitizeActivityLog(item.activity, sid, currentUser, myRole);
          if (cleanAct) {
            const actRef = doc(db, 'stations', sid, 'activity', cleanAct.id);
            batch.set(actRef, { ...cleanAct, createdAt: ts });
          }
        }

        await batch.commit();
        completedIds.add(item.queueId);
        uploadedCount++;
      } catch (err) {
        const code = String(err?.code || '');
        if (code === 'unavailable' || String(err?.message || '').includes('offline')) {
          break; // Stop flushing until network returns
        }
        try {
          handleFirestoreError(err, OperationType.WRITE, `stations/${sid}/${item.action}`);
        } catch {
          // logged
        }
        // Keep item queued if transient; drop only if hard schema failure
        if (code === 'invalid-argument') {
          completedIds.add(item.queueId);
        } else {
          setStatus(friendlyErrorAr(err), true);
          break;
        }
      }
    }
  } finally {
    if (completedIds.size) {
      const remaining = readOfflineQueue().filter((x) => !completedIds.has(x.queueId));
      writeOfflineQueue(remaining);
    }
    flushInFlight = false;
    if (uploadedCount > 0) {
      lastSyncAt = new Date().toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      syncState = 'synced';
      if (isCollector()) {
        toast(`تم رفع ${uploadedCount} ${uploadedCount === 1 ? 'عملية' : 'عمليات'} إلى المحطة بنجاح`);
      }
    }
    renderSyncUI();
  }
}

// ── Full-Member Diff Sync (owner / admin / editor ONLY; collectors use atomic field queue above) ──
function buildLocalNormalizedMaps(stationId, uid) {
  const bridge = window.almunirBackup;
  const raw = bridge?.getRawData ? bridge.getRawData() : null;
  if (!raw) return null;

  const accountIdMap = new Map();
  const accounts = new Map();
  for (const a of raw.accounts || []) {
    const clean = sanitizeAccount(a, stationId, uid);
    if (clean) {
      accountIdMap.set(String(a.id ?? ''), clean.id);
      accounts.set(clean.id, clean);
    }
  }

  const customers = new Map();
  for (const c of raw.customers || []) {
    const clean = sanitizeCustomer(c, stationId, uid);
    if (clean) customers.set(clean.id, clean);
  }

  const bills = new Map();
  for (const b of raw.bills || []) {
    const clean = sanitizeBill(b, stationId, uid);
    if (clean) bills.set(clean.id, clean);
  }

  const payments = new Map();
  for (const p of raw.payments || []) {
    const clean = sanitizePayment(p, stationId, uid);
    if (clean) payments.set(clean.id, clean);
  }

  const ledger = new Map();
  for (const l of raw.ledger || []) {
    const clean = sanitizeLedgerEntry(l, stationId, uid, accountIdMap);
    if (clean) ledger.set(clean.id, clean);
  }

  const energy = new Map();
  for (const e of raw.energy || []) {
    const clean = sanitizeEnergyRecord(e, stationId, uid);
    if (clean) energy.set(clean.id, clean);
  }

  const solarSystems = new Map();
  const sysIdMap = new Map();
  for (const ss of raw.solarSystems || []) {
    const clean = sanitizeSolarSystem(ss, stationId, uid);
    if (clean) {
      solarSystems.set(clean.id, clean);
      sysIdMap.set(String(ss.id ?? ''), clean.id);
    }
  }

  const solarReadings = new Map();
  for (const sr of raw.solarReadings || []) {
    const clean = sanitizeSolarReading(sr, stationId, uid, sysIdMap);
    if (clean) solarReadings.set(clean.id, clean);
  }

  return {
    station: sanitizeStationUpdate(raw.settings || {}, uid),
    customers,
    bills,
    payments,
    accounts,
    ledger,
    energy,
    solarSystems,
    solarReadings,
  };
}

async function commitOpsChunked(ops) {
  if (!ops.length) return;
  for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
    const slice = ops.slice(i, i + BATCH_LIMIT);
    const batch = writeBatch(db);
    for (const op of slice) {
      if (op.type === 'set') batch.set(op.ref, op.data);
      else if (op.type === 'update') batch.update(op.ref, op.data);
      else if (op.type === 'delete') batch.delete(op.ref);
    }
    try {
      await batch.commit();
    } catch (err) {
      if (isOfflineFirestoreError(err)) {
        syncState = 'offline';
        renderSyncUI();
        scheduleAutoReconnect();
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, slice[0]?.path || `stations/${activeStationId}`);
    }
  }
}

async function pushLocalDiff(forceAll = false) {
  if (!db || !currentUser || !isAuthorizedAuthUser(currentUser) || !activeStationId) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    syncState = 'offline';
    renderSyncUI();
    return;
  }

  // Collectors strictly push through the atomic RBAC-compliant offline queue!
  if (isCollector()) {
    await flushOfflineQueue();
    if (forceAll && pendingCountForStation() === 0) {
      setStatus('جميع قراءاتك وتحصيلاتك متزامنة مع المحطة.');
    }
    return;
  }

  if (pushInFlight) {
    pushQueued = true;
    return;
  }

  const localMaps = buildLocalNormalizedMaps(activeStationId, currentUser.uid);
  if (!localMaps) return;

  const ops = [];
  const sid = activeStationId;
  const ts = serverTimestamp();

  if (canManageStation() && activeStationDoc) {
    const nextStationHash = stableHash(localMaps.station);
    if (forceAll || nextStationHash !== lastSyncedHashes.station) {
      ops.push({
        type: 'update',
        ref: doc(db, 'stations', sid),
        path: `stations/${sid}`,
        data: { ...localMaps.station, updatedAt: ts },
      });
    }
  }

  const colNames = [
    'customers',
    'bills',
    'payments',
    'accounts',
    'ledger',
    'energy',
    'solarSystems',
    'solarReadings',
  ];
  for (const colName of colNames) {
    const localCol = localMaps[colName];
    const prevHashes = lastSyncedHashes[colName];
    for (const [id, data] of localCol.entries()) {
      const h = stableHash(data);
      if (forceAll || prevHashes.get(id) !== h) {
        ops.push({
          type: 'set',
          ref: doc(db, 'stations', sid, colName, id),
          path: `stations/${sid}/${colName}/${id}`,
          data: { ...data, updatedAt: ts },
        });
      }
    }
    if (!forceAll) {
      for (const prevId of prevHashes.keys()) {
        if (!localCol.has(prevId)) {
          ops.push({
            type: 'delete',
            ref: doc(db, 'stations', sid, colName, prevId),
            path: `stations/${sid}/${colName}/${prevId}`,
          });
        }
      }
    }
  }

  if (!ops.length) {
    await flushOfflineQueue();
    if (forceAll) {
      lastSyncAt = new Date().toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      syncState = 'synced';
      setStatus('البيانات متطابقة تماماً مع السحابة.');
    }
    return;
  }

  pushInFlight = true;
  syncState = 'syncing';
  renderSyncUI();

  try {
    await commitOpsChunked(ops);

    if (canManageStation() && activeStationDoc) {
      lastSyncedHashes.station = stableHash(localMaps.station);
    }
    for (const colName of colNames) {
      const nextHashes = new Map();
      for (const [id, data] of localMaps[colName].entries()) {
        nextHashes.set(id, stableHash(data));
      }
      lastSyncedHashes[colName] = nextHashes;
    }

    await flushOfflineQueue();
    lastSyncAt = new Date().toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    syncState = 'synced';
    setStatus(forceAll ? `تمت مزامنة ${ops.length} سجل مع السحابة بنجاح.` : '');
  } catch (err) {
    syncState = 'error';
    setStatus(friendlyErrorAr(err), true);
  } finally {
    pushInFlight = false;
    if (pushQueued) {
      pushQueued = false;
      schedulePush();
    }
  }
}

function schedulePush() {
  if (isApplyingRemote || !activeStationId || !currentUser || !isAuthorizedAuthUser(currentUser)) return;
  if (isCollector()) {
    // Collectors push immediately via enqueueFieldOperation / flushOfflineQueue
    return;
  }
  const required = requiredCollectionsForRole();
  if (!required.every((k) => initialLoadFlags[k])) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    pushLocalDiff(false);
  }, PUSH_DEBOUNCE_MS);
}

// ── User Profile & Station Index Helpers ──
async function upsertUserProfile(user, stationIdOverride = null) {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const email = authEmailLower(user);
  const displayName = clampRawStr(pinnedSession?.displayName || user.displayName || (isStaffEmail(email) ? 'موظف' : email.split('@')[0]) || '', 120);
  let opType = OperationType.GET;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      opType = OperationType.WRITE;
      const nextActive = stationIdOverride !== null ? stationIdOverride : '';
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        activeStationId: nextActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return nextActive;
    }
    const existing = snap.data();
    const nextActive =
      stationIdOverride !== null ? stationIdOverride : (existing.activeStationId || '');
    const needsUpdate =
      existing.email !== email ||
      existing.displayName !== displayName ||
      existing.activeStationId !== nextActive;
    if (needsUpdate) {
      opType = OperationType.UPDATE;
      await updateDoc(ref, {
        email,
        displayName,
        activeStationId: nextActive,
        updatedAt: serverTimestamp(),
      });
    }
    return nextActive;
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      throw err;
    }
    handleFirestoreError(err, opType, path);
    return '';
  }
}

async function loadUserStations(user) {
  const path = `users/${user.uid}/stations`;
  try {
    const q = query(collection(db, 'users', user.uid, 'stations'), where('userId', '==', user.uid));
    const snap = await getDocs(q);
    userStations = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.stationName || '').localeCompare(String(b.stationName || ''), 'ar'));
    return userStations;
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      throw err;
    }
    handleFirestoreError(err, OperationType.LIST, path);
    return [];
  }
}

async function probePendingInvite(stationId, user) {
  if (!stationId || !SAFE_ID_RE.test(stationId) || !user?.emailVerified) return null;
  const email = authEmailLower(user);
  const inviteId = await emailToInviteId(email);
  if (!inviteId) return null;
  try {
    const snap = await getDoc(doc(db, 'stations', stationId, 'invites', inviteId));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (data.status === 'pending' && String(data.email || '').toLowerCase() === email) {
      return { inviteId, ...data };
    }
    return null;
  } catch {
    return null;
  }
}

async function acceptInviteAtomic(invite, user) {
  const sid = invite.stationId;
  const inviteId = invite.inviteId;
  const email = authEmailLower(user);
  const displayName = clampRawStr(user.displayName || email.split('@')[0] || '', 120);
  const ts = serverTimestamp();

  const batch = writeBatch(db);
  batch.update(doc(db, 'stations', sid, 'invites', inviteId), {
    status: 'accepted',
    acceptedBy: user.uid,
    updatedAt: ts,
  });
  batch.set(doc(db, 'stations', sid, 'members', user.uid), {
    uid: user.uid,
    stationId: sid,
    email,
    displayName,
    role: invite.role,
    assignedGroup: normalizeGroupCode(invite.assignedGroup),
    collectorCode: normalizeCollectorCode(invite.collectorCode),
    addedBy: inviteId,
    createdAt: ts,
    updatedAt: ts,
  });
  batch.set(doc(db, 'users', user.uid, 'stations', sid), {
    userId: user.uid,
    stationId: sid,
    stationName: clampStr(invite.stationName, 120, 'المنير'),
    role: invite.role,
    joinedAt: ts,
    updatedAt: ts,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `stations/${sid}/invites/${inviteId}`);
  }
}

async function verifyMembership(stationId, user) {
  try {
    const mSnap = await getDoc(doc(db, 'stations', stationId, 'members', user.uid));
    return mSnap.exists()
      ? { status: 'ok', data: mSnap.data() }
      : { status: 'missing', data: null };
  } catch (err) {
    const code = String(err?.code || '');
    if (code === 'permission-denied') {
      return { status: 'denied', data: null, error: err };
    }
    return { status: 'offline', data: null, error: err };
  }
}

async function connectToStation(stationId) {
  if (!db || !currentUser || !isAuthorizedAuthUser(currentUser)) return;
  if (!stationId || !SAFE_ID_RE.test(stationId)) return;

  clearStationListeners();
  syncState = 'connecting';
  renderSyncUI();

  const check = await verifyMembership(stationId, currentUser);
  if (check.status === 'offline') {
    // Keep pinned session & cached role intact during transient offline / weak network
    syncState = 'offline';
    setStatus('تعذر التحقق من الخادم حالياً — الجلسة المثبّتة محفوظة وستُستأنف المزامنة تلقائياً عند عودة الشبكة.');
    renderSyncUI();
    return;
  }

  const member = check.data;
  if (!member) {
    const wasCollector = isCollector() || pinnedSession?.role === 'collector';
    try {
      await deleteDoc(doc(db, 'users', currentUser.uid, 'stations', stationId));
    } catch {
      // ignore
    }
    userStations = userStations.filter((s) => s.stationId !== stationId);
    activeStationId = '';
    clearPinnedSession(false);
    setMyRole('');
    if (wasCollector) clearCollectorLocalCache();
    try {
      localStorage.removeItem(LOCAL_ACTIVE_STATION_KEY);
    } catch {
      // ignore
    }
    syncState = 'idle';
    setStatus('تم إلغاء صلاحية الوصول لهذه المحطة من قبل الإدارة أو لم تعد متاحة.', true);
    renderSyncUI();
    return;
  }

  activeStationId = stationId;
  const resolvedRole = member.role || 'collector';
  myAssignedGroup = normalizeGroupCode(member.assignedGroup);
  myCollectorCode = normalizeCollectorCode(member.collectorCode);
  setMyRole(resolvedRole);
  try {
    localStorage.setItem(LOCAL_ACTIVE_STATION_KEY, stationId);
  } catch {
    // ignore
  }
  const existingLink = userStations.find((s) => s.stationId === stationId);
  const cleanDisplayName = clampRawStr(
    member.displayName || currentUser.displayName || (isStaffEmail(authEmailLower(currentUser)) ? readLastStaffName() : authEmailLower(currentUser).split('@')[0]) || '',
    120
  );
  if (isStaffEmail(authEmailLower(currentUser)) && cleanDisplayName) {
    writeLastStaffName(cleanDisplayName);
  }
  writePinnedSession({
    uid: currentUser.uid,
    email: authEmailLower(currentUser),
    displayName: cleanDisplayName,
    stationId,
    stationName: clampStr(activeStationDoc?.name || existingLink?.stationName, 120, 'المنير'),
    role: resolvedRole,
    assignedGroup: myAssignedGroup,
    collectorCode: myCollectorCode,
    pinnedAt: pinnedSession?.stationId === stationId && pinnedSession?.uid === currentUser.uid
      ? pinnedSession.pinnedAt
      : new Date().toISOString(),
  });
  savePendingStationParam('');
  upsertUserProfile(currentUser, stationId).catch(() => {});

  const linkEntry = userStations.find((s) => s.stationId === stationId);
  if (!linkEntry) {
    try {
      const stSnap = await getDoc(doc(db, 'stations', stationId));
      const stName = clampStr(stSnap.data()?.name, 120, 'المنير');
      await setDoc(doc(db, 'users', currentUser.uid, 'stations', stationId), {
        userId: currentUser.uid,
        stationId,
        stationName: stName,
        role: myRole,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await loadUserStations(currentUser);
    } catch {
      // ignore
    }
  } else if (linkEntry.role !== myRole) {
    try {
      await updateDoc(doc(db, 'users', currentUser.uid, 'stations', stationId), {
        role: myRole,
        updatedAt: serverTimestamp(),
      });
      linkEntry.role = myRole;
    } catch {
      // ignore
    }
  }

  // First flush any offline field operations recorded before reconnect!
  await flushOfflineQueue();

  const sid = stationId;
  const uid = currentUser.uid;
  const collectorMode = isCollector();

  // 1. Station root document listener
  unsubscribers.push(
    onSnapshot(
      doc(db, 'stations', sid),
      (snap) => {
        if (!snap.exists()) {
          const wasCol = isCollector();
          clearStationListeners();
          activeStationId = '';
          clearPinnedSession(false);
          setMyRole('');
          if (wasCol) clearCollectorLocalCache();
          syncState = 'idle';
          setStatus('تم حذف هذه المحطة من السحابة.', true);
          return;
        }
        activeStationDoc = snap.data();
        if (pinnedSession && pinnedSession.stationId === sid && activeStationDoc?.name) {
          writePinnedSession({
            ...pinnedSession,
            stationName: clampStr(activeStationDoc.name, 120, 'المنير'),
          });
        }
        lastSyncedHashes.station = stableHash(
          sanitizeStationUpdate(activeStationDoc, currentUser?.uid || 'u')
        );
        initialLoadFlags.station = true;
        applyRemoteToApp();
        renderSyncUI();
      },
      (err) => {
        if (isOfflineFirestoreError(err)) {
          syncState = 'offline';
          setStatus('تم فقدان الاتصال مؤقتاً — ستُستأنف المزامنة تلقائياً فور عودة الإنترنت.', false);
          scheduleAutoReconnect();
          return;
        }
        syncState = 'error';
        setStatus(friendlyErrorAr(err), true);
        try {
          handleFirestoreError(err, OperationType.GET, `stations/${sid}`);
        } catch {
          // logged
        }
      }
    )
  );

  // 2. Shared subcollections scoped strictly by role & Firestore QAP rules
  const colNames = collectorMode
    ? ['customers', 'bills', 'payments']
    : ['customers', 'bills', 'payments', 'accounts', 'ledger', 'energy', 'solarSystems', 'solarReadings'];

  for (const colName of colNames) {
    const colPath = `stations/${sid}/${colName}`;
    // Collectors query ONLY their own payments via single-field index `updatedBy` (no composite index needed!)
    const q =
      collectorMode && colName === 'payments'
        ? query(collection(db, 'stations', sid, 'payments'), where('updatedBy', '==', uid))
        : query(collection(db, 'stations', sid, colName), where('stationId', '==', sid));

    unsubscribers.push(
      onSnapshot(
        q,
        (snap) => {
          const map = new Map();
          const hashes = new Map();
          snap.forEach((docSnap) => {
            const d = docSnap.data();
            map.set(docSnap.id, d);
            hashes.set(docSnap.id, stableHash(d));
          });
          remoteCollections[colName] = map;
          lastSyncedHashes[colName] = hashes;
          initialLoadFlags[colName] = true;
          applyRemoteToApp();
        },
        (err) => {
          if (isOfflineFirestoreError(err)) {
            syncState = 'offline';
            setStatus('تم فقدان الاتصال مؤقتاً — ستُستأنف المزامنة تلقائياً فور عودة الإنترنت.', false);
            scheduleAutoReconnect();
            return;
          }
          syncState = 'error';
          setStatus(friendlyErrorAr(err), true);
          try {
            handleFirestoreError(err, OperationType.LIST, colPath);
          } catch {
            // logged
          }
        }
      )
    );
  }

  // 3. Membership listener (collectors watch only their own member doc; full members watch roster)
  if (collectorMode) {
    unsubscribers.push(
      onSnapshot(
        doc(db, 'stations', sid, 'members', uid),
        (snap) => {
          if (!snap.exists()) {
            clearStationListeners();
            activeStationId = '';
            clearPinnedSession(false);
            setMyRole('');
            clearCollectorLocalCache();
            syncState = 'idle';
            setStatus('تمت إزالة حسابك من هذه المحطة من قبل الإدارة.', true);
            return;
          }
          const d = snap.data();
          membersList = [{ id: snap.id, ...d }];
          if (d.role && d.role !== myRole) {
            // Promoted or changed role — reconnect to load matching listeners!
            connectToStation(sid);
            return;
          }
          const nextGrp = normalizeGroupCode(d.assignedGroup);
          const nextCode = normalizeCollectorCode(d.collectorCode);
          if (nextGrp !== myAssignedGroup || nextCode !== myCollectorCode) {
            myAssignedGroup = nextGrp;
            myCollectorCode = nextCode;
            if (pinnedSession && pinnedSession.stationId === sid) {
              writePinnedSession({
                ...pinnedSession,
                assignedGroup: nextGrp,
                collectorCode: nextCode,
              });
            }
            if (typeof window.applyRoleUI === 'function') window.applyRoleUI(myRole);
          }
          renderSyncUI();
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.GET, `stations/${sid}/members/${uid}`);
          } catch {
            // logged
          }
        }
      )
    );
  } else {
    unsubscribers.push(
      onSnapshot(
        collection(db, 'stations', sid, 'members'),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => {
              const order = { owner: 0, admin: 1, editor: 2, collector: 3 };
              return (
                (order[a.role] ?? 9) - (order[b.role] ?? 9) ||
                String(a.collectorCode || '').localeCompare(String(b.collectorCode || ''), 'en', { numeric: true }) ||
                String(a.email || '').localeCompare(String(b.email || ''))
              );
            });
          membersList = list;
          const me = list.find((m) => m.uid === currentUser?.uid);
          if (!me && !isBootstrappedAdmin()) {
            clearStationListeners();
            activeStationId = '';
            clearPinnedSession(false);
            setMyRole('');
            syncState = 'idle';
            setStatus('تمت إزالة حسابك من هذه المحطة.', true);
            return;
          }
          if (me) {
            const nextGrp = normalizeGroupCode(me.assignedGroup);
            const nextCode = normalizeCollectorCode(me.collectorCode);
            if (nextGrp !== myAssignedGroup || nextCode !== myCollectorCode) {
              myAssignedGroup = nextGrp;
              myCollectorCode = nextCode;
              if (pinnedSession && pinnedSession.stationId === sid) {
                writePinnedSession({
                  ...pinnedSession,
                  assignedGroup: nextGrp,
                  collectorCode: nextCode,
                });
              }
            }
          }
          if (me && me.role !== myRole) {
            // If demoted to collector, reconnect cleanly to drop privileged listeners
            if (me.role === 'collector') {
              connectToStation(sid);
              return;
            }
            setMyRole(me.role);
            if (pinnedSession && pinnedSession.stationId === sid) {
              writePinnedSession({ ...pinnedSession, role: me.role });
            }
            attachAdminListenersIfAllowed(sid);
          }
          renderSyncUI();
          if (typeof window.drawPayments === 'function') window.drawPayments();
          if (typeof window.AlmunirOwnerReports?.render === 'function') window.AlmunirOwnerReports.render();
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, `stations/${sid}/members`);
          } catch {
            // logged
          }
        }
      )
    );
  }

  // 4. Owner / Admin listeners (pending invites + real-time collector activity log!)
  attachAdminListenersIfAllowed(sid);
  renderSyncUI();
}

function attachAdminListenersIfAllowed(sid) {
  if (invitesUnsub) {
    try { invitesUnsub(); } catch { /* ignore */ }
    invitesUnsub = null;
  }
  if (activityUnsub) {
    try { activityUnsub(); } catch { /* ignore */ }
    activityUnsub = null;
  }
  invitesList = [];
  activityList = [];
  seenActivityIds = new Set();
  activityInitialLoaded = false;

  if (!canManageStation() || !sid) {
    renderActivityUI();
    renderSyncUI();
    return;
  }

  invitesUnsub = onSnapshot(
    collection(db, 'stations', sid, 'invites'),
    (snap) => {
      invitesList = snap.docs
        .map((d) => ({ inviteId: d.id, ...d.data() }))
        .filter((inv) => inv.status === 'pending')
        .sort((a, b) => String(a.email || '').localeCompare(String(b.email || '')));
      renderSyncUI();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `stations/${sid}/invites`);
      } catch {
        // logged
      }
    }
  );

  const actQ = query(collection(db, 'stations', sid, 'activity'), where('stationId', '==', sid));
  activityUnsub = onSnapshot(
    actQ,
    (snap) => {
      const newlyArrived = [];
      const items = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const serverMs = d.createdAt?.toMillis ? d.createdAt.toMillis() : 0;
        const clientMs = d.clientAt ? Date.parse(d.clientAt) || 0 : 0;
        const entry = {
          ...d,
          id: docSnap.id,
          _sortMs: serverMs || clientMs || 0,
        };
        items.push(entry);
        if (activityInitialLoaded && !seenActivityIds.has(docSnap.id) && d.actorUid !== currentUser?.uid) {
          newlyArrived.push(entry);
        }
        seenActivityIds.add(docSnap.id);
      });
      items.sort((a, b) => b._sortMs - a._sortMs);
      activityList = items.slice(0, 500);
      activityInitialLoaded = true;

      if (newlyArrived.length === 1) {
        const ev = newlyArrived[0];
        const who = ev.actorName || ev.actorEmail || 'مستخدم';
        const kind = ev.action === 'payment' ? 'تحصيل جديد' : (ev.action === 'reading' ? 'قراءة جديدة' : 'تحديث');
        toast(`${kind} من ${who}: ${ev.customerName} (${moneyAr(ev.amount)})`);
      } else if (newlyArrived.length > 1) {
        toast(`وصلت ${newlyArrived.length} عمليات جديدة من المحصّلين الآن`);
      }

      renderActivityUI();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `stations/${sid}/activity`);
      } catch {
        // logged
      }
    }
  );
}

function getStationParamFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const s = String(params.get('station') || '').trim();
    return s && SAFE_ID_RE.test(s) && s.length <= 128 ? s : '';
  } catch {
    return '';
  }
}

function clearStationParamFromUrl() {
  savePendingStationParam('');
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('station')) {
      url.searchParams.delete('station');
      window.history.replaceState({}, '', url.toString());
    }
  } catch {
    // ignore
  }
}

async function handleSignedInUser(user) {
  currentUser = user;
  const staffAccount = isStaffEmail(user.email);
  if (!isAuthorizedAuthUser(user)) {
    syncState = 'error';
    setStatus('بريد حساب Google غير مؤكد. استخدم حساب Google موثّق أو حساب كلمة السر المعتمد من المدير.', true);
    return;
  }

  syncState = 'connecting';
  pendingInvitesDetected = [];
  setStatus('جارٍ التحقق من الصلاحيات وربط المحطة…');

  try {
    const urlStation = getStationParamFromUrl() || readPendingStationParam();
    let localSavedId = '';
    try {
      localSavedId = localStorage.getItem(LOCAL_ACTIVE_STATION_KEY) || '';
    } catch {
      // ignore
    }
    const pinnedForUser =
      pinnedSession && pinnedSession.email === authEmailLower(user) ? pinnedSession.stationId : '';

    if (staffAccount) {
      // Staff password accounts: verify direct admin-granted membership BEFORE writing users/{uid}
      const staffCandidates = [
        urlStation,
        pinnedForUser,
        localSavedId,
        PRIMARY_STATION_ID,
      ].filter((id, idx, arr) => id && SAFE_ID_RE.test(id) && arr.indexOf(id) === idx);

      let matchedStation = '';
      let sawOffline = false;
      for (const sid of staffCandidates) {
        const res = await verifyMembership(sid, user);
        if (res.status === 'ok' && res.data) {
          matchedStation = sid;
          break;
        }
        if (res.status === 'offline') sawOffline = true;
      }

      if (matchedStation) {
        try {
          await loadUserStations(user);
        } catch {
          // first login — link doc will be created inside connectToStation
        }
        if (urlStation && matchedStation === urlStation) clearStationParamFromUrl();
        setStatus('');
        loginGateDismissed = true;
        await connectToStation(matchedStation);
        return;
      }

      if (sawOffline && pinnedSession?.stationId) {
        syncState = 'offline';
        setStatus('تم الاحتفاظ بتسجيل الدخول المثبّت — ستتم المزامنة فور عودة الإنترنت.', false);
        renderSyncUI();
        return;
      }

      // Membership was revoked or never granted by the station manager
      const wasCol = pinnedSession?.role === 'collector' || isCollector();
      isExplicitSignOut = true;
      clearPinnedSession(false);
      setMyRole('');
      if (wasCol) clearCollectorLocalCache();
      try {
        await signOut(auth);
      } catch {
        // ignore
      }
      isExplicitSignOut = false;
      syncState = 'error';
      const revokedMsg = 'هذا الحساب غير مفعّل أو تم إلغاء صلاحيته من قِبل مدير المحطة.';
      setStatus(revokedMsg, true);
      setLoginGateMessage(revokedMsg, true);
      loginGateDismissed = false;
      renderSyncUI();
      return;
    }

    const profileActiveId = await upsertUserProfile(user);
    await loadUserStations(user);

    const candidates = new Set();
    if (urlStation) candidates.add(urlStation);
    if (pinnedSession?.stationId) candidates.add(pinnedSession.stationId);
    candidates.add(PRIMARY_STATION_ID);

    let autoJoinedStationId = '';
    for (const sid of candidates) {
      const alreadyMember = userStations.some((s) => s.stationId === sid);
      if (alreadyMember) continue;
      const inv = await probePendingInvite(sid, user);
      if (inv) {
        try {
          await acceptInviteAtomic(inv, user);
          autoJoinedStationId = sid;
          await loadUserStations(user);
          toast(`تم قبول الدعوة وتثبيت الدخول لمحطة «${inv.stationName || sid}» (${roleShortAr(inv.role)})`);
        } catch (accErr) {
          pendingInvitesDetected.push(inv);
          setStatus(friendlyErrorAr(accErr), true);
        }
      }
    }

    if (isBootstrappedAdmin(user) && !userStations.some((s) => s.stationId === PRIMARY_STATION_ID)) {
      const m = await verifyMembership(PRIMARY_STATION_ID, user);
      if (m.status === 'ok' && m.data) autoJoinedStationId = PRIMARY_STATION_ID;
    }

    const pickOrder = [
      autoJoinedStationId,
      urlStation,
      pinnedForUser,
      profileActiveId,
      localSavedId,
      userStations[0]?.stationId || '',
    ].filter(Boolean);

    let chosen = '';
    for (const id of pickOrder) {
      if (userStations.some((s) => s.stationId === id) || id === autoJoinedStationId) {
        chosen = id;
        break;
      }
    }

    if (chosen) {
      clearAutoReconnect();
      if (urlStation && chosen === urlStation) clearStationParamFromUrl();
      setStatus('');
      loginGateDismissed = true;
      await connectToStation(chosen);
    } else if (urlStation) {
      clearAutoReconnect();
      clearPinnedSession(false);
      setMyRole('');
      syncState = 'idle';
      setStatus(
        `لم يتم العثور على دعوة مفعّلة لبريدك (${user.email}) على المحطة «${urlStation}». اطلب من مالك المحطة إضافة بريدك ثم اضغط «الانضمام للمحطة».`,
        false
      );
      renderSyncUI();
      const input = $('csJoinStationInput');
      if (input) input.value = urlStation;
    } else {
      clearAutoReconnect();
      clearPinnedSession(false);
      setMyRole('');
      syncState = 'idle';
      setStatus('');
      renderSyncUI();
    }
  } catch (err) {
    // Keep pinned session alive if offline / network issue occurs
    const offlineNow = isOfflineFirestoreError(err);
    syncState = offlineNow ? 'offline' : 'error';
    setStatus(
      offlineNow
        ? 'تم الاحتفاظ بتسجيل الدخول والبيانات محلياً — ستتم المزامنة تلقائياً فور توفر الاتصال.'
        : friendlyErrorAr(err),
      !offlineNow
    );
    renderSyncUI();
    if (offlineNow) {
      scheduleAutoReconnect();
    }
  }
}

// ── Public Actions ──
async function signIn(options = {}) {
  if (isSigningIn) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setStatus('أنت تعمل الآن دون اتصال بالإنترنت. يمكنك المتابعة محلياً والمزامنة فور عودة الشبكة.', false);
    return;
  }
  const urlSt = getStationParamFromUrl();
  if (urlSt) savePendingStationParam(urlSt);

  await ensureInitialized();
  if (!auth || !googleProvider) {
    setStatus('تعذر تهيئة خدمة تسجيل الدخول. تحقق من الاتصال ثم أعد المحاولة.', true);
    return;
  }

  await ensureAuthPersistence();
  isSigningIn = true;
  renderSyncUI();
  setStatus('جارٍ فتح نافذة تسجيل الدخول بحساب Google وتثبيت الجلسة…');

  try {
    const rememberedEmail = readLastEmail();
    const forceSelect = Boolean(options?.selectAccount);
    const customParams = {};
    if (rememberedEmail && !forceSelect) {
      customParams.login_hint = rememberedEmail;
    } else {
      customParams.prompt = 'select_account';
    }
    googleProvider.setCustomParameters(customParams);
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code = err?.code || '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      if (!isEmbeddedIframe()) {
        setStatus('تم حظر النافذة المنبثقة. جارٍ التحويل لتسجيل الدخول…');
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (rErr) {
          setStatus(rErr?.message || 'تعذر تسجيل الدخول', true);
        }
      } else {
        setStatus('المتصفح منع النافذة المنبثقة داخل المعاينة. افتح التطبيق في تبويب مستقل ثم سجّل الدخول.', true);
      }
    } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      setStatus('تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.');
    } else if (code === 'auth/unauthorized-domain') {
      setStatus('هذا النطاق غير مصرح به لتسجيل الدخول. افتح التطبيق عبر الرابط الرسمي.', true);
    } else {
      setStatus(err?.message || 'تعذر تسجيل الدخول بحساب Google', true);
    }
  } finally {
    isSigningIn = false;
    renderSyncUI();
  }
}

function setLoginGateMessage(msg = '', isError = false, showProviderHelp = false) {
  const el = $('lgStatusMsg');
  if (el) {
    el.textContent = msg;
    el.style.color = isError ? '#b42318' : '#156589';
    el.style.display = msg ? 'block' : 'none';
  }
  const helpEl = $('lgProviderHelp');
  if (helpEl) {
    helpEl.style.display = showProviderHelp ? 'block' : 'none';
  }
}

function renderUnifiedLoginGate() {
  const gate = $('unifiedLoginGate');
  if (!gate) return;
  const isSignedIn = Boolean(currentUser || (pinnedSession && pinnedSession.stationId));
  const pendingSt = getStationParamFromUrl() || readPendingStationParam() || PRIMARY_STATION_ID;
  const shouldShow = !isSignedIn && !loginGateDismissed;
  gate.style.display = shouldShow ? 'flex' : 'none';
  if (shouldShow) {
    const stBadge = $('lgStationCode');
    if (stBadge) stBadge.textContent = pendingSt;
    const uIn = $('lgStaffUser');
    if (uIn && !uIn.value) {
      const lastStaff = readLastStaffName();
      if (lastStaff) uIn.value = lastStaff;
    }
  }
}

function openLoginGate() {
  const gate = $('unifiedLoginGate');
  if (!gate) {
    openPanel('sync');
    return;
  }
  loginGateDismissed = false;
  const pendingSt = getStationParamFromUrl() || readPendingStationParam() || PRIMARY_STATION_ID;
  savePendingStationParam(pendingSt);
  setLoginGateMessage('', false, false);
  gate.style.display = 'flex';
  const stBadge = $('lgStationCode');
  if (stBadge) stBadge.textContent = pendingSt;
  const uIn = $('lgStaffUser');
  if (uIn && !uIn.value) {
    const lastStaff = readLastStaffName();
    if (lastStaff) uIn.value = lastStaff;
  }
}

function dismissLoginGate() {
  loginGateDismissed = true;
  const gate = $('unifiedLoginGate');
  if (gate) gate.style.display = 'none';
}

async function signInWithPassword(source = 'panel') {
  if (isSigningIn) return;
  const isGate = source === 'gate';
  const userInput = $(isGate ? 'lgStaffUser' : 'csStaffUser');
  const passInput = $(isGate ? 'lgStaffPass' : 'csStaffPass');
  const rawUser = String(userInput?.value || '').trim();
  const rawPass = String(passInput?.value || '');
  const sid =
    getStationParamFromUrl() ||
    readPendingStationParam() ||
    PRIMARY_STATION_ID;

  if (!rawUser) {
    const msg = 'أدخل اسم المستخدم أو الرمز (مثل: المتحصل رقم 1 أو المحاسب).';
    if (isGate) setLoginGateMessage(msg, true);
    else setStatus(msg, true);
    userInput?.focus();
    return;
  }
  if (rawPass.length < 6) {
    const msg = 'أدخل كلمة السر (6 أحرف أو أرقام على الأقل).';
    if (isGate) setLoginGateMessage(msg, true);
    else setStatus(msg, true);
    passInput?.focus();
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const msg = 'يلزم الاتصال بالإنترنت لتسجيل الدخول أول مرة فقط، وبعدها يبقى الدخول مثبّتاً حتى بدون إنترنت.';
    if (isGate) setLoginGateMessage(msg, true);
    else setStatus(msg, true);
    return;
  }

  savePendingStationParam(sid);
  await ensureInitialized();
  if (!auth) {
    const msg = 'تعذر تهيئة خدمة تسجيل الدخول. تحقق من الإنترنت وأعد المحاولة.';
    if (isGate) setLoginGateMessage(msg, true);
    else setStatus(msg, true);
    return;
  }

  await ensureAuthPersistence();
  isSigningIn = true;
  renderSyncUI();
  const busyMsg = 'جارٍ التحقق من اسم المستخدم وكلمة السر وتثبيت الجلسة…';
  if (isGate) setLoginGateMessage(busyMsg, false, false);
  else setStatus(busyMsg, false);

  try {
    const loginEmail = rawUser.includes('@')
      ? rawUser.toLowerCase()
      : await deriveStaffEmail(sid, rawUser);
    writeLastStaffName(rawUser);
    await signInWithEmailAndPassword(auth, loginEmail, rawPass);
    if (passInput) passInput.value = '';
    setLoginGateMessage('', false, false);
    loginGateDismissed = true;
    toast(`مرحباً ${rawUser} — تم تثبيت تسجيل الدخول بنجاح`);
  } catch (err) {
    const code = String(err?.code || '');
    if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
      const msg = 'الدخول بكلمة السر غير مفعّل بعد في مشروع Firebase. اطلب من مدير المحطة تفعيل Email/Password مرة واحدة.';
      if (isGate) setLoginGateMessage(msg, true, true);
      else {
        setStatus(msg, true);
        openEmailProviderHelpModal();
      }
    } else if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-email'
    ) {
      const msg = 'اسم المستخدم أو كلمة السر غير صحيحة. تأكد منهما من مدير المحطة.';
      if (isGate) setLoginGateMessage(msg, true, false);
      else setStatus(msg, true);
    } else if (code === 'auth/too-many-requests') {
      const msg = 'محاولات دخول كثيرة متتالية. انتظر دقيقتين ثم أعد المحاولة.';
      if (isGate) setLoginGateMessage(msg, true, false);
      else setStatus(msg, true);
    } else if (code === 'auth/network-request-failed') {
      const msg = 'تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت.';
      if (isGate) setLoginGateMessage(msg, true, false);
      else setStatus(msg, true);
    } else {
      const msg = err?.message || 'تعذر تسجيل الدخول بكلمة السر.';
      if (isGate) setLoginGateMessage(msg, true, false);
      else setStatus(msg, true);
    }
  } finally {
    isSigningIn = false;
    renderSyncUI();
  }
}

async function copyLastCreatedCreds() {
  if (!lastCreatedShareText) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(lastCreatedShareText);
      toast('تم نسخ بيانات الدخول جاهزة للإرسال عبر واتساب');
      return;
    }
  } catch {
    // fallback to textarea selection
  }
  const ta = $('csCreatedCredsBox');
  if (ta) {
    ta.select();
    try {
      document.execCommand('copy');
      toast('تم نسخ بيانات الدخول');
    } catch {
      // ignore
    }
  }
}

async function createStaffPasswordAccount() {
  if (isBusy || !db || !activeStationId || !canManageStation()) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setStatus('يلزم الاتصال بالإنترنت لإنشاء حساب موظف جديد.', true);
    return;
  }
  const nameIn = $('csNewStaffName');
  const roleIn = $('csNewStaffRole');
  const groupIn = $('csNewStaffGroup');
  const codeIn = $('csNewStaffCode');
  const passIn = $('csNewStaffPass');
  const displayName = clampRawStr(String(nameIn?.value || '').replace(/\s+/g, ' ').trim(), 120);
  const role = String(roleIn?.value || 'collector').trim();
  const assignedGroup = role === 'collector' ? normalizeGroupCode(groupIn?.value) : '';
  const rawLetters = normalizeCollectorCode(codeIn?.value).replace(/[^A-Z]/g, '').slice(0, 2);
  const collectorCode = rawLetters.length === 2 ? rawLetters : suggestCollectorCode(role, assignedGroup, displayName);
  const password = String(passIn?.value || '');

  if (displayName.length < 2) {
    setStatus('أدخل اسم الحساب (مثل: المتحصل رقم 1 أو المحاسب).', true);
    nameIn?.focus();
    return;
  }
  if (!['collector', 'editor', 'admin'].includes(role)) {
    setStatus('اختر صلاحية صحيحة.', true);
    return;
  }
  if (password.length < 6 || password.length > 128) {
    setStatus('كلمة السر يجب أن تكون 6 أحرف أو أرقام على الأقل.', true);
    passIn?.focus();
    return;
  }
  const cfg = loadedFirebaseConfig || readCachedFirebaseConfig();
  if (!cfg?.apiKey || !cfg?.projectId) {
    setStatus('تعذر قراءة إعدادات Firebase لإنشاء الحساب.', true);
    return;
  }

  isBusy = true;
  renderSyncUI();
  setStatus(`جارٍ إنشاء حساب «${displayName}» وتحديد صلاحيته (${roleShortAr(role)})…`);

  let secondaryApp = null;
  let newUid = '';
  try {
    const staffEmail = await deriveStaffEmail(activeStationId, displayName);
    if (!STAFF_EMAIL_RE.test(staffEmail)) {
      throw new Error('تعذر توليد معرّف صالح لهذا الاسم.');
    }
    const existingDup = membersList.find(
      (m) => String(m.email || '').toLowerCase() === staffEmail
    );
    if (existingDup) {
      setStatus(`يوجد بالفعل حساب مفعّل بنفس الاسم «${displayName}».`, true);
      return;
    }

    secondaryApp = initializeApp(cfg, `almunir-staff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    const secondaryAuth = getAuth(secondaryApp);
    await setPersistence(secondaryAuth, inMemoryPersistence);
    const cred = await createUserWithEmailAndPassword(secondaryAuth, staffEmail, password);
    newUid = cred.user.uid;
    await updateProfile(cred.user, { displayName }).catch(() => {});
    await signOut(secondaryAuth).catch(() => {});

    const ts = serverTimestamp();
    await setDoc(doc(db, 'stations', activeStationId, 'members', newUid), {
      uid: newUid,
      stationId: activeStationId,
      email: staffEmail,
      displayName,
      role,
      assignedGroup,
      collectorCode,
      addedBy: currentUser.uid,
      createdAt: ts,
      updatedAt: ts,
    });

    if (nameIn) nameIn.value = '';
    if (passIn) passIn.value = '';
    if (codeIn) codeIn.value = '';
    if (groupIn) groupIn.value = '';

    const fixedLink = getFixedStationLink(activeStationId);
    const stName = activeStationDoc?.name || 'المنير';
    const shareText = [
      `بيانات الدخول — ${stName}`,
      `الرابط الثابت: ${fixedLink}`,
      `اسم المستخدم: ${displayName}`,
      `كلمة السر: ${password}`,
      `الصلاحية: ${roleShortAr(role)}`,
      collectorCode ? `رمز المحصّل في السندات: ${collectorCode}` : '',
      role === 'collector' ? `المجموعة المخصصة: ${groupLabelAr(assignedGroup)}` : '',
      `(بعد الدخول أول مرة يبقى الحساب مثبّتاً على الهاتف تلقائياً)`,
    ].filter(Boolean).join('\n');
    lastCreatedShareText = shareText;

    setStatus(`تم إنشاء حساب «${displayName}» بصلاحية «${roleLabelAr(role)}»${collectorCode ? ` (رمز: ${collectorCode})` : ''} بنجاح.`);
    toast(`تم إنشاء حساب ${displayName}`);

    if (typeof window.openModal === 'function') {
      window.openModal(
        'تم إنشاء حساب الدخول بكلمة السر',
        `<div class="notice" style="margin-bottom:10px">
          احفظ أو أرسل هذه البيانات الآن — <b>كلمة السر لا تُخزَّن بشكل مكشوف</b> داخل قاعدة البيانات لحماية المحطة.
        </div>
        <textarea id="csCreatedCredsBox" readonly rows="6" style="width:100%;font-family:inherit;font-size:13px;line-height:1.7;padding:10px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;color:#0f2c44;margin-bottom:10px">${escHtml(shareText)}</textarea>
        <div class="actions" style="flex-wrap:wrap">
          <button type="button" class="good" onclick="AlmunirCloudSync.copyLastCreatedCreds()">نسخ البيانات للواتساب</button>
          <button type="button" class="secondary" onclick="AlmunirCloudSync.clearLastCreatedCreds();closeModal()">تم الحفظ وإغلاق</button>
        </div>`
      );
    }
  } catch (err) {
    const code = String(err?.code || '');
    if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
      setStatus('يجب تفعيل خيار Email/Password مرة واحدة من لوحة Firebase أولاً.', true);
      openEmailProviderHelpModal();
    } else if (code === 'auth/email-already-in-use') {
      setStatus(
        `الاسم «${displayName}» مستخدم مسبقاً (ربما لحساب محذوف سابقاً). استخدم اسماً أو رقماً جديداً مثل: «${displayName} جديد» أو رمزاً آخر.`,
        true
      );
    } else if (code === 'auth/weak-password') {
      setStatus('كلمة السر ضعيفة — استخدم 6 أحرف أو أرقام على الأقل.', true);
    } else {
      setStatus(friendlyErrorAr(err), true);
    }
  } finally {
    if (secondaryApp) {
      await deleteApp(secondaryApp).catch(() => {});
    }
    isBusy = false;
    renderSyncUI();
  }
}

async function performSignOutNow() {
  const wasCollector = isCollector() || pinnedSession?.role === 'collector';
  isExplicitSignOut = true;
  clearStationListeners();
  activeStationId = '';
  clearPinnedSession(false);
  setMyRole('');
  if (wasCollector) clearCollectorLocalCache();
  userStations = [];
  pendingInvitesDetected = [];
  syncState = 'idle';
  try {
    localStorage.removeItem(LOCAL_ACTIVE_STATION_KEY);
  } catch {
    // ignore
  }
  try {
    if (auth) await signOut(auth);
  } finally {
    currentUser = null;
    isExplicitSignOut = false;
    setStatus('تم تسجيل الخروج. يمكنك إعادة الدخول فوراً بنفس الحساب المسجّل.');
    renderActivityUI();
    renderSyncUI();
  }
}

async function handleSignOut(force = false) {
  const pending = pendingCountForStation();
  if (pending > 0) {
    const msg = `توجد ${pending} عملية (قراءة/تحصيل) محفوظة على هذا الجهاز ولم تُرفع للسحابة بعد. اتصل بالإنترنت واضغط «مزامنة الآن» أولاً قبل تسجيل الخروج حتى لا تفقد البيانات.`;
    setStatus(msg, true);
    if (typeof window.appNotice === 'function') {
      window.appNotice(msg, 'لا يمكن تسجيل الخروج قبل المزامنة');
    }
    return;
  }

  if (force || typeof window.openModal !== 'function') {
    await performSignOutNow();
    return;
  }

  const col = isCollector() || pinnedSession?.role === 'collector';
  const emailLabel = authEmailLower(currentUser) || pinnedSession?.email || '';
  if (col) {
    window.openModal(
      'تسجيل الخروج من حساب المحصّل المثبّت',
      `<div class="notice" style="background:#fef3c7;border-color:#f59e0b;color:#78350f;margin-bottom:10px">
         <b>تنبيه:</b> تسجيل الدخول مثبّت على هذا الهاتف لحساب المحصّل <b class="num">${escHtml(emailLabel)}</b> الممنوح من إدارة المحطة لتسهيل الدخول التلقائي والمزامنة اليومية.
       </div>
       <label style="display:flex;align-items:center;gap:8px;margin:10px 0 14px;font-weight:600;color:#0f2c44">
         <input id="csSignOutConfirmCb" type="checkbox" style="width:auto" onchange="const b=document.getElementById('csSignOutRunBtn');if(b)b.disabled=!this.checked;">
         <span>أؤكد رغبتي في تسجيل الخروج وفك تثبيت الجلسة مؤقتاً على هذا الهاتف</span>
       </label>
       <div class="actions">
         <button id="csSignOutRunBtn" type="button" class="danger" disabled onclick="closeModal();AlmunirCloudSync.confirmSignOutNow()">تأكيد تسجيل الخروج</button>
         <button type="button" class="secondary" onclick="closeModal()">إبقاء الدخول مثبّتاً</button>
       </div>`
    );
  } else {
    window.appConfirm(
      `تسجيل الخروج من الحساب المثبّت (${emailLabel}) على هذا الجهاز؟`,
      () => performSignOutNow(),
      'تأكيد تسجيل الخروج',
      false
    );
  }
}

async function createStationWorkspace(usePrimary = false) {
  if (isBusy || !db || !currentUser || !currentUser.emailVerified) return;
  if (!isBootstrappedAdmin(currentUser)) {
    setStatus('إضافة أو إنشاء محطة جديدة متاح لإدارة المحطة فقط.', true);
    if (typeof window.appNotice === 'function') {
      window.appNotice('إضافة أو إنشاء محطة جديدة متاح لإدارة المحطة فقط. للانضمام، اطلب من الإدارة إضافة بريدك الإلكتروني أولاً.', 'صلاحية محدودة');
    }
    return;
  }
  isBusy = true;
  syncState = 'syncing';
  setStatus('جارٍ إنشاء مساحة المحطة السحابية ورفع البيانات الحالية…');

  try {
    const bridge = window.almunirBackup;
    const raw = bridge?.getRawData ? bridge.getRawData() : { settings: {} };
    const email = authEmailLower(currentUser);
    const displayName = clampRawStr(currentUser.displayName || email.split('@')[0] || '', 120);
    const sid =
      usePrimary && isBootstrappedAdmin(currentUser)
        ? PRIMARY_STATION_ID
        : `st_${currentUser.uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}_${Date.now().toString(36)}`;

    const stFields = sanitizeStationUpdate(raw.settings || {}, currentUser.uid);
    const ts = serverTimestamp();

    const batch = writeBatch(db);
    batch.set(doc(db, 'stations', sid), {
      stationId: sid,
      ownerId: currentUser.uid,
      ownerEmail: email,
      ...stFields,
      createdAt: ts,
      updatedAt: ts,
    });
    batch.set(doc(db, 'stations', sid, 'members', currentUser.uid), {
      uid: currentUser.uid,
      stationId: sid,
      email,
      displayName,
      role: 'owner',
      addedBy: currentUser.uid,
      createdAt: ts,
      updatedAt: ts,
    });
    batch.set(doc(db, 'users', currentUser.uid, 'stations', sid), {
      userId: currentUser.uid,
      stationId: sid,
      stationName: stFields.name,
      role: 'owner',
      joinedAt: ts,
      updatedAt: ts,
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `stations/${sid}`);
    }

    const localMaps = buildLocalNormalizedMaps(sid, currentUser.uid);
    const ops = [];
    if (localMaps) {
      const colNames = [
        'customers',
        'bills',
        'payments',
        'accounts',
        'ledger',
        'energy',
        'solarSystems',
        'solarReadings',
      ];
      for (const colName of colNames) {
        for (const [id, data] of localMaps[colName].entries()) {
          ops.push({
            type: 'set',
            ref: doc(db, 'stations', sid, colName, id),
            path: `stations/${sid}/${colName}/${id}`,
            data: { ...data, updatedAt: serverTimestamp() },
          });
        }
      }
    }
    if (ops.length) {
      setStatus(`تم إنشاء المحطة. جارٍ رفع ${ops.length} سجل محلي إلى السحابة…`);
      await commitOpsChunked(ops);
    }

    await loadUserStations(currentUser);
    await connectToStation(sid);
    setStatus(`تم تفعيل المزامنة السحابية بنجاح${ops.length ? ` ورفع ${ops.length} سجل` : ''}.`);
    toast('تم تفعيل المزامنة السحابية للمحطة بنجاح');
  } catch (err) {
    syncState = 'error';
    setStatus(friendlyErrorAr(err), true);
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

async function joinStationById(rawStationId) {
  if (isBusy || !db || !currentUser || !isAuthorizedAuthUser(currentUser)) return;
  const sid = String(rawStationId ?? $('csJoinStationInput')?.value ?? '').trim();
  if (!sid || !SAFE_ID_RE.test(sid) || sid.length > 128) {
    setStatus('أدخل رمز محطة صحيح (أحرف إنجليزية وأرقام و _ أو - فقط).', true);
    return;
  }

  isBusy = true;
  syncState = 'connecting';
  setStatus(`جارٍ التحقق من صلاحية الوصول للمحطة «${sid}»…`);

  try {
    const existingCheck = await verifyMembership(sid, currentUser);
    if (existingCheck.status === 'ok' && existingCheck.data) {
      await connectToStation(sid);
      setStatus(`تم الاتصال بالمحطة «${sid}» وتثبيت الدخول بنجاح.`);
      toast('تم الاتصال وتثبيت تسجيل الدخول بنجاح');
      return;
    }

    const inv = await probePendingInvite(sid, currentUser);
    if (!inv) {
      syncState = activeStationId ? 'synced' : 'idle';
      setStatus(
        `لا توجد دعوة مفعّلة لبريدك (${currentUser.email}) على المحطة «${sid}». اطلب من مالك المحطة إضافة بريدك أولاً.`,
        true
      );
      return;
    }

    await acceptInviteAtomic(inv, currentUser);
    await loadUserStations(currentUser);
    await connectToStation(sid);
    const input = $('csJoinStationInput');
    if (input) input.value = '';
    clearStationParamFromUrl();
    setStatus(`تم قبول الدعوة والربط بمحطة «${inv.stationName || sid}» بنجاح.`);
    toast(`تم الربط بمحطة «${inv.stationName || sid}»`);
  } catch (err) {
    syncState = activeStationId ? 'synced' : 'error';
    setStatus(friendlyErrorAr(err), true);
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

async function switchStation(sid) {
  if (!sid || sid === activeStationId || isBusy) return;
  isBusy = true;
  try {
    await connectToStation(sid);
    toast('تم التبديل إلى المحطة المحددة');
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

async function inviteEmail(rawEmail, rawRole) {
  if (isBusy || !db || !currentUser || !activeStationId) return;
  if (!canManageStation()) {
    setStatus('إضافة الحسابات متاحة للمالك أو المدير المشارك فقط.', true);
    return;
  }

  const email = String(rawEmail ?? $('csInviteEmail')?.value ?? '').trim().toLowerCase();
  const picked = String(rawRole ?? $('csInviteRole')?.value ?? 'collector');
  const role = ['admin', 'editor', 'collector'].includes(picked) ? picked : 'collector';
  const assignedGroup = role === 'collector' ? normalizeGroupCode($('csInviteGroup')?.value) : '';
  const rawInvLetters = normalizeCollectorCode($('csInviteCode')?.value).replace(/[^A-Z]/g, '').slice(0, 2);
  const collectorCode = rawInvLetters.length === 2 ? rawInvLetters : suggestCollectorCode(role, assignedGroup, email);

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
    setStatus('يرجى إدخال بريد إلكتروني صحيح (مثل example@gmail.com).', true);
    return;
  }
  if (membersList.some((m) => String(m.email || '').toLowerCase() === email)) {
    setStatus('هذا البريد مضاف بالفعل كعضو نشط في المحطة. يمكنك تغيير صلاحيته من القائمة أدناه.', false);
    return;
  }

  isBusy = true;
  setStatus(`جارٍ إضافة دعوة للحساب ${email}…`);

  try {
    const inviteId = await emailToInviteId(email);
    const invPath = `stations/${activeStationId}/invites/${inviteId}`;
    const invRef = doc(db, 'stations', activeStationId, 'invites', inviteId);
    const stationName = clampStr(activeStationDoc?.name, 120, 'المنير');

    let existing = null;
    try {
      const snap = await getDoc(invRef);
      if (snap.exists()) existing = snap.data();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, invPath);
    }

    try {
      if (existing && existing.status === 'accepted') {
        await deleteDoc(invRef);
        await setDoc(invRef, {
          stationId: activeStationId,
          stationName,
          email,
          role,
          assignedGroup,
          collectorCode,
          status: 'pending',
          invitedBy: currentUser.uid,
          acceptedBy: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (existing && existing.status === 'pending') {
        await updateDoc(invRef, {
          role,
          assignedGroup,
          collectorCode,
          stationName,
          updatedAt: serverTimestamp(),
        });
      } else if (existing && existing.status === 'revoked') {
        await updateDoc(invRef, {
          status: 'pending',
          role,
          assignedGroup,
          collectorCode,
          acceptedBy: '',
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(invRef, {
          stationId: activeStationId,
          stationName,
          email,
          role,
          assignedGroup,
          collectorCode,
          status: 'pending',
          invitedBy: currentUser.uid,
          acceptedBy: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, invPath);
    }

    const emailEl = $('csInviteEmail');
    if (emailEl) emailEl.value = '';
    const invCodeEl = $('csInviteCode');
    if (invCodeEl) invCodeEl.value = '';
    const invGrpEl = $('csInviteGroup');
    if (invGrpEl) invGrpEl.value = '';
    setStatus(`تمت إضافة ${email} بصلاحية «${roleLabelAr(role)}»${collectorCode ? ` (رمز: ${collectorCode})` : ''}. عند تسجيل الدخول من الهاتف الآخر سيرتبط تلقائياً.`);
    toast(`تمت دعوة ${email} بنجاح`);
  } catch (err) {
    setStatus(friendlyErrorAr(err), true);
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

async function revokeInvite(inviteId, emailLabel = '') {
  if (isBusy || !db || !activeStationId || !canManageStation()) return;
  const run = async () => {
    isBusy = true;
    const invPath = `stations/${activeStationId}/invites/${inviteId}`;
    try {
      await deleteDoc(doc(db, 'stations', activeStationId, 'invites', inviteId));
      setStatus(`تم إلغاء دعوة ${emailLabel || 'الحساب'}.`);
      toast('تم إلغاء الدعوة');
    } catch (err) {
      setStatus(friendlyErrorAr(err), true);
      try {
        handleFirestoreError(err, OperationType.DELETE, invPath);
      } catch {
        // logged
      }
    } finally {
      isBusy = false;
      renderSyncUI();
    }
  };
  if (typeof window.appConfirm === 'function') {
    window.appConfirm(`إلغاء دعوة ${emailLabel || 'هذا الحساب'}؟`, run, 'إلغاء الدعوة', true);
  } else {
    run();
  }
}

async function updateMemberRole(memberUid, nextRole) {
  if (isBusy || !db || !activeStationId || !canChangeRoles()) return;
  if (!['admin', 'editor', 'collector'].includes(nextRole)) return;
  isBusy = true;
  const path = `stations/${activeStationId}/members/${memberUid}`;
  try {
    await updateDoc(doc(db, 'stations', activeStationId, 'members', memberUid), {
      role: nextRole,
      updatedAt: serverTimestamp(),
    });
    setStatus(`تم تحديث الصلاحية إلى «${roleLabelAr(nextRole)}».`);
    toast(`تم تحديث الصلاحية: ${roleShortAr(nextRole)}`);
  } catch (err) {
    setStatus(friendlyErrorAr(err), true);
    try {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } catch {
      // logged
    }
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

async function updateMemberAssignment(memberUid, nextGroup, nextCode) {
  if (isBusy || !db || !activeStationId || !canManageStation()) return;
  const target = membersList.find((m) => m.uid === memberUid);
  if (!target) return;
  if (target.role === 'owner' && memberUid !== currentUser?.uid && !isBootstrappedAdmin()) return;

  const assignedGroup = normalizeGroupCode(nextGroup);
  const collectorCode = normalizeCollectorCode(nextCode);

  isBusy = true;
  const path = `stations/${activeStationId}/members/${memberUid}`;
  try {
    await updateDoc(doc(db, 'stations', activeStationId, 'members', memberUid), {
      assignedGroup,
      collectorCode,
      updatedAt: serverTimestamp(),
    });
    const label = [
      collectorCode ? `رمز: ${collectorCode}` : '',
      groupLabelAr(assignedGroup),
    ]
      .filter(Boolean)
      .join(' · ');
    setStatus(`تم تحديث تخصيص ${target.displayName || target.email}: ${label}`);
    toast(`تم حفظ التخصيص (${label})`);
  } catch (err) {
    setStatus(friendlyErrorAr(err), true);
    try {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } catch {
      // logged
    }
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

async function removeMember(memberUid, emailLabel = '') {
  if (isBusy || !db || !activeStationId) return;
  const isSelf = memberUid === currentUser?.uid;
  if (isSelf && isCollector()) {
    setStatus('لا يملك المحصّل صلاحية حذف أو مغادرة المحطة.', true);
    if (typeof window.appNotice === 'function') {
      window.appNotice('حذف أو مغادرة المحطة غير متاح للمحصّلين. يمكن لإدارة المحطة فقط تعديل أو إلغاء الصلاحية.', 'صلاحية محدودة');
    }
    return;
  }
  if (!isSelf && !canManageStation()) return;

  const msg = isSelf
    ? 'هل تريد مغادرة هذه المحطة المشتركة؟'
    : `إزالة الحساب ${emailLabel || ''} من المحطة فوراً؟ لن يتمكن من الدخول أو إرسال قراءات وتحصيلات بعد ذلك.`;

  const run = async () => {
    isBusy = true;
    const path = `stations/${activeStationId}/members/${memberUid}`;
    const sid = activeStationId;
    try {
      await deleteDoc(doc(db, 'stations', sid, 'members', memberUid));
      if (isSelf) {
        try {
          await deleteDoc(doc(db, 'users', currentUser.uid, 'stations', sid));
        } catch {
          // ignore
        }
        clearStationListeners();
        activeStationId = '';
        setMyRole('');
        await loadUserStations(currentUser);
        syncState = 'idle';
        setStatus('تمت مغادرة المحطة المشتركة.');
      } else {
        setStatus(`تم إلغاء صلاحية ${emailLabel || 'الحساب'} فوراً.`);
        toast('تمت إزالة الحساب من المحطة');
      }
    } catch (err) {
      setStatus(friendlyErrorAr(err), true);
      try {
        handleFirestoreError(err, OperationType.DELETE, path);
      } catch {
        // logged
      }
    } finally {
      isBusy = false;
      renderSyncUI();
    }
  };

  if (typeof window.appConfirm === 'function') {
    window.appConfirm(msg, run, isSelf ? 'مغادرة المحطة' : 'إزالة حساب', true);
  } else {
    run();
  }
}

function getJoinLink() {
  return getFixedStationLink(activeStationId || PRIMARY_STATION_ID);
}

async function copyJoinLink() {
  const link = getJoinLink();
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(link);
      toast('تم نسخ رابط الربط للهاتف الآخر');
      setStatus(`تم نسخ الرابط: ${link}`);
      return;
    }
  } catch {
    // fallback below
  }
  if (typeof window.openModal === 'function') {
    window.openModal(
      'رابط الربط للهاتف الآخر',
      `<div class="notice">انسخ هذا الرابط وافتحه من الهاتف الآخر ثم سجّل الدخول بحساب Google المضاف:</div>
       <input type="text" readonly value="${escHtml(link)}" onclick="this.select()" style="direction:ltr;text-align:left;margin-bottom:8px">
       <div class="muted" style="margin-bottom:10px">رمز المحطة اليدوي: <b class="num">${escHtml(activeStationId)}</b></div>
       <div class="actions"><button type="button" class="secondary" onclick="closeModal()">إغلاق</button></div>`
    );
  } else {
    setStatus(link);
  }
}

async function shareJoinLink() {
  const link = getJoinLink();
  if (navigator.share) {
    try {
      await navigator.share({
        title: `المنير — ${activeStationDoc?.name || 'مشاركة المحطة'}`,
        text: `افتح الرابط وسجّل الدخول بحساب Google المضاف للمزامنة مع المحطة (الرمز: ${activeStationId})`,
        url: link,
      });
      return;
    } catch {
      // fallback
    }
  }
  await copyJoinLink();
}

async function pushAllLocalNow() {
  if (!activeStationId || !currentUser) {
    setStatus('سجّل الدخول واربط محطة أولاً.', true);
    return;
  }
  await pushLocalDiff(true);
}

function openPanel(subTab = 'sync') {
  if (typeof window.show === 'function') window.show('settings');
  if (typeof window.setSettingsTab === 'function') window.setSettingsTab(subTab);
  const targetId = subTab === 'activity' ? 'cloudActivitySection' : 'cloudSyncSection';
  setTimeout(() => {
    document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 50);
}

// ── Live Activity Log UI Renderer (Owner / Admin) ──
function formatEventTime(ev) {
  const iso = ev.clientAt || '';
  const serverDate = ev.createdAt?.toDate ? ev.createdAt.toDate() : null;
  const d = iso ? new Date(iso) : serverDate;
  if (!d || Number.isNaN(d.getTime())) return ev.date || '—';
  const timeStr = d.toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' });
  // Note if recorded offline and synced later (> 3 minutes difference)
  let offlineTag = '';
  if (serverDate && iso) {
    const diffMin = Math.round((serverDate.getTime() - d.getTime()) / 60000);
    if (diffMin >= 3) {
      offlineTag = ` <span class="muted" style="font-size:10.5px">(رُفع بعد ${diffMin} د)</span>`;
    }
  }
  return `<span class="num">${escHtml(ev.date || '')} ${escHtml(timeStr)}</span>${offlineTag}`;
}

function renderActivityUI() {
  const isAdmin = Boolean(currentUser && activeStationId && canManageStation());
  const tabBtn = document.querySelector('.settings-tabs button[data-settab="activity"]');
  const secEl = $('cloudActivitySection');
  if (tabBtn) tabBtn.style.display = isAdmin ? '' : 'none';
  if (secEl && !isAdmin) secEl.style.display = 'none';

  const today = localDayStr();
  const todayList = activityList.filter((ev) => ev.date === today);
  const todayCollect = todayList.filter((ev) => ev.action === 'payment');
  const todayReads = todayList.filter((ev) => ev.action === 'reading');
  const todayCollectSum = todayCollect.reduce((s, e) => s + (Number(e.amount) || 0), 0);

  // Subtle badge on Cash page for owner/admin
  const liveBtn = $('ownerActivityQuickBtn');
  if (liveBtn) {
    liveBtn.style.display = isAdmin ? '' : 'none';
    liveBtn.textContent = todayList.length
      ? `سجل المحصّلين اليوم (${todayList.length})`
      : 'سجل المحصّلين المباشر';
  }

  if (!isAdmin) return;

  const typeFilter = $('csActTypeFilter')?.value || 'all';
  const dateFilter = $('csActDateFilter')?.value || 'today';
  const actorFilter = $('csActActorFilter')?.value || 'all';

  // Populate actor filter options preserving selection
  const actorSel = $('csActActorFilter');
  if (actorSel) {
    const actors = new Map();
    for (const ev of activityList) {
      if (ev.actorEmail && !actors.has(ev.actorEmail)) {
        actors.set(ev.actorEmail, `${ev.actorName || ev.actorEmail} (${roleShortAr(ev.actorRole)})`);
      }
    }
    const prevVal = actorSel.value || 'all';
    actorSel.innerHTML =
      '<option value="all">جميع المستخدمين</option>' +
      Array.from(actors.entries())
        .map(([em, lbl]) => `<option value="${escHtml(em)}" ${em === prevVal ? 'selected' : ''}>${escHtml(lbl)}</option>`)
        .join('');
  }

  const filtered = activityList.filter((ev) => {
    if (typeFilter !== 'all' && ev.action !== typeFilter) return false;
    if (dateFilter === 'today' && ev.date !== today) return false;
    if (actorFilter !== 'all' && ev.actorEmail !== actorFilter) return false;
    return true;
  });

  const statsEl = $('csActivityStats');
  if (statsEl) {
    const filtPaySum = filtered
      .filter((e) => e.action === 'payment')
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const filtReadCount = filtered.filter((e) => e.action === 'reading').length;
    statsEl.innerHTML = `
      <div class="cs-meta-item"><small>تحصيل اليوم (${todayCollect.length} سند)</small><b class="green">${moneyAr(todayCollectSum)}</b></div>
      <div class="cs-meta-item"><small>قراءات اليوم</small><b class="blue">${todayReads.length} قراءة</b></div>
      <div class="cs-meta-item"><small>تحصيل ضمن التصفية</small><b class="green">${moneyAr(filtPaySum)}</b></div>
      <div class="cs-meta-item"><small>إجمالي العمليات المعروضة</small><b>${filtered.length} (${filtReadCount} قراءة)</b></div>
    `;
  }

  const listEl = $('csActivityList');
  if (!listEl) return;
  if (!filtered.length) {
    listEl.innerHTML = '<div class="empty">لا توجد عمليات مسجلة مطابقة للتصفية الحالية. أي قراءة أو تحصيل يجريه المحصّل سيظهر هنا فور اتصاله بالإنترنت.</div>';
    return;
  }

  const rowsHtml = filtered
    .map((ev) => {
      const tone =
        ev.action === 'payment'
          ? 'green'
          : ev.action === 'reading'
          ? 'blue'
          : 'red';
      return `<tr>
        <td>${formatEventTime(ev)}</td>
        <td><b>${escHtml(ev.actorName || ev.actorEmail)}</b><div class="muted" style="font-size:10.5px">${escHtml(roleShortAr(ev.actorRole))}</div></td>
        <td><b class="${tone}">${escHtml(actionLabelAr(ev.action))}</b></td>
        <td>${escHtml(ev.customerName || '—')}</td>
        <td class="num">${escHtml(ev.refNo || '—')}</td>
        <td class="num"><b class="${tone}">${moneyAr(ev.amount)}</b></td>
        <td>${escHtml(ev.summary || '—')}</td>
      </tr>`;
    })
    .join('');

  listEl.innerHTML = `<div class="tablewrap"><table>
    <thead><tr><th>الوقت</th><th>المستخدم</th><th>العملية</th><th>المشترك</th><th>المرجع</th><th>المبلغ</th><th>التفاصيل</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table></div>`;
}

// ── Main Sync Panel UI Renderer ──
function renderHeaderButton() {
  const btn = $('headerSyncBtn');
  if (!btn) return;
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  const pending = pendingCountForStation(activeStationId || pinnedSession?.stationId || '');
  if (!online) {
    btn.textContent = pending
      ? `أوفلاين (${pending} معلّقة)`
      : (pinnedSession ? 'مثبّت · أوفلاين' : 'محلي (أوفلاين)');
    btn.dataset.state = 'offline';
  } else if (currentUser && activeStationId) {
    if (syncState === 'syncing' || syncState === 'connecting') {
      btn.textContent = 'جارٍ المزامنة…';
      btn.dataset.state = 'syncing';
    } else if (syncState === 'error') {
      btn.textContent = 'تنبيه مزامنة';
      btn.dataset.state = 'error';
    } else {
      btn.textContent = isCollector() ? 'متصل · محصّل' : 'متصل · مزامنة';
      btn.dataset.state = 'synced';
    }
  } else if (pinnedSession && pinnedSession.stationId) {
    btn.textContent = pending ? `مثبّت (${pending} معلّقة)` : 'دخول مثبّت';
    btn.dataset.state = 'syncing';
  } else if (currentUser) {
    btn.textContent = 'اختر محطة';
    btn.dataset.state = 'idle';
  } else {
    btn.textContent = 'مزامنة الأجهزة';
    btn.dataset.state = 'idle';
  }
}

function renderSyncUI() {
  renderHeaderButton();
  renderPendingQueueBadge();

  const stateEl = $('csStatusBadge');
  const msgEl = $('csStatusMsg');
  const signedOutEl = $('csSignedOutBox');
  const noStationEl = $('csNoStationBox');
  const connectedEl = $('csConnectedBox');
  const adminCreateBtn = $('csCreatePrimaryBtn');
  const createNewBtn = $('csCreateNewStationBtn');
  const noStationHint = $('csNonAdminCreateHint');
  const signedInEmailNoSt = $('csSignedInEmailNoSt');
  const stationNameEl = $('csStationName');
  const stationIdEl = $('csStationIdCode');
  const userEmailEl = $('csUserEmail');
  const userRoleEl = $('csUserRole');
  const lastSyncEl = $('csLastSyncLabel');
  const switcherWrap = $('csSwitcherWrap');
  const switcherSel = $('csStationSelect');
  const teamBox = $('csTeamManageBox');
  const membersWrap = $('csMembersWrap');
  const membersEl = $('csMembersList');
  const invitesWrap = $('csInvitesWrap');
  const invitesEl = $('csInvitesList');
  const shareBtns = document.querySelectorAll('[data-cs-share-btn]');
  const signInBtn = $('csSignInBtn');
  const leaveBtn = $('csLeaveStationBtn');
  const pendingWrap = $('csPendingDetectedWrap');

  if (signInBtn) signInBtn.disabled = isSigningIn;

  if (stateEl) {
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!online) {
      stateEl.textContent = 'غير متصل بالإنترنت — العمل محفوظ محلياً';
      stateEl.style.color = '#b45309';
    } else if (currentUser && activeStationId) {
      if (syncState === 'syncing' || syncState === 'connecting') {
        stateEl.textContent = 'جارٍ مزامنة البيانات…';
        stateEl.style.color = '#156589';
      } else if (syncState === 'error') {
        stateEl.textContent = 'تعذر تحديث المزامنة';
        stateEl.style.color = '#b42318';
      } else {
        stateEl.textContent = 'المزامنة السحابية مفعّلة وفورية';
        stateEl.style.color = '#0f7653';
      }
    } else if (currentUser) {
      stateEl.textContent = 'تم تسجيل الدخول — بانتظار ربط محطة';
      stateEl.style.color = '#156589';
    } else {
      stateEl.textContent = 'وضع محلي (دون حساب)';
      stateEl.style.color = '#5b6b7a';
    }
  }

  if (msgEl) {
    msgEl.textContent = statusMessage;
    msgEl.style.color = statusIsError ? '#b42318' : '#33485c';
    msgEl.style.display = statusMessage ? 'block' : 'none';
  }

  const hasPinnedOffline = Boolean(pinnedSession && pinnedSession.stationId && (!currentUser || !activeStationId));
  const isSignedIn = Boolean(currentUser || hasPinnedOffline);
  const isConnected = Boolean((currentUser && activeStationId) || hasPinnedOffline);

  if (signedOutEl) signedOutEl.style.display = !isSignedIn ? 'block' : 'none';
  if (noStationEl) noStationEl.style.display = isSignedIn && !isConnected ? 'block' : 'none';
  if (connectedEl) connectedEl.style.display = isConnected ? 'block' : 'none';

  const lastHintBox = $('csLastAccountHint');
  const lastEmail = readLastEmail();
  if (lastHintBox) {
    if (!isSignedIn && lastEmail && !isStaffEmail(lastEmail)) {
      lastHintBox.style.display = 'flex';
      const emEl = $('csLastEmailLabel');
      if (emEl) emEl.textContent = lastEmail;
    } else {
      lastHintBox.style.display = 'none';
    }
  }
  const staffUserInput = $('csStaffUser');
  if (!isSignedIn && staffUserInput && !staffUserInput.value) {
    const lastStaff = readLastStaffName();
    if (lastStaff) staffUserInput.value = lastStaff;
  }
  renderUnifiedLoginGate();

  const pinnedBadge = $('csPinnedBadge');
  if (pinnedBadge) {
    pinnedBadge.style.display = isConnected ? 'inline-flex' : 'none';
  }

  if (signedInEmailNoSt && currentUser) {
    signedInEmailNoSt.textContent = currentUser.email || '';
  }
  const isOwnerAdmin = isBootstrappedAdmin(currentUser);
  if (adminCreateBtn) {
    adminCreateBtn.style.display = isOwnerAdmin ? '' : 'none';
  }
  if (createNewBtn) {
    createNewBtn.style.display = isOwnerAdmin ? '' : 'none';
  }
  if (noStationHint) {
    noStationHint.style.display = !isOwnerAdmin ? 'block' : 'none';
  }

  if (pendingWrap) {
    if (pendingInvitesDetected.length && !isConnected) {
      pendingWrap.style.display = 'block';
      pendingWrap.innerHTML = pendingInvitesDetected
        .map(
          (inv) => `<div class="notice" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <span>لديك دعوة معلّقة لمحطة <b>${escHtml(inv.stationName || inv.stationId)}</b> بصلاحية <b>${escHtml(roleLabelAr(inv.role))}</b>.</span>
            <button type="button" class="good small" data-cs-accept="${escHtml(inv.stationId)}">قبول الدعوة والربط</button>
          </div>`
        )
        .join('');
    } else {
      pendingWrap.style.display = 'none';
      pendingWrap.innerHTML = '';
    }
  }

  if (isConnected) {
    const shownStationName = activeStationDoc?.name || pinnedSession?.stationName || 'المنير';
    const shownStationId = activeStationId || pinnedSession?.stationId || '—';
    const shownEmail = currentUser?.email || pinnedSession?.email || '';
    const shownDisplayName = pinnedSession?.displayName || currentUser?.displayName || '';
    const shownRole = myRole || pinnedSession?.role || '';
    const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (stationNameEl) stationNameEl.textContent = shownStationName;
    if (stationIdEl) stationIdEl.textContent = shownStationId;
    if (userEmailEl) userEmailEl.textContent = formatUserIdentity(shownEmail, shownDisplayName);
    if (userRoleEl) userRoleEl.textContent = roleLabelAr(shownRole);
    const fixedLinkIn = $('csFixedStationLinkInput');
    if (fixedLinkIn) fixedLinkIn.value = getFixedStationLink(shownStationId);
    if (lastSyncEl) {
      if (currentUser && activeStationId) {
        lastSyncEl.textContent = lastSyncAt ? `آخر مزامنة: ${lastSyncAt}` : 'جارٍ الاتصال…';
      } else if (!isOnlineNow) {
        lastSyncEl.textContent = 'جلسة مثبّتة (أوفلاين — ستتزامن تلقائياً)';
      } else {
        lastSyncEl.textContent = 'جارٍ استعادة الجلسة المثبّتة…';
      }
    }

    shareBtns.forEach((b) => {
      b.style.display = canManageStation() && currentUser && activeStationId ? '' : 'none';
    });

    if (switcherWrap && switcherSel) {
      if (!isCollector() && userStations.length > 1) {
        switcherWrap.style.display = 'block';
        switcherSel.innerHTML = userStations
          .map(
            (s) =>
              `<option value="${escHtml(s.stationId)}" ${s.stationId === activeStationId ? 'selected' : ''}>${escHtml(s.stationName || s.stationId)} (${escHtml(roleShortAr(s.role))})</option>`
          )
          .join('');
      } else {
        switcherWrap.style.display = 'none';
      }
    }

    if (leaveBtn) {
      leaveBtn.style.display = myRole && myRole !== 'owner' && !isCollector() ? '' : 'none';
    }

    if (teamBox) {
      teamBox.style.display = canManageStation() ? 'block' : 'none';
    }

    if (membersWrap) {
      membersWrap.style.display = isCollector() ? 'none' : 'block';
    }

    if (invitesWrap && invitesEl) {
      if (canManageStation() && invitesList.length) {
        invitesWrap.style.display = 'block';
        invitesEl.innerHTML = invitesList
          .map((inv) => {
            const iGrp = normalizeGroupCode(inv.assignedGroup);
            const iCode = normalizeCollectorCode(inv.collectorCode);
            const extra = [
              iCode ? `رمز: ${iCode}` : '',
              iGrp ? `مجموعة ${iGrp}` : '',
            ]
              .filter(Boolean)
              .join(' · ');
            return `<div class="rowline" style="align-items:center;flex-wrap:wrap">
              <div>
                <b class="num">${escHtml(inv.email)}</b>
                <div class="muted">بانتظار تسجيل الدخول · ${escHtml(roleLabelAr(inv.role))}${extra ? ` · <b>${escHtml(extra)}</b>` : ''}</div>
              </div>
              <button type="button" class="small danger" data-cs-revoke-inv="${escHtml(inv.inviteId)}" data-cs-email="${escHtml(inv.email)}">إلغاء الدعوة</button>
            </div>`;
          })
          .join('');
      } else {
        invitesWrap.style.display = 'none';
        invitesEl.innerHTML = '';
      }
    }

    if (membersEl && !isCollector()) {
      if (!membersList.length) {
        membersEl.innerHTML = '<p class="muted">جارٍ تحميل قائمة الحسابات…</p>';
      } else {
        const allowManage = canManageStation();
        const allowRoleChange = canChangeRoles();
        membersEl.innerHTML = membersList
          .map((m) => {
            const isMe = m.uid === currentUser?.uid;
            const isOwner = m.role === 'owner';
            const isStaff = isStaffEmail(m.email);
            const mGrp = normalizeGroupCode(m.assignedGroup);
            const mCodeRaw = normalizeCollectorCode(m.collectorCode);
            const mCode =
              typeof window !== 'undefined' && typeof window.deriveCollectorInitials === 'function'
                ? window.deriveCollectorInitials(m.displayName || m.email, mCodeRaw, '')
                : mCodeRaw;
            const labelForConfirm = isStaff ? (m.displayName || 'حساب موظف') : m.email;
            const canEditAssign = allowManage && (!isOwner || isMe || isBootstrappedAdmin());
            const controls = [];
            if (canEditAssign) {
              controls.push(
                `<input type="text" maxlength="2" value="${escHtml(mCode)}" placeholder="AH" data-cs-code-input="${escHtml(m.uid)}" aria-label="رمز المحصّل (حرفان إنجليزي)" title="حرفان إنجليزي بداية رقم سند التحصيل" oninput="this.value=this.value.replace(/[^a-zA-Z]/g,'').toUpperCase().slice(0,2)" style="width:58px;padding:4px 6px;font-size:11.5px;font-weight:700;direction:ltr;text-align:center;text-transform:uppercase">`
              );
              if (m.role === 'collector') {
                controls.push(
                  `<select class="small" style="width:auto;min-width:104px;padding:4px 6px;font-size:11.5px" data-cs-group-select="${escHtml(m.uid)}" aria-label="المجموعة المخصصة">
                    <option value="" ${!mGrp ? 'selected' : ''}>كل المجموعات</option>
                    <option value="1" ${mGrp === '1' ? 'selected' : ''}>مجموعة 1</option>
                    <option value="2" ${mGrp === '2' ? 'selected' : ''}>مجموعة 2</option>
                    <option value="3" ${mGrp === '3' ? 'selected' : ''}>مجموعة 3</option>
                    <option value="4" ${mGrp === '4' ? 'selected' : ''}>مجموعة 4</option>
                  </select>`
                );
              }
              controls.push(
                `<button type="button" class="small secondary" data-cs-save-assign="${escHtml(m.uid)}" title="حفظ الرمز والمجموعة">حفظ</button>`
              );
            }
            if (allowRoleChange && !isOwner && !isMe) {
              controls.push(
                `<select class="small" style="width:auto;min-width:140px;padding:4px 6px;font-size:11.5px" data-cs-role-select="${escHtml(m.uid)}" aria-label="تغيير الصلاحية">
                  <option value="collector" ${m.role === 'collector' ? 'selected' : ''}>متحصّل (محدود)</option>
                  <option value="editor" ${m.role === 'editor' ? 'selected' : ''}>محاسب / مشرف</option>
                  <option value="admin" ${m.role === 'admin' ? 'selected' : ''}>مدير مشارك</option>
                </select>`
              );
            }
            if (allowManage && !isOwner && !isMe) {
              controls.push(
                `<button type="button" class="small danger" data-cs-remove-uid="${escHtml(m.uid)}" data-cs-email="${escHtml(labelForConfirm)}">إزالة</button>`
              );
            }
            const subIdentity = isStaff
              ? `<span style="color:#0f7653;font-weight:600">دخول بكلمة سر</span>`
              : `<span class="num">${escHtml(m.email)}</span>`;
            const badges = [
              mCode ? `<span class="code-chip num">${escHtml(mCode)}</span>` : '',
              m.role === 'collector'
                ? `<span class="grp-chip ${mGrp ? `g-${mGrp}` : ''}">${escHtml(groupLabelAr(mGrp))}</span>`
                : '',
            ]
              .filter(Boolean)
              .join(' ');
            return `<div class="rowline" style="align-items:center;flex-wrap:wrap;gap:8px">
              <div>
                <b>${escHtml(m.displayName || m.email)}${isMe ? ' (أنت)' : ''}</b> ${badges}
                <div class="muted">${subIdentity} · ${escHtml(roleLabelAr(m.role))}</div>
              </div>
              ${controls.length ? `<div class="actions" style="align-items:center;gap:5px">${controls.join('')}</div>` : ''}
            </div>`;
          })
          .join('');
      }
    }
  }
}

// ── Startup Connection Validation ──
async function testConnection() {
  if (!db || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && (error.message.includes('the client is offline') || error.code === 'unavailable')) {
      const cfg = loadedFirebaseConfig;
      if (cfg?.projectId && cfg?.apiKey) {
        const dbId = encodeURIComponent(cfg.firestoreDatabaseId || '(default)');
        const probeUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${dbId}/documents/test/connection?key=${encodeURIComponent(cfg.apiKey)}`;
        try {
          const r = await fetch(probeUrl, { method: 'GET', cache: 'no-store' });
          if (r.status === 404 || r.status === 400) {
            console.error('Please check your Firebase configuration.');
            return;
          }
        } catch {
          // Network cannot reach Firestore right now; stay cleanly in offline mode
        }
      }
      if (!activeStationId && syncState !== 'synced') {
        syncState = 'offline';
        renderSyncUI();
      }
      scheduleAutoReconnect();
    }
  }
}

function bindEvents() {
  const container = $('cloudSyncSection');
  if (container && !container.dataset.bound) {
    container.dataset.bound = '1';
    container.addEventListener('click', (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;

      const revBtn = target.closest('[data-cs-revoke-inv]');
      if (revBtn) {
        revokeInvite(
          revBtn.getAttribute('data-cs-revoke-inv') || '',
          revBtn.getAttribute('data-cs-email') || ''
        );
        return;
      }
      const remBtn = target.closest('[data-cs-remove-uid]');
      if (remBtn) {
        removeMember(
          remBtn.getAttribute('data-cs-remove-uid') || '',
          remBtn.getAttribute('data-cs-email') || ''
        );
        return;
      }
      const saveAssignBtn = target.closest('[data-cs-save-assign]');
      if (saveAssignBtn) {
        const uid = saveAssignBtn.getAttribute('data-cs-save-assign') || '';
        const row = saveAssignBtn.closest('.rowline');
        const codeEl = row?.querySelector(`[data-cs-code-input="${CSS.escape(uid)}"]`);
        const grpEl = row?.querySelector(`[data-cs-group-select="${CSS.escape(uid)}"]`);
        updateMemberAssignment(uid, grpEl ? grpEl.value : '', codeEl ? codeEl.value : '');
        return;
      }
      const accBtn = target.closest('[data-cs-accept]');
      if (accBtn) {
        joinStationById(accBtn.getAttribute('data-cs-accept') || '');
      }
    });

    container.addEventListener('change', (e) => {
      const target = e.target;
      if (!(target instanceof HTMLSelectElement)) return;
      const uid = target.getAttribute('data-cs-role-select');
      if (uid) {
        updateMemberRole(uid, target.value);
        return;
      }
      const grpUid = target.getAttribute('data-cs-group-select');
      if (grpUid) {
        const row = target.closest('.rowline');
        const codeEl = row?.querySelector(`[data-cs-code-input="${CSS.escape(grpUid)}"]`);
        const curCode = codeEl ? codeEl.value : '';
        updateMemberAssignment(grpUid, target.value, curCode || (target.value ? `M${target.value}` : ''));
      }
    });
  }

  ['csActTypeFilter', 'csActDateFilter', 'csActActorFilter'].forEach((id) => {
    const el = $(id);
    if (el && !el.dataset.bound) {
      el.dataset.bound = '1';
      el.addEventListener('change', renderActivityUI);
    }
  });
}

async function initCloudSync() {
  bindEvents();
  if (myRole && typeof window.applyRoleUI === 'function') {
    window.applyRoleUI(myRole);
  }
  renderSyncUI();
  renderActivityUI();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    syncState = 'offline';
    renderSyncUI();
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
      saveCachedFirebaseConfig(firebaseConfig);
    } else {
      let res = await fetch('/api/firebase-config').catch(() => null);
      if (res && res.status === 503) {
        firebaseConfig = readCachedFirebaseConfig();
        if (!firebaseConfig) {
          syncState = 'offline';
          renderSyncUI();
          return;
        }
      } else {
        if (!res || !res.ok) {
          res = await fetch('./firebase-config.json').catch(() => null);
        }
        if (res && res.ok) {
          firebaseConfig = await res.json();
          saveCachedFirebaseConfig(firebaseConfig);
        } else {
          firebaseConfig = readCachedFirebaseConfig();
        }
      }
    }
    if (!firebaseConfig?.apiKey || !firebaseConfig?.projectId) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        syncState = 'offline';
        renderSyncUI();
        return;
      }
      throw new Error('تعذر تحميل إعدادات الاتصال السحابي');
    }

    loadedFirebaseConfig = firebaseConfig;
    firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(firebaseApp);
    await ensureAuthPersistence();
    db = createResilientFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
    googleProvider = new GoogleAuthProvider();

    testConnection();

    onAuthStateChanged(auth, (user) => {
      authStateResolved = true;
      if (user) {
        handleSignedInUser(user);
      } else {
        clearAutoReconnect();
        const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
        clearStationListeners();
        currentUser = null;
        activeStationId = '';
        userStations = [];
        pendingInvitesDetected = [];
        if (offlineNow && pinnedSession && !isExplicitSignOut) {
          // Stay in pinned offline mode without kicking the collector out
          syncState = 'offline';
          renderSyncUI();
          return;
        }
        if (!isExplicitSignOut && pinnedSession) {
          // Browser cleared token (e.g. cookies cleared); keep last identity for quick restore
          const wasCol = pinnedSession.role === 'collector';
          const label = formatUserIdentity(pinnedSession.email, pinnedSession.displayName);
          clearPinnedSession(false);
          setMyRole('');
          if (wasCol) clearCollectorLocalCache();
          setStatus(`انتهت صلاحية جلسة المتصفح للحساب (${label}). أعد تسجيل الدخول للاستئناف فوراً.`, false);
        } else {
          setMyRole('');
        }
        syncState = 'idle';
        renderActivityUI();
        renderSyncUI();
      }
    });

    const urlStation = getStationParamFromUrl();
    if (urlStation) {
      savePendingStationParam(urlStation);
    }
    const pendingSt = urlStation || readPendingStationParam() || PRIMARY_STATION_ID;
    if (urlStation && !auth.currentUser && !pinnedSession) {
      setStatus(`جاهز للربط بالمحطة «${pendingSt}» — تسجيل الدخول اختياري ويمكنك إتمامه في أي وقت للمزامنة السحابية.`);
    }

    try {
      await getRedirectResult(auth);
    } catch {
      // ignore
    }
  } catch (err) {
    console.warn('Cloud sync init error:', err?.message || err);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      syncState = 'offline';
    } else if (pinnedSession) {
      syncState = 'offline';
      setStatus('تم الاحتفاظ بالجلسة المثبّتة محلياً — ستتم إعادة المزامنة فور استقرار الاتصال.', false);
    } else {
      syncState = 'error';
      setStatus('تعذر تهيئة المزامنة السحابية حالياً. التطبيق يعمل محلياً بشكل طبيعي.', false);
    }
    renderSyncUI();
  }
}

function ensureInitialized() {
  if (!initPromise) {
    initPromise = initCloudSync();
  }
  return initPromise;
}

function tryReconnectIfNeeded() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (!auth) {
    initPromise = null;
    ensureInitialized();
  } else if (auth.currentUser && !activeStationId) {
    handleSignedInUser(auth.currentUser);
  } else if (activeStationId) {
    flushOfflineQueue().then(() => {
      if (!isCollector()) pushLocalDiff(false);
    });
  } else {
    renderSyncUI();
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    tryReconnectIfNeeded();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      tryReconnectIfNeeded();
    }
  });

  window.addEventListener('offline', () => {
    syncState = 'offline';
    renderSyncUI();
  });

  window.AlmunirCloudSync = {
    signIn,
    signInWithPassword,
    createStaffPasswordAccount,
    copyLastCreatedCreds,
    clearLastCreatedCreds: () => {
      lastCreatedShareText = '';
    },
    openLoginGate,
    dismissLoginGate,
    openEmailProviderHelpModal,
    signInWithSavedAccount: () => signIn({ selectAccount: false }),
    signInSwitchAccount: () => signIn({ selectAccount: true }),
    signOut: () => handleSignOut(false),
    confirmSignOutNow: () => performSignOutNow(),
    createPrimaryStation: () => createStationWorkspace(true),
    createNewStation: () => createStationWorkspace(false),
    joinStationById,
    switchStation,
    inviteEmail,
    revokeInvite,
    updateMemberRole,
    updateMemberAssignment,
    removeMember,
    leaveStation: () => {
      if (currentUser?.uid) removeMember(currentUser.uid, currentUser.email || '');
    },
    pushAllLocalNow,
    flushOfflineQueue,
    recordFieldOperation: enqueueFieldOperation,
    copyJoinLink,
    shareJoinLink,
    getFixedStationLink,
    notifyLocalChange: schedulePush,
    openPanel,
    openActivityLog: () => openPanel('activity'),
    renderActivityUI,
    isConnected: () => Boolean(currentUser && activeStationId),
    hasPinnedSession: () => Boolean(pinnedSession && pinnedSession.stationId),
    getActiveStationId: () => activeStationId || pinnedSession?.stationId || '',
    getRole: () => myRole || pinnedSession?.role || '',
    getAssignedGroup: () => normalizeGroupCode(myAssignedGroup || pinnedSession?.assignedGroup || ''),
    getCollectorCode: () => normalizeCollectorCode(myCollectorCode || pinnedSession?.collectorCode || ''),
    getUserUid: () => currentUser?.uid || pinnedSession?.uid || '',
    getMembersList: () =>
      (membersList || []).map((m) => ({
        uid: m.uid || m.id || '',
        displayName: m.displayName || '',
        email: m.email || '',
        role: m.role || '',
        assignedGroup: normalizeGroupCode(m.assignedGroup),
        collectorCode: normalizeCollectorCode(m.collectorCode),
      })),
    isCollector,
    canManageStation,
    getUserDisplayName: () =>
      pinnedSession?.displayName ||
      currentUser?.displayName ||
      (isStaffEmail(authEmailLower(currentUser)) ? readLastStaffName() : authEmailLower(currentUser).split('@')[0]) ||
      (pinnedSession?.email && !isStaffEmail(pinnedSession.email) ? pinnedSession.email.split('@')[0] : ''),
    getUserEmail: () => authEmailLower(currentUser) || pinnedSession?.email || '',
    getPendingCount: () => pendingCountForStation(),
  };

  ensureInitialized();
}

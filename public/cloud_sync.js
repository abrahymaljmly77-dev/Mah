import {
  initializeApp,
  getApps,
  getApp,
  deleteApp,
} from './vendor/firebase/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  setPersistence,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  inMemoryPersistence,
  signInWithPopup,
  signInWithRedirect,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  linkWithCredential,
  updatePassword,
  sendPasswordResetEmail,
  updateProfile,
  getRedirectResult,
  onAuthStateChanged,
  signOut,
} from './vendor/firebase/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  setLogLevel,
  enableNetwork,
  disableNetwork,
  doc,
  collection,
  query,
  where,
  limit,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  writeBatch,
  serverTimestamp,
} from './vendor/firebase/firebase-firestore.js';

const BOOTSTRAP_ADMIN_EMAIL = 'abrahymaljmly77@gmail.com';
const PRIMARY_STATION_ID = 'almunir_main';
const LOCAL_ACTIVE_STATION_KEY = 'almunir_active_station_id_v1';
const LOCAL_LAST_ROLE_KEY = 'almunir_last_role_v1';
const LOCAL_OFFLINE_QUEUE_KEY = 'almunir_offline_queue_v1';
const LOCAL_OFFLINE_DIRTY_KEY = 'almunir_offline_dirty_v1';
const LOCAL_SYNCED_HASHES_KEY = 'almunir_synced_hashes_v1';
const LOCAL_REST_AUTH_KEY = 'almunir_rest_auth_v1';
const LOCAL_PINNED_SESSION_KEY = 'almunir_pinned_session_v1';
const LOCAL_LAST_EMAIL_KEY = 'almunir_last_email_v1';
const LOCAL_FIREBASE_CFG_KEY = 'almunir_firebase_cfg_v1';
const LOCAL_PENDING_STATION_KEY = 'almunir_pending_station_v1';
const LOCAL_LAST_STAFF_NAME_KEY = 'almunir_last_staff_name_v1';
const STAFF_EMAIL_DOMAIN = 'almunir-staff.app';
const STAFF_EMAIL_RE = /^st_[0-9a-f]{24}@almunir-staff\.app$/;
const FIREBASE_AUTH_PROVIDERS_URL =
  'https://console.firebase.google.com/project/gen-lang-client-0406012233/authentication/providers';
const FIREBASE_AUTH_DOMAINS_URL =
  'https://console.firebase.google.com/project/gen-lang-client-0406012233/authentication/settings';
const SAFE_ID_RE = /^[a-zA-Z0-9_\-]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BATCH_LIMIT = 80;
const PUSH_DEBOUNCE_MS = 900;

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

const DEFAULT_FIREBASE_CONFIG = Object.freeze({
  projectId: 'gen-lang-client-0406012233',
  appId: '1:115441088237:web:b17c56f9136dd5fe6abee4',
  apiKey: 'AIzaSyCGZzygC_0mDTvMmgWcpU3R741PL5yALXw',
  authDomain: 'gen-lang-client-0406012233.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-mah-261907b5-fa05-422e-ac9f-ae3ebe0d1a5a',
  storageBucket: 'gen-lang-client-0406012233.firebasestorage.app',
  messagingSenderId: '115441088237',
  measurementId: '',
  oAuthClientId: '115441088237-faab8jo4bag8nlqohll4sce72ft9gplt.apps.googleusercontent.com',
  recaptchaSiteKey: '',
});

let firebaseApp = null;
let loadedFirebaseConfig = null;
let auth = null;
let db = null;
let googleProvider = null;
let initPromise = null;
let authStateResolved = false;
let loginGateDismissed = false;
let unauthGateMessage = '';
let lastCreatedShareText = '';
let activeHandleUserSeq = 0;

let currentUser = null;
let isSigningIn = false;
let isBusy = false;
let isApplyingRemote = false;
let wipeInProgress = false;
let pinnedSession = readPinnedSession();
let activeStationId = (() => {
  try { return localStorage.getItem(LOCAL_ACTIVE_STATION_KEY) || ''; } catch { return ''; }
})() || pinnedSession?.stationId || '';
let activeStationDoc = null;
let autoPublishedBuild = 0;
let pendingLoginToastName = '';
const UPD_MUTED_BUILD_KEY = 'almunir_upd_muted_build_v1';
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
let applyRemoteTimer = null;
let baselineWriteTimer = null;
let activityRenderTimer = null;
let reconnectTimer = null;
let reconnectAttempts = 0;
let pushInFlight = false;
let pushQueued = false;
let flushInFlight = false;
let offlineMergePushedThisConnect = false;
let recentlyFlushedQueueCustomerIds = new Set();
let initialLoadFlags = {};
let remoteCollections = {
  customers: new Map(),
  bills: new Map(),
  payments: new Map(),
  accounts: new Map(),
  ledger: new Map(),
  currencies: new Map(),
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
  currencies: new Map(),
  energy: new Map(),
  solarSystems: new Map(),
  solarReadings: new Map(),
};
let lastSyncAt = '';
let statusMessage = '';
let statusIsError = false;
let syncState = 'idle'; // 'idle' | 'connecting' | 'syncing' | 'synced' | 'offline' | 'error'
let firestoreNetworkDisabled = false;
let firestorePoisoned = false;
let firestoreNetToggleChain = Promise.resolve();
let activeConnectSeq = 0;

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

function normalizeCustomerStatus(v) {
  return String(v ?? '').trim() === 'suspended' ? 'suspended' : 'active';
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

function getUsedCollectorCodes(excludeUid = '') {
  const used = new Set();
  for (const m of (membersList || [])) {
    if (!m || m.status === 'disabled') continue;
    if (excludeUid && m.uid === excludeUid) continue;
    const c = normalizeCollectorCode(m.collectorCode).replace(/[^A-Z]/g, '').slice(0, 2);
    if (c.length === 2) used.add(c);
  }
  for (const inv of (invitesList || [])) {
    if (!inv || inv.status === 'revoked') continue;
    const c = normalizeCollectorCode(inv.collectorCode).replace(/[^A-Z]/g, '').slice(0, 2);
    if (c.length === 2) used.add(c);
  }
  return used;
}

function suggestCollectorCode(role, assignedGroup, nameOrEmail = '', excludeUid = '') {
  const used = getUsedCollectorCodes(excludeUid);
  const candidates = [];
  const pushCand = (raw) => {
    const c = String(raw || '').replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 2);
    if (c.length === 2 && !candidates.includes(c)) candidates.push(c);
  };

  if (typeof window !== 'undefined' && typeof window.deriveCollectorInitials === 'function' && String(nameOrEmail || '').trim()) {
    pushCand(window.deriveCollectorInitials(nameOrEmail, '', role === 'collector' ? 'CL' : (role === 'editor' ? 'AC' : 'AD')));
  }
  const letters = String(nameOrEmail || '')
    .split('@')[0]
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase();
  if (letters.length >= 2) pushCand(letters.slice(0, 2));

  // If the name produced a lead letter, try pairing it with A..Z before generic role defaults
  const nameLead = String(nameOrEmail || '').trim() ? (candidates[0]?.[0] || '') : '';
  if (nameLead) {
    for (let i = 0; i < 26; i++) {
      pushCand(nameLead + String.fromCharCode(65 + i));
    }
  }

  const grp = normalizeGroupCode(assignedGroup);
  if (role === 'collector') {
    if (grp) pushCand(`C${['A', 'B', 'C', 'D'][Number(grp) - 1] || 'L'}`);
    ['CL', 'CA', 'CB', 'CC', 'CD', 'CE', 'CF', 'CG', 'CH', 'CM', 'CN'].forEach(pushCand);
  } else if (role === 'editor') {
    ['AC', 'AB', 'AE', 'AF', 'AG', 'AH', 'AK', 'AM', 'AN'].forEach(pushCand);
  } else if (role === 'admin') {
    ['AD', 'AM', 'AN', 'AP', 'AR', 'AS', 'AT', 'MG', 'MN'].forEach(pushCand);
  }

  for (const c of candidates) {
    if (!used.has(c)) return c;
  }

  // Fallback: scan all 676 unique two-letter uppercase codes
  for (let a = 0; a < 26; a++) {
    for (let b = 0; b < 26; b++) {
      const code = String.fromCharCode(65 + a) + String.fromCharCode(65 + b);
      if (!used.has(code)) return code;
    }
  }
  return 'CL';
}

function ensureStaffCodeInputFilled(force = false) {
  const codeIn = $('csNewStaffCode');
  if (!codeIn) return '';
  if (!force && codeIn.dataset.manual === '1' && String(codeIn.value || '').trim().length === 2) {
    return normalizeCollectorCode(codeIn.value).replace(/[^A-Z]/g, '').slice(0, 2);
  }
  const nameVal = String($('csNewStaffName')?.value || '').trim();
  const roleVal = String($('csNewStaffRole')?.value || 'collector').trim();
  const groupVal = roleVal === 'collector' ? normalizeGroupCode($('csNewStaffGroup')?.value) : '';
  const curVal = normalizeCollectorCode(codeIn.value).replace(/[^A-Z]/g, '').slice(0, 2);
  const used = getUsedCollectorCodes();
  const needUpdate = force || curVal.length !== 2 || used.has(curVal) || codeIn.dataset.manual !== '1';
  if (needUpdate) {
    const nextCode = suggestCollectorCode(roleVal, groupVal, nameVal);
    if (codeIn.value !== nextCode) codeIn.value = nextCode;
    if (force) codeIn.dataset.manual = '';
    return nextCode;
  }
  return curVal;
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

async function loadFirebaseConfig() {
  if (loadedFirebaseConfig?.apiKey && loadedFirebaseConfig?.projectId) {
    return loadedFirebaseConfig;
  }
  if (
    typeof window !== 'undefined' &&
    window.__ALMUNIR_FIREBASE_CONFIG__?.apiKey &&
    window.__ALMUNIR_FIREBASE_CONFIG__?.projectId
  ) {
    loadedFirebaseConfig = window.__ALMUNIR_FIREBASE_CONFIG__;
    saveCachedFirebaseConfig(loadedFirebaseConfig);
    return loadedFirebaseConfig;
  }
  const fetchFastJson = async (url, ms = 2500) => {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const tmr = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
    try {
      const res = await fetch(url, ctrl ? { signal: ctrl.signal, cache: 'no-store' } : { cache: 'no-store' });
      if (!res || !res.ok) return null;
      const data = await res.json();
      return data?.apiKey && data?.projectId ? data : null;
    } catch {
      return null;
    } finally {
      if (tmr) clearTimeout(tmr);
    }
  };
  const cachedCfg = readCachedFirebaseConfig();
  const isOnlineHint = typeof navigator === 'undefined' || navigator.onLine !== false;
  const isHttp = typeof location === 'undefined' || /^https?:$/i.test(location.protocol);
  const isSinglePkg = typeof window !== 'undefined' && Boolean(window.__ALMUNIR_SINGLE_FILE__);
  if (cachedCfg?.apiKey && cachedCfg?.projectId) {
    loadedFirebaseConfig = cachedCfg;
    if (isOnlineHint && isHttp && !isSinglePkg) {
      fetchFastJson('/api/firebase-config', 2000).then((fresh) => {
        if (fresh) {
          loadedFirebaseConfig = fresh;
          saveCachedFirebaseConfig(fresh);
        }
      });
    }
    return loadedFirebaseConfig;
  }
  if (isOnlineHint && isHttp && !isSinglePkg) {
    const apiCfg = await fetchFastJson('/api/firebase-config', 2000);
    if (apiCfg) {
      loadedFirebaseConfig = apiCfg;
      saveCachedFirebaseConfig(apiCfg);
      return loadedFirebaseConfig;
    }
  }
  if (isHttp && !isSinglePkg) {
    const staticCfg = await fetchFastJson('./firebase-config.json', 1500);
    if (staticCfg) {
      loadedFirebaseConfig = staticCfg;
      saveCachedFirebaseConfig(staticCfg);
      return loadedFirebaseConfig;
    }
  }
  loadedFirebaseConfig = { ...DEFAULT_FIREBASE_CONFIG };
  saveCachedFirebaseConfig(loadedFirebaseConfig);
  return loadedFirebaseConfig;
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
      currencies: [],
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
  const raceTimeout = (p, ms = 1500) =>
    Promise.race([Promise.resolve(p), new Promise((r) => setTimeout(r, ms))]);
  try {
    await raceTimeout(setPersistence(auth, indexedDBLocalPersistence));
  } catch {
    try {
      await raceTimeout(setPersistence(auth, browserLocalPersistence));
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
  if (hex24.length !== 24) hex24 = sha256HexSync(payload).slice(0, 24);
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
    return displayName || 'موظف';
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
    <ol style="margin:0 0 12px;padding-right:20px;line-height:1.9;font-size:13px;color:var(--title,#0f2c44)">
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

function readOfflineDirty() {
  try {
    const d = JSON.parse(localStorage.getItem(LOCAL_OFFLINE_DIRTY_KEY) || 'null');
    if (d && typeof d === 'object' && d.stationId) return d;
  } catch {
    // ignore
  }
  return null;
}

function hasOfflineDirty(sid = activeStationId || pinnedSession?.stationId || '') {
  const d = readOfflineDirty();
  if (!d) return false;
  return !sid || d.stationId === sid;
}

function markOfflineDirty(sid = activeStationId || pinnedSession?.stationId || '') {
  const cleanSid = String(sid || '').trim();
  if (!cleanSid || !SAFE_ID_RE.test(cleanSid)) return;
  try {
    localStorage.setItem(
      LOCAL_OFFLINE_DIRTY_KEY,
      JSON.stringify({ stationId: cleanSid, updatedAt: Date.now() })
    );
  } catch {
    // ignore
  }
  renderPendingQueueBadge();
}

function clearOfflineDirty(sid = '') {
  try {
    if (!sid) {
      localStorage.removeItem(LOCAL_OFFLINE_DIRTY_KEY);
    } else {
      const cur = readOfflineDirty();
      if (cur && cur.stationId === sid) {
        localStorage.removeItem(LOCAL_OFFLINE_DIRTY_KEY);
      }
    }
  } catch {
    // ignore
  }
  renderPendingQueueBadge();
}

function readSyncedHashesBaseline(sid) {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_SYNCED_HASHES_KEY) || 'null');
    if (raw && typeof raw === 'object' && (!sid || raw.stationId === sid)) return raw;
  } catch {
    // ignore
  }
  return null;
}

function writeSyncedHashesBaselineNow(sid) {
  if (!sid || !SAFE_ID_RE.test(sid) || isCollector()) return;
  try {
    const cols = {};
    for (const k of ['customers', 'bills', 'payments', 'accounts', 'ledger', 'currencies', 'energy', 'solarSystems', 'solarReadings']) {
      const m = lastSyncedHashes[k];
      if (m instanceof Map) {
        const obj = {};
        for (const [id, h] of m.entries()) obj[id] = h;
        cols[k] = obj;
      }
    }
    localStorage.setItem(
      LOCAL_SYNCED_HASHES_KEY,
      JSON.stringify({ stationId: sid, station: lastSyncedHashes.station || '', cols })
    );
  } catch {
    // ignore
  }
}

function writeSyncedHashesBaseline(sid) {
  if (!sid || !SAFE_ID_RE.test(sid) || isCollector()) return;
  if (baselineWriteTimer) clearTimeout(baselineWriteTimer);
  baselineWriteTimer = setTimeout(() => {
    baselineWriteTimer = null;
    if (activeStationId === sid) writeSyncedHashesBaselineNow(sid);
  }, 1200);
}

function readRestAuth() {
  try {
    const d = JSON.parse(localStorage.getItem(LOCAL_REST_AUTH_KEY) || 'null');
    if (d && typeof d === 'object' && d.refreshToken) return d;
  } catch {
    // ignore
  }
  return null;
}

function writeRestAuth(data) {
  if (!data || !data.refreshToken) return;
  try {
    localStorage.setItem(
      LOCAL_REST_AUTH_KEY,
      JSON.stringify({
        uid: String(data.uid || ''),
        email: String(data.email || '').toLowerCase(),
        refreshToken: String(data.refreshToken || ''),
        idToken: String(data.idToken || ''),
        expiresAt: Number(data.expiresAt) || 0,
      })
    );
  } catch {
    // ignore
  }
}

function clearRestAuth() {
  try {
    localStorage.removeItem(LOCAL_REST_AUTH_KEY);
  } catch {
    // ignore
  }
}

function toFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    return Number.isInteger(val) && Math.abs(val) <= 9007199254740991
      ? { integerValue: String(val) }
      : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map((x) => toFsValue(x)) } };
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFsValue(v) {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) {
    return Array.isArray(v.arrayValue?.values) ? v.arrayValue.values.map(fromFsValue) : [];
  }
  if ('mapValue' in v) return fromFsFields(v.mapValue?.fields || {});
  return undefined;
}

function fromFsFields(fields) {
  const out = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [k, v] of Object.entries(fields)) {
    const decoded = fromFsValue(v);
    if (decoded !== undefined) out[k] = decoded;
  }
  return out;
}

function toFsFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined) continue;
    fields[k] = toFsValue(v);
  }
  return fields;
}

function makeServerTimeTransforms(tsFields = ['updatedAt']) {
  return (tsFields || []).map((fieldPath) => ({
    fieldPath,
    setToServerValue: 'REQUEST_TIME',
  }));
}

async function ensureRestIdToken(cfg) {
  const authRec = readRestAuth();
  if (!authRec || !authRec.refreshToken || !cfg?.apiKey) return { ok: false, reason: 'missing' };
  if (authRec.idToken && Number(authRec.expiresAt) > Date.now() + 60000) {
    return { ok: true, idToken: authRec.idToken, uid: authRec.uid, email: authRec.email };
  }
  try {
    const res = await withOfflineTimeout(
      fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(authRec.refreshToken)}`,
      }),
      7000
    );
    const data = await res.json();
    if (!res.ok || !data?.id_token) {
      const errMsg = String(data?.error?.message || '').toUpperCase();
      if (
        errMsg.includes('INVALID_REFRESH_TOKEN') ||
        errMsg.includes('TOKEN_EXPIRED') ||
        errMsg.includes('USER_DISABLED') ||
        errMsg.includes('USER_NOT_FOUND')
      ) {
        clearRestAuth();
        return { ok: false, reason: 'revoked' };
      }
      return { ok: false, reason: 'offline' };
    }
    const nextAuth = {
      uid: String(data.user_id || authRec.uid || ''),
      email: String(authRec.email || '').toLowerCase(),
      refreshToken: String(data.refresh_token || authRec.refreshToken),
      idToken: String(data.id_token),
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    };
    writeRestAuth(nextAuth);
    return { ok: true, idToken: nextAuth.idToken, uid: nextAuth.uid, email: nextAuth.email };
  } catch {
    return { ok: false, reason: 'offline' };
  }
}

async function restGetDocJson(cfg, idToken, docPath) {
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/${docPath}`;
  const res = await withOfflineTimeout(
    fetch(url, { headers: { Authorization: `Bearer ${idToken}` } }),
    6500
  );
  if (res.status === 404) return { exists: false, data: null };
  if (res.status === 403) return { forbidden: true, data: null };
  if (!res.ok) throw new Error(`REST ${res.status}`);
  const j = await res.json();
  const data = fromFsFields(j.fields || {});
  if (!data.id && j.name) {
    data.id = String(j.name).split('/').pop() || '';
  }
  return { exists: true, data };
}

async function restListColJson(cfg, idToken, colPath, eqFilter = null) {
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const out = new Map();
  if (eqFilter && eqFilter.field) {
    const parts = String(colPath || '').split('/').filter(Boolean);
    const colId = parts.pop() || '';
    const parentPath = parts.join('/');
    const parentUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents${parentPath ? `/${parentPath}` : ''}:runQuery`;
    const body = {
      structuredQuery: {
        from: [{ collectionId: colId }],
        where: {
          fieldFilter: {
            field: { fieldPath: eqFilter.field },
            op: 'EQUAL',
            value: toFsValue(eqFilter.value),
          },
        },
      },
    };
    const res = await withOfflineTimeout(
      fetch(parentUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
      9000
    );
    if (res.status === 404) return out;
    if (res.status === 403) throw Object.assign(new Error('permission-denied'), { code: 'permission-denied' });
    if (!res.ok) throw new Error(`REST runQuery ${res.status}`);
    const rows = await res.json();
    if (Array.isArray(rows)) {
      for (const r of rows) {
        const d = r && r.document;
        if (!d || !d.name) continue;
        const id = String(d.name).split('/').pop() || '';
        if (!id) continue;
        const obj = fromFsFields(d.fields || {});
        obj.id = id;
        out.set(id, obj);
      }
    }
    return out;
  }
  let pageToken = '';
  for (let p = 0; p < 25; p++) {
    const q = pageToken
      ? `?pageSize=300&pageToken=${encodeURIComponent(pageToken)}`
      : '?pageSize=300';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/${colPath}${q}`;
    const res = await withOfflineTimeout(
      fetch(url, { headers: { Authorization: `Bearer ${idToken}` } }),
      8500
    );
    if (res.status === 404) break;
    if (res.status === 403) throw Object.assign(new Error('permission-denied'), { code: 'permission-denied' });
    if (!res.ok) throw new Error(`REST list ${res.status}`);
    const j = await res.json();
    const docs = Array.isArray(j.documents) ? j.documents : [];
    for (const d of docs) {
      const id = String(d.name || '').split('/').pop() || '';
      if (!id) continue;
      const obj = fromFsFields(d.fields || {});
      obj.id = id;
      out.set(id, obj);
    }
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  return out;
}

async function restCommitWrites(cfg, idToken, writes) {
  if (!writes.length) return;
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents:commit`;
  for (let i = 0; i < writes.length; i += 60) {
    const chunk = writes.slice(i, i + 60);
    const res = await withOfflineTimeout(
      fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes: chunk }),
      }),
      10000
    );
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const e = new Error(errBody || `REST commit ${res.status}`);
      if (res.status === 403) e.code = 'permission-denied';
      throw e;
    }
  }
}

let restFallbackSyncInFlight = false;
async function syncViaRestFallbackIfNeeded(forcePush = false) {
  if (restFallbackSyncInFlight) return false;
  if (!hasValidPinnedSession()) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const cfg = loadedFirebaseConfig || readCachedFirebaseConfig() || (await loadFirebaseConfig().catch(() => null));
  if (!cfg?.apiKey || !cfg?.projectId) return false;
  const tok = await ensureRestIdToken(cfg);
  if (!tok.ok) {
    if (tok.reason === 'revoked') {
      await kickSuspendedOrDisabledSession('انتهت صلاحية الجلسة أو تم إيقاف الحساب. أعد تسجيل الدخول.');
    }
    return false;
  }
  const sid = pinnedSession.stationId;
  const uid = tok.uid || pinnedSession.uid;
  const email = (tok.email || pinnedSession.email || '').toLowerCase();
  const isOwnerEmail = Boolean(email && email === BOOTSTRAP_ADMIN_EMAIL);
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const docPrefix = `projects/${cfg.projectId}/databases/${dbId}/documents`;

  restFallbackSyncInFlight = true;
  syncState = 'syncing';
  renderSyncUI();
  try {
    // 1. Verify member & station are active
    const mRes = await restGetDocJson(cfg, tok.idToken, `stations/${encodeURIComponent(sid)}/members/${encodeURIComponent(uid)}`);
    if (mRes.forbidden || (mRes.exists && mRes.data?.status === 'disabled' && !isOwnerEmail)) {
      await kickSuspendedOrDisabledSession('تم إيقاف هذا الحساب مؤقتاً من قِبل إدارة المحطة.');
      return false;
    }
    const stRes = await restGetDocJson(cfg, tok.idToken, `stations/${encodeURIComponent(sid)}`);
    if (stRes.forbidden || (stRes.exists && stRes.data?.status === 'suspended' && !isOwnerEmail)) {
      await kickSuspendedOrDisabledSession('تم إيقاف هذه المحطة مؤقتاً من قِبل المالك.');
      return false;
    }
    if (!mRes.exists && !isOwnerEmail) {
      await kickSuspendedOrDisabledSession('لم يعد هذا الحساب مصرحاً بالدخول لهذه المحطة.');
      return false;
    }
    const role = isOwnerEmail
      ? 'owner'
      : ((mRes.exists && mRes.data?.role) ? String(mRes.data.role) : pinnedSession.role);
    setMyRole(role);

    // 2. Flush pending field queue via REST (per-item error isolation + persist completions in finally)
    const queue = readOfflineQueue();
    const mine = queue.filter((it) => !it.stationId || it.stationId === sid);
    const doneQueueIds = new Set();
    const flushedCids = new Set();
    let pushedOpsCount = 0;
    let hadQueueError = false;
    let lastQueueErr = '';

    try {
      for (const item of mine) {
        try {
          const writes = [];
          let alreadyUploaded = false;
          if (item.action === 'reading' && item.bill) {
            const cleanBill = sanitizeBill(item.bill, sid, uid);
            if (cleanBill) {
              const existing = await restGetDocJson(cfg, tok.idToken, `stations/${sid}/bills/${cleanBill.id}`);
              if (existing?.exists) {
                alreadyUploaded = true;
              } else {
                writes.push({
                  update: {
                    name: `${docPrefix}/stations/${sid}/bills/${cleanBill.id}`,
                    fields: toFsFields(cleanBill),
                  },
                  updateTransforms: makeServerTimeTransforms(['updatedAt']),
                });
                const cid = toSafeDocId(item.customerId || item.bill.customerId, 'c');
                const cSnap = await restGetDocJson(cfg, tok.idToken, `stations/${sid}/customers/${cid}`).catch(() => null);
                if (cSnap?.exists && cSnap.data) {
                  const nextBal = roundMoney((Number(cSnap.data.balance) || 0) + (Number(item.deltaBalance) || 0));
                  writes.push({
                    update: {
                      name: `${docPrefix}/stations/${sid}/customers/${cid}`,
                      fields: toFsFields({
                        previousRead: clampNonNeg(item.customerPatch?.previousRead ?? cleanBill.previous),
                        currentRead: clampNonNeg(item.customerPatch?.currentRead ?? cleanBill.current),
                        meter: clampNonNeg(item.customerPatch?.meter ?? cleanBill.current),
                        balance: nextBal,
                        updatedBy: uid,
                      }),
                    },
                    updateMask: { fieldPaths: ['previousRead', 'currentRead', 'meter', 'balance', 'updatedBy'] },
                    updateTransforms: makeServerTimeTransforms(['updatedAt']),
                  });
                }
              }
            }
          } else if (item.action === 'payment' && item.payment) {
            const cleanPay = sanitizePayment(item.payment, sid, uid);
            if (cleanPay) {
              const existing = await restGetDocJson(cfg, tok.idToken, `stations/${sid}/payments/${cleanPay.id}`);
              if (existing?.exists) {
                alreadyUploaded = true;
              } else {
                writes.push({
                  update: {
                    name: `${docPrefix}/stations/${sid}/payments/${cleanPay.id}`,
                    fields: toFsFields(cleanPay),
                  },
                  updateTransforms: makeServerTimeTransforms(['updatedAt']),
                });
                const cid = toSafeDocId(item.customerId || item.payment.customerId, 'c');
                const cSnap = await restGetDocJson(cfg, tok.idToken, `stations/${sid}/customers/${cid}`).catch(() => null);
                if (cSnap?.exists && cSnap.data) {
                  const nextBal = roundMoney((Number(cSnap.data.balance) || 0) + (Number(item.deltaBalance) || 0));
                  writes.push({
                    update: {
                      name: `${docPrefix}/stations/${sid}/customers/${cid}`,
                      fields: toFsFields({ balance: nextBal, updatedBy: uid }),
                    },
                    updateMask: { fieldPaths: ['balance', 'updatedBy'] },
                    updateTransforms: makeServerTimeTransforms(['updatedAt']),
                  });
                }
              }
            }
          } else if (item.action === 'phone_update' && item.customerId && item.customerPatch) {
            const cid = toSafeDocId(item.customerId, 'c');
            writes.push({
              update: {
                name: `${docPrefix}/stations/${sid}/customers/${cid}`,
                fields: toFsFields({ phone: clampRawStr(item.customerPatch.phone ?? '', 60), updatedBy: uid }),
              },
              updateMask: { fieldPaths: ['phone', 'updatedBy'] },
              updateTransforms: makeServerTimeTransforms(['updatedAt']),
            });
          }
          if (!alreadyUploaded && item.activity) {
            const effectiveRestRole = isOwnerEmail ? 'owner' : role;
            const cleanAct = sanitizeActivityLog(item.activity, sid, { uid, email, displayName: pinnedSession.displayName }, effectiveRestRole);
            if (cleanAct) {
              writes.push({
                update: {
                  name: `${docPrefix}/stations/${sid}/activity/${cleanAct.id}`,
                  fields: toFsFields(cleanAct),
                },
                updateTransforms: makeServerTimeTransforms(['createdAt']),
              });
            }
          }
          if (writes.length) {
            await restCommitWrites(cfg, tok.idToken, writes);
            pushedOpsCount++;
            if (item.customerId && (item.action === 'reading' || item.action === 'payment')) {
              flushedCids.add(toSafeDocId(item.customerId, 'c'));
            }
          }
          doneQueueIds.add(item.queueId);
        } catch (opErr) {
          if (isOfflineFirestoreError(opErr)) {
            throw opErr;
          }
          hadQueueError = true;
          lastQueueErr = friendlyErrorAr(opErr);
          const msg = String(opErr?.message || '');
          if (/INVALID_ARGUMENT|ALREADY_EXISTS/i.test(msg)) {
            doneQueueIds.add(item.queueId);
          }
          console.warn('REST queue item failed:', item.queueId, item.action, msg);
        }
      }
    } finally {
      if (doneQueueIds.size) {
        writeOfflineQueue(readOfflineQueue().filter((it) => !doneQueueIds.has(it.queueId)));
      }
    }

    // 3. Pull remote collections via REST
    activeStationDoc = stRes.exists ? stRes.data : activeStationDoc;
    const isColRole = role === 'collector';
    const colList = isColRole
      ? ['customers', 'bills', 'payments']
      : ['customers', 'bills', 'payments', 'accounts', 'ledger', 'currencies', 'energy', 'solarSystems', 'solarReadings'];
    const pulled = {};
    const pulledArr = await Promise.all(
      colList.map(async (cName) => {
        const filter = isColRole
          ? (cName === 'payments' ? { field: 'updatedBy', value: uid } : { field: 'stationId', value: sid })
          : { field: 'stationId', value: sid };
        const data = await restListColJson(cfg, tok.idToken, `stations/${sid}/${cName}`, filter);
        return [cName, data];
      })
    );
    for (const [cName, data] of pulledArr) {
      pulled[cName] = data;
    }

    // 4. For full members, merge dirty local changes with remote and push diff via REST
    const bridge = window.almunirBackup;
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

    const pushWrites = [];
    const baseline = readSyncedHashesBaseline(sid);
    const localMaps = !isColRole ? buildLocalNormalizedMaps(sid, uid) : null;
    const localRaw = bridge?.getRawData ? bridge.getRawData() : null;

    for (const cName of colList) {
      const rCol = pulled[cName] || new Map();
      const targetMap = new Map();
      const srvHashes = new Map();
      for (const [id, d] of rCol.entries()) {
        targetMap.set(id, docToLocalByCol(cName, d));
        const normFromSrv = sanitizeForCollection(cName, docToLocalByCol(cName, d), sid, uid, localMaps);
        if (normFromSrv) srvHashes.set(id, stableHash(normFromSrv));
      }
      if (!isColRole && localMaps && (hasOfflineDirty(sid) || forcePush)) {
        const lCol = localMaps[cName];
        const bCol = baseline?.cols?.[cName] || null;
        for (const [id, normDoc] of lCol.entries()) {
          const lh = stableHash(normDoc);
          const bh = bCol ? bCol[id] : undefined;
          if (forcePush || !bCol || bh !== lh) {
            if (cName === 'customers' && flushedCids.has(id) && targetMap.has(id)) {
              const srvC = targetMap.get(id);
              const mergedC = docToLocalCustomer(normDoc);
              mergedC.balance = srvC.balance;
              mergedC.previousRead = srvC.previousRead;
              mergedC.currentRead = srvC.currentRead;
              mergedC.meter = srvC.meter;
              targetMap.set(id, mergedC);
            } else {
              targetMap.set(id, docToLocalByCol(cName, normDoc));
              if (srvHashes.get(id) !== lh) {
                pushWrites.push({
                  update: {
                    name: `${docPrefix}/stations/${sid}/${cName}/${id}`,
                    fields: toFsFields(normDoc),
                  },
                  updateTransforms: makeServerTimeTransforms(['updatedAt']),
                });
              }
            }
          }
        }
        if (bCol && !forcePush) {
          for (const [prevId, prevHash] of Object.entries(bCol)) {
            if (!lCol.has(prevId) && targetMap.has(prevId) && srvHashes.get(prevId) === prevHash) {
              targetMap.delete(prevId);
              pushWrites.push({ delete: `${docPrefix}/stations/${sid}/${cName}/${prevId}` });
            }
          }
        }
      }
      patch[cName] = Array.from(targetMap.values());
      lastSyncedHashes[cName] = new Map();
      for (const [id, item] of targetMap.entries()) {
        const normFinal = sanitizeForCollection(cName, item, sid, uid, localMaps);
        if (normFinal) lastSyncedHashes[cName].set(id, stableHash(normFinal));
      }
    }

    if (!isColRole && (role === 'owner' || role === 'admin') && localMaps && (hasOfflineDirty(sid) || forcePush) && localRaw?.settings) {
      const stHash = stableHash(localMaps.station);
      if (forcePush || !baseline?.station || baseline.station !== stHash) {
        patch.settings = { ...(patch.settings || {}), ...localRaw.settings };
        pushWrites.push({
          update: {
            name: `${docPrefix}/stations/${sid}`,
            fields: toFsFields(localMaps.station),
          },
          updateMask: { fieldPaths: Object.keys(localMaps.station) },
          updateTransforms: makeServerTimeTransforms(['updatedAt']),
        });
        lastSyncedHashes.station = stHash;
      }
    }

    if (pushWrites.length) {
      await restCommitWrites(cfg, tok.idToken, pushWrites);
    }

    if (bridge?.applyCloudSnapshot) {
      patch.customers = (patch.customers || []).sort((a, b) => String(b.id ?? '').localeCompare(String(a.id ?? ''), undefined, { numeric: true }));
      patch.bills = (patch.bills || []).sort(sortByDateDescIdDesc);
      patch.payments = (patch.payments || []).sort(sortByDateDescIdDesc);
      if (isColRole) {
        patch.accounts = []; patch.ledger = []; patch.currencies = []; patch.energy = []; patch.solarSystems = []; patch.solarReadings = [];
      } else {
        patch.accounts = (patch.accounts || []).sort((a, b) => String(b.id ?? '').localeCompare(String(a.id ?? ''), undefined, { numeric: true }));
        patch.ledger = (patch.ledger || []).sort(sortByDateDescIdDesc);
        patch.currencies = (patch.currencies || []).sort((a, b) => (b.isBase ? 1 : 0) - (a.isBase ? 1 : 0) || String(a.code || '').localeCompare(String(b.code || '')));
        patch.energy = (patch.energy || []).sort(sortByDateDescIdDesc);
        patch.solarSystems = (patch.solarSystems || []).sort((a, b) => String(a.id ?? '').localeCompare(String(b.id ?? ''), undefined, { numeric: true }));
        patch.solarReadings = (patch.solarReadings || []).sort(sortByDateDescIdDesc);
      }
      isApplyingRemote = true;
      try { bridge.applyCloudSnapshot(patch); } finally { isApplyingRemote = false; }
    }

    const remainingAfterRest = pendingCountForStation(sid);
    if (!remainingAfterRest) {
      clearOfflineDirty(sid);
    }
    writeSyncedHashesBaseline(sid);
    lastSyncAt = new Date().toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (hadQueueError && remainingAfterRest > 0) {
      syncState = 'error';
      setStatus(lastQueueErr || 'تعذر رفع بعض العمليات المحلية — اضغط «مزامنة الآن» لإعادة المحاولة.', true);
    } else {
      syncState = 'synced';
      setStatus(pushWrites.length || pushedOpsCount ? `تمت مزامنة ${pushWrites.length + pushedOpsCount} سجل مع السحابة.` : '');
      if (pushWrites.length || pushedOpsCount) {
        toast(`تمت مزامنة ${pushWrites.length + pushedOpsCount} عملية محلية مع السحابة`);
      }
    }
    if (!isCollector() && typeof window !== 'undefined' && window.AlmunirAppUpdater?.checkOnSync && activeStationDoc) {
      window.AlmunirAppUpdater.checkOnSync(activeStationDoc, { isOwner: isOwnerEmail || role === 'owner', autoApply: true }).catch(() => {});
    }
    return !hadQueueError;
  } catch (err) {
    if (String(err?.code || '') === 'permission-denied') {
      await kickSuspendedOrDisabledSession('تم إيقاف الحساب أو المحطة أو لم تعد مصرحاً بالدخول.');
      return false;
    }
    syncState = 'offline';
    scheduleAutoReconnect();
    return false;
  } finally {
    restFallbackSyncInFlight = false;
    renderSyncUI();
    renderPendingQueueBadge();
  }
}

function sanitizeForCollection(colName, raw, sid, uid, maps) {
  switch (colName) {
    case 'customers': return sanitizeCustomer(raw, sid, uid);
    case 'bills': return sanitizeBill(raw, sid, uid);
    case 'payments': return sanitizePayment(raw, sid, uid);
    case 'accounts': return sanitizeAccount(raw, sid, uid);
    case 'ledger': return sanitizeLedgerEntry(raw, sid, uid, null);
    case 'currencies': return sanitizeCurrency(raw, sid, uid);
    case 'energy': return sanitizeEnergyRecord(raw, sid, uid);
    case 'solarSystems': return sanitizeSolarSystem(raw, sid, uid);
    case 'solarReadings': return sanitizeSolarReading(raw, sid, uid, null);
    default: return null;
  }
}

function renderPendingQueueBadge() {
  const count = pendingCountForStation();
  const dirty = hasOfflineDirty();
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  const activelySyncing = Boolean(flushInFlight || pushInFlight || restFallbackSyncInFlight || syncState === 'syncing' || syncState === 'connecting');
  let text = '';
  if (count) {
    const unit = count === 1 ? 'عملية' : 'عمليات';
    if (!online || syncState === 'offline') {
      text = `${count} ${unit} محفوظة محلياً بانتظار الإنترنت`;
    } else if (activelySyncing) {
      text = `جارٍ رفع ${count} ${unit}…`;
    } else if (syncState === 'error') {
      text = `${count} ${unit} تعذرت مزامنتها — اضغط «مزامنة الآن»`;
    } else {
      text = `${count} ${unit} بانتظار المزامنة`;
    }
  } else if (dirty) {
    text = !online || syncState === 'offline'
      ? 'تعديلات محلية بانتظار الإنترنت'
      : 'تعديلات محلية بانتظار المزامنة';
  }
  document.querySelectorAll('[data-pending-ops]').forEach((el) => {
    el.textContent = text;
    el.style.display = text ? 'inline-block' : 'none';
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

function isAccountant() {
  return myRole === 'editor';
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

function canViewActivityLog() {
  return isFullMember() || isBootstrappedAdmin();
}

function canToggleCustomerStatus() {
  return isFullMember() || isBootstrappedAdmin();
}

function canAssignRole(targetCurrentRole = '', nextRole = '') {
  if (targetCurrentRole === 'owner') return false;
  if (canChangeRoles()) {
    return !nextRole || ['admin', 'editor', 'collector'].includes(nextRole);
  }
  if (canManageStation()) {
    const curOk = !targetCurrentRole || targetCurrentRole === 'collector' || targetCurrentRole === 'editor';
    const nextOk = !nextRole || nextRole === 'collector' || nextRole === 'editor';
    return curOk && nextOk;
  }
  return false;
}

function roleLabelAr(role) {
  if (role === 'owner') return 'مالك المحطة';
  if (role === 'admin') return 'مدير مشارك';
  if (role === 'editor') return 'محاسب (الحسابات والتقارير والسجل)';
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
  if (action === 'account_save') return 'إدارة حساب مالي';
  if (action === 'voucher_save') return 'سند / قيد محاسبي';
  if (action === 'voucher_archive') return 'أرشفة سند مالي';
  if (action === 'voucher_delete') return 'حذف سند / قيد';
  if (action === 'currency_save') return 'عملة / سعر صرف';
  return 'عملية';
}

function isOfflineFirestoreError(err) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('offline-timeout') ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('network error') ||
    msg.includes('failed to fetch') ||
    msg.includes('network request failed') ||
    msg.includes('aborted')
  );
}

function withOfflineTimeout(promise, ms = 4500) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offErr = new Error('offline-timeout');
    offErr.code = 'unavailable';
    return Promise.reject(offErr);
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const err = new Error('offline-timeout');
      err.code = 'unavailable';
      reject(err);
    }, ms);
    Promise.resolve(promise).then(
      (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

let _lastNetProbeFailAt = 0;
let _netProbeInFlight = null;

async function checkNetworkReachable(ms = 2600, force = false) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    _lastNetProbeFailAt = Date.now();
    return false;
  }
  const now = Date.now();
  if (!force && _lastNetProbeFailAt && now - _lastNetProbeFailAt < 1500) {
    return false;
  }
  if (_netProbeInFlight) return _netProbeInFlight;
  const host = typeof location !== 'undefined' ? String(location.hostname || '').toLowerCase() : '';
  const isLocalHost =
    (typeof location !== 'undefined' && location.protocol === 'file:') ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.androidplatform.net') ||
    host.endsWith('.localhost');
  const isSingle = typeof window !== 'undefined' && Boolean(window.__ALMUNIR_SINGLE_FILE__);
  const remoteUrl =
    (typeof window !== 'undefined' && window.ALMUNIR_REMOTE_VERSION_URL) ||
    'https://ais-pre-h2m4vpzjdc2o3sj7dacngj-1027699114895.europe-west2.run.app/version.json';
  const probeUrl = (isSingle ? remoteUrl : '/version.json') + '?probe=' + now;
  _netProbeInFlight = (async () => {
    try {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const tmr = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
      const res = await fetch(probeUrl, {
        method: 'GET',
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined,
      });
      if (tmr) clearTimeout(tmr);
      const ok = Boolean(res && (res.ok || res.status === 304));
      _lastNetProbeFailAt = ok ? 0 : Date.now();
      return ok;
    } catch {
      _lastNetProbeFailAt = Date.now();
      return false;
    } finally {
      _netProbeInFlight = null;
    }
  })();
  return _netProbeInFlight;
}

function clearAutoReconnect() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  reconnectAttempts = 0;
}

function isFirestoreInternalAssertionError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return msg.includes('internal assertion failed') || msg.includes('unexpected state');
}

function markFirestorePoisoned(err) {
  if (firestorePoisoned) return;
  firestorePoisoned = true;
  clearAutoReconnect();
  try {
    clearStationListeners();
  } catch {
    // ignore
  }
  firestoreNetworkDisabled = true;
  console.warn('Firestore internal state assertion intercepted; switching to REST sync:', err?.message || err);
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    syncState = 'syncing';
    renderSyncUI();
    syncViaRestFallbackIfNeeded(false).catch(() => {});
  } else {
    syncState = 'offline';
    setStatus('', false);
    renderSyncUI();
  }
}

function scheduleAutoReconnect() {
  if (typeof window === 'undefined' || reconnectTimer) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const step = Math.min(reconnectAttempts, 4);
  const delayMs = Math.min(45000, Math.round(5000 * Math.pow(1.7, step)));
  reconnectAttempts++;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (firestorePoisoned) {
      syncViaRestFallbackIfNeeded(false).catch(() => {});
      return;
    }
    if (auth?.currentUser && !activeStationId) {
      handleSignedInUser(auth.currentUser);
    } else if (syncState === 'offline' || hasOfflineDirty() || pendingCountForStation() > 0) {
      tryReconnectIfNeeded();
    }
  }, delayMs);
}

function setFirestoreNetworkOffline(offline) {
  if (!db) return;
  const wantOff = Boolean(offline);
  if (firestorePoisoned && !wantOff) return;
  if (wantOff === firestoreNetworkDisabled) return;
  firestoreNetworkDisabled = wantOff;
  firestoreNetToggleChain = firestoreNetToggleChain
    .then(async () => {
      if (!db) return;
      if (firestorePoisoned && !wantOff) return;
      try {
        if (wantOff) {
          await disableNetwork(db);
        } else {
          await enableNetwork(db);
        }
      } catch (err) {
        if (isFirestoreInternalAssertionError(err)) {
          markFirestorePoisoned(err);
        }
      }
    })
    .catch(() => {});
}

function createResilientFirestore(app, databaseId) {
  const dbId = String(databaseId || '').trim();
  try {
    setLogLevel('silent');
  } catch {}
  const opts = {
    experimentalAutoDetectLongPolling: true,
    useFetchStreams: false,
    localCache: memoryLocalCache(),
  };
  try {
    return dbId ? initializeFirestore(app, opts, dbId) : initializeFirestore(app, opts);
  } catch {
    return dbId ? getFirestore(app, dbId) : getFirestore(app);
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
    status: normalizeCustomerStatus(raw.status),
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

const ACC_CATS = new Set(['customer', 'supplier', 'cash', 'bank', 'asset', 'liability', 'equity', 'revenue', 'expense', 'general']);
const VOUCHER_TYPES = new Set(['', 'receipt', 'payment', 'transfer', 'journal', 'single']);

export function sanitizeAccount(raw, stationId, uid) {
  if (!raw || typeof raw !== 'object') return null;
  const id = toSafeDocId(raw.id, 'a');
  const category = ACC_CATS.has(raw.category) ? raw.category : 'general';
  const defaultNature = ['customer', 'cash', 'bank', 'asset', 'expense'].includes(category) ? 'debit' : 'credit';
  const nature = raw.nature === 'debit' || raw.nature === 'credit' ? raw.nature : defaultNature;
  return {
    id,
    stationId,
    name: clampStr(raw.name, 180, 'حساب'),
    note: clampRawStr(raw.note, 500),
    created: clampRawStr(raw.created, 32),
    code: clampRawStr(raw.code, 32),
    category,
    nature,
    phone: clampRawStr(raw.phone, 60),
    address: clampRawStr(raw.address, 200),
    taxNo: clampRawStr(raw.taxNo, 64),
    currency: clampRawStr(raw.currency, 12).toUpperCase(),
    creditLimit: clampNonNeg(raw.creditLimit, 100000000000),
    archived: Boolean(raw.archived),
    updatedBy: uid,
  };
}

export function sanitizeLedgerEntry(raw, stationId, uid, accountIdMap) {
  if (!raw || typeof raw !== 'object') return null;
  const amount = Math.min(100000000000, finiteNum(raw.amount, 0));
  const type = raw.type === 'credit' || raw.type === 'debit' ? raw.type : '';
  const date = normalizeIsoDate(raw.date);
  if (!type || amount <= 0 || !date) return null;
  const rawAccKey = String(raw.accountId ?? '');
  const mappedAccId = accountIdMap?.get(rawAccKey) || toSafeDocId(raw.accountId, 'a');
  if (!SAFE_ID_RE.test(mappedAccId)) return null;
  const id = toSafeDocId(raw.id, 'l');
  const rateRaw = finiteNum(raw.exchangeRate, 1);
  const exchangeRate = rateRaw > 0 && rateRaw <= 10000000 ? rateRaw : 1;
  const foreignRaw = finiteNum(raw.foreignAmount, amount);
  const foreignAmount = foreignRaw > 0 && foreignRaw <= 100000000000 ? foreignRaw : amount;
  const baseRaw = finiteNum(raw.baseAmount, amount);
  const baseAmount = baseRaw > 0 && baseRaw <= 100000000000 ? baseRaw : amount;
  const voucherType = VOUCHER_TYPES.has(raw.voucherType) ? raw.voucherType : '';
  const currency = clampRawStr(raw.currency || 'YER', 12).toUpperCase() || 'YER';
  return {
    id,
    stationId,
    accountId: mappedAccId,
    type,
    amount,
    date,
    note: clampRawStr(raw.note, 600),
    backupKey: clampRawStr(raw._backupKey ?? raw.backupKey ?? '', 200),
    voucherId: clampRawStr(raw.voucherId ?? '', 128),
    voucherNo: clampRawStr(raw.voucherNo ?? '', 40),
    voucherType,
    currency,
    exchangeRate,
    foreignAmount,
    baseAmount,
    reference: clampRawStr(raw.reference ?? '', 80),
    archived: Boolean(raw.archived),
    createdAtIso: clampRawStr(raw.createdAtIso ?? '', 40),
    actorName: clampRawStr(raw.actorName ?? '', 120),
    updatedBy: uid,
  };
}

export function sanitizeCurrency(raw, stationId, uid) {
  if (!raw || typeof raw !== 'object') return null;
  const code = clampRawStr(raw.code, 12).toUpperCase().replace(/[^A-Z0-9_\-]/g, '');
  if (!code || code.length < 2) return null;
  const isBase = Boolean(raw.isBase);
  const rawRate = finiteNum(raw.rate, 1);
  const rate = isBase ? 1 : (rawRate > 0 && rawRate <= 10000000 ? rawRate : 1);
  const id = toSafeDocId(raw.id || `cur_${code}`, 'cur');
  return {
    id,
    stationId,
    code,
    name: clampStr(raw.name, 80, code),
    symbol: clampRawStr(raw.symbol, 16),
    rate,
    isBase,
    isActive: raw.isActive !== false,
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
  const action = [
    'reading', 'payment', 'bill_delete', 'payment_delete',
    'account_save', 'voucher_save', 'voucher_archive', 'voucher_delete', 'currency_save',
  ].includes(raw.action)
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
    status: normalizeCustomerStatus(d.status),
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
  const category = ACC_CATS.has(d.category) ? d.category : 'general';
  const defaultNature = ['customer', 'cash', 'bank', 'asset', 'expense'].includes(category) ? 'debit' : 'credit';
  const nature = d.nature === 'debit' || d.nature === 'credit' ? d.nature : defaultNature;
  return {
    id: fromFirestoreId(d.id),
    name: d.name || '',
    note: d.note || '',
    created: d.created || '',
    code: d.code || '',
    category,
    nature,
    phone: d.phone || '',
    address: d.address || '',
    taxNo: d.taxNo || '',
    currency: d.currency || '',
    creditLimit: Number(d.creditLimit) || 0,
    archived: Boolean(d.archived),
  };
}

function docToLocalLedger(d) {
  const amt = Number(d.amount) || 0;
  const item = {
    id: fromFirestoreId(d.id),
    accountId: fromFirestoreId(d.accountId),
    type: d.type === 'credit' ? 'credit' : 'debit',
    amount: amt,
    date: d.date || '',
    note: d.note || '',
    voucherId: d.voucherId || '',
    voucherNo: d.voucherNo || '',
    voucherType: d.voucherType || '',
    currency: d.currency || 'YER',
    exchangeRate: Number(d.exchangeRate) > 0 ? Number(d.exchangeRate) : 1,
    foreignAmount: Number(d.foreignAmount) > 0 ? Number(d.foreignAmount) : amt,
    baseAmount: Number(d.baseAmount) > 0 ? Number(d.baseAmount) : amt,
    reference: d.reference || '',
    archived: Boolean(d.archived),
    createdAtIso: d.createdAtIso || '',
    actorName: d.actorName || '',
  };
  if (d.backupKey) item._backupKey = d.backupKey;
  return item;
}

function docToLocalCurrency(d) {
  return {
    id: fromFirestoreId(d.id),
    code: String(d.code || '').toUpperCase(),
    name: d.name || d.code || '',
    symbol: d.symbol || '',
    rate: d.isBase ? 1 : (Number(d.rate) > 0 ? Number(d.rate) : 1),
    isBase: Boolean(d.isBase),
    isActive: d.isActive !== false,
  };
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
    'currencies',
    'energy',
    'solarSystems',
    'solarReadings',
  ];
}

function roundMoney(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

function docToLocalByCol(colName, d) {
  switch (colName) {
    case 'customers': return docToLocalCustomer(d);
    case 'bills': return docToLocalBill(d);
    case 'payments': return docToLocalPayment(d);
    case 'accounts': return docToLocalAccount(d);
    case 'ledger': return docToLocalLedger(d);
    case 'currencies': return docToLocalCurrency(d);
    case 'energy': return docToLocalEnergy(d);
    case 'solarSystems': return docToLocalSolarSystem(d);
    case 'solarReadings': return docToLocalSolarReading(d);
    default: return d;
  }
}

function scheduleApplyRemote(delayMs = 80) {
  if (applyRemoteTimer) return;
  applyRemoteTimer = setTimeout(() => {
    applyRemoteTimer = null;
    applyRemoteToApp();
  }, delayMs);
}

function applyRemoteToApp() {
  if (wipeInProgress) return;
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
    } else if (op.action === 'phone_update' && op.customerPatch && typeof op.customerPatch.phone === 'string') {
      const cid = toSafeDocId(op.customerId, 'c');
      const c = custMap.get(cid);
      if (c) {
        c.phone = clampRawStr(op.customerPatch.phone, 60);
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

  let accMap = null;
  let ledMap = null;
  let curMap = null;
  let engMap = null;
  let solSysMap = null;
  let solReadMap = null;

  if (!isCollector()) {
    accMap = new Map();
    for (const [id, d] of remoteCollections.accounts.entries()) accMap.set(id, docToLocalAccount(d));
    ledMap = new Map();
    for (const [id, d] of remoteCollections.ledger.entries()) ledMap.set(id, docToLocalLedger(d));
    curMap = new Map();
    for (const [id, d] of remoteCollections.currencies.entries()) curMap.set(id, docToLocalCurrency(d));
    engMap = new Map();
    for (const [id, d] of remoteCollections.energy.entries()) engMap.set(id, docToLocalEnergy(d));
    solSysMap = new Map();
    for (const [id, d] of remoteCollections.solarSystems.entries()) solSysMap.set(id, docToLocalSolarSystem(d));
    solReadMap = new Map();
    for (const [id, d] of remoteCollections.solarReadings.entries()) solReadMap.set(id, docToLocalSolarReading(d));
  }

  // Merge offline local changes made by Owner/Admin/Editor BEFORE overwriting local D!
  let needDirtyPush = false;
  if (!isCollector() && hasOfflineDirty(activeStationId)) {
    const localMaps = buildLocalNormalizedMaps(activeStationId, currentUser?.uid || pinnedSession?.uid || 'u');
    const baseline = readSyncedHashesBaseline(activeStationId);
    const localRaw = bridge?.getRawData ? bridge.getRawData() : null;
    if (localMaps) {
      const uiTargetMaps = {
        customers: custMap,
        bills: billMap,
        payments: payMap,
        accounts: accMap,
        ledger: ledMap,
        currencies: curMap,
        energy: engMap,
        solarSystems: solSysMap,
        solarReadings: solReadMap,
      };
      for (const [colName, targetMap] of Object.entries(uiTargetMaps)) {
        if (!targetMap) continue;
        const localCol = localMaps[colName];
        const baseCol = baseline?.cols?.[colName] || null;
        const srvHashes = lastSyncedHashes[colName];
        for (const [id, normDoc] of localCol.entries()) {
          const lh = stableHash(normDoc);
          const bh = baseCol ? baseCol[id] : undefined;
          if (!baseCol || bh !== lh) {
            // If this customer has a flushed or pending field operation, preserve server's atomic balance/reads
            if (colName === 'customers' && recentlyFlushedQueueCustomerIds.has(id) && targetMap.has(id)) {
              const srvLocal = targetMap.get(id);
              const mergedCust = docToLocalCustomer(normDoc);
              mergedCust.balance = srvLocal.balance;
              mergedCust.previousRead = srvLocal.previousRead;
              mergedCust.currentRead = srvLocal.currentRead;
              mergedCust.meter = srvLocal.meter;
              targetMap.set(id, mergedCust);
              const mergedNorm = sanitizeCustomer(mergedCust, activeStationId, currentUser?.uid || pinnedSession?.uid || 'u');
              const mh = mergedNorm ? stableHash(mergedNorm) : lh;
              if (srvHashes?.get(id) !== mh) needDirtyPush = true;
            } else {
              targetMap.set(id, docToLocalByCol(colName, normDoc));
              if (srvHashes?.get(id) !== lh) needDirtyPush = true;
            }
          }
        }
        if (baseCol) {
          for (const [prevId, prevHash] of Object.entries(baseCol)) {
            if (!localCol.has(prevId) && targetMap.has(prevId)) {
              if (!srvHashes || srvHashes.get(prevId) === prevHash) {
                targetMap.delete(prevId);
                needDirtyPush = true;
              }
            }
          }
        }
      }
      if (canManageStation() && localRaw?.settings) {
        const localStHash = stableHash(localMaps.station);
        if (!baseline?.station || baseline.station !== localStHash) {
          patch.settings = { ...(patch.settings || {}), ...localRaw.settings };
          if (lastSyncedHashes.station !== localStHash) needDirtyPush = true;
        }
      }
    }
  }

  patch.customers = Array.from(custMap.values()).sort((a, b) =>
    String(b.id ?? '').localeCompare(String(a.id ?? ''), undefined, { numeric: true })
  );
  patch.bills = Array.from(billMap.values()).sort(sortByDateDescIdDesc);
  patch.payments = Array.from(payMap.values()).sort(sortByDateDescIdDesc);

  if (!isCollector()) {
    patch.accounts = Array.from(accMap.values())
      .sort((a, b) => String(b.id ?? '').localeCompare(String(a.id ?? ''), undefined, { numeric: true }));
    patch.ledger = Array.from(ledMap.values())
      .sort(sortByDateDescIdDesc);
    patch.currencies = Array.from(curMap.values())
      .sort((a, b) => (b.isBase ? 1 : 0) - (a.isBase ? 1 : 0) || String(a.code || '').localeCompare(String(b.code || '')));
    patch.energy = Array.from(engMap.values())
      .sort(sortByDateDescIdDesc);
    patch.solarSystems = Array.from(solSysMap.values())
      .sort((a, b) => String(a.id ?? '').localeCompare(String(b.id ?? ''), undefined, { numeric: true }));
    patch.solarReadings = Array.from(solReadMap.values())
      .sort(sortByDateDescIdDesc);
  } else {
    // Never keep sensitive ledger/account/solar data on a collector device
    patch.accounts = [];
    patch.ledger = [];
    patch.currencies = [];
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

  if (needDirtyPush) {
    offlineMergePushedThisConnect = true;
    setTimeout(() => {
      pushLocalDiff(false);
    }, 120);
  } else if (!hasOfflineDirty(activeStationId)) {
    const stillQueuedCids = new Set(
      pending
        .filter((op) => op.customerId && (op.action === 'reading' || op.action === 'payment'))
        .map((op) => toSafeDocId(op.customerId, 'c'))
    );
    for (const cid of Array.from(recentlyFlushedQueueCustomerIds)) {
      if (!stillQueuedCids.has(cid)) {
        recentlyFlushedQueueCustomerIds.delete(cid);
      }
    }
    writeSyncedHashesBaseline(activeStationId);
  }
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
  if (applyRemoteTimer) {
    clearTimeout(applyRemoteTimer);
    applyRemoteTimer = null;
  }
  if (baselineWriteTimer) {
    clearTimeout(baselineWriteTimer);
    baselineWriteTimer = null;
  }
  if (activityRenderTimer) {
    clearTimeout(activityRenderTimer);
    activityRenderTimer = null;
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
    currencies: new Map(),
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
    currencies: new Map(),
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
    if (db && currentUser && isAuthorizedAuthUser(currentUser) && activeStationId && myRole && !firestorePoisoned) {
      flushOfflineQueue();
    } else if (hasValidPinnedSession()) {
      syncViaRestFallbackIfNeeded(false).catch(() => {});
    } else {
      renderSyncUI();
    }
  } else {
    syncState = 'offline';
    renderSyncUI();
  }
}

async function flushOfflineQueue() {
  if (wipeInProgress) return;
  if (firestorePoisoned) {
    await syncViaRestFallbackIfNeeded(false).catch(() => {});
    return;
  }
  if (flushInFlight) return;
  if (!db || !currentUser || !isAuthorizedAuthUser(currentUser) || !activeStationId || !myRole) {
    if (hasValidPinnedSession() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      await syncViaRestFallbackIfNeeded(false).catch(() => {});
    }
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const all = readOfflineQueue();
  const mine = all.filter((item) => !item.stationId || item.stationId === activeStationId);
  if (!mine.length) return;

  flushInFlight = true;
  syncState = 'syncing';
  renderSyncUI();

  const sid = activeStationId;
  const uid = currentUser.uid;
  const effectiveActorRole = isBootstrappedAdmin(currentUser) ? 'owner' : (myRole || 'editor');
  const completedIds = new Set();
  let uploadedCount = 0;
  let hadOffline = false;
  let hadError = false;
  let lastErrMsg = '';
  let tokenRefreshed = false;

  const runBatchOps = async (ops) => {
    const batch = writeBatch(db);
    const ts = serverTimestamp();
    for (const op of ops) {
      if (op.mode === 'set') batch.set(op.ref, { ...op.data, [op.tsField || 'updatedAt']: ts });
      else if (op.mode === 'update') batch.update(op.ref, { ...op.data, [op.tsField || 'updatedAt']: ts });
    }
    await withOfflineTimeout(batch.commit(), 8000);
  };

  try {
    for (const item of mine) {
      if (wipeInProgress) break;
      let errOpType = OperationType.WRITE;
      let errPath = `stations/${sid}/${item.action}`;
      try {
        const ops = [];
        let alreadyExists = false;

        if (item.action === 'reading' && item.bill) {
          const cleanBill = sanitizeBill(item.bill, sid, uid);
          if (cleanBill) {
            const billPath = `stations/${sid}/bills/${cleanBill.id}`;
            const billRef = doc(db, 'stations', sid, 'bills', cleanBill.id);
            errOpType = OperationType.GET;
            errPath = billPath;
            // Idempotency: require a real server/cache snapshot before writing so transient timeouts cannot double-apply balance
            const billSnap = await withOfflineTimeout(getDoc(billRef), 5000);
            if (billSnap.exists()) {
              alreadyExists = true;
            } else {
              ops.push({ kind: 'bill', mode: 'set', opType: OperationType.CREATE, path: billPath, ref: billRef, data: cleanBill, tsField: 'updatedAt' });
              const cid = toSafeDocId(item.customerId || item.bill.customerId, 'c');
              const custPath = `stations/${sid}/customers/${cid}`;
              const custRef = doc(db, 'stations', sid, 'customers', cid);
              errOpType = OperationType.GET;
              errPath = custPath;
              const custSnap = await withOfflineTimeout(getDoc(custRef), 5000);
              if (custSnap.exists()) {
                const rawCust = custSnap.data() || {};
                const liveBal = Number(rawCust.balance) || 0;
                const nextBal = roundMoney(liveBal + (Number(item.deltaBalance) || 0));
                const nextPrev = clampNonNeg(item.customerPatch?.previousRead ?? cleanBill.previous);
                const nextCurr = clampNonNeg(item.customerPatch?.currentRead ?? cleanBill.current);
                const nextMeter = clampNonNeg(item.customerPatch?.meter ?? cleanBill.current);
                ops.push({
                  kind: 'customer',
                  mode: 'update',
                  opType: OperationType.UPDATE,
                  path: custPath,
                  ref: custRef,
                  tsField: 'updatedAt',
                  data: {
                    previousRead: nextPrev,
                    currentRead: nextCurr,
                    meter: nextMeter,
                    balance: nextBal,
                    updatedBy: uid,
                  },
                  healData: () => sanitizeCustomer(
                    { ...rawCust, id: cid, previousRead: nextPrev, currentRead: nextCurr, meter: nextMeter, balance: nextBal },
                    sid,
                    uid
                  ),
                });
              }
            }
          }
        } else if (item.action === 'payment' && item.payment) {
          const cleanPay = sanitizePayment(item.payment, sid, uid);
          if (cleanPay) {
            const payPath = `stations/${sid}/payments/${cleanPay.id}`;
            const payRef = doc(db, 'stations', sid, 'payments', cleanPay.id);
            errOpType = OperationType.GET;
            errPath = payPath;
            const paySnap = await withOfflineTimeout(getDoc(payRef), 5000);
            if (paySnap.exists()) {
              alreadyExists = true;
            } else {
              ops.push({ kind: 'payment', mode: 'set', opType: OperationType.CREATE, path: payPath, ref: payRef, data: cleanPay, tsField: 'updatedAt' });
              const cid = toSafeDocId(item.customerId || item.payment.customerId, 'c');
              const custPath = `stations/${sid}/customers/${cid}`;
              const custRef = doc(db, 'stations', sid, 'customers', cid);
              errOpType = OperationType.GET;
              errPath = custPath;
              const custSnap = await withOfflineTimeout(getDoc(custRef), 5000);
              if (custSnap.exists()) {
                const rawCust = custSnap.data() || {};
                const liveBal = Number(rawCust.balance) || 0;
                const nextBal = roundMoney(liveBal + (Number(item.deltaBalance) || 0));
                ops.push({
                  kind: 'customer',
                  mode: 'update',
                  opType: OperationType.UPDATE,
                  path: custPath,
                  ref: custRef,
                  tsField: 'updatedAt',
                  data: {
                    balance: nextBal,
                    updatedBy: uid,
                  },
                  healData: () => sanitizeCustomer({ ...rawCust, id: cid, balance: nextBal }, sid, uid),
                });
              }
            }
          }
        } else if (item.action === 'phone_update' && item.customerId && item.customerPatch) {
          const cid = toSafeDocId(item.customerId, 'c');
          const custPath = `stations/${sid}/customers/${cid}`;
          const custRef = doc(db, 'stations', sid, 'customers', cid);
          errOpType = OperationType.GET;
          errPath = custPath;
          const custSnap = await withOfflineTimeout(getDoc(custRef), 5000);
          if (custSnap.exists()) {
            const rawCust = custSnap.data() || {};
            const nextPhone = clampRawStr(item.customerPatch.phone ?? '', 60);
            ops.push({
              kind: 'customer',
              mode: 'update',
              opType: OperationType.UPDATE,
              path: custPath,
              ref: custRef,
              tsField: 'updatedAt',
              data: { phone: nextPhone, updatedBy: uid },
              healData: () => sanitizeCustomer({ ...rawCust, id: cid, phone: nextPhone }, sid, uid),
            });
          }
        }

        // Always append immutable audit log entry only when the operation itself was not already uploaded
        if (!alreadyExists && item.activity) {
          const cleanAct = sanitizeActivityLog(item.activity, sid, currentUser, effectiveActorRole);
          if (cleanAct) {
            const actPath = `stations/${sid}/activity/${cleanAct.id}`;
            const actRef = doc(db, 'stations', sid, 'activity', cleanAct.id);
            ops.push({ kind: 'activity', mode: 'set', opType: OperationType.CREATE, path: actPath, ref: actRef, data: cleanAct, tsField: 'createdAt' });
          }
        }

        const hasWrite = ops.length > 0;
        if (hasWrite) {
          errOpType = ops[0].opType || OperationType.WRITE;
          errPath = ops.length === 1 ? ops[0].path : `stations/${sid}/${item.action}`;
          try {
            await runBatchOps(ops);
          } catch (batchErr) {
            if (!isPermissionDeniedError(batchErr)) throw batchErr;
            // Retry once with a fresh ID token (handles stale email_verified claims after account linking)
            let recovered = false;
            if (!tokenRefreshed && typeof currentUser.getIdToken === 'function') {
              tokenRefreshed = true;
              try {
                await withOfflineTimeout(currentUser.getIdToken(true), 4000);
                await runBatchOps(ops);
                recovered = true;
              } catch (retryErr) {
                if (!isPermissionDeniedError(retryErr)) throw retryErr;
              }
            }
            if (!recovered) {
              // Isolate each write so valid ops succeed, legacy customer docs self-heal, and exact failing path is surfaced
              let firstErr = null;
              let firstOpType = OperationType.WRITE;
              let firstPath = errPath;
              for (const op of ops) {
                try {
                  const ts = serverTimestamp();
                  if (op.mode === 'set') {
                    await withOfflineTimeout(setDoc(op.ref, { ...op.data, [op.tsField || 'updatedAt']: ts }), 8000);
                  } else {
                    await withOfflineTimeout(updateDoc(op.ref, { ...op.data, [op.tsField || 'updatedAt']: ts }), 8000);
                  }
                } catch (opErr) {
                  if (isOfflineFirestoreError(opErr)) throw opErr;
                  if (op.kind === 'customer' && isPermissionDeniedError(opErr) && !isCollector() && typeof op.healData === 'function') {
                    const healed = op.healData();
                    if (healed) {
                      try {
                        await withOfflineTimeout(setDoc(op.ref, { ...healed, updatedAt: serverTimestamp() }), 8000);
                        continue;
                      } catch (healErr) {
                        if (isOfflineFirestoreError(healErr)) throw healErr;
                      }
                    }
                  }
                  if (op.kind === 'activity' && isPermissionDeniedError(opErr)) {
                    try {
                      const existingAct = await withOfflineTimeout(getDoc(op.ref), 4000);
                      if (existingAct.exists()) continue;
                    } catch {
                      // report original error below
                    }
                  }
                  if (!firstErr) {
                    firstErr = opErr;
                    firstOpType = op.opType || OperationType.WRITE;
                    firstPath = op.path;
                  }
                }
              }
              if (firstErr) {
                errOpType = firstOpType;
                errPath = firstPath;
                throw firstErr;
              }
            }
          }
        }
        if (item.customerId && (item.action === 'reading' || item.action === 'payment')) {
          recentlyFlushedQueueCustomerIds.add(toSafeDocId(item.customerId, 'c'));
        }
        completedIds.add(item.queueId);
        if (hasWrite) uploadedCount++;
      } catch (err) {
        const code = String(err?.code || '');
        if (isOfflineFirestoreError(err)) {
          hadOffline = true;
          break; // Stop flushing until network returns
        }
        try {
          handleFirestoreError(err, errOpType, errPath);
        } catch {
          // logged
        }
        // Drop hard schema failures or duplicate docs so one bad item never blocks the rest of the queue
        if (code === 'invalid-argument' || code === 'already-exists') {
          completedIds.add(item.queueId);
        } else {
          hadError = true;
          lastErrMsg = friendlyErrorAr(err);
          continue;
        }
      }
    }
  } finally {
    if (completedIds.size) {
      const remaining = readOfflineQueue().filter((x) => !completedIds.has(x.queueId));
      writeOfflineQueue(remaining);
    }
    flushInFlight = false;
    const remainingCount = pendingCountForStation(sid);
    if (hadOffline) {
      syncState = 'offline';
      scheduleAutoReconnect();
    } else if (hadError) {
      syncState = 'error';
      setStatus(lastErrMsg || 'تعذر رفع بعض العمليات المحلية — اضغط «مزامنة الآن» لإعادة المحاولة.', true);
    } else if (uploadedCount > 0 || remainingCount === 0) {
      lastSyncAt = new Date().toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      syncState = 'synced';
      if (uploadedCount > 0 && isCollector()) {
        toast(`تم رفع ${uploadedCount} ${uploadedCount === 1 ? 'عملية' : 'عمليات'} إلى المحطة بنجاح`);
      }
      if (uploadedCount > 0 && !isCollector() && typeof window !== 'undefined' && window.AlmunirAppUpdater?.checkOnSync) {
        window.AlmunirAppUpdater.checkOnSync(activeStationDoc, {
          isOwner: isBootstrappedAdmin(currentUser) || myRole === 'owner',
          autoApply: true,
        }).catch(() => {});
      }
    } else if (syncState === 'syncing') {
      syncState = remainingCount > 0 ? 'error' : 'synced';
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

  const currencies = new Map();
  for (const cur of raw.currencies || []) {
    const clean = sanitizeCurrency(cur, stationId, uid);
    if (clean) currencies.set(clean.id, clean);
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
    currencies,
    energy,
    solarSystems,
    solarReadings,
  };
}

function sanitizeRemoteDocForHash(colName, docId, raw, stationId, uid) {
  if (!raw || typeof raw !== 'object') return raw;
  const withId = { ...raw, id: raw.id ?? docId };
  switch (colName) {
    case 'customers':
      return sanitizeCustomer(withId, stationId, uid) || withId;
    case 'bills':
      return sanitizeBill(withId, stationId, uid) || withId;
    case 'payments':
      return sanitizePayment(withId, stationId, uid) || withId;
    case 'accounts':
      return sanitizeAccount(withId, stationId, uid) || withId;
    case 'ledger':
      return sanitizeLedgerEntry(withId, stationId, uid) || withId;
    case 'currencies':
      return sanitizeCurrency(withId, stationId, uid) || withId;
    case 'energy':
      return sanitizeEnergyRecord(withId, stationId, uid) || withId;
    case 'solarSystems':
      return sanitizeSolarSystem(withId, stationId, uid) || withId;
    case 'solarReadings':
      return sanitizeSolarReading(withId, stationId, uid) || withId;
    default:
      return withId;
  }
}

function isPermissionDeniedError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  return code === 'permission-denied' || msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied');
}

async function commitSingleSlice(slice) {
  const batch = writeBatch(db);
  for (const op of slice) {
    if (op.type === 'set') batch.set(op.ref, op.data);
    else if (op.type === 'update') batch.update(op.ref, op.data);
    else if (op.type === 'delete') batch.delete(op.ref);
  }
  await batch.commit();
}

async function commitOpsResilient(slice) {
  if (!slice.length) return;
  try {
    await commitSingleSlice(slice);
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      syncState = 'offline';
      renderSyncUI();
      scheduleAutoReconnect();
      throw err;
    }
    if (slice.length > 1 && isPermissionDeniedError(err)) {
      // Retry in smaller chunks (protects against cumulative Firestore batch rule-lookup limits
      // and isolates any single rejected document so valid writes succeed and exact path is reported).
      const step = slice.length > 5 ? 5 : 1;
      let firstHardErr = null;
      let firstHardPath = '';
      for (let j = 0; j < slice.length; j += step) {
        const sub = slice.slice(j, j + step);
        try {
          if (sub.length > 1) {
            await commitOpsResilient(sub);
          } else {
            await commitSingleSlice(sub);
          }
        } catch (subErr) {
          if (isOfflineFirestoreError(subErr)) throw subErr;
          if (!firstHardErr) {
            firstHardErr = subErr;
            firstHardPath = sub[0]?.path || `stations/${activeStationId}`;
          }
        }
      }
      if (firstHardErr) {
        if (String(firstHardErr?.message || '').startsWith('{')) throw firstHardErr;
        handleFirestoreError(firstHardErr, OperationType.WRITE, firstHardPath);
      }
      return;
    }
    handleFirestoreError(err, OperationType.WRITE, slice[0]?.path || `stations/${activeStationId}`);
  }
}

async function commitOpsChunked(ops) {
  if (!ops.length) return;
  // Deduplicate conflicting writes to the exact same path within a batch commit (last write wins)
  const dedupedMap = new Map();
  for (const op of ops) {
    const key = op.path || op.ref?.path || '';
    if (key) {
      dedupedMap.delete(key);
      dedupedMap.set(key, op);
    }
  }
  const uniqueOps = Array.from(dedupedMap.values());
  for (let i = 0; i < uniqueOps.length; i += BATCH_LIMIT) {
    const slice = uniqueOps.slice(i, i + BATCH_LIMIT);
    await commitOpsResilient(slice);
  }
}

async function pushLocalDiff(forceAll = false) {
  if (firestorePoisoned) {
    await syncViaRestFallbackIfNeeded(forceAll).catch(() => {});
    return;
  }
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

  if (!forceAll && !requiredCollectionsForRole().every((k) => initialLoadFlags[k])) {
    return;
  }

  if (pushInFlight) {
    pushQueued = true;
    return;
  }

  // Always flush atomic field operations first so queued bills/payments/phone updates
  // apply deltaBalance on live server docs before any full-member diff runs.
  if (!forceAll) {
    await flushOfflineQueue();
  }

  const localMaps = buildLocalNormalizedMaps(activeStationId, currentUser.uid);
  if (!localMaps) return;

  const sid = activeStationId;
  const remainingQueue = readOfflineQueue().filter((it) => !it.stationId || it.stationId === sid);
  const pendingQueueCustIds = new Set();
  const pendingQueueBillIds = new Set();
  const pendingQueuePayIds = new Set();
  for (const op of remainingQueue) {
    if (op.action === 'reading' && op.bill) {
      pendingQueueBillIds.add(toSafeDocId(op.bill.id, 'b'));
      if (op.customerId || op.bill.customerId) {
        pendingQueueCustIds.add(toSafeDocId(op.customerId || op.bill.customerId, 'c'));
      }
    } else if (op.action === 'payment' && op.payment) {
      pendingQueuePayIds.add(toSafeDocId(op.payment.id, 'p'));
      if (op.customerId || op.payment.customerId) {
        pendingQueueCustIds.add(toSafeDocId(op.customerId || op.payment.customerId, 'c'));
      }
    } else if (op.action === 'phone_update' && op.customerId) {
      pendingQueueCustIds.add(toSafeDocId(op.customerId, 'c'));
    }
  }

  const ops = [];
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
    'currencies',
    'energy',
    'solarSystems',
    'solarReadings',
  ];
  for (const colName of colNames) {
    const localCol = localMaps[colName];
    const prevHashes = lastSyncedHashes[colName];
    for (const [id, data] of localCol.entries()) {
      let writeDoc = data;
      if (!forceAll) {
        if (colName === 'bills' && pendingQueueBillIds.has(id)) continue;
        if (colName === 'payments' && pendingQueuePayIds.has(id)) continue;
        if (colName === 'customers' && pendingQueueCustIds.has(id)) continue;
        if (colName === 'customers' && recentlyFlushedQueueCustomerIds.has(id)) {
          const remoteRaw = remoteCollections.customers.get(id);
          if (!remoteRaw) continue;
          const srvDoc = sanitizeCustomer({ ...remoteRaw, id: remoteRaw.id ?? id }, sid, currentUser.uid);
          if (!srvDoc) continue;
          // Preserve atomic server balance/reads from the flushed queue while allowing non-balance edits (like address/name)
          writeDoc = {
            ...data,
            previousRead: srvDoc.previousRead,
            currentRead: srvDoc.currentRead,
            meter: srvDoc.meter,
            balance: srvDoc.balance,
          };
          localCol.set(id, writeDoc);
        }
      }
      const h = stableHash(writeDoc);
      if (forceAll || prevHashes.get(id) !== h) {
        ops.push({
          type: 'set',
          ref: doc(db, 'stations', sid, colName, id),
          path: `stations/${sid}/${colName}/${id}`,
          data: { ...writeDoc, updatedAt: ts },
        });
      }
    }
    if (!forceAll) {
      for (const prevId of prevHashes.keys()) {
        if (!localCol.has(prevId)) {
          if (colName === 'solarReadings' && remoteCollections.solarReadings.get(prevId)?.locked === true) {
            // Firestore rules forbid directly deleting locked monthly baselines; unlock first outside delete batch
            try {
              await updateDoc(doc(db, 'stations', sid, 'solarReadings', prevId), {
                locked: false,
                lockedAt: '',
                updatedAt: serverTimestamp(),
                updatedBy: currentUser.uid,
              });
            } catch {
              continue;
            }
          }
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
    const stillPending = pendingCountForStation(sid);
    if (!stillPending && hasOfflineDirty(sid) && !pendingQueueCustIds.size && !pendingQueueBillIds.size && !pendingQueuePayIds.size) {
      clearOfflineDirty(sid);
      writeSyncedHashesBaseline(sid);
      offlineMergePushedThisConnect = false;
    }
    if (forceAll && !stillPending && syncState !== 'error' && syncState !== 'offline') {
      lastSyncAt = new Date().toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      syncState = 'synced';
      setStatus('البيانات متطابقة تماماً مع السحابة.');
      renderSyncUI();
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

    if (!pendingQueueCustIds.size && !pendingQueueBillIds.size && !pendingQueuePayIds.size) {
      clearOfflineDirty(sid);
      recentlyFlushedQueueCustomerIds.clear();
    }
    writeSyncedHashesBaseline(sid);
    await flushOfflineQueue();
    if (syncState !== 'error' && syncState !== 'offline' && pendingCountForStation(sid) === 0) {
      lastSyncAt = new Date().toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      syncState = 'synced';
      setStatus(forceAll ? `تمت مزامنة ${ops.length} سجل مع السحابة بنجاح.` : '');
      if (offlineMergePushedThisConnect) {
        offlineMergePushedThisConnect = false;
        toast(`تمت مزامنة ${ops.length} تعديل محلي مع السحابة بنجاح`);
      }
    }
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      markOfflineDirty(sid);
      syncState = 'offline';
      setStatus('', false);
      scheduleAutoReconnect();
    } else {
      syncState = 'error';
      setStatus(friendlyErrorAr(err), true);
    }
  } finally {
    pushInFlight = false;
    if (!flushInFlight && !restFallbackSyncInFlight && syncState === 'syncing') {
      syncState = pendingCountForStation(sid) > 0 ? 'error' : 'synced';
    }
    renderSyncUI();
    if (pushQueued) {
      pushQueued = false;
      schedulePush();
    }
  }
}

let _offlineNotifyTimer = null;

function schedulePush() {
  if (isApplyingRemote || wipeInProgress) return;
  if (isCollector()) {
    // Collectors push immediately via enqueueFieldOperation / flushOfflineQueue
    return;
  }
  const sid = activeStationId || pinnedSession?.stationId || (() => {
    try { return localStorage.getItem(LOCAL_ACTIVE_STATION_KEY) || ''; } catch { return ''; }
  })();
  const onlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
  const required = requiredCollectionsForRole();
  const readyOnline = Boolean(
    onlineNow &&
    activeStationId &&
    currentUser &&
    isAuthorizedAuthUser(currentUser) &&
    syncState !== 'offline' &&
    required.every((k) => initialLoadFlags[k])
  );
  if (!readyOnline) {
    if (sid) {
      if (_offlineNotifyTimer) clearTimeout(_offlineNotifyTimer);
      _offlineNotifyTimer = setTimeout(() => {
        _offlineNotifyTimer = null;
        markOfflineDirty(sid);
        renderSyncUI();
        if (onlineNow) {
          if (hasValidPinnedSession()) {
            syncViaRestFallbackIfNeeded(false).catch(() => {});
          } else {
            scheduleAutoReconnect();
          }
        }
      }, 180);
    }
    return;
  }
  markOfflineDirty(sid);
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

async function loadOwnedStations(user) {
  if (!db || !user?.uid || !user?.emailVerified) return [];
  try {
    const q = query(
      collection(db, 'stations'),
      where('ownerId', '==', user.uid),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        userId: user.uid,
        stationId: d.id,
        stationName: clampStr(data.name, 120, 'المنير'),
        stationStatus: data.status === 'suspended' ? 'suspended' : 'active',
        role: 'owner',
      };
    });
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      throw err;
    }
    return [];
  }
}

async function refreshStationsList(user = currentUser) {
  if (!db || !user?.uid) return userStations;
  const baseLinks = await loadUserStations(user).catch((err) => {
    if (isOfflineFirestoreError(err)) throw err;
    return [...userStations];
  });
  const merged = new Map();
  for (const s of baseLinks) {
    if (s?.stationId) {
      merged.set(s.stationId, {
        ...s,
        stationStatus: s.stationStatus || 'active',
      });
    }
  }
  if (user.emailVerified) {
    const owned = await loadOwnedStations(user).catch((err) => {
      if (isOfflineFirestoreError(err)) throw err;
      return [];
    });
    for (const st of owned) {
      const prev = merged.get(st.stationId);
      merged.set(st.stationId, {
        ...(prev || {}),
        ...st,
        stationName: st.stationName || prev?.stationName || st.stationId,
        stationStatus: st.stationStatus || 'active',
        role: prev?.role || 'owner',
      });
    }
  }
  const list = Array.from(merged.values());
  const isOwnerUser = isBootstrappedAdmin(user);
  const hydrated = [];
  for (const st of list) {
    if (st.stationId === activeStationId && activeStationDoc) {
      hydrated.push({
        ...st,
        stationName: clampStr(activeStationDoc.name, 120, st.stationName || 'المنير'),
        stationStatus: activeStationDoc.status === 'suspended' ? 'suspended' : 'active',
      });
      continue;
    }
    try {
      const sSnap = await withOfflineTimeout(getDoc(doc(db, 'stations', st.stationId)), 5000);
      if (!sSnap.exists()) {
        if (st.role !== 'collector') {
          deleteDoc(doc(db, 'users', user.uid, 'stations', st.stationId)).catch(() => {});
        }
        continue;
      }
      const sData = sSnap.data() || {};
      hydrated.push({
        ...st,
        stationName: clampStr(sData.name, 120, st.stationName || 'المنير'),
        stationStatus: sData.status === 'suspended' ? 'suspended' : 'active',
      });
    } catch (err) {
      if (isOfflineFirestoreError(err)) {
        hydrated.push(st);
      } else if (isOwnerUser && st.role === 'owner') {
        hydrated.push(st);
      }
    }
  }
  userStations = hydrated.sort((a, b) =>
    String(a.stationName || '').localeCompare(String(b.stationName || ''), 'ar')
  );
  renderSyncUI();
  return userStations;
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

async function verifyMembershipRestFallback(stationId, user) {
  const cfg = loadedFirebaseConfig || readCachedFirebaseConfig() || DEFAULT_FIREBASE_CONFIG;
  if (!cfg?.projectId || !user || typeof user.getIdToken !== 'function') return null;
  try {
    const token = await user.getIdToken();
    if (!token) return null;
    const dbId = cfg.firestoreDatabaseId || '(default)';
    const url =
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}` +
      `/databases/${encodeURIComponent(dbId)}/documents/stations/${encodeURIComponent(stationId)}/members/${encodeURIComponent(user.uid)}`;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const tmr = ctrl ? setTimeout(() => ctrl.abort(), 6500) : null;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: ctrl ? ctrl.signal : undefined,
    }).finally(() => { if (tmr) clearTimeout(tmr); });
    if (res.status === 404) {
      if (isBootstrappedAdmin(user)) {
        const stRes = await restGetDocJson(cfg, token, `stations/${encodeURIComponent(stationId)}`).catch(() => null);
        if (stRes?.exists) {
          return {
            status: 'ok',
            data: {
              uid: user.uid,
              stationId,
              email: authEmailLower(user),
              displayName: clampRawStr(user.displayName || authEmailLower(user).split('@')[0] || '', 120),
              role: 'owner',
              assignedGroup: '',
              collectorCode: '',
            },
          };
        }
      }
      return { status: 'missing', data: null };
    }
    if (res.status === 403) return { status: 'denied', data: null };
    if (!res.ok) return null;
    const md = await res.json();
    const f = md?.fields || {};
    const mData = {
      uid: String(f.uid?.stringValue || user.uid),
      stationId: String(f.stationId?.stringValue || stationId),
      email: String(f.email?.stringValue || authEmailLower(user)),
      displayName: String(f.displayName?.stringValue || user.displayName || ''),
      role: String(f.role?.stringValue || ''),
      assignedGroup: String(f.assignedGroup?.stringValue || ''),
      collectorCode: String(f.collectorCode?.stringValue || ''),
      status: String(f.status?.stringValue || 'active'),
    };
    if (mData.status === 'disabled' && !isBootstrappedAdmin(user)) {
      return { status: 'disabled', data: mData };
    }
    if (!VALID_ROLES.has(mData.role)) {
      return { status: 'missing', data: null };
    }
    return { status: 'ok', data: mData };
  } catch {
    return null;
  }
}

async function verifyMembership(stationId, user) {
  const onlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
  const pinnedForStation = Boolean(
    hasValidPinnedSession() &&
    pinnedSession.stationId === stationId &&
    (!pinnedSession.uid || pinnedSession.uid === user.uid || pinnedSession.email === authEmailLower(user))
  );
  const timeoutMs = pinnedForStation ? 4000 : 5000;
  const memberRef = doc(db, 'stations', stationId, 'members', user.uid);
  try {
    let mSnap = null;
    if (onlineNow) {
      try {
        setFirestoreNetworkOffline(false);
        mSnap = await withOfflineTimeout(getDocFromServer(memberRef), timeoutMs);
      } catch (srvErr) {
        if (String(srvErr?.code || '') === 'permission-denied') {
          return { status: 'denied', data: null, error: srvErr };
        }
        const restRes = await verifyMembershipRestFallback(stationId, user);
        if (restRes) return restRes;
        if (!pinnedForStation) {
          return { status: 'offline', data: null, error: srvErr };
        }
        mSnap = await withOfflineTimeout(getDoc(memberRef), 3500);
      }
    } else {
      mSnap = await withOfflineTimeout(getDoc(memberRef), timeoutMs);
    }
    if (mSnap && mSnap.exists()) {
      const mData = mSnap.data();
      if (mData?.status === 'disabled' && !isBootstrappedAdmin(user)) {
        return { status: 'disabled', data: mData };
      }
      return { status: 'ok', data: mData };
    }
    if (isBootstrappedAdmin(user)) {
      const stSnap = await withOfflineTimeout(
        onlineNow ? getDocFromServer(doc(db, 'stations', stationId)) : getDoc(doc(db, 'stations', stationId)),
        timeoutMs
      );
      if (stSnap.exists()) {
        return {
          status: 'ok',
          data: {
            uid: user.uid,
            stationId,
            email: authEmailLower(user),
            displayName: clampRawStr(user.displayName || authEmailLower(user).split('@')[0] || '', 120),
            role: 'owner',
            assignedGroup: '',
            collectorCode: '',
          },
        };
      }
    }
    return { status: 'missing', data: null };
  } catch (err) {
    const code = String(err?.code || '');
    if (code === 'permission-denied') {
      return { status: 'denied', data: null, error: err };
    }
    if (onlineNow) {
      const restRes = await verifyMembershipRestFallback(stationId, user);
      if (restRes) return restRes;
    }
    return { status: 'offline', data: null, error: err };
  }
}

async function kickSuspendedOrDisabledSession(message, sidToUnlink = '') {
  activeHandleUserSeq++;
  pendingLoginToastName = '';
  clearStationListeners();
  if (sidToUnlink && currentUser?.uid) {
    try {
      await deleteDoc(doc(db, 'users', currentUser.uid, 'stations', sidToUnlink));
    } catch {
      // ignore
    }
    userStations = userStations.filter((s) => s.stationId !== sidToUnlink);
  }
  const wasStaff = isStaffEmail(authEmailLower(currentUser));
  activeStationId = '';
  clearPinnedSession(false);
  clearRestAuth();
  setMyRole('');
  clearCollectorLocalCache();
  try {
    localStorage.removeItem(LOCAL_ACTIVE_STATION_KEY);
  } catch {
    // ignore
  }
  if (wasStaff && auth?.currentUser) {
    isExplicitSignOut = true;
    try {
      await signOut(auth);
    } catch {
      // ignore
    }
    isExplicitSignOut = false;
    currentUser = null;
  }
  syncState = 'error';
  loginGateDismissed = false;
  unauthGateMessage = message;
  try { window.closeModal?.(); } catch {}
  try { window.applyRoleUI?.(''); } catch {}
  try {
    document.getElementById('globalSearchOverlay')?.classList?.remove('open');
    const updOv = document.getElementById('appUpdateOverlay');
    if (updOv) updOv.style.display = 'none';
  } catch {}
  setStatus(message, true);
  setLoginGateMessage(message, true);
  renderSyncUI();
}

async function connectToStation(stationId, expectedSeq = 0) {
  if (firestorePoisoned) {
    syncViaRestFallbackIfNeeded(false).catch(() => {});
    return;
  }
  if (!db || !currentUser || !isAuthorizedAuthUser(currentUser)) return;
  if (!stationId || !SAFE_ID_RE.test(stationId)) return;
  if (expectedSeq && expectedSeq !== activeHandleUserSeq) return;
  const myConnectSeq = ++activeConnectSeq;
  const connectUid = currentUser.uid;

  clearStationListeners();
  syncState = 'connecting';
  renderSyncUI();

  const check = await verifyMembership(stationId, currentUser);
  if ((expectedSeq && expectedSeq !== activeHandleUserSeq) || myConnectSeq !== activeConnectSeq) return;
  if (!currentUser || currentUser.uid !== connectUid || firestorePoisoned) return;
  if (check.status === 'offline') {
    // Keep pinned session & cached role intact during offline / weak network without alarms
    if (hasValidPinnedSession() && pinnedSession.role && !myRole) {
      setMyRole(pinnedSession.role);
    }
    syncState = 'offline';
    setStatus('', false);
    renderSyncUI();
    scheduleAutoReconnect();
    return;
  }

  if (check.status === 'disabled') {
    await kickSuspendedOrDisabledSession('تم إيقاف حسابك مؤقتاً من قِبل إدارة المحطة. تواصل مع المدير لإعادة التفعيل.');
    return;
  }

  const member = check.data;
  if (!member) {
    await kickSuspendedOrDisabledSession(
      'تم إلغاء صلاحية الوصول لهذه المحطة من قبل المالك أو لم تعد متاحة.',
      stationId
    );
    return;
  }

  const isOwnerAccount = isBootstrappedAdmin(currentUser);
  const resolvedRole = isOwnerAccount ? 'owner' : (member.role || 'collector');

  // Verify station exists and is not suspended (for non-owners) before pinning/listening
  let preStationDoc = null;
  try {
    const stPreSnap = await withOfflineTimeout(
      getDoc(doc(db, 'stations', stationId)),
      4500
    );
    if (!stPreSnap.exists()) {
      await kickSuspendedOrDisabledSession('لم تعد هذه المحطة متوفرة في السحابة.', stationId);
      return;
    }
    preStationDoc = stPreSnap.data();
  } catch (stErr) {
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      try {
        const cfg = loadedFirebaseConfig || readCachedFirebaseConfig() || DEFAULT_FIREBASE_CONFIG;
        const tok = await currentUser.getIdToken();
        if (tok && cfg?.projectId) {
          const rSt = await restGetDocJson(cfg, tok, `stations/${encodeURIComponent(stationId)}`);
          if (rSt.exists && rSt.data) preStationDoc = rSt.data;
          else if (rSt.exists === false) {
            await kickSuspendedOrDisabledSession('لم تعد هذه المحطة متوفرة في السحابة.', stationId);
            return;
          }
        }
      } catch {
        // fallback below
      }
    }
    if (!preStationDoc && isOfflineFirestoreError(stErr)) {
      if (hasValidPinnedSession() && pinnedSession.role && !myRole) {
        setMyRole(pinnedSession.role);
      }
      syncState = 'offline';
      setStatus('', false);
      renderSyncUI();
      scheduleAutoReconnect();
      return;
    }
  }

  if ((expectedSeq && expectedSeq !== activeHandleUserSeq) || myConnectSeq !== activeConnectSeq) return;
  if (!currentUser || currentUser.uid !== connectUid || firestorePoisoned) return;

  if (preStationDoc?.status === 'suspended' && !isOwnerAccount && resolvedRole !== 'owner') {
    const stLabel = clampStr(preStationDoc.name, 120, stationId);
    await kickSuspendedOrDisabledSession(
      `تم إيقاف محطة «${stLabel}» مؤقتاً من قِبل المالك. تواصل مع الإدارة لإعادة التفعيل.`
    );
    return;
  }

  if (preStationDoc) {
    activeStationDoc = preStationDoc;
  }

  activeStationId = stationId;
  myAssignedGroup = isOwnerAccount ? '' : normalizeGroupCode(member.assignedGroup);
  myCollectorCode = isOwnerAccount ? '' : normalizeCollectorCode(member.collectorCode);
  setMyRole(resolvedRole);
  try {
    localStorage.setItem(LOCAL_ACTIVE_STATION_KEY, stationId);
  } catch {
    // ignore
  }
  const existingLink = userStations.find((s) => s.stationId === stationId);
  if (existingLink && preStationDoc) {
    existingLink.stationName = clampStr(preStationDoc.name, 120, existingLink.stationName || 'المنير');
    existingLink.stationStatus = preStationDoc.status === 'suspended' ? 'suspended' : 'active';
  }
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
  loginGateDismissed = true;
  setLoginGateMessage('', false, false);
  renderSyncUI();
  if (pendingLoginToastName) {
    const wName = pendingLoginToastName;
    pendingLoginToastName = '';
    toast(`مرحباً ${wName} — تم تثبيت تسجيل الدخول بنجاح`);
  }
  savePendingStationParam('');
  withOfflineTimeout(upsertUserProfile(currentUser, stationId), 4500).catch(() => {});

  const linkEntry = userStations.find((s) => s.stationId === stationId);
  if (!linkEntry) {
    try {
      const stName = clampStr(preStationDoc?.name, 120, 'المنير');
      await withOfflineTimeout(
        setDoc(doc(db, 'users', currentUser.uid, 'stations', stationId), {
          userId: currentUser.uid,
          stationId,
          stationName: stName,
          role: myRole,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        4500
      );
      await withOfflineTimeout(refreshStationsList(currentUser), 4500).catch(() => {});
    } catch {
      // ignore timeout/WebChannel hiccup
    }
  } else if (linkEntry.role !== myRole) {
    try {
      await withOfflineTimeout(
        updateDoc(doc(db, 'users', currentUser.uid, 'stations', stationId), {
          role: myRole,
          updatedAt: serverTimestamp(),
        }),
        4500
      );
      linkEntry.role = myRole;
    } catch {
      // ignore
    }
  }

  // First flush any offline field operations recorded before reconnect!
  await flushOfflineQueue();
  if ((expectedSeq && expectedSeq !== activeHandleUserSeq) || myConnectSeq !== activeConnectSeq) return;
  if (!currentUser || currentUser.uid !== connectUid || firestorePoisoned) return;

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
          clearCollectorLocalCache();
          syncState = 'idle';
          loginGateDismissed = false;
          setStatus('تم حذف هذه المحطة من السحابة.', true);
          renderSyncUI();
          return;
        }
        activeStationDoc = snap.data();
        const stRow = userStations.find((s) => s.stationId === sid);
        if (stRow) {
          stRow.stationName = clampStr(activeStationDoc?.name, 120, stRow.stationName || 'المنير');
          stRow.stationStatus = activeStationDoc?.status === 'suspended' ? 'suspended' : 'active';
        }
        if (activeStationDoc?.status === 'suspended' && !isBootstrappedAdmin(currentUser) && myRole !== 'owner') {
          kickSuspendedOrDisabledSession('تم إيقاف هذه المحطة مؤقتاً من قِبل المالك. تواصل مع الإدارة لإعادة التفعيل.');
          return;
        }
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
        scheduleApplyRemote(80);
        renderSyncUI();
        if (!isCollector() && typeof window !== 'undefined' && window.AlmunirAppUpdater?.checkOnSync) {
          window.AlmunirAppUpdater.checkOnSync(activeStationDoc, {
            isOwner: isBootstrappedAdmin(currentUser) || myRole === 'owner',
            autoApply: true,
          }).catch(() => {});
        } else if (!isCollector() && typeof window !== 'undefined' && window.AlmunirAppUpdater?.evaluateCloudUpdate) {
          window.AlmunirAppUpdater.evaluateCloudUpdate(activeStationDoc, {
            isOwner: isBootstrappedAdmin(currentUser) || myRole === 'owner',
          });
        }
        if (!snap.metadata?.fromCache) {
          autoPublishLatestVersionIfOwner().catch(() => {});
        }
      },
      (err) => {
        if (isFirestoreInternalAssertionError(err)) {
          markFirestorePoisoned(err);
          return;
        }
        if (isOfflineFirestoreError(err)) {
          syncState = 'offline';
          setStatus('', false);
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
    : ['customers', 'bills', 'payments', 'accounts', 'ledger', 'currencies', 'energy', 'solarSystems', 'solarReadings'];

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
          const alreadyLoaded = Boolean(initialLoadFlags[colName]);
          if (alreadyLoaded && typeof snap.docChanges === 'function') {
            const changes = snap.docChanges();
            if (!changes.length) return;
            const map = remoteCollections[colName] || new Map();
            const hashes = lastSyncedHashes[colName] || new Map();
            for (const ch of changes) {
              const id = ch.doc.id;
              if (ch.type === 'removed') {
                map.delete(id);
                hashes.delete(id);
              } else {
                const d = ch.doc.data();
                map.set(id, d);
                const normDoc = sanitizeRemoteDocForHash(colName, id, d, sid, uid);
                hashes.set(id, stableHash(normDoc));
              }
            }
            remoteCollections[colName] = map;
            lastSyncedHashes[colName] = hashes;
          } else {
            const map = new Map();
            const hashes = new Map();
            snap.forEach((docSnap) => {
              const d = docSnap.data();
              map.set(docSnap.id, d);
              const normDoc = sanitizeRemoteDocForHash(colName, docSnap.id, d, sid, uid);
              hashes.set(docSnap.id, stableHash(normDoc));
            });
            remoteCollections[colName] = map;
            lastSyncedHashes[colName] = hashes;
            initialLoadFlags[colName] = true;
          }
          scheduleApplyRemote(alreadyLoaded ? 120 : 60);
        },
        (err) => {
          if (isFirestoreInternalAssertionError(err)) {
            markFirestorePoisoned(err);
            return;
          }
          if (collectorMode && (err?.code === 'permission-denied' || String(err?.message || '').toLowerCase().includes('permission'))) {
            checkCollectorMembershipNow().catch(() => {});
            return;
          }
          if (isOfflineFirestoreError(err)) {
            syncState = 'offline';
            setStatus('', false);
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
          if (!snap.exists() || snap.data()?.status === 'disabled') {
            const msg = snap.exists()
              ? 'تم إيقاف حسابك مؤقتاً من قِبل إدارة المحطة. تواصل مع المدير لإعادة التفعيل.'
              : 'تمت إزالة حسابك من هذه المحطة من قبل الإدارة.';
            kickSuspendedOrDisabledSession(msg);
            return;
          }
          const d = snap.data();
          membersList = [{ id: snap.id, ...d }];
          if (d.role && d.role !== myRole) {
            // Promoted or changed role — defer reconnect outside onSnapshot stack
            setTimeout(() => {
              connectToStation(sid, activeHandleUserSeq);
            }, 0);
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
          if (isFirestoreInternalAssertionError(err)) {
            markFirestorePoisoned(err);
            return;
          }
          if (err?.code === 'permission-denied' || String(err?.message || '').toLowerCase().includes('permission')) {
            kickSuspendedOrDisabledSession('تم إيقاف أو حذف حسابك من هذه المحطة. تواصل مع إدارة المحطة.');
            return;
          }
          if (isOfflineFirestoreError(err)) {
            syncState = 'offline';
            scheduleAutoReconnect();
            return;
          }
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
          if ((!me || me.status === 'disabled') && !isBootstrappedAdmin()) {
            const msg = me?.status === 'disabled'
              ? 'تم إيقاف حسابك مؤقتاً من قِبل إدارة المحطة. تواصل مع المدير لإعادة التفعيل.'
              : 'تمت إزالة حسابك من هذه المحطة من قبل المالك.';
            kickSuspendedOrDisabledSession(msg);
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
          if (me) {
            const effectiveRole = isBootstrappedAdmin() ? 'owner' : me.role;
            if (effectiveRole && effectiveRole !== myRole) {
              // If demoted to collector, defer reconnect outside onSnapshot stack
              if (effectiveRole === 'collector') {
                setTimeout(() => {
                  connectToStation(sid, activeHandleUserSeq);
                }, 0);
                return;
              }
              setMyRole(effectiveRole);
              if (pinnedSession && pinnedSession.stationId === sid) {
                writePinnedSession({ ...pinnedSession, role: effectiveRole });
              }
              attachAdminListenersIfAllowed(sid);
            }
          }
          renderSyncUI();
          const cashActive = Boolean(document.getElementById('cash')?.classList?.contains('active'));
          if (cashActive && typeof window.drawPayments === 'function') window.drawPayments();
          if (cashActive && window._cashMergedTab !== 'vouchers' && typeof window.AlmunirOwnerReports?.render === 'function') {
            window.AlmunirOwnerReports.render();
          }
        },
        (err) => {
          if (isFirestoreInternalAssertionError(err)) {
            markFirestorePoisoned(err);
            return;
          }
          if (isOfflineFirestoreError(err)) {
            syncState = 'offline';
            scheduleAutoReconnect();
            return;
          }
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

  if (!sid || (!canManageStation() && !canViewActivityLog())) {
    renderActivityUI();
    renderSyncUI();
    return;
  }

  if (canManageStation()) {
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
        if (isFirestoreInternalAssertionError(err)) {
          markFirestorePoisoned(err);
          return;
        }
        if (isOfflineFirestoreError(err)) return;
        try {
          handleFirestoreError(err, OperationType.LIST, `stations/${sid}/invites`);
        } catch {
          // logged
        }
      }
    );
  }

  if (!canViewActivityLog()) {
    renderActivityUI();
    renderSyncUI();
    return;
  }

  const actQ = query(collection(db, 'stations', sid, 'activity'), where('stationId', '==', sid));
  activityUnsub = onSnapshot(
    actQ,
    (snap) => {
      if (wipeInProgress) return;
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
      activityList = items.slice(0, 2500);
      activityInitialLoaded = true;

      if (newlyArrived.length === 1) {
        const ev = newlyArrived[0];
        const who = ev.actorName || ev.actorEmail || 'مستخدم';
        const kind = ev.action === 'payment' ? 'تحصيل جديد' : (ev.action === 'reading' ? 'قراءة جديدة' : 'تحديث');
        toast(`${kind} من ${who}: ${ev.customerName} (${moneyAr(ev.amount)})`);
      } else if (newlyArrived.length > 1) {
        toast(`وصلت ${newlyArrived.length} عمليات جديدة من المحصّلين الآن`);
      }

      if (activityRenderTimer) clearTimeout(activityRenderTimer);
      activityRenderTimer = setTimeout(() => {
        activityRenderTimer = null;
        renderActivityUI();
      }, 220);
    },
    (err) => {
      if (isFirestoreInternalAssertionError(err)) {
        markFirestorePoisoned(err);
        return;
      }
      if (isOfflineFirestoreError(err)) return;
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
  const handleSeq = ++activeHandleUserSeq;
  currentUser = user;
  const staffAccount = isStaffEmail(user.email);
  if (!isAuthorizedAuthUser(user)) {
    syncState = 'error';
    loginGateDismissed = false;
    unauthGateMessage = 'بريد هذا الحساب غير مؤكد. استخدم حساباً مفعّلاً أو تواصل مع إدارة المحطة.';
    setStatus(unauthGateMessage, true);
    setLoginGateMessage(unauthGateMessage, true, false);
    renderSyncUI();
    return;
  }
  unauthGateMessage = '';

  const hasPinnedForUser = Boolean(
    hasValidPinnedSession() &&
    (!pinnedSession.uid || pinnedSession.uid === user.uid || pinnedSession.email === authEmailLower(user))
  );
  if (hasPinnedForUser) {
    myAssignedGroup = normalizeGroupCode(pinnedSession.assignedGroup);
    myCollectorCode = normalizeCollectorCode(pinnedSession.collectorCode);
    const pinnedRole = isBootstrappedAdmin(user) ? 'owner' : pinnedSession.role;
    if (!myRole || myRole !== pinnedRole) {
      setMyRole(pinnedRole);
    }
  }

  const netTimeoutMs = hasPinnedForUser ? 4000 : 5500;
  syncState = 'connecting';
  pendingInvitesDetected = [];
  setStatus(hasPinnedForUser ? '' : 'جارٍ التحقق من الصلاحيات وربط المحطة…', false);

  try {
    if (hasPinnedForUser) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setFirestoreNetworkOffline(true);
        syncState = 'offline';
        setStatus('', false);
        renderSyncUI();
        return;
      }
      const reachable = await checkNetworkReachable(2200);
      if (!reachable) {
        setFirestoreNetworkOffline(true);
        syncState = 'offline';
        setStatus('', false);
        renderSyncUI();
        scheduleAutoReconnect();
        return;
      }
    }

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
      let linkedIds = [];
      try {
        const linked = await withOfflineTimeout(loadUserStations(user), 3500);
        linkedIds = (linked || []).map((s) => s.stationId).filter(Boolean);
      } catch {
        // ignore if first login or WebChannel slow
      }
      if (handleSeq !== activeHandleUserSeq) return;
      const staffCandidates = [
        urlStation,
        pinnedForUser,
        localSavedId,
        ...linkedIds,
        PRIMARY_STATION_ID,
      ].filter((id, idx, arr) => id && SAFE_ID_RE.test(id) && arr.indexOf(id) === idx);

      let matchedStation = '';
      let sawOffline = false;
      let sawDisabled = false;
      for (const sid of staffCandidates) {
        if (handleSeq !== activeHandleUserSeq) return;
        const res = await verifyMembership(sid, user);
        if (res.status === 'ok' && res.data) {
          matchedStation = sid;
          break;
        }
        if (res.status === 'disabled') sawDisabled = true;
        if (res.status === 'offline') sawOffline = true;
      }
      if (handleSeq !== activeHandleUserSeq) return;

      if (matchedStation) {
        if (urlStation && matchedStation === urlStation) clearStationParamFromUrl();
        setStatus('');
        await connectToStation(matchedStation, handleSeq);
        return;
      }

      if (sawOffline && !sawDisabled) {
        pendingLoginToastName = '';
        if (hasPinnedForUser) {
          syncState = 'offline';
          setStatus('', false);
          renderSyncUI();
          scheduleAutoReconnect();
          return;
        }
        syncState = 'error';
        isSigningIn = false;
        const offMsg = 'تعذر الاتصال بالخادم للتحقق من الصلاحية. تحقق من الإنترنت وأعد المحاولة.';
        setStatus(offMsg, true);
        setLoginGateMessage(offMsg, true, false);
        renderSyncUI();
        return;
      }

      // Membership was disabled, revoked, or never granted by the station manager
      pendingLoginToastName = '';
      const revokedMsg = sawDisabled
        ? 'تم إيقاف حسابك مؤقتاً من قِبل إدارة المحطة. تواصل مع المدير لإعادة التفعيل.'
        : 'هذا الحساب غير مفعّل في هذه المحطة أو تم إلغاء صلاحيته من قِبل مدير المحطة.';
      await kickSuspendedOrDisabledSession(revokedMsg);
      return;
    }

    const profileActiveId = await withOfflineTimeout(upsertUserProfile(user), netTimeoutMs);
    if (handleSeq !== activeHandleUserSeq) return;
    await withOfflineTimeout(refreshStationsList(user), netTimeoutMs);
    if (handleSeq !== activeHandleUserSeq) return;

    const candidates = new Set();
    if (urlStation) candidates.add(urlStation);
    if (pinnedSession?.stationId) candidates.add(pinnedSession.stationId);
    candidates.add(PRIMARY_STATION_ID);

    let autoJoinedStationId = '';
    for (const sid of candidates) {
      if (handleSeq !== activeHandleUserSeq) return;
      const alreadyMember = userStations.some((s) => s.stationId === sid);
      if (alreadyMember) continue;
      const inv = await withOfflineTimeout(probePendingInvite(sid, user), netTimeoutMs).catch(() => null);
      if (handleSeq !== activeHandleUserSeq) return;
      if (inv) {
        try {
          await withOfflineTimeout(acceptInviteAtomic(inv, user), netTimeoutMs);
          autoJoinedStationId = sid;
          await withOfflineTimeout(refreshStationsList(user), netTimeoutMs);
          toast(`تم قبول الدعوة وتثبيت الدخول لمحطة «${inv.stationName || sid}» (${roleShortAr(inv.role)})`);
        } catch (accErr) {
          pendingInvitesDetected.push(inv);
          setStatus(friendlyErrorAr(accErr), true);
        }
      }
    }
    if (handleSeq !== activeHandleUserSeq) return;

    let primaryCheckStatus = '';
    if (isBootstrappedAdmin(user) && !userStations.some((s) => s.stationId === PRIMARY_STATION_ID)) {
      const m = await verifyMembership(PRIMARY_STATION_ID, user);
      if (handleSeq !== activeHandleUserSeq) return;
      primaryCheckStatus = m.status;
      if (m.status === 'ok' && m.data) autoJoinedStationId = PRIMARY_STATION_ID;
      if (m.status === 'offline' && hasPinnedForUser) {
        syncState = 'offline';
        setStatus('', false);
        renderSyncUI();
        scheduleAutoReconnect();
        return;
      }
    }

    const isOwnerLogin = isBootstrappedAdmin(user);
    const pickOrder = [
      autoJoinedStationId,
      urlStation,
      pinnedForUser,
      profileActiveId,
      localSavedId,
      (userStations.find((s) => s.stationStatus !== 'suspended') || userStations[0])?.stationId || '',
    ].filter(Boolean);

    let chosen = '';
    for (const id of pickOrder) {
      const stEntry = userStations.find((s) => s.stationId === id);
      if (stEntry && (isOwnerLogin || stEntry.stationStatus !== 'suspended')) {
        chosen = id;
        break;
      }
      if (id === autoJoinedStationId) {
        chosen = id;
        break;
      }
    }
    if (!chosen && userStations.length > 0 && isOwnerLogin) {
      chosen = userStations[0].stationId;
    }

    const wasGateOpen = $('unifiedLoginGate')?.style.display === 'flex';
    if (chosen) {
      clearAutoReconnect();
      if (urlStation && chosen === urlStation) clearStationParamFromUrl();
      setStatus('');
      setLoginGateMessage('', false, false);
      setGoogleAuthHelp('');
      loginGateDismissed = true;
      await connectToStation(chosen, handleSeq);
      if (handleSeq !== activeHandleUserSeq) return;
      if (wasGateOpen && isBootstrappedAdmin(user) && activeStationId === chosen) {
        pendingLoginToastName = '';
        toast('مرحباً — تم تسجيل الدخول بصلاحية المالك ومزامنة المحطة');
      }
    } else if (
      !urlStation &&
      isBootstrappedAdmin(user) &&
      user.emailVerified &&
      primaryCheckStatus === 'missing' &&
      userStations.length === 0 &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
    ) {
      clearAutoReconnect();
      setLoginGateMessage('', false, false);
      setGoogleAuthHelp('');
      loginGateDismissed = true;
      renderUnifiedLoginGate();
      await createStationWorkspace(true);
    } else if (urlStation) {
      clearAutoReconnect();
      clearPinnedSession(false);
      setMyRole('');
      clearCollectorLocalCache();
      syncState = 'idle';
      loginGateDismissed = false;
      setGoogleAuthHelp('');
      unauthGateMessage = `هذا الحساب (${user.email}) غير مصرح له بالدخول للمحطة «${urlStation}». اطلب من المالك إضافة بريدك ثم اضغط «تحقق وانضمام».`;
      setStatus(unauthGateMessage, true);
      const input = $('csJoinStationInput');
      if (input) input.value = urlStation;
      const lgIn = $('lgJoinStationInput');
      if (lgIn) lgIn.value = urlStation;
      renderUnifiedLoginGate();
      renderSyncUI();
    } else {
      clearAutoReconnect();
      clearPinnedSession(false);
      setMyRole('');
      clearCollectorLocalCache();
      syncState = 'idle';
      loginGateDismissed = false;
      setGoogleAuthHelp('');
      unauthGateMessage = `هذا الحساب (${user.email}) غير مصرح له باستخدام التطبيق. اطلب من مالك المحطة إضافته وتفعيله أولاً، أو بدّل الحساب.`;
      setStatus(unauthGateMessage, true);
      const lgIn = $('lgJoinStationInput');
      if (lgIn && !lgIn.value) lgIn.value = PRIMARY_STATION_ID;
      renderUnifiedLoginGate();
      renderSyncUI();
    }
  } catch (err) {
    // Keep pinned session alive seamlessly if offline / lie-fi occurs without showing scary warnings
    const offlineNow = isOfflineFirestoreError(err) || hasPinnedForUser;
    syncState = offlineNow ? 'offline' : 'error';
    setStatus(offlineNow ? '' : friendlyErrorAr(err), !offlineNow);
    renderSyncUI();
    if (offlineNow) {
      scheduleAutoReconnect();
    }
  }
}

function isAndroidWebView() {
  if (typeof navigator === 'undefined') return false;
  const ua = String(navigator.userAgent || '');
  return /\bAndroid\b/i.test(ua) && (/\bwv\b/i.test(ua) || /;\s*wv\)/i.test(ua));
}

function setGoogleAuthHelp(html = '') {
  for (const id of ['csGoogleHelp', 'lgGoogleHelp']) {
    const el = $(id);
    if (!el) continue;
    el.innerHTML = html;
    el.style.display = html ? 'block' : 'none';
  }
}

function buildGoogleErrorHelpHtml(code) {
  if (code === 'auth/unauthorized-domain') {
    const host = typeof location !== 'undefined' ? String(location.hostname || '') : '';
    const safeHost = escHtml(host || 'النطاق الحالي');
    const copyBtn = host
      ? `<button type="button" class="small secondary" onclick="if(window.copyQuickText)copyQuickText('${safeHost}','النطاق');else navigator.clipboard?.writeText('${safeHost}')">نسخ النطاق</button>`
      : '';
    return `<div class="notice is-warn" style="padding:8px 10px;font-size:12px;margin:0">
      <div>أضف النطاق <b class="num" dir="ltr">${safeHost}</b> إلى <b>Authorized domains</b> في إعدادات Firebase ثم أعد المحاولة:</div>
      <div class="actions" style="margin-top:6px;gap:6px">
        ${copyBtn}
        <a href="${FIREBASE_AUTH_DOMAINS_URL}" target="_blank" rel="noopener noreferrer" class="btn-like small">فتح إعدادات النطاقات (Firebase)</a>
      </div>
    </div>`;
  }
  if (code === 'auth/operation-not-allowed') {
    return `<div class="notice is-warn" style="padding:8px 10px;font-size:12px;margin:0">
      <div>مزوّد الدخول غير مفعّل في مشروع Firebase. فعّله من لوحة التحكم ثم أعد المحاولة:</div>
      <div class="actions" style="margin-top:6px">
        <a href="${FIREBASE_AUTH_PROVIDERS_URL}" target="_blank" rel="noopener noreferrer" class="btn-like small">فتح الإعدادات</a>
      </div>
    </div>`;
  }
  if (code === 'auth/webview-disallowed') {
    const shareUrl = 'https://ais-pre-h2m4vpzjdc2o3sj7dacngj-1027699114895.europe-west2.run.app/?station=almunir_main';
    return `<div class="notice is-info" style="padding:8px 10px;font-size:12px;margin:0">
      <div>استخدم الدخول باسم المستخدم وكلمة المرور أو افتح الرابط في المتصفح:</div>
      <div class="actions" style="margin-top:6px">
        <a href="${shareUrl}" target="_blank" rel="noopener noreferrer" class="btn-like small good">فتح في المتصفح</a>
      </div>
    </div>`;
  }
  if (code === 'auth/iframe-popup-blocked') {
    const curUrl = typeof location !== 'undefined' && /^https?:$/i.test(location.protocol)
      ? location.href
      : 'https://ais-pre-h2m4vpzjdc2o3sj7dacngj-1027699114895.europe-west2.run.app/?station=almunir_main';
    return `<div class="notice is-info" style="padding:8px 10px;font-size:12px;margin:0">
      <div>المتصفح منع النافذة المنبثقة داخل المعاينة. افتح التطبيق في تبويب مستقل:</div>
      <div class="actions" style="margin-top:6px">
        <a href="${escHtml(curUrl)}" target="_blank" rel="noopener noreferrer" class="btn-like small good">فتح في تبويب جديد</a>
      </div>
    </div>`;
  }
  return '';
}

function reportGoogleAuthMsg(msg, isError = false, helpCode = '') {
  setStatus(msg, isError);
  setLoginGateMessage(msg, isError, false);
  setGoogleAuthHelp(helpCode ? buildGoogleErrorHelpHtml(helpCode) : '');
  if (isError && msg) toast(msg);
}

// ── Public Actions ──
async function signIn(options = {}) {
  if (isSigningIn) return;
  setGoogleAuthHelp('');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    reportGoogleAuthMsg('أنت تعمل الآن دون اتصال بالإنترنت. يمكنك المتابعة محلياً والمزامنة فور عودة الشبكة.', false);
    return;
  }
  if (typeof location !== 'undefined' && !/^https?:$/i.test(location.protocol)) {
    reportGoogleAuthMsg('تسجيل الدخول يتطلب فتح التطبيق عبر رابط ويب (HTTPS).', true);
    return;
  }
  if (isAndroidWebView()) {
    reportGoogleAuthMsg('استخدم الاسم وكلمة المرور لتسجيل الدخول.', true, 'auth/webview-disallowed');
    return;
  }
  const urlSt = getStationParamFromUrl();
  if (urlSt) savePendingStationParam(urlSt);

  await ensureInitialized();
  if (!auth || !googleProvider) {
    reportGoogleAuthMsg('تعذر تهيئة خدمة تسجيل الدخول. تحقق من الاتصال ثم أعد المحاولة.', true);
    return;
  }

  await ensureAuthPersistence();
  isSigningIn = true;
  renderSyncUI();
  setStatus('جارٍ فتح نافذة تسجيل الدخول…');
  setLoginGateMessage('جارٍ فتح نافذة تسجيل الدخول…', false, false);

  try {
    const rememberedEmail = readLastEmail();
    const useSavedHint = options?.selectAccount === false && rememberedEmail && !isStaffEmail(rememberedEmail);
    const customParams = useSavedHint
      ? { login_hint: rememberedEmail }
      : { prompt: 'select_account' };
    googleProvider.setCustomParameters(customParams);
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code = err?.code || '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      if (!isEmbeddedIframe()) {
        setStatus('تم حظر النافذة المنبثقة. جارٍ التحويل لتسجيل الدخول…');
        setLoginGateMessage('تم حظر النافذة المنبثقة. جارٍ التحويل لتسجيل الدخول…', false, false);
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (rErr) {
          const rCode = rErr?.code || '';
          reportGoogleAuthMsg(rErr?.message || 'تعذر تسجيل الدخول.', true, rCode);
        }
      } else {
        reportGoogleAuthMsg('المتصفح منع النافذة المنبثقة داخل المعاينة.', true, 'auth/iframe-popup-blocked');
      }
    } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      setStatus('تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.', false);
      setLoginGateMessage('تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.', false, false);
    } else if (code === 'auth/unauthorized-domain') {
      reportGoogleAuthMsg('هذا النطاق غير مضاف في النطاقات المصرح بها في Firebase.', true, 'auth/unauthorized-domain');
    } else if (code === 'auth/operation-not-allowed') {
      reportGoogleAuthMsg('خيار الدخول غير مفعّل في لوحة تحكم Firebase.', true, 'auth/operation-not-allowed');
    } else if (code === 'auth/network-request-failed') {
      reportGoogleAuthMsg('تعذر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة.', true);
    } else if (code === 'auth/user-disabled') {
      reportGoogleAuthMsg('تم تعطيل هذا الحساب. تواصل مع إدارة المحطة.', true);
    } else {
      reportGoogleAuthMsg(err?.message || 'تعذر تسجيل الدخول.', true);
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

const VALID_ROLES = new Set(['owner', 'admin', 'editor', 'collector']);

function hasValidPinnedSession() {
  return Boolean(
    pinnedSession &&
    pinnedSession.uid &&
    pinnedSession.stationId &&
    VALID_ROLES.has(String(pinnedSession.role || ''))
  );
}

function isAccessGranted() {
  const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
  const pinnedOk = hasValidPinnedSession() && !isExplicitSignOut;
  const hasRestToken = Boolean(readRestAuth()?.refreshToken);
  if (currentUser) {
    if (isAuthorizedAuthUser(currentUser) && activeStationId && VALID_ROLES.has(myRole)) {
      return true;
    }
    if (
      pinnedOk &&
      (!pinnedSession.uid || pinnedSession.uid === currentUser.uid || pinnedSession.email === authEmailLower(currentUser)) &&
      (offlineNow || ['connecting', 'syncing', 'synced', 'offline', 'error'].includes(syncState))
    ) {
      return true;
    }
    return false;
  }
  if (!authStateResolved && pinnedOk) return true;
  if (pinnedOk && (offlineNow || hasRestToken || ['offline', 'error', 'connecting', 'syncing', 'synced'].includes(syncState))) {
    return true;
  }
  return false;
}

function canShowGoogleSignInUi() {
  if (typeof location === 'undefined') return false;
  if (!/^https?:$/i.test(location.protocol)) return false;
  if (typeof window !== 'undefined' && (window.__ALMUNIR_SINGLE_FILE__ || window.AndroidApp)) return false;
  if (isAndroidWebView()) return false;
  const h = String(location.hostname || '').toLowerCase();
  if (h.endsWith('.androidplatform.net') || h.endsWith('.localhost')) return false;
  return true;
}

function renderUnifiedLoginGate() {
  const gate = $('unifiedLoginGate');
  const unlocked = isAccessGranted();
  if (typeof window !== 'undefined' && typeof window.applyAuthLockState === 'function') {
    window.applyAuthLockState(!unlocked);
  } else if (typeof document !== 'undefined' && document.body) {
    document.body.classList.toggle('auth-locked', !unlocked);
  }
  if (!gate) return;
  gate.style.display = unlocked ? 'none' : 'flex';
  if (unlocked) return;

  const formBox = $('lgFormBox');
  if (formBox) formBox.style.display = 'block';

  if (currentUser && !activeStationId && syncState !== 'connecting' && unauthGateMessage) {
    setLoginGateMessage(unauthGateMessage, true, false);
  }

  const uIn = $('lgStaffUser');
  if (uIn && !uIn.value) {
    const lastStaff = readLastStaffName();
    if (lastStaff) uIn.value = lastStaff;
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
  setGoogleAuthHelp('');
  renderUnifiedLoginGate();
}

function dismissLoginGate() {
  if (!isAccessGranted()) {
    renderUnifiedLoginGate();
    return;
  }
  loginGateDismissed = true;
  const gate = $('unifiedLoginGate');
  if (gate) gate.style.display = 'none';
  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.remove('auth-locked');
  }
}

function parseStationIdInput(raw) {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (SAFE_ID_RE.test(v)) return v;
  try {
    const u = new URL(v);
    const q = String(u.searchParams.get('station') || '').trim();
    if (SAFE_ID_RE.test(q)) return q;
  } catch {
    const m = v.match(/[?&]station=([a-zA-Z0-9_-]{1,128})/);
    if (m && SAFE_ID_RE.test(m[1])) return m[1];
  }
  return '';
}

async function performRestPasswordLogin(restCfg, rawUser, rawPass, sid, isGate, passInput, allowPrimaryFallback = false) {
  const isEmailInput = rawUser.includes('@');
  const tryLoginForSid = async (targetSid) => {
    const loginEmail = isEmailInput
      ? rawUser.replace(/\s+/g, '').toLowerCase()
      : await deriveStaffEmail(targetSid, rawUser);
    const r = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(restCfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: rawPass, returnSecureToken: true }),
      }
    );
    const d = await r.json();
    return { r, d, loginEmail, targetSid };
  };

  let attempt = await tryLoginForSid(sid);
  if (
    (!attempt.r.ok || !attempt.d?.idToken || !attempt.d?.localId) &&
    allowPrimaryFallback &&
    !isEmailInput &&
    sid !== PRIMARY_STATION_ID
  ) {
    const ecFirst = String(attempt.d?.error?.message || '').toUpperCase();
    if (ecFirst.includes('INVALID_LOGIN_CREDENTIALS') || ecFirst.includes('INVALID_PASSWORD') || ecFirst.includes('EMAIL_NOT_FOUND')) {
      const fb = await tryLoginForSid(PRIMARY_STATION_ID);
      if (fb.r.ok && fb.d?.idToken && fb.d?.localId) {
        attempt = fb;
        sid = PRIMARY_STATION_ID;
      }
    }
  }

  const { r, d, loginEmail } = attempt;
  if (!r.ok || !d.idToken || !d.localId) {
    const ec = String(d?.error?.message || '').toUpperCase();
    const errObj = new Error(ec || 'auth/invalid-credential');
    if (ec.includes('INVALID_LOGIN_CREDENTIALS') || ec.includes('INVALID_PASSWORD') || ec.includes('EMAIL_NOT_FOUND') || ec.includes('INVALID_EMAIL')) {
      errObj.code = 'auth/invalid-credential';
    } else if (ec.includes('TOO_MANY_ATTEMPTS')) {
      errObj.code = 'auth/too-many-requests';
    } else if (ec.includes('OPERATION_NOT_ALLOWED')) {
      errObj.code = 'auth/operation-not-allowed';
    }
    throw errObj;
  }

  writeLastStaffName(rawUser);
  const idToken = d.idToken;
  const uid = d.localId;
  const lr = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(restCfg.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );
  const ld = await lr.json();
  const uInfo = ld?.users?.[0] || {};
  const cleanEmail = String(uInfo.email || loginEmail).toLowerCase();
  const verified = Boolean(uInfo.emailVerified);
  let role = '';
  let grp = '';
  let code = '';
  let disp = String(uInfo.displayName || rawUser || '').slice(0, 120);
  let stationName = 'المنير';
  if (verified && cleanEmail === BOOTSTRAP_ADMIN_EMAIL) {
    role = 'owner';
  } else if (verified || isStaffEmail(cleanEmail)) {
    const dbId = restCfg.firestoreDatabaseId || '(default)';
    const mr = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(restCfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/stations/${encodeURIComponent(sid)}/members/${encodeURIComponent(uid)}`,
      { headers: { Authorization: `Bearer ${idToken}` } }
    );
    if (mr.ok) {
      const md = await mr.json();
      const f = md?.fields || {};
      if (String(f.status?.stringValue || 'active') === 'disabled') {
        throw new Error('تم إيقاف حسابك مؤقتاً من قِبل إدارة المحطة.');
      }
      role = String(f.role?.stringValue || '');
      grp = String(f.assignedGroup?.stringValue || '');
      code = String(f.collectorCode?.stringValue || '');
      if (f.displayName?.stringValue) disp = f.displayName.stringValue;
    } else if (mr.status === 403) {
      throw new Error('تم إيقاف الحساب أو المحطة أو لم تعد مصرحاً بالدخول.');
    }
    if (role && role !== 'owner') {
      const sr = await fetch(
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(restCfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/stations/${encodeURIComponent(sid)}`,
        { headers: { Authorization: `Bearer ${idToken}` } }
      );
      if (sr.status === 403) {
        throw new Error('تم إيقاف هذه المحطة مؤقتاً من قِبل المالك.');
      }
      if (sr.ok) {
        const sd = await sr.json();
        const sf = sd?.fields || {};
        if (sf.name?.stringValue) stationName = sf.name.stringValue;
        if (String(sf.status?.stringValue || 'active') === 'suspended') {
          throw new Error('تم إيقاف هذه المحطة مؤقتاً من قِبل المالك.');
        }
      }
    }
  } else if (!verified && cleanEmail === BOOTSTRAP_ADMIN_EMAIL) {
    throw new Error('بريد المالك غير مؤكد بعد. تواصل مع إدارة المحطة لتأكيده.');
  }
  if (!role) {
    throw new Error('هذا الحساب غير مفعّل في هذه المحطة أو تم إلغاء صلاحيته من قِبل مدير المحطة.');
  }
  if (role !== 'owner' && role !== 'admin' && role !== 'editor' && role !== 'collector') {
    throw new Error('هذا الحساب غير مصرح له باستخدام التطبيق.');
  }
  activeHandleUserSeq++;
  isExplicitSignOut = false;
  unauthGateMessage = '';
  pendingLoginToastName = '';
  if (currentUser && currentUser.uid !== uid) {
    currentUser = null;
  }
  writeRestAuth({
    uid,
    email: cleanEmail,
    refreshToken: d.refreshToken || '',
    idToken,
    expiresAt: Date.now() + (Number(d.expiresIn) || 3600) * 1000,
  });
  writePinnedSession({
    uid,
    email: cleanEmail,
    displayName: disp || (role === 'owner' ? 'المالك' : rawUser),
    stationId: sid,
    stationName,
    role,
    assignedGroup: role === 'owner' ? '' : grp,
    collectorCode: role === 'owner' ? '' : code,
  });
  activeStationId = sid;
  try {
    localStorage.setItem(LOCAL_ACTIVE_STATION_KEY, sid);
  } catch {
    // ignore
  }
  setMyRole(role);
  if (passInput) passInput.value = '';
  setLoginGateMessage('', false, false);
  loginGateDismissed = true;
  syncState = 'syncing';
  toast(role === 'owner' ? 'مرحباً — تم تسجيل الدخول بصلاحية المالك' : `مرحباً ${disp || rawUser} — تم تثبيت تسجيل الدخول بنجاح`);
  renderSyncUI();
  syncViaRestFallbackIfNeeded(false).catch(() => {});
}

async function signInWithPassword(source = 'panel') {
  if (isSigningIn) return;
  const isGate = source === 'gate';
  const userInput = $(isGate ? 'lgStaffUser' : 'csStaffUser');
  const passInput = $(isGate ? 'lgStaffPass' : 'csStaffPass');
  const stInput = isGate ? $('lgStationInput') : null;
  const rawUser = String(userInput?.value || '').trim();
  const rawPass = String(passInput?.value || '');
  const typedSid = parseStationIdInput(stInput?.value || '');
  if (stInput?.value && !typedSid) {
    const msg = 'رمز أو رابط المحطة المدخل غير صالح. اتركه فارغاً للمحطة الرئيسية أو الصق رابط المحطة الصحيح.';
    if (isGate) setLoginGateMessage(msg, true);
    else setStatus(msg, true);
    stInput.focus();
    return;
  }
  let sid =
    typedSid ||
    getStationParamFromUrl() ||
    readPendingStationParam() ||
    PRIMARY_STATION_ID;

  if (!rawUser) {
    const msg = 'أدخل الاسم أو البريد الإلكتروني.';
    if (isGate) setLoginGateMessage(msg, true);
    else setStatus(msg, true);
    userInput?.focus();
    return;
  }
  if (rawPass.length < 6) {
    const msg = 'أدخل كلمة المرور (6 أحرف أو أرقام على الأقل).';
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
  if (stInput && typedSid) {
    const stBadge = $('lgStationCode');
    if (stBadge) stBadge.textContent = typedSid;
  }
  if (!auth) {
    initPromise = null;
    await ensureInitialized();
  }
  if (db) {
    setFirestoreNetworkOffline(false);
  }

  const restCfg =
    loadedFirebaseConfig ||
    (typeof window !== 'undefined' && window.__ALMUNIR_FIREBASE_CONFIG__) ||
    readCachedFirebaseConfig() ||
    (await loadFirebaseConfig().catch(() => null)) ||
    DEFAULT_FIREBASE_CONFIG;

  const allowPrimaryFallback = !typedSid && !getStationParamFromUrl();

  if (!auth) {
    isSigningIn = true;
    renderSyncUI();
    const busyMsg = 'جارٍ التحقق من الاسم وكلمة المرور وتثبيت الجلسة…';
    if (isGate) setLoginGateMessage(busyMsg, false, false);
    else setStatus(busyMsg, false);
    try {
      await performRestPasswordLogin(restCfg, rawUser, rawPass, sid, isGate, passInput, allowPrimaryFallback);
    } catch (restErr) {
      const code = String(restErr?.code || '');
      if (code === 'auth/invalid-credential') {
        const msg = 'الاسم أو كلمة المرور غير صحيحة. تأكد منهما من إدارة المحطة.';
        if (isGate) setLoginGateMessage(msg, true, false);
        else setStatus(msg, true);
      } else if (code === 'auth/operation-not-allowed') {
        const msg = 'الدخول بكلمة السر غير مفعّل بعد في مشروع Firebase.';
        if (isGate) setLoginGateMessage(msg, true, true);
        else setStatus(msg, true);
      } else if (code === 'auth/too-many-requests') {
        const msg = 'محاولات دخول كثيرة متتالية. انتظر دقيقتين ثم أعد المحاولة.';
        if (isGate) setLoginGateMessage(msg, true, false);
        else setStatus(msg, true);
      } else {
        const msg = restErr?.message || 'تعذر الاتصال بالخادم. تحقق من الإنترنت وأعد المحاولة.';
        if (isGate) setLoginGateMessage(msg, true, false);
        else setStatus(msg, true);
      }
    } finally {
      isSigningIn = false;
      renderSyncUI();
    }
    return;
  }

  await ensureAuthPersistence();
  if (db) {
    setFirestoreNetworkOffline(false);
  }
  isSigningIn = true;
  renderSyncUI();
  const busyMsg = 'جارٍ التحقق من الاسم وكلمة المرور وتثبيت الجلسة…';
  if (isGate) setLoginGateMessage(busyMsg, false, false);
  else setStatus(busyMsg, false);

  try {
    const isEmailInput = rawUser.includes('@');
    let loginEmail = isEmailInput
      ? rawUser.replace(/\s+/g, '').toLowerCase()
      : await deriveStaffEmail(sid, rawUser);
    writeLastStaffName(rawUser);
    pendingLoginToastName = rawUser;
    let cred = null;
    try {
      cred = await signInWithEmailAndPassword(auth, loginEmail, rawPass);
    } catch (firstErr) {
      const fc = String(firstErr?.code || '');
      if (
        allowPrimaryFallback &&
        !isEmailInput &&
        sid !== PRIMARY_STATION_ID &&
        (fc === 'auth/invalid-credential' || fc === 'auth/wrong-password' || fc === 'auth/user-not-found')
      ) {
        const fallbackEmail = await deriveStaffEmail(PRIMARY_STATION_ID, rawUser);
        cred = await signInWithEmailAndPassword(auth, fallbackEmail, rawPass);
        sid = PRIMARY_STATION_ID;
        savePendingStationParam(PRIMARY_STATION_ID);
        loginEmail = fallbackEmail;
      } else if (fc === 'auth/network-request-failed' || fc === 'auth/internal-error') {
        pendingLoginToastName = '';
        await performRestPasswordLogin(restCfg, rawUser, rawPass, sid, isGate, passInput, allowPrimaryFallback);
        return;
      } else {
        throw firstErr;
      }
    }
    if (cred?.user?.refreshToken) {
      writeRestAuth({
        uid: cred.user.uid,
        email: authEmailLower(cred.user) || loginEmail,
        refreshToken: cred.user.refreshToken,
        idToken: '',
        expiresAt: 0,
      });
    }
    if (passInput) passInput.value = '';
    if (isGate) setLoginGateMessage('تم التحقق من الحساب — جارٍ ربط المحطة…', false, false);
  } catch (err) {
    pendingLoginToastName = '';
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
      const msg = 'الاسم أو كلمة المرور غير صحيحة. تأكد منهما من إدارة المحطة.';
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

async function sendOwnerPasswordReset(explicitEmail = '') {
  if (isSigningIn || isBusy) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const msg = 'اتصل بالإنترنت أولاً لإرسال رابط تعيين كلمة السر إلى بريد المالك.';
    setLoginGateMessage(msg, true, false);
    setStatus(msg, true);
    return;
  }
  const typed = String(explicitEmail || $('lgStaffUser')?.value || '').replace(/\s+/g, '').trim().toLowerCase();
  const targetEmail =
    typed && typed.includes('@') && typed.includes('.') && !isStaffEmail(typed)
      ? typed
      : BOOTSTRAP_ADMIN_EMAIL;

  await ensureInitialized();
  const cfg = loadedFirebaseConfig || readCachedFirebaseConfig() || DEFAULT_FIREBASE_CONFIG;

  isBusy = true;
  const waitMsg = `جارٍ إرسال رابط تعيين كلمة السر إلى ${targetEmail}…`;
  setLoginGateMessage(waitMsg, false, false);
  setStatus(waitMsg, false);
  try {
    if (auth) {
      await sendPasswordResetEmail(auth, targetEmail);
    } else if (cfg?.apiKey) {
      const r = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(cfg.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requestType: 'PASSWORD_RESET', email: targetEmail }),
        }
      );
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        const ec = String(d?.error?.message || '').toUpperCase();
        const e = new Error(ec || 'reset-failed');
        if (ec.includes('OPERATION_NOT_ALLOWED')) e.code = 'auth/operation-not-allowed';
        else if (ec.includes('EMAIL_NOT_FOUND') || ec.includes('USER_NOT_FOUND')) e.code = 'auth/user-not-found';
        else if (ec.includes('TOO_MANY_ATTEMPTS')) e.code = 'auth/too-many-requests';
        throw e;
      }
    } else {
      throw new Error('تعذر تهيئة خدمة تسجيل الدخول.');
    }
    const okMsg = `تم إرسال رابط تعيين/استعادة كلمة السر إلى ${targetEmail}. افتح بريدك (وتفقّد الرسائل غير المرغوب فيها) لتعيين كلمة السر، ثم سجّل الدخول بها هنا أو داخل تطبيق APK.`;
    setLoginGateMessage(okMsg, false, false);
    setStatus(okMsg, false);
    const uIn = $('lgStaffUser');
    if (uIn && !uIn.value.trim()) uIn.value = targetEmail;
    toast('تم إرسال رابط تعيين كلمة السر إلى البريد');
  } catch (err) {
    const code = String(err?.code || '');
    if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
      const msg = 'يلزم تفعيل خيار البريد وكلمة السر (Email/Password) مرة واحدة من لوحة Firebase.';
      setLoginGateMessage(msg, true, true);
      setStatus(msg, true);
    } else if (code === 'auth/user-not-found') {
      const msg = `لم يُنشأ حساب للبريد ${targetEmail} بعد. استخدم «الدخول بحساب Google» من المتصفح أول مرة لتفعيله.`;
      setLoginGateMessage(msg, true, false);
      setStatus(msg, true);
    } else if (code === 'auth/too-many-requests') {
      const msg = 'تم إرسال عدة طلبات متتالية. انتظر قليلاً وتفقّد بريدك الوارد.';
      setLoginGateMessage(msg, true, false);
      setStatus(msg, true);
    } else {
      const msg = friendlyErrorAr(err);
      setLoginGateMessage(msg, true, false);
      setStatus(msg, true);
    }
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

async function setOwnerPassword() {
  if (isBusy || !auth || !currentUser || !isBootstrappedAdmin(currentUser)) {
    setStatus('هذه الميزة متاحة لحساب المالك فقط.', true);
    return;
  }
  const p1El = $('csOwnerNewPass');
  const p2El = $('csOwnerNewPassConfirm');
  const pass = String(p1El?.value || '');
  const pass2 = String(p2El?.value || '');
  if (pass.length < 6) {
    setStatus('أدخل كلمة سر من 6 أحرف أو أرقام على الأقل.', true);
    p1El?.focus();
    return;
  }
  if (pass !== pass2) {
    setStatus('كلمتا السر غير متطابقتين. تأكد من إعادة الكتابة.', true);
    p2El?.focus();
    return;
  }
  const email = authEmailLower(currentUser);
  const alreadyLinked = Array.isArray(currentUser.providerData) &&
    currentUser.providerData.some((p) => p?.providerId === 'password');

  isBusy = true;
  setStatus('جارٍ حفظ كلمة سر دخول المالك…');
  try {
    if (alreadyLinked) {
      await updatePassword(currentUser, pass);
    } else {
      const cred = EmailAuthProvider.credential(email, pass);
      try {
        await linkWithCredential(currentUser, cred);
      } catch (linkErr) {
        const lc = String(linkErr?.code || '');
        if (lc === 'auth/provider-already-linked' || lc === 'auth/credential-already-in-use') {
          await updatePassword(currentUser, pass);
        } else {
          throw linkErr;
        }
      }
    }
    if (p1El) p1El.value = '';
    if (p2El) p2El.value = '';
    setStatus(`تم حفظ كلمة سر المالك بنجاح. يمكنك الآن الدخول من تطبيق WebIntoApp APK أو أي هاتف بالبريد (${email}) وكلمة السر هذه.`);
    toast('تم حفظ كلمة سر المالك بنجاح');
  } catch (err) {
    const code = String(err?.code || '');
    if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
      setStatus('فعّل مزوّد البريد وكلمة السر (Email/Password) في Firebase أولاً.', true);
      openEmailProviderHelpModal();
    } else if (code === 'auth/requires-recent-login') {
      setStatus('لدواعي الأمان: اضغط «إرسال رابط تعيين للبريد» بالأسفل ثم أعد المحاولة.', true);
    } else if (code === 'auth/weak-password') {
      setStatus('كلمة السر ضعيفة — استخدم 6 أحرف وأرقام على الأقل.', true);
    } else {
      setStatus(friendlyErrorAr(err), true);
    }
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

function getMutedAutoPublishBuild() {
  try {
    return Number.parseInt(localStorage.getItem(UPD_MUTED_BUILD_KEY) || '0', 10) || 0;
  } catch {
    return 0;
  }
}

function setMutedAutoPublishBuild(buildNum) {
  try {
    if (buildNum > 0) localStorage.setItem(UPD_MUTED_BUILD_KEY, String(buildNum));
    else localStorage.removeItem(UPD_MUTED_BUILD_KEY);
  } catch {
    // ignore storage quota errors
  }
}

function resolveBroadcastUpdateUrl(preferredUrl = '') {
  const defaultUrl =
    window.AlmunirAppUpdater?.getDefaultUpdateUrl?.() ||
    window.ALMUNIR_DEFAULT_UPDATE_URL ||
    'https://ais-pre-h2m4vpzjdc2o3sj7dacngj-1027699114895.europe-west2.run.app/?station=almunir_main';
  const cand = String(preferredUrl || '').trim();
  if (cand && cand.length <= 500 && /^https:\/\/[^\s<>"']+$/.test(cand)) {
    if (cand.includes('ais-dev-')) return defaultUrl;
    return cand;
  }
  return defaultUrl;
}

async function autoPublishLatestVersionIfOwner() {
  if (!db || !currentUser || !activeStationId || !activeStationDoc) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (!isBootstrappedAdmin(currentUser) && myRole !== 'owner') return false;

  const curVer = String(window.ALMUNIR_APP_VERSION || '2.15.37').trim();
  const curBuild = Number.parseInt(String(window.ALMUNIR_APP_BUILD || 74), 10);
  const pubBuild = Number(activeStationDoc.appLatestBuild) || 0;
  const isLegacyStale = pubBuild > 0 && pubBuild <= 64;

  if (!curVer || curVer.length > 32 || !/^[0-9a-zA-Z._\-]+$/.test(curVer)) return false;
  if (!Number.isInteger(curBuild) || curBuild < 1 || curBuild > 1000000) return false;
  if (curBuild <= pubBuild) return false;
  if (autoPublishedBuild === curBuild) return false;
  if (!isLegacyStale && getMutedAutoPublishBuild() === curBuild) return false;
  if (isLegacyStale) setMutedAutoPublishBuild(0);

  const updUrl = resolveBroadcastUpdateUrl(activeStationDoc.appUpdateUrl);
  if (!updUrl || updUrl.length > 500 || !/^https:\/\/[^\s<>"']+$/.test(updUrl)) return false;

  const defaultNotes = clampRawStr(
    window.ALMUNIR_APP_NOTES ||
      'تحديث صلاحية المحاسب بمنحه تقارير التحصيل والقراءات والسجل المباشر مع حماية إعدادات المحطة والبيانات.',
    400
  );

  autoPublishedBuild = curBuild;
  try {
    await updateDoc(doc(db, 'stations', activeStationId), {
      appLatestVersion: curVer,
      appLatestBuild: curBuild,
      appUpdateUrl: updUrl,
      appUpdateNotes: defaultNotes,
      appUpdateMandatory: Boolean(activeStationDoc.appUpdateMandatory),
      appUpdatePublishedAt: new Date().toISOString().slice(0, 19) + 'Z',
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.uid,
    });
    toast(`تم إرسال إشعار التحديث v${curVer} تلقائياً لجميع هواتف المتحصلين`);
    return true;
  } catch (err) {
    autoPublishedBuild = 0;
    console.warn('Auto update broadcast skipped:', err?.message || err);
    return false;
  }
}

async function publishCurrentVersionNow() {
  if (isBusy || !db || !currentUser || !activeStationId) {
    setStatus('سجّل الدخول واربط المحطة أولاً.', true);
    return;
  }
  if (!isBootstrappedAdmin(currentUser) && myRole !== 'owner') {
    setStatus('نشر تحديثات التطبيق متاح للمالك فقط.', true);
    return;
  }
  const curVer = String(window.ALMUNIR_APP_VERSION || '2.15.37').trim();
  const curBuild = Number.parseInt(String(window.ALMUNIR_APP_BUILD || 74), 10);
  const typedUrl = String($('csUpdUrl')?.value || '').trim();
  const updUrl = resolveBroadcastUpdateUrl(typedUrl || activeStationDoc?.appUpdateUrl);
  const typedNotes = clampRawStr($('csUpdNotes')?.value || '', 400);
  const notes =
    typedNotes ||
    clampRawStr(
      window.ALMUNIR_APP_NOTES ||
        'تحديث صلاحية المحاسب بمنحه تقارير التحصيل والقراءات والسجل المباشر مع حماية إعدادات المحطة والبيانات.',
      400
    );
  const mandatory = Boolean($('csUpdMandatory')?.checked);

  if ($('csUpdVer')) $('csUpdVer').value = curVer;
  if ($('csUpdBuild')) $('csUpdBuild').value = String(curBuild);
  if ($('csUpdUrl')) $('csUpdUrl').value = updUrl;
  if ($('csUpdNotes')) $('csUpdNotes').value = notes;

  setMutedAutoPublishBuild(0);
  autoPublishedBuild = curBuild;
  isBusy = true;
  setStatus(`جارٍ إرسال إشعار الإصدار v${curVer} (${curBuild}) إلى جميع هواتف المتحصلين…`);
  try {
    await updateDoc(doc(db, 'stations', activeStationId), {
      appLatestVersion: curVer,
      appLatestBuild: curBuild,
      appUpdateUrl: updUrl,
      appUpdateNotes: notes,
      appUpdateMandatory: mandatory,
      appUpdatePublishedAt: new Date().toISOString().slice(0, 19) + 'Z',
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.uid,
    });
    setStatus(`تم تفعيل التحديث v${curVer} (${curBuild}) — سيظهر تلقائياً على كل هاتف عند المزامنة.`);
    toast(`تم إشعار جميع الهواتف بتحديث v${curVer}`);
  } catch (err) {
    autoPublishedBuild = 0;
    setStatus(friendlyErrorAr(err), true);
    handleFirestoreError(err, OperationType.UPDATE, `stations/${activeStationId}`);
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

function getCollectorUpdateShareMessage() {
  const stName = String(activeStationDoc?.name || 'محطة المنير').trim();
  const curVer = String(activeStationDoc?.appLatestVersion || window.ALMUNIR_APP_VERSION || '2.15.37').trim();
  const updUrl = resolveBroadcastUpdateUrl(
    $('csUpdUrl')?.value || activeStationDoc?.appUpdateUrl || $('csActiveUpdateLinkInput')?.value
  );
  return [
    `🔔 تحديث جديد لبرنامج ${stName} (الإصدار v${curVer})`,
    '',
    'للحصول على آخر تحديث وتشغيل التحديث التلقائي مستقبلاً:',
    `1) افتح الرابط التالي في متصفح Chrome:`,
    updUrl,
    '2) سجّل الدخول بنفس حسابك (بياناتك محفوظة في السحابة).',
    '3) اضغط قائمة المتصفح (⋮) ثم «إضافة إلى الشاشة الرئيسية» لتصلك كل التحديثات القادمة تلقائياً.',
  ].join('\n');
}

function getCollectorUpdateWhatsAppHref() {
  return `https://wa.me/?text=${encodeURIComponent(getCollectorUpdateShareMessage())}`;
}

async function copyCollectorUpdateMessage() {
  const msg = getCollectorUpdateShareMessage();
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(msg);
      toast('تم نسخ رسالة التحديث — ألصقها في مجموعة المتحصلين');
      return;
    }
  } catch {
    // fallback below
  }
  const ta = document.createElement('textarea');
  ta.value = msg;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    toast('تم نسخ رسالة التحديث');
  } catch {
    toast('تعذر النسخ التلقائي — انسخ الرابط من الحقل');
  }
  ta.remove();
}

async function shareCollectorUpdateWhatsApp() {
  const href = getCollectorUpdateWhatsAppHref();
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function publishAppUpdate() {
  if (isBusy || !db || !currentUser || !activeStationId) return;
  if (!isBootstrappedAdmin(currentUser) && myRole !== 'owner') {
    setStatus('نشر تحديثات التطبيق متاح للمالك فقط.', true);
    return;
  }
  const verEl = $('csUpdVer');
  const buildEl = $('csUpdBuild');
  const urlEl = $('csUpdUrl');
  const notesEl = $('csUpdNotes');
  const mandEl = $('csUpdMandatory');

  const ver = String(verEl?.value || '').trim();
  const buildNum = Number.parseInt(String(buildEl?.value || '').trim(), 10);
  const defaultUrl = window.AlmunirAppUpdater?.getDefaultUpdateUrl?.() || window.ALMUNIR_DEFAULT_UPDATE_URL || '';
  const updUrl = String(urlEl?.value || '').trim() || defaultUrl;
  if (urlEl && !urlEl.value.trim() && updUrl) urlEl.value = updUrl;
  const notes = clampRawStr(notesEl?.value || '', 400);
  const mandatory = Boolean(mandEl?.checked);

  if (!ver || ver.length > 32 || !/^[0-9a-zA-Z._\-]+$/.test(ver)) {
    setStatus('أدخل رقم إصدار صحيح (مثل: 2.16.0 — أحرف إنجليزية وأرقام ونقاط فقط).', true);
    verEl?.focus();
    return;
  }
  if (!Number.isInteger(buildNum) || buildNum < 1 || buildNum > 1000000) {
    setStatus('أدخل رقم بناء صحيح أكبر من 0 (مثلاً 36).', true);
    buildEl?.focus();
    return;
  }
  if (!updUrl || updUrl.length > 500 || !/^https:\/\/[^\s<>"']+$/.test(updUrl)) {
    setStatus('أدخل رابط تحديث مباشر يبدأ بـ https:// (مثل رابط ملف APK الجديد أو رابط التطبيق).', true);
    urlEl?.focus();
    return;
  }

  setMutedAutoPublishBuild(0);
  autoPublishedBuild = buildNum;
  isBusy = true;
  setStatus('جارٍ نشر التحديث وإشعار جميع الهواتف المتصلة…');
  try {
    await updateDoc(doc(db, 'stations', activeStationId), {
      appLatestVersion: ver,
      appLatestBuild: buildNum,
      appUpdateUrl: updUrl,
      appUpdateNotes: notes,
      appUpdateMandatory: mandatory,
      appUpdatePublishedAt: new Date().toISOString().slice(0, 19) + 'Z',
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.uid,
    });
    setStatus(`تم نشر الإصدار ${ver} (بناء ${buildNum}) — سيظهر إشعار التحديث تلقائياً على جميع الهواتف المثبّتة.`);
    toast(`تم نشر التحديث v${ver} لجميع الهواتف`);
  } catch (err) {
    setStatus(friendlyErrorAr(err), true);
    handleFirestoreError(err, OperationType.UPDATE, `stations/${activeStationId}`);
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

async function clearAppUpdate() {
  if (isBusy || !db || !currentUser || !activeStationId) return;
  if (!isBootstrappedAdmin(currentUser) && myRole !== 'owner') {
    setStatus('إيقاف إشعار التحديث متاح للمالك فقط.', true);
    return;
  }
  const curBuild = Number.parseInt(String(window.ALMUNIR_APP_BUILD || 74), 10) || 74;
  autoPublishedBuild = curBuild;
  setMutedAutoPublishBuild(curBuild);
  isBusy = true;
  setStatus('جارٍ إيقاف إشعار التحديث على الهواتف…');
  try {
    await updateDoc(doc(db, 'stations', activeStationId), {
      appLatestVersion: '',
      appLatestBuild: 0,
      appUpdateUrl: '',
      appUpdateNotes: '',
      appUpdateMandatory: false,
      appUpdatePublishedAt: '',
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.uid,
    });
    const box = $('csAppUpdateBox');
    if (box) box.dataset.hydratedSid = '';
    if ($('csUpdNotes')) $('csUpdNotes').value = '';
    if ($('csUpdUrl')) $('csUpdUrl').value = '';
    if ($('csUpdMandatory')) $('csUpdMandatory').checked = false;
    setStatus('تم إيقاف إشعار التحديث عن جميع الهواتف.');
    toast('تم إيقاف إشعار التحديث');
  } catch (err) {
    setStatus(friendlyErrorAr(err), true);
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

async function checkAppUpdateNow() {
  if (isCollector()) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    toast('اتصل بالإنترنت أولاً للتحقق من وجود تحديث');
    return;
  }
  toast('جارٍ التحقق من وجود تحديث جديد…');
  let foundCloud = false;
  if (db && currentUser && activeStationId) {
    try {
      const snap = await getDocFromServer(doc(db, 'stations', activeStationId));
      if (snap.exists()) {
        activeStationDoc = snap.data();
        if (window.AlmunirAppUpdater?.evaluateCloudUpdate) {
          foundCloud = Boolean(
            window.AlmunirAppUpdater.evaluateCloudUpdate(activeStationDoc, {
              forceShow: true,
              isOwner: isBootstrappedAdmin(currentUser) || myRole === 'owner',
            })
          );
        }
      }
    } catch {
      // fall back to web version check
    }
  }
  if (!foundCloud && window.AlmunirAppUpdater?.checkWebVersion) {
    const foundWeb = await window.AlmunirAppUpdater.checkWebVersion(true, { onSync: true, autoApply: false });
    if (!foundWeb) {
      const curVer = window.ALMUNIR_APP_VERSION || '2.15.37';
      toast(`تطبيقك محدّث على آخر إصدار (${curVer})`);
    }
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
    setStatus('يلزم الاتصال بالإنترنت لإنشاء أو إعادة تفعيل حساب موظف.', true);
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
  const autoCode = suggestCollectorCode(role, assignedGroup, displayName);
  const isManualCode = codeIn?.dataset?.manual === '1' && rawLetters.length === 2;
  const collectorCode = isManualCode ? rawLetters : autoCode;
  if (codeIn && codeIn.value !== collectorCode) {
    codeIn.value = collectorCode;
  }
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

  const staffEmail = await deriveStaffEmail(activeStationId, displayName);
  if (!STAFF_EMAIL_RE.test(staffEmail)) {
    setStatus('تعذر توليد معرّف صالح لهذا الاسم.', true);
    return;
  }
  const normAcc = (v) =>
    typeof window !== 'undefined' && typeof window.normSearch === 'function'
      ? window.normSearch(v)
      : String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const targetNameKey = normAcc(displayName);
  const existingDup = membersList.find(
    (m) =>
      String(m.email || '').toLowerCase() === staffEmail ||
      (targetNameKey && normAcc(m.displayName || '') === targetNameKey)
  );

  // If this staff account exists as disabled in the roster, reactivate it directly!
  if (existingDup && existingDup.status === 'disabled') {
    const codeDup = collectorCode
      ? membersList.find(
          (m) => m.uid !== existingDup.uid && m.status !== 'disabled' && normalizeCollectorCode(m.collectorCode) === collectorCode
        ) || invitesList.find((inv) => normalizeCollectorCode(inv.collectorCode) === collectorCode)
      : null;
    if (codeDup) {
      const dupLabel = codeDup.displayName || codeDup.email || 'حساب آخر';
      setStatus(`لا يمكن تكرار رمز السند «${collectorCode}»؛ مستخدم مسبقاً لدى (${dupLabel}).`, true);
      if (typeof window.appNotice === 'function') {
        window.appNotice(`رمز السند «${collectorCode}» مستخدم مسبقاً لدى «${dupLabel}». اختر حرفين مختلفين.`, 'رمز مكرر');
      }
      return;
    }
    const ok = await reactivateMember(existingDup.uid, canAssignRole(existingDup.role, role) ? role : '', assignedGroup, collectorCode, displayName);
    if (ok) {
      if (nameIn) nameIn.value = '';
      if (passIn) passIn.value = '';
      if (codeIn) { codeIn.value = ''; codeIn.dataset.manual = ''; }
      if (groupIn) groupIn.value = '';
      ensureStaffCodeInputFilled(true);
      const fixedLink = getFixedStationLink(activeStationId);
      const stName = activeStationDoc?.name || 'المنير';
      const finalRole = canAssignRole(existingDup.role, role) ? role : (existingDup.role || 'collector');
      const shareText = [
        `تمت إعادة تفعيل الحساب — ${stName}`,
        `الرابط الثابت: ${fixedLink}`,
        `اسم المستخدم: ${displayName}`,
        `كلمة السر: (نفس كلمة السر السابقة للموظف)`,
        `الصلاحية: ${roleShortAr(finalRole)}`,
        collectorCode ? `رمز المحصّل في السندات: ${collectorCode}` : '',
        finalRole === 'collector' ? `المجموعة المخصصة: ${groupLabelAr(assignedGroup)}` : '',
      ].filter(Boolean).join('\n');
      lastCreatedShareText = shareText;
      if (typeof window.openModal === 'function') {
        window.openModal(
          'تمت إعادة تفعيل الحساب بنجاح',
          `<div class="notice" style="margin-bottom:10px">
            تمت إعادة تفعيل حساب <b>${escHtml(displayName)}</b> المسجل مسبقاً بنجاح بصلاحية <b>${escHtml(roleLabelAr(finalRole))}</b>. يدخل الموظف بنفس كلمة سره السابقة.
          </div>
          <textarea id="csCreatedCredsBox" readonly rows="6" style="width:100%;font-family:inherit;font-size:13px;line-height:1.7;padding:10px;border:1px solid var(--input-line,#cbd5e1);border-radius:8px;background:var(--surface-soft,#f8fafc);color:var(--ink,#0f2c44);margin-bottom:10px">${escHtml(shareText)}</textarea>
          <div class="actions" style="flex-wrap:wrap">
            <button type="button" class="good" onclick="AlmunirCloudSync.copyLastCreatedCreds()">نسخ البيانات للواتساب</button>
            <button type="button" class="secondary" onclick="AlmunirCloudSync.clearLastCreatedCreds();closeModal()">تم وإغلاق</button>
          </div>`
        );
      }
    }
    return;
  }

  if (existingDup) {
    setStatus(`لا يمكن قبول حسابين بنفس المعلومات: يوجد بالفعل حساب نشط باسم «${existingDup.displayName || displayName}».`, true);
    if (typeof window.appNotice === 'function') {
      window.appNotice(`يوجد بالفعل حساب نشط مسجل بنفس الاسم «${existingDup.displayName || displayName}». يمكنك إيقافه أو اختيار اسم مختلف.`, 'حساب مكرر');
    }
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

  const codeDup = collectorCode
    ? membersList.find((m) => m.status !== 'disabled' && normalizeCollectorCode(m.collectorCode) === collectorCode) ||
      invitesList.find((inv) => normalizeCollectorCode(inv.collectorCode) === collectorCode)
    : null;
  if (codeDup) {
    const dupLabel = codeDup.displayName || codeDup.email || 'حساب آخر';
    setStatus(`لا يمكن قبول حسابين بنفس المعلومات: رمز السند «${collectorCode}» مستخدم مسبقاً لدى (${dupLabel}).`, true);
    if (typeof window.appNotice === 'function') {
      window.appNotice(`رمز السند «${collectorCode}» مستخدم مسبقاً لدى «${dupLabel}». اختر حرفين مختلفين.`, 'رمز مكرر');
    }
    return;
  }

  isBusy = true;
  renderSyncUI();
  setStatus(`جارٍ إنشاء حساب «${displayName}» وتحديد صلاحيته (${roleShortAr(role)})…`);

  let secondaryApp = null;
  let newUid = '';
  let wasRecovered = false;
  try {
    secondaryApp = initializeApp(cfg, `almunir-staff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    const secondaryAuth = getAuth(secondaryApp);
    await setPersistence(secondaryAuth, inMemoryPersistence);
    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, staffEmail, password);
      newUid = cred.user.uid;
      await updateProfile(cred.user, { displayName }).catch(() => {});
      await signOut(secondaryAuth).catch(() => {});
    } catch (authCreateErr) {
      const ac = String(authCreateErr?.code || '');
      if (ac === 'auth/email-already-in-use') {
        // Recover and reactivate a previously removed staff account using their existing password
        try {
          const recCred = await signInWithEmailAndPassword(secondaryAuth, staffEmail, password);
          newUid = recCred.user.uid;
          wasRecovered = true;
          await updateProfile(recCred.user, { displayName }).catch(() => {});
          await signOut(secondaryAuth).catch(() => {});
        } catch {
          throw authCreateErr;
        }
      } else {
        throw authCreateErr;
      }
    }

    const ts = serverTimestamp();
    const memberRef = doc(db, 'stations', activeStationId, 'members', newUid);
    const existingMemberSnap = wasRecovered ? await getDoc(memberRef).catch(() => null) : null;
    if (existingMemberSnap && existingMemberSnap.exists()) {
      const exData = existingMemberSnap.data() || {};
      const updFields = {
        displayName,
        assignedGroup,
        collectorCode,
        status: 'active',
        disabledAt: '',
        updatedAt: ts,
      };
      if (canAssignRole(exData.role, role)) {
        updFields.role = role;
      }
      await updateDoc(memberRef, updFields);
    } else {
      await setDoc(memberRef, {
        uid: newUid,
        stationId: activeStationId,
        email: staffEmail,
        displayName,
        role,
        assignedGroup,
        collectorCode,
        status: 'active',
        disabledAt: '',
        addedBy: currentUser.uid,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    if (nameIn) nameIn.value = '';
    if (passIn) passIn.value = '';
    if (codeIn) { codeIn.value = ''; codeIn.dataset.manual = ''; }
    if (groupIn) groupIn.value = '';
    ensureStaffCodeInputFilled(true);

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

    const okVerb = wasRecovered ? 'تمت إعادة تفعيل حساب' : 'تم إنشاء حساب';
    setStatus(`${okVerb} «${displayName}» بصلاحية «${roleLabelAr(role)}»${collectorCode ? ` (رمز: ${collectorCode})` : ''} بنجاح.`);
    toast(`${okVerb} ${displayName}`);

    if (typeof window.openModal === 'function') {
      window.openModal(
        wasRecovered ? 'تمت إعادة تفعيل الحساب المسجل مسبقاً' : 'تم إنشاء حساب الدخول بكلمة السر',
        `<div class="notice" style="margin-bottom:10px">
          ${wasRecovered ? 'تم ربط وإعادة تفعيل الحساب المسجل مسبقاً بنجاح.' : 'احفظ أو أرسل هذه البيانات الآن — <b>كلمة السر لا تُخزَّن بشكل مكشوف</b> داخل قاعدة البيانات لحماية المحطة.'}
        </div>
        <textarea id="csCreatedCredsBox" readonly rows="6" style="width:100%;font-family:inherit;font-size:13px;line-height:1.7;padding:10px;border:1px solid var(--input-line,#cbd5e1);border-radius:8px;background:var(--surface-soft,#f8fafc);color:var(--ink,#0f2c44);margin-bottom:10px">${escHtml(shareText)}</textarea>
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
        `الحساب «${displayName}» مسجل مسبقاً بكلمة سر مختلفة. لإعادة تفعيله بنفس الاسم أدخل كلمة سره السابقة نفسها، أو أضف رقماً/اسماً جديداً (مثل: «${displayName} 2»).`,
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
  activeHandleUserSeq++;
  pendingLoginToastName = '';
  isExplicitSignOut = true;
  clearStationListeners();
  activeStationId = '';
  clearPinnedSession(false);
  clearRestAuth();
  clearOfflineDirty();
  setMyRole('');
  clearCollectorLocalCache();
  userStations = [];
  pendingInvitesDetected = [];
  unauthGateMessage = '';
  loginGateDismissed = false;
  syncState = 'idle';
  try {
    localStorage.removeItem(LOCAL_ACTIVE_STATION_KEY);
    localStorage.removeItem(LOCAL_SYNCED_HASHES_KEY);
    if (!getStationParamFromUrl()) {
      localStorage.removeItem(LOCAL_PENDING_STATION_KEY);
    }
  } catch {
    // ignore
  }
  try {
    if (auth) await signOut(auth);
  } finally {
    currentUser = null;
    isExplicitSignOut = false;
    setStatus('تم تسجيل الخروج. سجّل الدخول للمتابعة.');
    setLoginGateMessage('تم تسجيل الخروج بنجاح. سجّل الدخول لاستخدام التطبيق.', false, false);
    renderActivityUI();
    renderSyncUI();
  }
}

async function handleSignOut(force = false) {
  if (!activeStationId && !hasValidPinnedSession()) {
    await performSignOutNow();
    return;
  }
  const sidCheck = activeStationId || pinnedSession?.stationId || '';
  const pending = pendingCountForStation(sidCheck);
  const dirty = hasOfflineDirty(sidCheck);
  if (pending > 0 || dirty) {
    const msg = pending > 0
      ? `توجد ${pending} عملية (قراءة/تحصيل) محفوظة على هذا الجهاز ولم تُرفع للسحابة بعد. اتصل بالإنترنت واضغط «مزامنة الآن» أولاً قبل تسجيل الخروج حتى لا تفقد البيانات.`
      : 'توجد تعديلات محلية لم تُزامَن مع السحابة بعد. اتصل بالإنترنت واضغط «مزامنة الآن» أولاً قبل تسجيل الخروج.';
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
      `<div class="notice is-warn" style="margin-bottom:10px">
         <b>تنبيه:</b> تسجيل الدخول مثبّت على هذا الهاتف لحساب المحصّل <b class="num">${escHtml(emailLabel)}</b> الممنوح من إدارة المحطة لتسهيل الدخول التلقائي والمزامنة اليومية.
       </div>
       <label style="display:flex;align-items:center;gap:8px;margin:10px 0 14px;font-weight:600;color:var(--title,#0f2c44)">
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

function openNewStationModal() {
  if (!currentUser || !currentUser.emailVerified || !isBootstrappedAdmin(currentUser)) {
    setStatus('إضافة محطة جديدة متاح لحساب المالك فقط.', true);
    return;
  }
  if (typeof window.openModal !== 'function') {
    createStationWorkspace(false, { copyLocalData: false });
    return;
  }
  const bridge = window.almunirBackup;
  const raw = bridge?.getRawData ? bridge.getRawData() : { settings: {} };
  const defRate = Number(raw?.settings?.rate ?? 0) || 0;
  const nextNum = (userStations?.length || 0) + 1;
  const defName = `محطة المنير ${nextNum}`;
  window.openModal(
    'إنشاء محطة جديدة',
    `<form onsubmit="event.preventDefault();AlmunirCloudSync.createCustomStation()">
      <label for="csNewStName">اسم المحطة الجديدة</label>
      <input id="csNewStName" type="text" required maxlength="120" value="${escHtml(defName)}" placeholder="مثال: محطة المنير - الفرع 2">
      <label for="csNewStRate">تعرفة الكيلوواط</label>
      <input id="csNewStRate" type="number" min="0" step="any" value="${escHtml(defRate)}">
      <label style="display:flex;align-items:center;gap:8px;margin:12px 0;font-weight:600;color:var(--title,#0f2c44);cursor:pointer">
        <input id="csNewStCopyData" type="checkbox" style="width:auto">
        <span>نسخ البيانات الحالية (المشتركين والفواتير والحسابات) إلى المحطة الجديدة</span>
      </label>
      <p class="muted" style="margin:0 0 12px;font-size:11.5px">بشكل افتراضي تبدأ المحطة الجديدة فارغة وجاهزة لإدخال مشتركيها وفواتيرها بشكل مستقل.</p>
      <div class="actions">
        <button type="submit" class="good" style="flex:1">إنشاء المحطة وتفعيلها</button>
        <button type="button" class="secondary" onclick="closeModal()">إلغاء</button>
      </div>
    </form>`
  );
}

async function createCustomStation() {
  const nameEl = $('csNewStName');
  const rateEl = $('csNewStRate');
  const copyEl = $('csNewStCopyData');
  const name = clampStr(nameEl?.value, 120);
  if (!name) {
    nameEl?.focus();
    return;
  }
  const rate = Math.max(0, Number(rateEl?.value) || 0);
  const copyLocalData = Boolean(copyEl?.checked);
  if (typeof window.closeModal === 'function') window.closeModal();
  await createStationWorkspace(false, { name, rate, copyLocalData });
}

async function createStationWorkspace(usePrimary = false, customOpts = null) {
  if (isBusy || !db || !currentUser || !currentUser.emailVerified) return;
  if (!isBootstrappedAdmin(currentUser)) {
    setStatus('إضافة أو إنشاء محطة جديدة متاح لإدارة المحطة فقط.', true);
    if (typeof window.appNotice === 'function') {
      window.appNotice('إضافة أو إنشاء محطة جديدة غير متاح لهذا الحساب.', 'تنبيه');
    }
    return;
  }
  isBusy = true;
  syncState = 'syncing';
  const copyLocalData = customOpts ? Boolean(customOpts.copyLocalData) : true;
  setStatus(copyLocalData ? 'جارٍ إنشاء مساحة المحطة السحابية ورفع البيانات الحالية…' : 'جارٍ إنشاء المحطة الجديدة…');

  try {
    const bridge = window.almunirBackup;
    const raw = bridge?.getRawData ? bridge.getRawData() : { settings: {} };
    const email = authEmailLower(currentUser);
    const displayName = clampRawStr(currentUser.displayName || email.split('@')[0] || '', 120);
    const sid =
      usePrimary && isBootstrappedAdmin(currentUser)
        ? PRIMARY_STATION_ID
        : `st_${currentUser.uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}_${Date.now().toString(36)}`;

    if (usePrimary) {
      const existingSnap = await getDoc(doc(db, 'stations', sid));
      if (existingSnap.exists()) {
        await refreshStationsList(currentUser);
        await connectToStation(sid);
        setStatus('تم ربط المحطة الرئيسية بصلاحية المالك ومزامنة بياناتها بنجاح.');
        toast('مرحباً — تم تسجيل الدخول بصلاحية المالك ومزامنة المحطة');
        return;
      }
    }

    const baseSettings = copyLocalData
      ? raw.settings || {}
      : { ...(raw.settings || {}), name: customOpts?.name || 'محطة جديدة', rate: customOpts?.rate ?? raw.settings?.rate ?? 0 };
    const stFields = sanitizeStationUpdate(baseSettings, currentUser.uid);
    if (customOpts?.name) stFields.name = clampStr(customOpts.name, 120, 'المنير');
    if (customOpts?.rate !== undefined && Number.isFinite(Number(customOpts.rate))) {
      stFields.rate = clampNonNeg(customOpts.rate, 10000000);
    }
    const ts = serverTimestamp();

    const batch = writeBatch(db);
    batch.set(doc(db, 'stations', sid), {
      stationId: sid,
      ownerId: currentUser.uid,
      ownerEmail: email,
      status: 'active',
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
      status: 'active',
      disabledAt: '',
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

    const ops = [];
    if (copyLocalData) {
      const localMaps = buildLocalNormalizedMaps(sid, currentUser.uid);
      if (localMaps) {
        const colNames = [
          'customers',
          'bills',
          'payments',
          'accounts',
          'ledger',
          'currencies',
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
    } else {
      clearCollectorLocalCache();
    }

    await refreshStationsList(currentUser);
    await connectToStation(sid);
    setStatus(`تم إنشاء محطة «${stFields.name}» بنجاح${ops.length ? ` ورفع ${ops.length} سجل` : ''}.`);
    toast(`تم إنشاء محطة «${stFields.name}»`);
  } catch (err) {
    syncState = 'error';
    setStatus(friendlyErrorAr(err), true);
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

async function toggleStationStatus(sid, nextStatus) {
  if (isBusy || !db || !currentUser || !isBootstrappedAdmin(currentUser)) return;
  if (!sid || !SAFE_ID_RE.test(sid) || !['active', 'suspended'].includes(nextStatus)) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setStatus('يلزم الاتصال بالإنترنت لتغيير حالة المحطة.', true);
    return;
  }
  const stItem = userStations.find((s) => s.stationId === sid);
  const stName = stItem?.stationName || (sid === activeStationId ? activeStationDoc?.name : sid) || sid;

  const run = async () => {
    isBusy = true;
    setStatus(nextStatus === 'suspended' ? `جارٍ إيقاف محطة «${stName}» مؤقتاً…` : `جارٍ إعادة تفعيل محطة «${stName}»…`);
    try {
      await updateDoc(doc(db, 'stations', sid), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
        updatedBy: currentUser.uid,
      });
      if (sid === activeStationId && activeStationDoc) {
        activeStationDoc.status = nextStatus;
      }
      if (stItem) stItem.stationStatus = nextStatus;
      await refreshStationsList(currentUser);
      const msg =
        nextStatus === 'suspended'
          ? `تم إيقاف محطة «${stName}» مؤقتاً — تم منع دخول جميع الموظفين والمتحصّلين عليها.`
          : `تمت إعادة تفعيل محطة «${stName}» بنجاح.`;
      setStatus(msg);
      toast(nextStatus === 'suspended' ? `تم إيقاف «${stName}» مؤقتاً` : `تم تفعيل «${stName}»`);
    } catch (err) {
      setStatus(friendlyErrorAr(err), true);
      try {
        handleFirestoreError(err, OperationType.UPDATE, `stations/${sid}`);
      } catch {
        // logged
      }
    } finally {
      isBusy = false;
      renderSyncUI();
    }
  };

  if (nextStatus === 'suspended' && typeof window.appConfirm === 'function') {
    window.appConfirm(
      `توقيف محطة «${stName}» مؤقتاً؟ سيتم إيقاف دخول وعمل جميع الموظفين والمتحصّلين والمدراء المشاركين عليها فوراً حتى تعيد تفعيلها.`,
      run,
      'توقيف محطة مؤقتاً',
      true
    );
  } else {
    await run();
  }
}

async function deleteStation(sid, stationLabel = '') {
  if (isBusy || !db || !currentUser || !isBootstrappedAdmin(currentUser)) return;
  if (!sid || !SAFE_ID_RE.test(sid)) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setStatus('يلزم الاتصال بالإنترنت لحذف المحطة.', true);
    return;
  }
  const stItem = userStations.find((s) => s.stationId === sid);
  const stName = stationLabel || stItem?.stationName || (sid === activeStationId ? activeStationDoc?.name : sid) || sid;

  if (typeof window.openModal !== 'function') {
    await executeDeleteStation(sid, stName);
    return;
  }
  window.openModal(
    'حذف محطة نهائياً',
    `<div class="notice is-danger" style="margin-bottom:10px;line-height:1.7">
      <b>تحذير هام:</b> سيتم حذف محطة <b>«${escHtml(stName)}»</b> (<span class="num">${escHtml(sid)}</span>) نهائياً مع كافة المشتركين والفواتير والسندات والدفاتر والطاقة وفريق العمل التابعين لها، ولا يمكن التراجع عن ذلك.
    </div>
    <label style="display:flex;align-items:center;gap:8px;margin:10px 0 14px;font-weight:700;color:var(--red,#991b1b);cursor:pointer">
      <input id="csDelStationCb" type="checkbox" style="width:auto" onchange="const b=document.getElementById('csDelStationConfirmBtn');if(b)b.disabled=!this.checked;">
      <span>أؤكد رغبتي في حذف هذه المحطة وكافة بياناتها نهائياً</span>
    </label>
    <div class="actions">
      <button id="csDelStationConfirmBtn" type="button" class="danger" disabled onclick="closeModal();AlmunirCloudSync.executeDeleteStation('${escHtml(sid)}','${escHtml(stName).replace(/'/g, '&#39;')}')">حذف المحطة نهائياً</button>
      <button type="button" class="secondary" onclick="closeModal()">تراجع</button>
    </div>`
  );
}

async function wipeStationCloudData() {
  wipeInProgress = true;
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  if (_offlineNotifyTimer) {
    clearTimeout(_offlineNotifyTimer);
    _offlineNotifyTimer = null;
  }

  // Always wipe local sync queues/baselines first so stale offline items can never resurrect
  try {
    writeOfflineQueue([]);
    clearOfflineDirty('');
    localStorage.removeItem(LOCAL_OFFLINE_QUEUE_KEY);
    localStorage.removeItem(LOCAL_OFFLINE_DIRTY_KEY);
    localStorage.removeItem(LOCAL_SYNCED_HASHES_KEY);
  } catch {
    // ignore
  }
  recentlyFlushedQueueCustomerIds.clear();

  const dataCols = [
    'customers',
    'bills',
    'payments',
    'accounts',
    'ledger',
    'currencies',
    'energy',
    'solarSystems',
    'solarReadings',
  ];
  for (const colName of dataCols) {
    if (remoteCollections[colName] instanceof Map) {
      remoteCollections[colName].clear();
    }
    if (lastSyncedHashes[colName] instanceof Map) {
      lastSyncedHashes[colName].clear();
    }
  }
  activityList = [];
  seenActivityIds.clear();
  if (activityRenderTimer) {
    clearTimeout(activityRenderTimer);
    activityRenderTimer = null;
  }
  renderActivityUI();

  const onlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (!onlineNow) {
    wipeInProgress = false;
    return { ok: true, cloudCleared: false, reason: 'offline' };
  }
  if (!db || !currentUser || !activeStationId || !SAFE_ID_RE.test(activeStationId)) {
    wipeInProgress = false;
    return { ok: true, cloudCleared: false, reason: 'local_only' };
  }
  if (!canManageStation()) {
    wipeInProgress = false;
    return { ok: false, cloudCleared: false, reason: 'unauthorized', error: 'صلاحية الحذف الكامل متاحة للمالك أو المدير المشارك فقط.' };
  }

  const sid = activeStationId;
  const allCloudCols = [...dataCols, 'activity'];
  try {
    // Unlock locked monthly solar readings so Firestore delete rules allow removal
    try {
      const srSnap = await getDocs(query(collection(db, 'stations', sid, 'solarReadings'), where('stationId', '==', sid)));
      const unlockOps = [];
      srSnap.forEach((d) => {
        if (d.data()?.locked === true) {
          unlockOps.push({
            type: 'update',
            ref: doc(db, 'stations', sid, 'solarReadings', d.id),
            path: `stations/${sid}/solarReadings/${d.id}`,
            data: {
              locked: false,
              lockedAt: '',
              updatedAt: serverTimestamp(),
              updatedBy: currentUser.uid,
            },
          });
        }
      });
      if (unlockOps.length) await commitOpsChunked(unlockOps);
    } catch (err) {
      console.warn('[wipeStationCloudData] failed unlocking solarReadings', err?.message || err);
    }

    const delOps = [];
    const readErrors = [];
    for (const colName of allCloudCols) {
      try {
        const snap = await getDocs(query(collection(db, 'stations', sid, colName), where('stationId', '==', sid)));
        snap.forEach((d) => {
          delOps.push({
            type: 'delete',
            ref: doc(db, 'stations', sid, colName, d.id),
            path: `stations/${sid}/${colName}/${d.id}`,
          });
        });
      } catch (err) {
        readErrors.push(`${colName}: ${err?.message || err}`);
        console.warn('[wipeStationCloudData] failed reading', colName, err?.message || err);
      }
    }

    if (delOps.length) {
      await commitOpsChunked(delOps);
    }

    if (readErrors.length) {
      const msg = `تعذر قراءة/مسح بعض المجموعات السحابية (${readErrors.length}). تحقق من الاتصال والصلاحيات وأعد المحاولة.`;
      setStatus(msg, true);
      return { ok: false, cloudCleared: false, deletedCount: delOps.length, error: msg };
    }

    for (const colName of dataCols) {
      if (remoteCollections[colName] instanceof Map) remoteCollections[colName].clear();
      if (lastSyncedHashes[colName] instanceof Map) lastSyncedHashes[colName].clear();
    }
    activityList = [];
    seenActivityIds.clear();
    renderActivityUI();
    writeSyncedHashesBaselineNow(sid);
    clearOfflineDirty(sid);
    setStatus('تم حذف جميع السجلات (المشتركين، القراءات، الفواتير، سندات التحصيل، الحسابات، الشمسية، والسجل المباشر) من السحابة بنجاح.');
    return { ok: true, cloudCleared: true, deletedCount: delOps.length };
  } catch (err) {
    setStatus(friendlyErrorAr(err), true);
    return { ok: false, cloudCleared: false, error: friendlyErrorAr(err) };
  } finally {
    wipeInProgress = false;
  }
}

async function clearActivityLogNow() {
  if (!db || !currentUser || !activeStationId || !SAFE_ID_RE.test(activeStationId)) {
    toast('لا يوجد اتصال بالسحابة حالياً');
    return { ok: false };
  }
  if (!canManageStation()) {
    window.appNotice?.('مسح السجل المباشر متاح لمالك المحطة أو المدير المشارك فقط.', 'تنبيه الصلاحيات');
    return { ok: false };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    window.appNotice?.('يرجى الاتصال بالإنترنت لمسح السجل المباشر من السحابة.', 'لا يوجد اتصال');
    return { ok: false };
  }
  wipeInProgress = true;
  const sid = activeStationId;
  try {
    const snap = await getDocs(query(collection(db, 'stations', sid, 'activity'), where('stationId', '==', sid)));
    const delOps = [];
    snap.forEach((d) => {
      delOps.push({
        type: 'delete',
        ref: doc(db, 'stations', sid, 'activity', d.id),
        path: `stations/${sid}/activity/${d.id}`,
      });
    });
    if (delOps.length) {
      await commitOpsChunked(delOps);
    }
    try {
      const qItems = readOfflineQueue();
      const filteredQ = qItems.filter((it) => {
        if (it?.stationId && it.stationId !== sid) return true;
        return !it?.activity;
      });
      if (filteredQ.length !== qItems.length) {
        writeOfflineQueue(filteredQ);
      }
    } catch {
      // ignore
    }
    activityList = [];
    seenActivityIds.clear();
    renderActivityUI();
    setStatus('تم مسح السجل المباشر بالكامل بنجاح.');
    toast(`تم مسح السجل المباشر (${delOps.length} عملية)`);
    return { ok: true, deletedCount: delOps.length };
  } catch (err) {
    const msg = friendlyErrorAr(err);
    setStatus(msg, true);
    window.appNotice?.(`تعذر مسح السجل المباشر: ${msg}`, 'تنبيه');
    return { ok: false, error: msg };
  } finally {
    wipeInProgress = false;
  }
}

function clearActivityLog() {
  closeActivityReportMenu();
  if (!canManageStation()) {
    window.appNotice?.('مسح السجل المباشر متاح لمالك المحطة أو المدير المشارك فقط.', 'تنبيه الصلاحيات');
    return;
  }
  const countTxt = activityList.length ? ` (${activityList.length} عملية)` : '';
  if (typeof window.appConfirm === 'function') {
    window.appConfirm(
      `هل تريد مسح جميع السندات والقراءات الموجودة في السجل المباشر${countTxt} نهائياً؟`,
      () => { clearActivityLogNow(); },
      'تأكيد مسح السجل المباشر',
      true
    );
  } else {
    clearActivityLogNow();
  }
}

async function executeDeleteStation(sid, stationLabel = '') {
  if (isBusy || !db || !currentUser || !isBootstrappedAdmin(currentUser)) return;
  if (!sid || !SAFE_ID_RE.test(sid)) return;
  const stName = stationLabel || sid;
  const wasActive = sid === activeStationId;

  isBusy = true;
  if (wasActive) clearStationListeners();
  setStatus(`جارٍ حذف محطة «${stName}» وتنظيف بياناتها من السحابة…`);
  try {
    // Unlock any locked monthly solar readings first so Firestore allows deletion
    try {
      const srSnap = await getDocs(query(collection(db, 'stations', sid, 'solarReadings'), where('stationId', '==', sid)));
      const unlockOps = [];
      srSnap.forEach((d) => {
        if (d.data()?.locked === true) {
          unlockOps.push({
            type: 'update',
            ref: doc(db, 'stations', sid, 'solarReadings', d.id),
            path: `stations/${sid}/solarReadings/${d.id}`,
            data: {
              locked: false,
              lockedAt: '',
              updatedAt: serverTimestamp(),
              updatedBy: currentUser.uid,
            },
          });
        }
      });
      if (unlockOps.length) await commitOpsChunked(unlockOps);
    } catch {
      // ignore if empty
    }

    const delCols = [
      'customers',
      'bills',
      'payments',
      'accounts',
      'ledger',
      'currencies',
      'energy',
      'solarSystems',
      'solarReadings',
      'activity',
      'invites',
    ];
    const delOps = [];
    for (const colName of delCols) {
      try {
        const colQuery = colName === 'invites'
          ? collection(db, 'stations', sid, colName)
          : query(collection(db, 'stations', sid, colName), where('stationId', '==', sid));
        const snap = await getDocs(colQuery);
        snap.forEach((d) => {
          delOps.push({
            type: 'delete',
            ref: doc(db, 'stations', sid, colName, d.id),
            path: `stations/${sid}/${colName}/${d.id}`,
          });
        });
      } catch {
        // ignore missing subcollection
      }
    }
    try {
      const memSnap = await getDocs(collection(db, 'stations', sid, 'members'));
      memSnap.forEach((d) => {
        if (d.data()?.role !== 'owner') {
          delOps.push({
            type: 'delete',
            ref: doc(db, 'stations', sid, 'members', d.id),
            path: `stations/${sid}/members/${d.id}`,
          });
        }
      });
    } catch {
      // ignore
    }
    if (delOps.length) {
      await commitOpsChunked(delOps);
    }

    await deleteDoc(doc(db, 'users', currentUser.uid, 'stations', sid)).catch(() => {});
    await deleteDoc(doc(db, 'stations', sid));

    if (wasActive) {
      activeStationId = '';
      clearPinnedSession(false);
      setMyRole('');
      clearCollectorLocalCache();
      try {
        localStorage.removeItem(LOCAL_ACTIVE_STATION_KEY);
      } catch {
        // ignore
      }
      await upsertUserProfile(currentUser, '').catch(() => {});
    }

    await refreshStationsList(currentUser);
    if (wasActive) {
      const nextSt = userStations.find((s) => s.stationId !== sid);
      if (nextSt) {
        await connectToStation(nextSt.stationId);
      } else {
        syncState = 'idle';
      }
    }
    setStatus(`تم حذف محطة «${stName}» نهائياً بنجاح.`);
    toast(`تم حذف محطة «${stName}»`);
  } catch (err) {
    setStatus(friendlyErrorAr(err), true);
    try {
      handleFirestoreError(err, OperationType.DELETE, `stations/${sid}`);
    } catch {
      // logged
    }
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

async function joinStationById(rawStationId) {
  if (isBusy || !db || !currentUser || !isAuthorizedAuthUser(currentUser)) return;
  const sid = String(rawStationId ?? $('csJoinStationInput')?.value ?? $('lgJoinStationInput')?.value ?? '').trim();
  if (!sid || !SAFE_ID_RE.test(sid) || sid.length > 128) {
    const msg = 'أدخل رمز محطة صحيح (أحرف إنجليزية وأرقام و _ أو - فقط).';
    unauthGateMessage = msg;
    setStatus(msg, true);
    renderUnifiedLoginGate();
    return;
  }

  isBusy = true;
  syncState = 'connecting';
  unauthGateMessage = `جارٍ التحقق من صلاحية الوصول للمحطة «${sid}»…`;
  setStatus(unauthGateMessage);
  renderUnifiedLoginGate();

  try {
    const existingCheck = await verifyMembership(sid, currentUser);
    if (existingCheck.status === 'ok' && existingCheck.data) {
      unauthGateMessage = '';
      await connectToStation(sid);
      setStatus(`تم الاتصال بالمحطة «${sid}» وتثبيت الدخول بنجاح.`);
      toast('تم الاتصال وتثبيت تسجيل الدخول بنجاح');
      return;
    }

    const inv = await probePendingInvite(sid, currentUser);
    if (!inv) {
      syncState = activeStationId ? 'synced' : 'idle';
      const msg = `لا توجد دعوة مفعّلة لبريدك (${currentUser.email}) على المحطة «${sid}». اطلب من مالك المحطة إضافة بريدك أولاً.`;
      unauthGateMessage = msg;
      setStatus(msg, true);
      renderUnifiedLoginGate();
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
    setStatus('لا يمكن قبول حسابين بنفس المعلومات: هذا البريد مسجل بالفعل كمستخدم نشط.', true);
    if (typeof window.appNotice === 'function') {
      window.appNotice(`البريد «${email}» مسجل بالفعل ضمن مستخدمي التطبيق.`, 'حساب مكرر');
    }
    return;
  }
  if (invitesList.some((inv) => String(inv.email || '').toLowerCase() === email)) {
    setStatus('لا يمكن قبول حسابين بنفس المعلومات: توجد دعوة معلّقة لهذا البريد مسبقاً.', true);
    return;
  }
  const invCodeDup = collectorCode
    ? membersList.find((m) => normalizeCollectorCode(m.collectorCode) === collectorCode) ||
      invitesList.find((inv) => normalizeCollectorCode(inv.collectorCode) === collectorCode)
    : null;
  if (invCodeDup) {
    const dupLabel = invCodeDup.displayName || invCodeDup.email || 'حساب آخر';
    setStatus(`لا يمكن قبول حسابين بنفس المعلومات: رمز السند «${collectorCode}» مستخدم مسبقاً لدى (${dupLabel}).`, true);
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
  if (isBusy || !db || !activeStationId) return;
  if (!['admin', 'editor', 'collector'].includes(nextRole)) return;
  const target = membersList.find((m) => m.uid === memberUid);
  if (!target || target.uid === currentUser?.uid) return;
  if (!canAssignRole(target.role, nextRole)) {
    setStatus('صلاحيتك لا تسمح بتعديل هذا الدور.', true);
    renderSyncUI();
    return;
  }
  isBusy = true;
  const path = `stations/${activeStationId}/members/${memberUid}`;
  try {
    await updateDoc(doc(db, 'stations', activeStationId, 'members', memberUid), {
      role: nextRole,
      updatedAt: serverTimestamp(),
    });
    setStatus(`تم تحديث صلاحية «${target.displayName || target.email || 'العضو'}» إلى «${roleLabelAr(nextRole)}».`);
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

  if (collectorCode) {
    const dup =
      membersList.find((m) => m.uid !== memberUid && m.status !== 'disabled' && normalizeCollectorCode(m.collectorCode) === collectorCode) ||
      invitesList.find((inv) => normalizeCollectorCode(inv.collectorCode) === collectorCode);
    if (dup) {
      const dupLabel = dup.displayName || dup.email || 'حساب آخر';
      setStatus(`لا يمكن تكرار رمز السند «${collectorCode}»؛ مستخدم مسبقاً لدى (${dupLabel}).`, true);
      if (typeof window.appNotice === 'function') {
        window.appNotice(`رمز السند «${collectorCode}» مستخدم مسبقاً لدى «${dupLabel}». اختر رمزاً مختلفاً.`, 'معلومات مكررة');
      }
      return;
    }
  }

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

async function disableMember(memberUid, label = '') {
  if (isBusy || !db || !activeStationId || !canManageStation()) return;
  const target = membersList.find((m) => m.uid === memberUid);
  if (!target || target.role === 'owner' || memberUid === currentUser?.uid) return;
  const who = label || target.displayName || target.email || 'الحساب';

  const run = async () => {
    isBusy = true;
    const path = `stations/${activeStationId}/members/${memberUid}`;
    try {
      await updateDoc(doc(db, 'stations', activeStationId, 'members', memberUid), {
        status: 'disabled',
        disabledAt: new Date().toISOString().slice(0, 19) + 'Z',
        updatedAt: serverTimestamp(),
      });
      setStatus(`تم إيقاف حساب «${who}» مؤقتاً. يمكنك إعادة تفعيله في أي وقت من قائمة الموقوفين.`);
      toast(`تم إيقاف «${who}» مؤقتاً`);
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
  };

  if (typeof window.appConfirm === 'function') {
    window.appConfirm(
      `إيقاف حساب «${who}» مؤقتاً؟ سيتم منعه من الدخول والمزامنة فوراً مع إمكانية إعادة تفعيله لاحقاً بضغطة زر.`,
      run,
      'إيقاف حساب مؤقتاً',
      true
    );
  } else {
    await run();
  }
}

async function reactivateMember(memberUid, nextRole = '', nextGroup = null, nextCode = null, nextDisplayName = null) {
  if (isBusy || !db || !activeStationId || !canManageStation()) return false;
  const target = membersList.find((m) => m.uid === memberUid);
  if (!target || target.role === 'owner') return false;

  const upd = {
    status: 'active',
    disabledAt: '',
    updatedAt: serverTimestamp(),
  };
  if (nextRole && ['admin', 'editor', 'collector'].includes(nextRole) && canAssignRole(target.role, nextRole)) {
    upd.role = nextRole;
  }
  if (nextGroup !== null) {
    upd.assignedGroup = normalizeGroupCode(nextGroup);
  }
  if (nextDisplayName !== null && String(nextDisplayName).trim().length >= 2) {
    upd.displayName = clampRawStr(String(nextDisplayName).trim(), 120);
  }

  let candidateCode = nextCode !== null ? normalizeCollectorCode(nextCode) : normalizeCollectorCode(target.collectorCode);
  if (candidateCode) {
    const codeConflict =
      membersList.find((m) => m.uid !== memberUid && m.status !== 'disabled' && normalizeCollectorCode(m.collectorCode) === candidateCode) ||
      invitesList.find((inv) => normalizeCollectorCode(inv.collectorCode) === candidateCode);
    if (codeConflict) {
      if (nextCode !== null) {
        const dupLabel = codeConflict.displayName || codeConflict.email || 'حساب آخر';
        setStatus(`رمز السند «${candidateCode}» مستخدم مسبقاً لدى (${dupLabel}).`, true);
        return false;
      }
      // Clear conflicting legacy code on 1-click reactivation so reactivation never blocks
      candidateCode = '';
    }
  }
  if (nextCode !== null || candidateCode !== normalizeCollectorCode(target.collectorCode)) {
    upd.collectorCode = candidateCode;
  }

  isBusy = true;
  const path = `stations/${activeStationId}/members/${memberUid}`;
  try {
    await updateDoc(doc(db, 'stations', activeStationId, 'members', memberUid), upd);
    const who = upd.displayName || target.displayName || target.email || 'الحساب';
    setStatus(`تمت إعادة تفعيل حساب «${who}» بنجاح — يمكنه الدخول الآن.`);
    toast(`تمت إعادة تفعيل «${who}»`);
    return true;
  } catch (err) {
    setStatus(friendlyErrorAr(err), true);
    try {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } catch {
      // logged
    }
    return false;
  } finally {
    isBusy = false;
    renderSyncUI();
  }
}

async function removeMember(memberUid, emailLabel = '') {
  if (isBusy || !db || !activeStationId) return;
  const isSelf = memberUid === currentUser?.uid;
  if (isSelf && isCollector()) {
    setStatus('تعذر تنفيذ هذا الإجراء من هذا الحساب.', true);
    if (typeof window.appNotice === 'function') {
      window.appNotice('هذا الإجراء غير متاح من هذا الحساب.', 'تنبيه');
    }
    return;
  }
  if (!isSelf && !canManageStation()) return;

  const msg = isSelf
    ? 'هل تريد مغادرة هذه المحطة المشتركة؟'
    : `حذف حساب «${emailLabel || ''}» نهائياً من المحطة؟ (للتوقيف المؤقت مع إمكانية الإرجاع بضغطة زر استخدم زر «توقيف»).`;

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
        await refreshStationsList(currentUser);
        syncState = 'idle';
        setStatus('تمت مغادرة المحطة المشتركة.');
      } else {
        setStatus(`تم حذف «${emailLabel || 'الحساب'}» من المحطة نهائياً.`);
        toast('تم حذف الحساب من المحطة');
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
    window.appConfirm(msg, run, isSelf ? 'مغادرة المحطة' : 'حذف حساب نهائياً', true);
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
      `<div class="notice">انسخ هذا الرابط وافتحه من الهاتف الآخر ثم سجّل الدخول:</div>
       <input type="text" readonly value="${escHtml(link)}" onclick="this.select()" style="direction:ltr;text-align:left;margin-bottom:8px">
       <div class="muted" style="margin-bottom:10px">رمز المحطة اليدوي: <b class="num">${escHtml(activeStationId)}</b></div>
       <div class="actions"><button type="button" class="secondary" onclick="closeModal()">إغلاق</button></div>`
    );
  } else {
    setStatus(link);
  }
}


async function pushAllLocalNow() {
  if (!activeStationId || !currentUser) {
    if (hasValidPinnedSession() && readRestAuth()?.refreshToken) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setStatus('الوضع المحلي نشط — تعديلاتك محفوظة على الجهاز وستُرفع تلقائياً فور توفر الإنترنت.', false);
        toast('محفوظ محلياً — سيتم الرفع فور عودة الإنترنت');
        return;
      }
      const ok = await syncViaRestFallbackIfNeeded(true);
      if (ok) return;
    }
    setStatus(
      typeof navigator !== 'undefined' && navigator.onLine === false
        ? 'الوضع المحلي نشط — تعديلاتك محفوظة محلياً وستُرفع تلقائياً عند الاتصال بالإنترنت.'
        : 'سجّل الدخول واربط محطة أولاً.',
      typeof navigator === 'undefined' || navigator.onLine !== false
    );
    return;
  }
  await pushLocalDiff(true);
  // Automatically check & apply/prompt app update as soon as sync completes
  if (db && typeof navigator !== 'undefined' && navigator.onLine !== false) {
    try {
      const snap = await getDocFromServer(doc(db, 'stations', activeStationId));
      if (snap.exists()) {
        activeStationDoc = snap.data();
        autoPublishLatestVersionIfOwner().catch(() => {});
      }
    } catch {
      // ignore fetch issue and check web/cached version
    }
    if (!isCollector() && window.AlmunirAppUpdater?.checkOnSync) {
      await window.AlmunirAppUpdater.checkOnSync(activeStationDoc, {
        isOwner: isBootstrappedAdmin(currentUser) || myRole === 'owner',
        manual: true,
        forceShow: true,
        autoApply: true,
      }).catch(() => {});
    }
  }
}

function openPanel(subTab = 'sync') {
  if (typeof window.show === 'function') window.show('settings');
  if (typeof window.setSettingsTab === 'function') window.setSettingsTab(subTab);
  setTimeout(() => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, 40);
}

// ── Live Activity Log UI Renderer (Owner / Admin) ──
const ACT_STATE_KEY = 'almunir_act_period_v1';
const ACT_PAGE_STEP = 150;
let activityQuickMode = 'month';
let activityRangeInit = false;
let activityVisibleLimit = ACT_PAGE_STEP;
let activitySubTab = 'payments';
let activitySortCol = 'total';
let activitySortDir = 'desc';
let activityDrillActor = '';
let activityMenuBound = false;

const ACT_PRESET_TITLES = {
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

function actPad2(n) {
  return String(n).padStart(2, '0');
}

function actToAsciiDigits(s) {
  return String(s ?? '')
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06F0));
}

function actNormAr(s) {
  return actToAsciiDigits(s)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/\s+/g, ' ')
    .trim();
}

function actMatchSearch(haystack, query) {
  if (!query) return true;
  if (typeof window.matchesQuery === 'function') {
    try {
      return Boolean(window.matchesQuery(haystack, query));
    } catch {
      // fallback
    }
  }
  const h = actNormAr(haystack);
  const parts = actNormAr(query).split(' ').filter(Boolean);
  return parts.every((w) => h.includes(w));
}

function actFmtDate(d) {
  return `${d.getFullYear()}-${actPad2(d.getMonth() + 1)}-${actPad2(d.getDate())}`;
}

function actLocalDay(offsetDays = 0) {
  const d = new Date();
  if (offsetDays) d.setDate(d.getDate() + offsetDays);
  return actFmtDate(d);
}

function actParseYmd(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function actAddDays(ymd, delta) {
  const d = actParseYmd(ymd);
  if (!d) return ymd;
  d.setDate(d.getDate() + delta);
  return actFmtDate(d);
}

function actDaysInclusive(from, to) {
  const a = actParseYmd(from);
  const b = actParseYmd(to);
  if (!a || !b) return 0;
  return Math.round(Math.abs(Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000) + 1;
}

function actMonthRange(year, month1to12) {
  const d = new Date(year, month1to12 - 1, 1);
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const last = new Date(y, m, 0).getDate();
  return {
    ym: `${y}-${actPad2(m)}`,
    from: `${y}-${actPad2(m)}-01`,
    to: `${y}-${actPad2(m)}-${actPad2(last)}`,
  };
}

function actIsFullMonth(from, to) {
  const a = actParseYmd(from);
  const b = actParseYmd(to);
  if (!a || !b) return false;
  if (a.getFullYear() !== b.getFullYear() || a.getMonth() !== b.getMonth()) return false;
  return a.getDate() === 1 && b.getDate() === new Date(a.getFullYear(), a.getMonth() + 1, 0).getDate();
}

function actIsFullYear(from, to) {
  return /^\d{4}-01-01$/.test(from) && /^\d{4}-12-31$/.test(to) && from.slice(0, 4) === to.slice(0, 4);
}

function actDaysAr(n) {
  if (!n || n < 1) return '';
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  if (n >= 3 && n <= 10) return `${n} أيام`;
  return `${n} يوماً`;
}

function actWeekdayAr(ymd) {
  const d = actParseYmd(ymd);
  if (!d) return '';
  return ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'][d.getDay()] || '';
}

function actMonthAr(ym) {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym || '';
  const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  return months[Number(m[2]) - 1] ? `${months[Number(m[2]) - 1]} ${m[1]}` : ym;
}

function actNormDateStr(raw) {
  const dt = actToAsciiDigits(raw).trim();
  if (!dt) return '';
  const iso = dt.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${actPad2(iso[2])}-${actPad2(iso[3])}`;
  const sl = dt.match(/^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})/);
  if (sl) return `${sl[1]}-${actPad2(sl[2])}-${actPad2(sl[3])}`;
  const dmy = dt.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (dmy) return `${dmy[3]}-${actPad2(dmy[2])}-${actPad2(dmy[1])}`;
  return dt;
}

function getEventDateObj(ev) {
  const iso = ev?.clientAt || '';
  const serverDate = ev?.createdAt?.toDate ? ev.createdAt.toDate() : null;
  if (iso) {
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return d;
  }
  if (serverDate && !Number.isNaN(serverDate.getTime())) return serverDate;
  return null;
}

function getEventDay(ev) {
  const nd = actNormDateStr(ev?.date);
  if (/^\d{4}-\d{2}-\d{2}$/.test(nd)) return nd;
  const d = getEventDateObj(ev);
  return d ? actFmtDate(d) : '';
}

function getEventTimeHHMM(ev) {
  const d = getEventDateObj(ev);
  if (!d) return '';
  return `${actPad2(d.getHours())}:${actPad2(d.getMinutes())}`;
}

function resolveEventGroup(ev, custGroupMap, memberGroupMap) {
  if (ev?.customerId && custGroupMap.has(String(ev.customerId))) {
    const cg = custGroupMap.get(String(ev.customerId));
    if (cg) return cg;
  }
  const sumMatch = String(ev?.summary || '').match(/(?:^|[\s·(])م([1-4])(?:$|[\s·)])/);
  if (sumMatch) return sumMatch[1];
  if (ev?.actorUid && memberGroupMap.has(String(ev.actorUid))) {
    return memberGroupMap.get(String(ev.actorUid)) || '';
  }
  return '';
}

function actComputeQuickDates(mode) {
  const today = actLocalDay();
  const now = new Date();
  if (mode === 'today') return { from: today, to: today };
  if (mode === 'yesterday') {
    const y = actLocalDay(-1);
    return { from: y, to: y };
  }
  if (mode === 'week') return { from: actLocalDay(-6), to: today };
  if (mode === 'this_week') {
    const d = new Date();
    const diff = (d.getDay() + 1) % 7; // Saturday start
    d.setDate(d.getDate() - diff);
    return { from: actFmtDate(d), to: today };
  }
  if (mode === 'last30') return { from: actLocalDay(-29), to: today };
  if (mode === 'month') return { from: today.slice(0, 7) + '-01', to: today };
  if (mode === 'prev_month') return actMonthRange(now.getFullYear(), now.getMonth());
  if (mode === 'quarter') {
    const r = actMonthRange(now.getFullYear(), now.getMonth() - 1);
    return { from: r.from, to: today };
  }
  if (mode === 'year') return { from: `${now.getFullYear()}-01-01`, to: today };
  if (mode === 'all') return { from: '', to: '' };
  return { from: today, to: today };
}

function saveActivityPeriodState() {
  try {
    sessionStorage.setItem(
      ACT_STATE_KEY,
      JSON.stringify({
        mode: activityQuickMode,
        from: $('csActFrom')?.value || '',
        to: $('csActTo')?.value || '',
      })
    );
  } catch {
    // ignore
  }
}

function syncActivityQuickBar(from, to) {
  document.querySelectorAll('#csActQuickBar button').forEach((b) => {
    b.classList.toggle('active', b.dataset.actq === activityQuickMode);
  });
  const mEl = $('csActMonth');
  if (mEl) {
    if (actIsFullMonth(from, to)) {
      mEl.value = from.slice(0, 7);
    } else if (activityQuickMode === 'month' && /^\d{4}-\d{2}-01$/.test(from)) {
      mEl.value = from.slice(0, 7);
    } else {
      mEl.value = '';
    }
  }
}

function ensureActivityDefaults() {
  if (activityRangeInit) return;
  const fEl = $('csActFrom');
  const tEl = $('csActTo');
  if (!fEl && !tEl) return;
  activityRangeInit = true;
  let saved = null;
  try {
    const raw = sessionStorage.getItem(ACT_STATE_KEY);
    if (raw) saved = JSON.parse(raw);
  } catch {
    saved = null;
  }
  if (saved && typeof saved.mode === 'string') {
    activityQuickMode = saved.mode || 'today';
    if (saved.mode === 'all') {
      if (fEl) fEl.value = '';
      if (tEl) tEl.value = '';
    } else if (saved.from || saved.to) {
      if (fEl) fEl.value = saved.from || '';
      if (tEl) tEl.value = saved.to || '';
    } else {
      const r = actComputeQuickDates(activityQuickMode);
      if (fEl) fEl.value = r.from;
      if (tEl) tEl.value = r.to;
    }
  } else {
    const r = actComputeQuickDates('month');
    activityQuickMode = 'month';
    if (fEl && !fEl.value) fEl.value = r.from;
    if (tEl && !tEl.value) tEl.value = r.to;
  }
  syncActivityQuickBar(fEl?.value || '', tEl?.value || '');
}

function setActivityQuickRange(mode) {
  activityRangeInit = true;
  activityQuickMode = mode || 'today';
  activityVisibleLimit = ACT_PAGE_STEP;
  const r = actComputeQuickDates(activityQuickMode);
  if ($('csActFrom')) $('csActFrom').value = r.from;
  if ($('csActTo')) $('csActTo').value = r.to;
  syncActivityQuickBar(r.from, r.to);
  saveActivityPeriodState();
  renderActivityUI();
}

function onActivityMonthPick(ym) {
  activityRangeInit = true;
  activityVisibleLimit = ACT_PAGE_STEP;
  const clean = actToAsciiDigits(ym).trim();
  if (!/^\d{4}-\d{2}$/.test(clean)) {
    setActivityQuickRange('all');
    return;
  }
  const [y, m] = clean.split('-').map(Number);
  const r = actMonthRange(y, m);
  const todayYm = actLocalDay().slice(0, 7);
  const prevYm = actMonthRange(new Date().getFullYear(), new Date().getMonth()).ym;
  activityQuickMode = clean === todayYm ? 'month' : (clean === prevYm ? 'prev_month' : 'month_pick');
  if ($('csActFrom')) $('csActFrom').value = r.from;
  if ($('csActTo')) $('csActTo').value = r.to;
  syncActivityQuickBar(r.from, r.to);
  saveActivityPeriodState();
  renderActivityUI();
}

function onActivityCustomDate() {
  activityRangeInit = true;
  activityVisibleLimit = ACT_PAGE_STEP;
  const f = $('csActFrom')?.value || '';
  const t = $('csActTo')?.value || '';
  const today = actLocalDay();
  const prevYm = actMonthRange(new Date().getFullYear(), new Date().getMonth()).ym;
  if (!f && !t) activityQuickMode = 'all';
  else if (f === today && t === today) activityQuickMode = 'today';
  else if (f === actLocalDay(-1) && t === actLocalDay(-1)) activityQuickMode = 'yesterday';
  else if (actIsFullMonth(f, t)) {
    const ym = f.slice(0, 7);
    activityQuickMode = ym === today.slice(0, 7) ? 'month' : (ym === prevYm ? 'prev_month' : 'month_pick');
  } else {
    activityQuickMode = 'custom';
  }
  syncActivityQuickBar(f, t);
  saveActivityPeriodState();
  renderActivityUI();
}

function shiftActivityPeriod(dir) {
  ensureActivityDefaults();
  activityVisibleLimit = ACT_PAGE_STEP;
  const step = dir >= 0 ? 1 : -1;
  let from = $('csActFrom')?.value || '';
  let to = $('csActTo')?.value || '';
  const today = actLocalDay();
  const prevYm = actMonthRange(new Date().getFullYear(), new Date().getMonth()).ym;

  if (!from && !to) {
    const now = new Date();
    const r = actMonthRange(now.getFullYear(), now.getMonth() + 1 + (step < 0 ? -1 : 0));
    from = r.from;
    to = r.to;
    activityQuickMode = step < 0 ? 'prev_month' : 'month';
  } else if (from && !to) {
    from = actAddDays(from, step * 7);
    activityQuickMode = 'custom';
  } else if (!from && to) {
    to = actAddDays(to, step * 7);
    activityQuickMode = 'custom';
  } else {
    if (from > to) {
      const tmp = from;
      from = to;
      to = tmp;
    }
    const a = actParseYmd(from);
    if (actIsFullYear(from, to) || activityQuickMode === 'year') {
      const ny = a.getFullYear() + step;
      from = `${ny}-01-01`;
      to = `${ny}-12-31`;
      activityQuickMode = ny === new Date().getFullYear() ? 'year' : 'custom';
    } else if (
      actIsFullMonth(from, to) ||
      ((activityQuickMode === 'month' || activityQuickMode === 'prev_month' || activityQuickMode === 'month_pick') && a && a.getDate() === 1)
    ) {
      const r = actMonthRange(a.getFullYear(), a.getMonth() + 1 + step);
      from = r.from;
      to = r.to;
      activityQuickMode = r.ym === today.slice(0, 7) ? 'month' : (r.ym === prevYm ? 'prev_month' : 'month_pick');
    } else if (from === to) {
      const nd = actAddDays(from, step);
      from = nd;
      to = nd;
      activityQuickMode = nd === today ? 'today' : (nd === actLocalDay(-1) ? 'yesterday' : 'custom');
    } else {
      const span = actDaysInclusive(from, to);
      from = actAddDays(from, step * span);
      to = actAddDays(to, step * span);
      activityQuickMode = 'custom';
    }
  }

  if ($('csActFrom')) $('csActFrom').value = from;
  if ($('csActTo')) $('csActTo').value = to;
  syncActivityQuickBar(from, to);
  saveActivityPeriodState();
  renderActivityUI();
}

function resetActivityFilters() {
  if ($('csActTypeFilter')) $('csActTypeFilter').value = 'all';
  if ($('csActActorFilter')) $('csActActorFilter').value = 'all';
  if ($('csActGroupFilter')) $('csActGroupFilter').value = 'all';
  if ($('csActSort')) $('csActSort').value = 'newest';
  if ($('csActSearch')) $('csActSearch').value = '';
  if ($('csActTimeFrom')) $('csActTimeFrom').value = '';
  if ($('csActTimeTo')) $('csActTimeTo').value = '';
  if ($('csActGroupByDay')) $('csActGroupByDay').checked = true;
  activityDrillActor = '';
  activitySortCol = 'total';
  activitySortDir = 'desc';
  closeActivityReportMenu();
  setActivityQuickRange('month');
}

function actNumAr(n) {
  return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function actJsStr(v) {
  return escHtml(JSON.stringify(String(v ?? '')));
}

function actSortIndicator(col) {
  if (activitySortCol !== col) return '';
  return activitySortDir === 'desc'
    ? ' <span class="or-sort-ico">▾</span>'
    : ' <span class="or-sort-ico">▴</span>';
}

function setActivityFooterBar(rightHtml, leftHtml) {
  const footEl = $('csActFooterBar');
  if (!footEl) return;
  footEl.innerHTML = `<div class="or-foot-lbl">${rightHtml}</div><div class="or-foot-val num">${leftHtml}</div>`;
}

function closeActivityReportMenu() {
  const menu = $('csActReportMenu');
  if (menu) menu.classList.remove('open');
}

function toggleActivityReportMenu(ev) {
  if (ev && ev.stopPropagation) ev.stopPropagation();
  const menu = $('csActReportMenu');
  if (menu) menu.classList.toggle('open');
}

function bindActivityMenuDismiss() {
  if (activityMenuBound || typeof document === 'undefined' || !document.addEventListener) return;
  activityMenuBound = true;
  document.addEventListener('click', (e) => {
    const wrap = $('csActReportWrap');
    if (wrap && !wrap.contains(e.target)) closeActivityReportMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeActivityReportMenu();
  });
}

function toggleActivityAdvFilters(force) {
  const panel = $('csActAdvPanel');
  const btn = $('csActAdvToggleBtn');
  if (!panel) return;
  const open = typeof force === 'boolean' ? force : panel.style.display === 'none' || !panel.style.display;
  panel.style.display = open ? 'flex' : 'none';
  if (btn) btn.classList.toggle('is-open', open);
  closeActivityReportMenu();
}

function setActivitySubTab(tab) {
  activitySubTab = tab || 'payments';
  if (activitySubTab !== 'feed') activityDrillActor = '';
  activityVisibleLimit = ACT_PAGE_STEP;
  closeActivityReportMenu();
  renderActivityUI();
}

function toggleActivitySort(col) {
  if (activitySortCol === col) {
    activitySortDir = activitySortDir === 'desc' ? 'asc' : 'desc';
  } else {
    activitySortCol = col;
    activitySortDir = col === 'name' ? 'asc' : 'desc';
  }
  renderActivityUI();
}

function actActorKey(ev) {
  return String(ev.actorEmail || ev.actorName || '__unknown__').trim().toLowerCase();
}

function drillIntoActivityActor(key) {
  activityDrillActor = key || '';
  activityVisibleLimit = ACT_PAGE_STEP;
  closeActivityReportMenu();
  renderActivityUI();
}

function handleActivityBackBtn() {
  closeActivityReportMenu();
  if (activityDrillActor) {
    activityDrillActor = '';
    renderActivityUI();
    return;
  }
  const actorSel = $('csActActorFilter');
  if (actorSel && actorSel.value && actorSel.value !== 'all') {
    actorSel.value = 'all';
    renderActivityUI();
    return;
  }
  if (activitySubTab === 'feed') {
    setActivitySubTab('payments');
    return;
  }
  if (typeof window.setSettingsTab === 'function') {
    window.setSettingsTab('station');
  }
}

function buildActivityActorRows(events) {
  const mByEmail = new Map();
  for (const m of membersList || []) {
    if (m.email) mByEmail.set(String(m.email).trim().toLowerCase(), m);
  }
  const map = new Map();
  for (const ev of events) {
    const key = actActorKey(ev);
    let r = map.get(key);
    if (!r) {
      const m = ev.actorEmail ? mByEmail.get(String(ev.actorEmail).trim().toLowerCase()) : null;
      const dispName = (m?.displayName || ev.actorName || ev.actorEmail || 'الإدارة / غير محدد').trim();
      r = {
        key,
        name: dispName,
        email: ev.actorEmail || '',
        count: 0,
        payCount: 0,
        paySum: 0,
        readCount: 0,
        readSum: 0,
        delCount: 0,
        delSum: 0,
      };
      map.set(key, r);
    }
    const amt = Number(ev.amount) || 0;
    r.count++;
    if (ev.action === 'payment') {
      r.payCount++;
      r.paySum += amt;
    } else if (ev.action === 'reading') {
      r.readCount++;
      r.readSum += amt;
    } else if (ev.action === 'payment_delete' || ev.action === 'bill_delete') {
      r.delCount++;
      r.delSum += amt;
    }
  }
  return Array.from(map.values());
}


function showMoreActivityRows(showAll = false) {
  activityVisibleLimit = showAll ? Number.MAX_SAFE_INTEGER : activityVisibleLimit + ACT_PAGE_STEP;
  renderActivityUI();
}

function buildFilteredActivityView() {
  ensureActivityDefaults();
  const typeFilter = $('csActTypeFilter')?.value || 'all';
  const actorFilter = $('csActActorFilter')?.value || 'all';
  const groupFilter = $('csActGroupFilter')?.value || 'all';
  const sortMode = $('csActSort')?.value || 'newest';
  const searchQ = ($('csActSearch')?.value || '').trim();
  let timeFrom = ($('csActTimeFrom')?.value || '').trim();
  let timeTo = ($('csActTimeTo')?.value || '').trim();
  if (timeFrom && timeTo && timeFrom > timeTo) {
    const tmp = timeFrom;
    timeFrom = timeTo;
    timeTo = tmp;
  }

  let from = actNormDateStr($('csActFrom')?.value || '');
  let to = actNormDateStr($('csActTo')?.value || '');
  let swapped = false;
  if (from && to && from > to) {
    const tmp = from;
    from = to;
    to = tmp;
    swapped = true;
  }

  const custGroupMap = new Map();
  for (const c of window.D?.customers || []) {
    custGroupMap.set(String(c.id), normalizeGroupCode(c.group));
  }
  const memberGroupMap = new Map();
  for (const m of membersList || []) {
    memberGroupMap.set(String(m.uid || m.id || ''), normalizeGroupCode(m.assignedGroup));
  }

  const filtered = activityList.filter((ev) => {
    if (typeFilter !== 'all' && ev.action !== typeFilter) return false;
    if (actorFilter !== 'all' && ev.actorEmail !== actorFilter) return false;
    const evDay = getEventDay(ev);
    if (from && (!evDay || evDay < from)) return false;
    if (to && (!evDay || evDay > to)) return false;
    if (timeFrom || timeTo) {
      const hhmm = getEventTimeHHMM(ev);
      if (!hhmm) return false;
      if (timeFrom && hhmm < timeFrom) return false;
      if (timeTo && hhmm > timeTo) return false;
    }
    if (groupFilter !== 'all') {
      const g = resolveEventGroup(ev, custGroupMap, memberGroupMap);
      if (groupFilter === 'none' && g !== '') return false;
      if (groupFilter !== 'none' && g !== groupFilter) return false;
    }
    if (searchQ) {
      const hay = `${ev.customerName || ''} ${ev.refNo || ''} ${ev.actorName || ''} ${ev.actorEmail || ''} ${ev.summary || ''} ${ev.amount ?? ''} ${evDay} ${actionLabelAr(ev.action)}`;
      if (!actMatchSearch(hay, searchQ)) return false;
    }
    return true;
  });

  if (sortMode === 'oldest') {
    filtered.sort((a, b) => (a._sortMs || 0) - (b._sortMs || 0));
  } else if (sortMode === 'amount_desc') {
    filtered.sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0) || (b._sortMs || 0) - (a._sortMs || 0));
  } else if (sortMode === 'amount_asc') {
    filtered.sort((a, b) => (Number(a.amount) || 0) - (Number(b.amount) || 0) || (b._sortMs || 0) - (a._sortMs || 0));
  } else {
    filtered.sort((a, b) => (b._sortMs || 0) - (a._sortMs || 0));
  }

  const hasRange = Boolean(from || to);
  const spanDays = from && to ? actDaysInclusive(from, to) : 0;
  let periodLabel = 'جميع الفترات';
  if (hasRange) {
    if (from && to && from === to) periodLabel = from;
    else if (from && to && actIsFullMonth(from, to)) periodLabel = `${actMonthAr(from.slice(0, 7))} (${from} ← ${to})`;
    else if (from && to) periodLabel = `من ${from} إلى ${to}`;
    else if (from) periodLabel = `من ${from} حتى الآن`;
    else periodLabel = `حتى ${to}`;
  }

  return {
    filtered,
    from,
    to,
    swapped,
    hasRange,
    spanDays,
    periodLabel,
    typeFilter,
    actorFilter,
    groupFilter,
    sortMode,
    searchQ,
    timeFrom,
    timeTo,
    custGroupMap,
    memberGroupMap,
  };
}

function formatEventTime(ev, timeOnly = false) {
  const iso = ev.clientAt || '';
  const serverDate = ev.createdAt?.toDate ? ev.createdAt.toDate() : null;
  const d = iso ? new Date(iso) : serverDate;
  const day = getEventDay(ev) || ev.date || '';
  if (!d || Number.isNaN(d.getTime())) return `<span class="num">${escHtml(day || '—')}</span>`;
  const timeStr = d.toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' });
  // Note if recorded offline and synced later (> 3 minutes difference)
  let offlineTag = '';
  if (serverDate && iso) {
    const diffMin = Math.round((serverDate.getTime() - d.getTime()) / 60000);
    if (diffMin >= 3) {
      offlineTag = ` <span class="muted" style="font-size:10.5px">(رُفع بعد ${diffMin} د)</span>`;
    }
  }
  const label = timeOnly ? timeStr : `${day} ${timeStr}`.trim();
  return `<span class="num">${escHtml(label)}</span>${offlineTag}`;
}


function exportActivityCsv() {
  closeActivityReportMenu();
  if (!canViewActivityLog()) return;
  const view = buildFilteredActivityView();
  if (!view.filtered.length) {
    toast('لا توجد عمليات لتصديرها ضمن التصفية الحالية');
    return;
  }
  const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    ['التاريخ', 'الوقت', 'المستخدم', 'الدور', 'المجموعة', 'العملية', 'المشترك', 'المرجع', 'المبلغ', 'التفاصيل'].map(csvCell).join(','),
    ...view.filtered.map((ev) => {
      const g = resolveEventGroup(ev, view.custGroupMap, view.memberGroupMap);
      return [
        getEventDay(ev) || '',
        getEventTimeHHMM(ev) || '',
        ev.actorName || ev.actorEmail || '',
        roleShortAr(ev.actorRole),
        g ? `مجموعة ${g}` : '',
        actionLabelAr(ev.action),
        ev.customerName || '',
        ev.refNo || '',
        Number(ev.amount) || 0,
        ev.summary || '',
      ].map(csvCell).join(',');
    }),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `سجل-المحصلين-${view.from || 'all'}${view.to && view.to !== view.from ? '-to-' + view.to : ''}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 500);
  toast(`تم تصدير ${view.filtered.length} عملية (CSV)`);
}

function renderActivityFeedTable(events, view, listEl, drillTitle = '') {
  const drillBar = drillTitle
    ? `<div class="or-drill-bar">
        <button type="button" class="small secondary" onclick="AlmunirCloudSync.handleActivityBackBtn()">‹ رجوع للمحصلين</button>
        <span class="or-drill-title">${escHtml(drillTitle)} <span class="muted num">(${actNumAr(events.length)})</span></span>
      </div>`
    : '';

  if (!events.length) {
    const emptyHint = activityList.length
      ? `لا توجد عمليات مطابقة في هذه الفترة (إجمالي المحفوظ: ${actNumAr(activityList.length)} عملية).`
      : 'لا توجد عمليات مسجلة بعد. أي قراءة أو تحصيل يجريه المحصّل سيظهر هنا فور اتصاله بالإنترنت.';
    listEl.innerHTML = `${drillBar}<div class="empty" style="margin:26px 14px"><p style="margin:0 0 10px">${escHtml(emptyHint)}</p>${activityList.length ? `<div class="actions" style="justify-content:center"><button type="button" class="small secondary" onclick="AlmunirCloudSync.setActivityQuickRange('all')">عرض كل السجلات (${actNumAr(activityList.length)})</button><button type="button" class="small secondary" onclick="AlmunirCloudSync.resetActivityFilters()">إعادة ضبط</button></div>` : ''}</div>`;
    return;
  }

  const groupByDayOn = Boolean($('csActGroupByDay')?.checked ?? true) &&
    (view.sortMode === 'newest' || view.sortMode === 'oldest') &&
    !(view.from && view.to && view.from === view.to);

  const visible = events.slice(0, activityVisibleLimit);

  const dayStats = new Map();
  if (groupByDayOn) {
    for (const ev of events) {
      const dk = getEventDay(ev) || 'غير محدد';
      let st = dayStats.get(dk);
      if (!st) {
        st = { count: 0, paySum: 0, payCount: 0, readCount: 0 };
        dayStats.set(dk, st);
      }
      st.count++;
      if (ev.action === 'payment') {
        st.payCount++;
        st.paySum += Number(ev.amount) || 0;
      } else if (ev.action === 'reading') {
        st.readCount++;
      }
    }
  }

  const rowParts = [];
  let lastDay = null;
  for (const ev of visible) {
    const evDay = getEventDay(ev) || 'غير محدد';
    if (groupByDayOn && evDay !== lastDay) {
      lastDay = evDay;
      const st = dayStats.get(evDay) || { count: 0, paySum: 0, payCount: 0, readCount: 0 };
      const wd = actWeekdayAr(evDay);
      rowParts.push(`<tr class="act-day-sep"><td colspan="7"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap"><span>${wd ? `<b>${escHtml(wd)} · </b>` : ''}<span class="num" style="font-weight:700">${escHtml(evDay)}</span></span><span class="muted" style="font-size:11.5px">${st.count} عملية${st.payCount ? ` · تحصيل: <b class="green num">${escHtml(moneyAr(st.paySum))}</b> (${st.payCount})` : ''}${st.readCount ? ` · <b class="blue num">${st.readCount}</b> قراءة` : ''}</span></div></td></tr>`);
    }
    const tone =
      ev.action === 'payment'
        ? 'green'
        : ev.action === 'reading'
        ? 'blue'
        : 'red';
    const grp = resolveEventGroup(ev, view.custGroupMap, view.memberGroupMap);
    rowParts.push(`<tr>
      <td>${formatEventTime(ev, groupByDayOn)}</td>
      <td><b>${escHtml(ev.actorName || ev.actorEmail)}</b><div class="muted" style="font-size:10.5px">${escHtml(roleShortAr(ev.actorRole))}${grp ? ` · م${escHtml(grp)}` : ''}</div></td>
      <td><b class="${tone}">${escHtml(actionLabelAr(ev.action))}</b></td>
      <td>${escHtml(ev.customerName || '—')}</td>
      <td class="num">${escHtml(ev.refNo || '—')}</td>
      <td class="num"><b class="${tone}">${escHtml(actNumAr(ev.amount))}</b></td>
      <td>${escHtml(ev.summary || '—')}</td>
    </tr>`);
  }

  const remaining = events.length - visible.length;
  const moreHtml = remaining > 0
    ? `<div class="actions" style="justify-content:center;padding:10px 8px;align-items:center"><span class="muted" style="font-size:11.5px">معروض ${actNumAr(visible.length)} من ${actNumAr(events.length)} عملية</span><button type="button" class="small secondary" onclick="AlmunirCloudSync.showMoreActivityRows(false)">عرض ${actNumAr(Math.min(ACT_PAGE_STEP, remaining))} إضافية</button><button type="button" class="small secondary" onclick="AlmunirCloudSync.showMoreActivityRows(true)">عرض الكل (${actNumAr(events.length)})</button></div>`
    : '';

  listEl.innerHTML = `${drillBar}<div class="tablewrap ruled-table"><table>
    <thead><tr><th>${groupByDayOn ? 'الساعة' : 'الوقت'}</th><th>المستخدم</th><th>العملية</th><th>المشترك</th><th>المرجع</th><th>المبلغ</th><th>التفاصيل</th></tr></thead>
    <tbody>${rowParts.join('')}</tbody>
  </table></div>${moreHtml}`;
}

function renderActivityUI() {
  bindActivityMenuDismiss();
  const canManage = canManageStation();
  const clearBtn = $('csActClearAllBtn');
  if (clearBtn) clearBtn.style.display = canManage ? '' : 'none';
  const clearQuickBtn = $('csActClearQuickBtn');
  if (clearQuickBtn) clearQuickBtn.style.display = canManage ? '' : 'none';
  const clearSep = $('csActClearAllSep');
  if (clearSep) clearSep.style.display = canManage ? '' : 'none';
  const canViewAct = Boolean(currentUser && activeStationId && canViewActivityLog());
  const tabBtn = document.querySelector('.settings-tabs button[data-settab="activity"]');
  const secEl = $('cloudActivitySection');
  if (tabBtn) tabBtn.style.display = canViewAct ? '' : 'none';
  if (secEl && !canViewAct) secEl.style.display = 'none';

  const liveBtn = $('ownerActivityQuickBtn');
  if (liveBtn) {
    liveBtn.style.display = 'none';
  }

  if (!canViewAct) return;
  const settingsActive = Boolean(document.getElementById('settings')?.classList?.contains('active'));
  const actTabActive = Boolean(document.querySelector('.settings-tabs button[data-settab="activity"]')?.classList?.contains('active'));
  if (document.getElementById('settings') && (!settingsActive || !actTabActive)) return;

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

  const view = buildFilteredActivityView();
  const filtered = view.filtered;

  // Keep legacy stats strip hidden so the clean table starts immediately like the photo
  const statsEl = $('csActivityStats');
  if (statsEl) {
    statsEl.style.display = 'none';
    statsEl.innerHTML = '';
  }

  // Update active tab styling
  document.querySelectorAll('#csActSubTabs button').forEach((b) => {
    b.classList.toggle('active', b.dataset.acttab === activitySubTab);
  });

  // Update advanced filter indicator dot
  const advBtn = $('csActAdvToggleBtn');
  if (advBtn) {
    const hasAdv =
      view.typeFilter !== 'all' ||
      view.actorFilter !== 'all' ||
      view.groupFilter !== 'all' ||
      Boolean(view.timeFrom || view.timeTo || view.searchQ);
    advBtn.classList.toggle('has-filter', hasAdv);
  }

  // Update back chevron visual state when drilled into a collector
  const backBtn = $('csActBackBtn');
  if (backBtn) {
    backBtn.classList.toggle('is-drill', Boolean(activityDrillActor || activitySubTab === 'feed'));
  }

  // Update period indicator badge inside advanced panel
  const badgeEl = $('csActPeriodBadge');
  if (badgeEl) {
    let txt = '';
    if (!view.hasRange) {
      txt = `<b>جميع الفترات</b>`;
    } else if (view.from && view.to && view.from === view.to) {
      const wd = actWeekdayAr(view.from);
      txt = `${wd ? `<b>${escHtml(wd)}</b> · ` : ''}<span class="num"><b>${escHtml(view.from)}</b></span>`;
    } else if (view.from && view.to) {
      txt = `<span class="num"><b>${escHtml(view.from)}</b></span> ← <span class="num"><b>${escHtml(view.to)}</b></span> <span class="muted">(${escHtml(actDaysAr(view.spanDays))})</span>`;
    } else {
      txt = `<b>${escHtml(view.periodLabel)}</b>`;
    }
    const extras = [];
    if (view.timeFrom || view.timeTo) extras.push(`الوقت ${view.timeFrom || '00:00'}–${view.timeTo || '23:59'}`);
    if (view.swapped) extras.push('تم ترتيب التاريخين');
    extras.push(`${actNumAr(filtered.length)} من ${actNumAr(activityList.length)}`);
    badgeEl.innerHTML = `${txt} <span class="muted" style="font-size:11px">· ${escHtml(extras.join(' · '))}</span>`;
  }

  const listEl = $('csActivityList');
  if (!listEl) return;

  // Scope events by active sub-tab (explicit type dropdown overrides tab filter)
  const effectiveMode =
    view.typeFilter === 'payment'
      ? 'payments'
      : view.typeFilter === 'reading'
      ? 'readings'
      : view.typeFilter !== 'all'
      ? 'summary'
      : activitySubTab;

  const scopedEvents =
    view.typeFilter !== 'all'
      ? filtered
      : activitySubTab === 'payments'
      ? filtered.filter((e) => e.action === 'payment')
      : activitySubTab === 'readings'
      ? filtered.filter((e) => e.action === 'reading')
      : filtered;

  // Chronological detailed feed OR collector drill-down
  if (activitySubTab === 'feed' || activityDrillActor) {
    const drillEvents = activityDrillActor
      ? scopedEvents.filter((ev) => actActorKey(ev) === activityDrillActor)
      : scopedEvents;

    let drillTitle = '';
    if (activityDrillActor) {
      const firstEv = drillEvents[0] || activityList.find((e) => actActorKey(e) === activityDrillActor);
      const m = firstEv?.actorEmail
        ? (membersList || []).find((x) => String(x.email || '').trim().toLowerCase() === String(firstEv.actorEmail).trim().toLowerCase())
        : null;
      drillTitle = (m?.displayName || firstEv?.actorName || firstEv?.actorEmail || 'المحصل').trim();
    }

    const payEvs = drillEvents.filter((e) => e.action === 'payment');
    const readEvs = drillEvents.filter((e) => e.action === 'reading');
    const paySum = payEvs.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const readSum = readEvs.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const allSum = drillEvents.reduce((s, e) => s + (Number(e.amount) || 0), 0);

    if (effectiveMode === 'readings') {
      setActivityFooterBar(
        `إجمالي القراءات${drillEvents.length ? ` <span class="or-foot-sub num">(${actNumAr(drillEvents.length)})</span>` : ''}`,
        `${escHtml(actNumAr(readSum))} <span class="or-foot-cur">ريال</span>`
      );
    } else if (effectiveMode === 'payments') {
      setActivityFooterBar(
        `إجمالي التحصيل${drillEvents.length ? ` <span class="or-foot-sub num">(${actNumAr(drillEvents.length)})</span>` : ''}`,
        `${escHtml(actNumAr(paySum))} <span class="or-foot-cur">ريال</span>`
      );
    } else if (view.typeFilter === 'payment_delete' || view.typeFilter === 'bill_delete') {
      setActivityFooterBar(
        `إجمالي ${escHtml(actionLabelAr(view.typeFilter))}${drillEvents.length ? ` <span class="or-foot-sub num">(${actNumAr(drillEvents.length)})</span>` : ''}`,
        `${escHtml(actNumAr(allSum))} <span class="or-foot-cur">ريال</span>`
      );
    } else {
      const subParts = [`${actNumAr(drillEvents.length)} عملية`];
      if (readEvs.length) subParts.push(`${actNumAr(readEvs.length)} قراءة`);
      setActivityFooterBar(
        `إجمالي التحصيل <span class="or-foot-sub num">(${escHtml(subParts.join(' · '))})</span>`,
        `${escHtml(actNumAr(paySum))} <span class="or-foot-cur">ريال</span>`
      );
    }

    renderActivityFeedTable(drillEvents, view, listEl, drillTitle);
    return;
  }

  // Clean 3-column photo-style summary table (التحصيل / القراءات / الكل)
  const rawRows = buildActivityActorRows(scopedEvents);
  const mapped = rawRows.map((r) => {
    if (effectiveMode === 'readings') {
      return { row: r, count: r.readCount, total: r.readSum, micro: '' };
    }
    if (effectiveMode === 'payments') {
      return { row: r, count: r.payCount, total: r.paySum, micro: '' };
    }
    if (view.typeFilter === 'payment_delete' || view.typeFilter === 'bill_delete') {
      return { row: r, count: r.delCount, total: r.delSum, micro: '' };
    }
    const parts = [];
    if (r.payCount) parts.push(`${actNumAr(r.payCount)} تحصيل`);
    if (r.readCount) parts.push(`${actNumAr(r.readCount)} قراءة`);
    if (r.delCount) parts.push(`${actNumAr(r.delCount)} حذف`);
    const totalVal = r.paySum > 0 ? r.paySum : (r.readSum > 0 ? r.readSum : r.delSum);
    return {
      row: r,
      count: r.count,
      total: totalVal,
      micro: parts.length > 1 || (r.readCount && !r.payCount) || (r.delCount && !r.payCount) ? parts.join(' · ') : '',
      isReadOnly: !r.payCount && r.readCount > 0,
    };
  }).filter((x) => x.count > 0 || x.total > 0);

  mapped.sort((a, b) => {
    const mul = activitySortDir === 'desc' ? -1 : 1;
    if (activitySortCol === 'name') return a.row.name.localeCompare(b.row.name, 'ar') * mul;
    if (activitySortCol === 'count') return ((a.count - b.count) || (a.total - b.total)) * mul;
    return ((a.total - b.total) || (a.count - b.count)) * mul;
  });

  if (effectiveMode === 'readings') {
    const grandCount = mapped.reduce((s, x) => s + x.count, 0);
    const grandTotal = mapped.reduce((s, x) => s + x.total, 0);
    setActivityFooterBar(
      `إجمالي القراءات${grandCount ? ` <span class="or-foot-sub num">(${actNumAr(grandCount)})</span>` : ''}`,
      `${escHtml(actNumAr(grandTotal))} <span class="or-foot-cur">ريال</span>`
    );
  } else if (effectiveMode === 'payments') {
    const grandCount = mapped.reduce((s, x) => s + x.count, 0);
    const grandTotal = mapped.reduce((s, x) => s + x.total, 0);
    setActivityFooterBar(
      `إجمالي التحصيل${grandCount ? ` <span class="or-foot-sub num">(${actNumAr(grandCount)})</span>` : ''}`,
      `${escHtml(actNumAr(grandTotal))} <span class="or-foot-cur">ريال</span>`
    );
  } else if (view.typeFilter === 'payment_delete' || view.typeFilter === 'bill_delete') {
    const grandCount = mapped.reduce((s, x) => s + x.count, 0);
    const grandTotal = mapped.reduce((s, x) => s + x.total, 0);
    setActivityFooterBar(
      `إجمالي ${escHtml(actionLabelAr(view.typeFilter))}${grandCount ? ` <span class="or-foot-sub num">(${actNumAr(grandCount)})</span>` : ''}`,
      `${escHtml(actNumAr(grandTotal))} <span class="or-foot-cur">ريال</span>`
    );
  } else {
    const totalOps = rawRows.reduce((s, r) => s + r.count, 0);
    const totalPaySum = rawRows.reduce((s, r) => s + r.paySum, 0);
    const totalReadCnt = rawRows.reduce((s, r) => s + r.readCount, 0);
    const totalReadSum = rawRows.reduce((s, r) => s + r.readSum, 0);
    if (totalPaySum === 0 && totalReadSum > 0) {
      setActivityFooterBar(
        `إجمالي القراءات <span class="or-foot-sub num">(${actNumAr(totalOps)} عملية)</span>`,
        `${escHtml(actNumAr(totalReadSum))} <span class="or-foot-cur">ريال</span>`
      );
    } else {
      setActivityFooterBar(
        `إجمالي التحصيل${totalOps ? ` <span class="or-foot-sub num">(${actNumAr(totalOps)} عملية${totalReadCnt ? ` · ${actNumAr(totalReadCnt)} قراءة` : ''})</span>` : ''}`,
        `${escHtml(actNumAr(totalPaySum))} <span class="or-foot-cur">ريال</span>`
      );
    }
  }

  if (!mapped.length) {
    const modeLbl = activitySubTab === 'readings' ? 'قراءات' : activitySubTab === 'payments' ? 'عمليات تحصيل' : 'عمليات';
    listEl.innerHTML = `<div class="empty" style="margin:26px 14px">
      <p style="margin:0 0 10px">لا توجد ${modeLbl} في هذه الفترة.</p>
      ${activityList.length ? `<div class="actions" style="justify-content:center"><button type="button" class="small secondary" onclick="AlmunirCloudSync.setActivityQuickRange('all')">عرض كل السجلات (${actNumAr(activityList.length)})</button></div>` : ''}
    </div>`;
    return;
  }

  const rowsHtml = mapped
    .map((x) => {
      const r = x.row;
      return `<tr class="or-clean-row" onclick="AlmunirCloudSync.drillIntoActivityActor(${actJsStr(r.key)})">
        <td class="or-col-name"><button type="button" class="or-name-link">${escHtml(r.name)}</button>${x.micro ? `<div class="or-row-micro">${escHtml(x.micro)}</div>` : ''}</td>
        <td class="or-col-cnt num">${escHtml(actNumAr(x.count))}</td>
        <td class="or-col-sum num">${escHtml(actNumAr(x.total))}${x.isReadOnly ? '<div class="or-row-micro">قراءات</div>' : ''}</td>
      </tr>`;
    })
    .join('');

  const ariaLbl = activitySubTab === 'readings'
    ? 'ملخص قراءات السجل المباشر'
    : activitySubTab === 'payments'
    ? 'ملخص تحصيل السجل المباشر'
    : 'ملخص السجل المباشر';

  listEl.innerHTML = `<table class="or-clean-table" aria-label="${ariaLbl}">
    <thead>
      <tr>
        <th class="or-col-name" onclick="AlmunirCloudSync.toggleActivitySort('name')">اسم المحصل${actSortIndicator('name')}</th>
        <th class="or-col-cnt" onclick="AlmunirCloudSync.toggleActivitySort('count')">العدد${actSortIndicator('count')}</th>
        <th class="or-col-sum" onclick="AlmunirCloudSync.toggleActivitySort('total')">المجموع${actSortIndicator('total')}</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>`;
}

// ── Main Sync Panel UI Renderer ──
function renderHeaderButton() {
  const btn = $('headerSyncBtn');
  if (!btn) return;
  if (isCollector() || pinnedSession?.role === 'collector') {
    btn.style.display = 'none';
    return;
  }
  btn.style.display = '';
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  const sidBtn = activeStationId || pinnedSession?.stationId || '';
  const pending = pendingCountForStation(sidBtn);
  const dirty = hasOfflineDirty(sidBtn);
  const hasValidAuth = Boolean((currentUser && activeStationId) || (pinnedSession && pinnedSession.stationId));
  if (!online || syncState === 'offline') {
    btn.textContent = pending ? `محلي (${pending} معلّقة)` : dirty ? 'محلي (بانتظار الشبكة)' : 'محلي';
    btn.dataset.state = 'offline';
  } else if (hasValidAuth) {
    const activelySyncing = Boolean(flushInFlight || pushInFlight || restFallbackSyncInFlight || syncState === 'syncing' || syncState === 'connecting');
    if (activelySyncing) {
      btn.textContent = 'جارٍ المزامنة…';
      btn.dataset.state = 'syncing';
    } else if (syncState === 'error') {
      btn.textContent = pending ? `إعادة المزامنة (${pending})` : 'تنبيه مزامنة';
      btn.dataset.state = 'error';
    } else if (pending || dirty) {
      btn.textContent = pending ? `مزامنة (${pending})` : 'مزامنة مطلوبة';
      btn.dataset.state = 'error';
    } else {
      btn.textContent = 'متصل · مزامنة';
      btn.dataset.state = 'synced';
    }
  } else if (currentUser) {
    btn.textContent = 'اختر محطة';
    btn.dataset.state = 'idle';
  } else {
    btn.textContent = 'تسجيل الدخول';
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
  const lgGoogleBtn = $('lgGoogleSignInBtn');
  if (lgGoogleBtn) lgGoogleBtn.disabled = isSigningIn;

  if (stateEl) {
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!online || syncState === 'offline') {
      stateEl.textContent = 'وضع محلي — الحفظ فوري على الجهاز والمزامنة تلقائية عند توفر الشبكة';
      stateEl.style.color = '#486174';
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
    } else if (pinnedSession && pinnedSession.stationId) {
      stateEl.textContent = 'وضع محلي — الجلسة محفوظة';
      stateEl.style.color = '#486174';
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

  const csGoogleWrap = $('csGoogleWrap');
  if (csGoogleWrap) {
    const showG = canShowGoogleSignInUi();
    csGoogleWrap.style.display = showG ? 'block' : 'none';
    csGoogleWrap.setAttribute('aria-hidden', showG ? 'false' : 'true');
  }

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

  const colModeAll = isCollector() || pinnedSession?.role === 'collector';
  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.toggle('is-collector-mode', colModeAll);
  }
  if (stateEl) {
    stateEl.style.display = colModeAll ? 'none' : '';
  }
  const pinnedBadge = $('csPinnedBadge');
  if (pinnedBadge) {
    pinnedBadge.style.display = isConnected && !colModeAll ? 'inline-flex' : 'none';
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
    const colModeNow = isCollector() || pinnedSession?.role === 'collector';
    const stCodeItem = $('csStationCodeItem');
    if (stCodeItem) stCodeItem.style.display = colModeNow ? 'none' : '';
    const chkUpdBtn = $('csCheckUpdateBtn');
    if (chkUpdBtn) chkUpdBtn.style.display = colModeNow ? 'none' : '';
    const updBar = $('csActiveUpdateBar');
    if (updBar) updBar.style.display = colModeNow ? 'none' : '';
    const updOpenBtn = $('csActiveUpdateOpenBtn');
    if (updOpenBtn) updOpenBtn.style.display = colModeNow ? 'none' : '';
    const updLinkIn = $('csActiveUpdateLinkInput');
    if (updLinkIn) updLinkIn.style.display = colModeNow ? 'none' : '';
    const updCopyBtn = $('csActiveUpdateCopyBtn');
    if (updCopyBtn) updCopyBtn.style.display = colModeNow ? 'none' : '';
    if (userRoleEl) {
      userRoleEl.textContent = colModeNow ? '' : roleLabelAr(shownRole);
      userRoleEl.style.display = colModeNow ? 'none' : '';
    }
    const roleSepEl = $('csUserRoleSep');
    if (roleSepEl) roleSepEl.style.display = colModeNow ? 'none' : '';
    const roleMetaLbl = $('csUserRoleMetaLbl');
    if (roleMetaLbl) roleMetaLbl.textContent = colModeNow ? 'المزامنة' : 'الصلاحية';
    const fixedLinkIn = $('csFixedStationLinkInput');
    if (fixedLinkIn) fixedLinkIn.value = getFixedStationLink(shownStationId);
    if (lastSyncEl) {
      if (currentUser && activeStationId && syncState === 'synced') {
        lastSyncEl.textContent = lastSyncAt ? `آخر مزامنة: ${lastSyncAt}` : 'متصل';
      } else if (!isOnlineNow || syncState === 'offline') {
        lastSyncEl.textContent = 'وضع محلي — المزامنة تلقائية عند عودة الشبكة';
      } else {
        lastSyncEl.textContent = lastSyncAt ? `آخر مزامنة: ${lastSyncAt}` : 'جارٍ الاتصال…';
      }
    }

    shareBtns.forEach((b) => {
      b.style.display = canManageStation() && currentUser && activeStationId ? '' : 'none';
    });

    const stBanner = $('csStationSuspendedBanner');
    if (stBanner) {
      stBanner.style.display =
        isOwnerAdmin && activeStationDoc?.status === 'suspended' ? 'flex' : 'none';
    }

    const stationsManageBox = $('csStationsManageBox');
    const stationsCountBadge = $('csStationsCountBadge');
    const stationsListEl = $('csStationsList');
    if (stationsManageBox) {
      stationsManageBox.style.display = isOwnerAdmin ? 'block' : 'none';
      if (isOwnerAdmin && stationsListEl) {
        const listSt = userStations.length
          ? userStations
          : activeStationId
          ? [{
              stationId: activeStationId,
              stationName: shownStationName,
              stationStatus: activeStationDoc?.status === 'suspended' ? 'suspended' : 'active',
              role: 'owner',
            }]
          : [];
        if (stationsCountBadge) {
          stationsCountBadge.textContent = `${listSt.length} محطة`;
        }
        stationsListEl.innerHTML = listSt
          .map((st) => {
            const isCur = st.stationId === activeStationId;
            const isSusp = st.stationStatus === 'suspended';
            const badgeHtml = isSusp
              ? `<span class="status-pill" style="color:var(--red,#b42318);font-size:11px">موقفة مؤقتاً</span>`
              : `<span class="status-pill" style="color:var(--green,#0f7653);font-size:11px">مفعّلة</span>`;
            const curChip = isCur
              ? `<span class="code-chip" style="background:var(--surface-head,#e8f1f6);color:var(--title,#0f2c44);border:1px solid var(--line,#d7e2ec);padding:2px 6px;border-radius:6px;font-size:11px">الحالية</span>`
              : '';
            const btns = [];
            if (!isCur) {
              btns.push(
                `<button type="button" class="small secondary" data-cs-st-switch="${escHtml(st.stationId)}">فتح</button>`
              );
            }
            btns.push(
              isSusp
                ? `<button type="button" class="small good" data-cs-st-toggle="${escHtml(st.stationId)}" data-next="active">إعادة تفعيل</button>`
                : `<button type="button" class="small warn" data-cs-st-toggle="${escHtml(st.stationId)}" data-next="suspended">توقيف</button>`
            );
            btns.push(
              `<button type="button" class="small danger" data-cs-st-delete="${escHtml(st.stationId)}" data-st-name="${escHtml(st.stationName || st.stationId)}">حذف</button>`
            );
            return `<div class="rowline cs-station-row" style="align-items:center;flex-wrap:wrap;gap:8px;padding:8px 10px;border:1px solid ${isSusp ? 'var(--red,#fca5a5)' : 'var(--line,#d7e2ec)'};border-radius:9px;margin-top:6px;background:${isSusp ? 'var(--surface-soft,#fef2f2)' : 'var(--surface,#fff)'}">
              <div>
                <b>${escHtml(st.stationName || st.stationId)}</b> ${curChip} ${badgeHtml}
                <div class="muted num" style="font-size:11px">${escHtml(st.stationId)}</div>
              </div>
              <div class="actions" style="gap:5px">${btns.join('')}</div>
            </div>`;
          })
          .join('');
      }
    }

    if (switcherWrap && switcherSel) {
      if (!isCollector() && userStations.length > 1) {
        switcherWrap.style.display = 'block';
        switcherSel.innerHTML = userStations
          .map(
            (s) =>
              `<option value="${escHtml(s.stationId)}" ${s.stationId === activeStationId ? 'selected' : ''}>${escHtml(s.stationName || s.stationId)}${s.stationStatus === 'suspended' ? ' [موقفة]' : ''} (${escHtml(roleShortAr(s.role))})</option>`
          )
          .join('');
      } else {
        switcherWrap.style.display = 'none';
      }
    }

    if (leaveBtn) {
      leaveBtn.style.display = myRole && myRole !== 'owner' && !isCollector() ? '' : 'none';
    }

    const ownerPassBox = $('csOwnerPassBox');
    if (ownerPassBox) {
      ownerPassBox.style.display = 'none';
    }

    window.AlmunirAppUpdater?.syncUpdateLinkInputs?.(activeStationDoc?.appUpdateUrl);
    const isOwnerNow = Boolean(
      currentUser && activeStationId && (isBootstrappedAdmin(currentUser) || myRole === 'owner')
    );
    const waHref = getCollectorUpdateWhatsAppHref();
    document.querySelectorAll('[data-cs-owner-share="1"]').forEach((el) => {
      el.style.display = isOwnerNow ? '' : 'none';
    });
    document.querySelectorAll('[data-cs-wa-share="1"]').forEach((el) => {
      if (el.tagName === 'A') el.href = waHref;
    });
    const appUpdBox = $('csAppUpdateBox');
    if (appUpdBox) {
      appUpdBox.style.display = isOwnerNow ? 'block' : 'none';
      if (isOwnerNow && activeStationDoc) {
        const curVer = String(window.ALMUNIR_APP_VERSION || '2.15.37').trim();
        const curBuild = Number(window.ALMUNIR_APP_BUILD) || 74;
        const rawPubBuild = Number(activeStationDoc.appLatestBuild) || 0;
        const rawPubVer = String(activeStationDoc.appLatestVersion || '').trim();
        const isStaleRemote = rawPubBuild > 0 && rawPubBuild < curBuild;
        const pubBuild = isStaleRemote ? 0 : rawPubBuild;
        const pubVer = isStaleRemote ? '' : rawPubVer;
        const badgeEl = $('csAppUpdateStatus');
        if (badgeEl) {
          badgeEl.textContent =
            pubBuild > 0 && pubVer
              ? `منشور: v${pubVer} (${pubBuild})${activeStationDoc.appUpdateMandatory ? ' · إلزامي' : ''}`
              : `الحالي: v${curVer} (${curBuild})`;
          badgeEl.style.color = pubBuild > 0 && pubVer ? 'var(--green,#0f7653)' : 'var(--muted,#486174)';
        }
        const hydrateKey = `${activeStationId}:${pubBuild}:${pubVer}:${activeStationDoc.appUpdatePublishedAt || ''}`;
        if (appUpdBox.dataset.hydratedSid !== hydrateKey) {
          const activeEl = document.activeElement;
          const editingInside = activeEl && appUpdBox.contains(activeEl);
          if (!editingInside) {
            const defaultUrl = window.AlmunirAppUpdater?.getDefaultUpdateUrl?.() || window.ALMUNIR_DEFAULT_UPDATE_URL || '';
            if ($('csUpdVer')) $('csUpdVer').value = pubVer || curVer;
            if ($('csUpdBuild')) $('csUpdBuild').value = String(pubBuild > 0 ? pubBuild : curBuild);
            if ($('csUpdUrl')) $('csUpdUrl').value = String(activeStationDoc.appUpdateUrl || defaultUrl);
            if ($('csUpdNotes')) $('csUpdNotes').value = isStaleRemote ? '' : String(activeStationDoc.appUpdateNotes || '');
            if ($('csUpdMandatory')) $('csUpdMandatory').checked = isStaleRemote ? false : Boolean(activeStationDoc.appUpdateMandatory);
            appUpdBox.dataset.hydratedSid = hydrateKey;
          }
        }
      }
    }

    if (teamBox) {
      const showTeam = canManageStation();
      teamBox.style.display = showTeam ? 'block' : 'none';
      if (showTeam) {
        ensureStaffCodeInputFilled(false);
      }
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

    const disabledWrap = $('csDisabledMembersWrap');
    const disabledListEl = $('csDisabledMembersList');
    const disabledCountEl = $('csDisabledCountBadge');

    const accPermsNotice = $('csAccountantPermsNotice');
    if (accPermsNotice) {
      accPermsNotice.style.display = shownRole === 'editor' ? 'block' : 'none';
    }

    if (membersEl && !isCollector()) {
      const allowManage = canManageStation();
      const allowFullRoleChange = canChangeRoles();
      const filterQ = String($('csMembersSearch')?.value || '').trim().toLowerCase();
      const matchesFilter = (m) =>
        !filterQ ||
        `${m.displayName || ''} ${m.email || ''} ${m.collectorCode || ''} ${roleLabelAr(m.role)}`.toLowerCase().includes(filterQ);

      const activeMembers = membersList.filter((m) => m.status !== 'disabled');
      const disabledMembers = membersList.filter((m) => m.status === 'disabled');

      const cntBadge = $('csMembersCountBadge');
      if (cntBadge) cntBadge.textContent = `${activeMembers.length} نشط`;

      if (!membersList.length) {
        membersEl.innerHTML = '<p class="muted">جارٍ تحميل مستخدمي التطبيق…</p>';
      } else {
        const lastActByUid = new Map();
        for (const ev of (activityList || [])) {
          const uid = String(ev.actorUid || '');
          if (!uid || lastActByUid.has(uid)) continue;
          const rawTs = ev.createdAt?.toDate ? ev.createdAt.toDate() : (ev.occurredAt ? new Date(ev.occurredAt) : null);
          if (rawTs && !Number.isNaN(rawTs.getTime())) {
            lastActByUid.set(uid, rawTs.toLocaleString('ar', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
          }
        }
        const fmtTs = (v) => {
          try {
            const d = v?.toDate ? v.toDate() : (v ? new Date(v) : null);
            return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('ar') : '';
          } catch {
            return '';
          }
        };
        const visibleActive = activeMembers.filter(matchesFilter);
        if (!visibleActive.length) {
          membersEl.innerHTML = filterQ
            ? '<p class="muted" style="margin:6px 0">لا يوجد مستخدم نشط مطابق للبحث.</p>'
            : '<p class="muted" style="margin:6px 0">لا يوجد مستخدمون نشطون حالياً.</p>';
        } else {
          membersEl.innerHTML = visibleActive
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
                  `<input type="text" maxlength="2" value="${escHtml(mCode)}" placeholder="AH" data-cs-code-input="${escHtml(m.uid)}" aria-label="رمز المحصّل (حرفان إنجليزي)" title="حرفان إنجليزي بداية رقم سند التحصيل" oninput="this.value=this.value.replace(/[^a-zA-Z]/g,'').toUpperCase().slice(0,2)" style="width:54px;padding:4px 6px;font-size:11.5px;font-weight:700;direction:ltr;text-align:center;text-transform:uppercase">`
                );
                if (m.role === 'collector') {
                  controls.push(
                    `<select class="small" style="width:auto;min-width:96px;padding:4px 6px;font-size:11.5px" data-cs-group-select="${escHtml(m.uid)}" aria-label="المجموعة المخصصة">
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
              if (!isMe && canAssignRole(m.role, m.role === 'editor' ? 'collector' : 'editor')) {
                controls.push(
                  `<select class="small" style="width:auto;min-width:128px;padding:4px 6px;font-size:11.5px" data-cs-role-select="${escHtml(m.uid)}" aria-label="تغيير الصلاحية">
                    <option value="collector" ${m.role === 'collector' ? 'selected' : ''}>متحصّل</option>
                    <option value="editor" ${m.role === 'editor' ? 'selected' : ''}>محاسب</option>
                    ${allowFullRoleChange ? `<option value="admin" ${m.role === 'admin' ? 'selected' : ''}>مدير مشارك</option>` : ''}
                  </select>`
                );
              }
              if (allowManage && !isOwner && !isMe) {
                controls.push(
                  `<button type="button" class="small warn" data-cs-disable-uid="${escHtml(m.uid)}" data-cs-email="${escHtml(labelForConfirm)}">توقيف</button>`
                );
                controls.push(
                  `<button type="button" class="small danger" data-cs-remove-uid="${escHtml(m.uid)}" data-cs-email="${escHtml(labelForConfirm)}">حذف</button>`
                );
              }
              const subIdentity = isStaff
                ? `<span style="color:var(--green,#0f7653);font-weight:600">حساب موظف</span>`
                : `<span class="num">${escHtml(m.email)}</span>`;
              const lastAct = lastActByUid.get(String(m.uid));
              const joined = fmtTs(m.createdAt);
              const metaExtra = [
                lastAct ? `آخر نشاط: ${lastAct}` : '',
                joined ? `مضاف: ${joined}` : '',
              ].filter(Boolean).join(' · ');
              const badges = [
                mCode ? `<span class="code-chip num">${escHtml(mCode)}</span>` : '',
                m.role === 'collector'
                  ? `<span class="grp-chip ${mGrp ? `g-${mGrp}` : ''}">${escHtml(groupLabelAr(mGrp))}</span>`
                  : '',
              ].filter(Boolean).join(' ');
              return `<div class="rowline cs-member-row" style="align-items:center;flex-wrap:wrap;gap:8px;padding:8px 10px;border:1px solid var(--line,#d7e2ec);border-radius:9px;margin-top:6px;background:var(--surface,#fff)">
                <div>
                  <b>${escHtml(m.displayName || m.email)}${isMe ? ' (أنت)' : ''}</b> ${badges}
                  <div class="muted" style="font-size:11px">${subIdentity} · ${escHtml(roleLabelAr(m.role))}${metaExtra ? ` · ${escHtml(metaExtra)}` : ''}</div>
                </div>
                ${controls.length ? `<div class="actions" style="align-items:center;gap:5px">${controls.join('')}</div>` : ''}
              </div>`;
            })
            .join('');
        }
      }

      if (disabledWrap && disabledListEl) {
        const visibleDisabled = disabledMembers.filter(matchesFilter);
        if (allowManage && disabledMembers.length > 0) {
          disabledWrap.style.display = 'block';
          if (disabledCountEl) disabledCountEl.textContent = `${disabledMembers.length} موقوف`;
          disabledListEl.innerHTML = visibleDisabled.length
            ? visibleDisabled
                .map((m) => {
                  const isStaff = isStaffEmail(m.email);
                  const labelForConfirm = isStaff ? (m.displayName || 'حساب موظف') : m.email;
                  const disDate = m.disabledAt ? (() => {
                    try { return new Date(m.disabledAt).toLocaleDateString('ar'); } catch { return ''; }
                  })() : '';
                  const roleOpts = canAssignRole(m.role, 'editor')
                    ? `<select class="small" style="width:auto;min-width:118px;padding:4px 6px;font-size:11.5px" data-cs-reactivate-role="${escHtml(m.uid)}" aria-label="الصلاحية عند التفعيل">
                        <option value="collector" ${m.role === 'collector' ? 'selected' : ''}>متحصّل</option>
                        <option value="editor" ${m.role === 'editor' ? 'selected' : ''}>محاسب</option>
                        ${allowFullRoleChange ? `<option value="admin" ${m.role === 'admin' ? 'selected' : ''}>مدير مشارك</option>` : ''}
                      </select>`
                    : '';
                  return `<div class="rowline cs-member-row" style="align-items:center;flex-wrap:wrap;gap:8px;padding:8px 10px;border:1px solid var(--amber,#fed7aa);border-radius:9px;margin-top:6px;background:var(--surface-soft,#fffaf0)">
                    <div>
                      <b>${escHtml(m.displayName || m.email)}</b> <span class="status-pill" style="font-size:11px;color:var(--amber,#9a3412)">موقوف</span>
                      <div class="muted" style="font-size:11px">${escHtml(roleLabelAr(m.role))}${disDate ? ` · أُوقف: ${escHtml(disDate)}` : ''}</div>
                    </div>
                    <div class="actions" style="align-items:center;gap:5px">
                      ${roleOpts}
                      <button type="button" class="small good" data-cs-reactivate-uid="${escHtml(m.uid)}">إعادة تفعيل</button>
                      <button type="button" class="small danger" data-cs-purge-uid="${escHtml(m.uid)}" data-cs-email="${escHtml(labelForConfirm)}">حذف نهائي</button>
                    </div>
                  </div>`;
                })
                .join('')
            : '<p class="muted" style="margin:6px 0">لا يوجد موظفون موقوفون مطابقون للبحث.</p>';
        } else {
          disabledWrap.style.display = 'none';
          disabledListEl.innerHTML = '';
        }
      }
    }
  }
}

// ── Startup Connection Validation ──
async function testConnection() {
  if (!db || firestorePoisoned) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setFirestoreNetworkOffline(true);
    return;
  }
  const reachable = await checkNetworkReachable(3200);
  if (!reachable) {
    if (!activeStationId && syncState !== 'synced') {
      syncState = 'offline';
      setStatus('', false);
      renderSyncUI();
    }
    scheduleAutoReconnect();
    return;
  }
  setFirestoreNetworkOffline(false);
  try {
    await withOfflineTimeout(getDocFromServer(doc(db, 'test', 'connection')), 8000);
  } catch (error) {
    if (isFirestoreInternalAssertionError(error)) {
      markFirestorePoisoned(error);
      return;
    }
    if (isOfflineFirestoreError(error) && typeof navigator !== 'undefined' && navigator.onLine === false) {
      setFirestoreNetworkOffline(true);
      if (!activeStationId && syncState !== 'synced') {
        syncState = 'offline';
        setStatus('', false);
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
      const disBtn = target.closest('[data-cs-disable-uid]');
      if (disBtn) {
        disableMember(
          disBtn.getAttribute('data-cs-disable-uid') || '',
          disBtn.getAttribute('data-cs-email') || ''
        );
        return;
      }
      const reactBtn = target.closest('[data-cs-reactivate-uid]');
      if (reactBtn) {
        const uid = reactBtn.getAttribute('data-cs-reactivate-uid') || '';
        const row = reactBtn.closest('.rowline');
        const roleSel = row?.querySelector(`[data-cs-reactivate-role="${CSS.escape(uid)}"]`);
        reactivateMember(uid, roleSel ? roleSel.value : '');
        return;
      }
      const purgeBtn = target.closest('[data-cs-purge-uid]');
      if (purgeBtn) {
        removeMember(
          purgeBtn.getAttribute('data-cs-purge-uid') || '',
          purgeBtn.getAttribute('data-cs-email') || ''
        );
        return;
      }
      const stSwitchBtn = target.closest('[data-cs-st-switch]');
      if (stSwitchBtn) {
        switchStation(stSwitchBtn.getAttribute('data-cs-st-switch') || '');
        return;
      }
      const stToggleBtn = target.closest('[data-cs-st-toggle]');
      if (stToggleBtn) {
        toggleStationStatus(
          stToggleBtn.getAttribute('data-cs-st-toggle') || '',
          stToggleBtn.getAttribute('data-next') || 'suspended'
        );
        return;
      }
      const stDelBtn = target.closest('[data-cs-st-delete]');
      if (stDelBtn) {
        deleteStation(
          stDelBtn.getAttribute('data-cs-st-delete') || '',
          stDelBtn.getAttribute('data-st-name') || ''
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

  ['csActTypeFilter', 'csActActorFilter', 'csActGroupFilter', 'csActSort', 'csActGroupByDay', 'csActTimeFrom', 'csActTimeTo'].forEach((id) => {
    const el = $(id);
    if (el && !el.dataset.bound) {
      el.dataset.bound = '1';
      el.addEventListener('change', () => {
        activityVisibleLimit = ACT_PAGE_STEP;
        renderActivityUI();
      });
    }
  });

  ['csActFrom', 'csActTo'].forEach((id) => {
    const el = $(id);
    if (el && !el.dataset.bound) {
      el.dataset.bound = '1';
      el.addEventListener('change', onActivityCustomDate);
      el.addEventListener('input', onActivityCustomDate);
    }
  });

  const actMonthEl = $('csActMonth');
  if (actMonthEl && !actMonthEl.dataset.bound) {
    actMonthEl.dataset.bound = '1';
    actMonthEl.addEventListener('change', () => onActivityMonthPick(actMonthEl.value));
    actMonthEl.addEventListener('input', () => {
      if (/^\d{4}-\d{2}$/.test(actMonthEl.value) || !actMonthEl.value) onActivityMonthPick(actMonthEl.value);
    });
  }

  const actSearchEl = $('csActSearch');
  if (actSearchEl && !actSearchEl.dataset.bound) {
    actSearchEl.dataset.bound = '1';
    const onActSearch = () => {
      activityVisibleLimit = ACT_PAGE_STEP;
      renderActivityUI();
    };
    actSearchEl.addEventListener('input', onActSearch);
    actSearchEl.addEventListener('search', onActSearch);
  }

  const membersSearchEl = $('csMembersSearch');
  if (membersSearchEl && !membersSearchEl.dataset.bound) {
    membersSearchEl.dataset.bound = '1';
    membersSearchEl.addEventListener('input', renderSyncUI);
    membersSearchEl.addEventListener('search', renderSyncUI);
  }
}

async function initCloudSync() {
  bindEvents();
  if (myRole && typeof window.applyRoleUI === 'function') {
    window.applyRoleUI(myRole);
  }
  renderSyncUI();
  renderActivityUI();

  const isOnlineHint = typeof navigator === 'undefined' || navigator.onLine !== false;

  try {
    const firebaseConfig = await loadFirebaseConfig();
    if (!firebaseConfig?.apiKey || !firebaseConfig?.projectId) {
      syncState = 'offline';
      renderSyncUI();
      return;
    }

    loadedFirebaseConfig = firebaseConfig;
    firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(firebaseApp);
    try { auth.languageCode = 'ar'; } catch {}
    await ensureAuthPersistence();
    db = createResilientFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
    googleProvider = new GoogleAuthProvider();
    googleProvider.addScope('email');
    googleProvider.addScope('profile');

    if (!isOnlineHint) {
      setFirestoreNetworkOffline(true);
      syncState = 'offline';
      renderSyncUI();
    } else {
      testConnection();
    }

    onAuthStateChanged(auth, async (user) => {
      authStateResolved = true;
      if (user) {
        if (user.refreshToken) {
          writeRestAuth({
            uid: user.uid,
            email: authEmailLower(user),
            refreshToken: user.refreshToken,
            idToken: '',
            expiresAt: 0,
          });
        }
        handleSignedInUser(user);
      } else {
        clearAutoReconnect();
        const offlineFlag = typeof navigator !== 'undefined' && navigator.onLine === false;
        if ((offlineFlag || syncState === 'offline') && pinnedSession && !isExplicitSignOut) {
          clearStationListeners();
          currentUser = null;
          activeStationId = '';
          userStations = [];
          pendingInvitesDetected = [];
          if (pinnedSession.role && !myRole) setMyRole(pinnedSession.role);
          syncState = 'offline';
          setStatus('', false);
          renderSyncUI();
          return;
        }
        if (!isExplicitSignOut && pinnedSession) {
          const restTokenData = readRestAuth();
          const reachable = await checkNetworkReachable(3800);
          if (!reachable) {
            clearStationListeners();
            currentUser = null;
            activeStationId = '';
            userStations = [];
            pendingInvitesDetected = [];
            if (pinnedSession.role && !myRole) setMyRole(pinnedSession.role);
            syncState = 'offline';
            setStatus('', false);
            renderSyncUI();
            scheduleAutoReconnect();
            return;
          }
          if (restTokenData?.refreshToken) {
            // Preserve local REST session & sync immediately online when user logged in via REST or after update
            clearStationListeners();
            currentUser = null;
            activeStationId = '';
            userStations = [];
            pendingInvitesDetected = [];
            unauthGateMessage = '';
            loginGateDismissed = true;
            syncState = 'syncing';
            if (pinnedSession.role && !myRole) setMyRole(pinnedSession.role);
            renderSyncUI();
            syncViaRestFallbackIfNeeded(false).catch(() => {});
            return;
          }
          clearStationListeners();
          currentUser = null;
          activeStationId = '';
          userStations = [];
          pendingInvitesDetected = [];
          const wasCol = pinnedSession.role === 'collector';
          const label = formatUserIdentity(pinnedSession.email, pinnedSession.displayName);
          clearPinnedSession(false);
          setMyRole('');
          if (wasCol) clearCollectorLocalCache();
          setStatus(`انتهت صلاحية جلسة المتصفح للحساب (${label}). أعد تسجيل الدخول للاستئناف فوراً.`, false);
        } else {
          clearStationListeners();
          currentUser = null;
          activeStationId = '';
          userStations = [];
          pendingInvitesDetected = [];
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
    if (isOnlineHint) {
      try {
        await getRedirectResult(auth);
      } catch (rErr) {
        const rCode = rErr?.code || '';
        if (rCode === 'auth/unauthorized-domain') {
          reportGoogleAuthMsg('هذا النطاق غير مضاف في النطاقات المصرح بها في Firebase.', true, 'auth/unauthorized-domain');
        } else if (rCode === 'auth/operation-not-allowed') {
          reportGoogleAuthMsg('خيار الدخول غير مفعّل في لوحة تحكم Firebase.', true, 'auth/operation-not-allowed');
        } else if (rCode && rCode !== 'auth/no-auth-event' && !isOfflineFirestoreError(rErr)) {
          reportGoogleAuthMsg(rErr?.message || 'تعذر إتمام تسجيل الدخول.', true);
        }
      }
    }
  } catch (err) {
    console.warn('Cloud sync init offline/fallback:', err?.message || err);
    syncState = 'offline';
    setStatus('', false);
    renderSyncUI();
    scheduleAutoReconnect();
  }
}

function ensureInitialized() {
  if (auth && db) return initPromise || Promise.resolve();
  if (!initPromise) {
    initPromise = initCloudSync().finally(() => {
      if (!auth) initPromise = null;
    });
  }
  return initPromise;
}

async function tryReconnectIfNeeded() {
  if (isSigningIn || isBusy) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setFirestoreNetworkOffline(true);
    return;
  }
  const reachable = await checkNetworkReachable(4200);
  if (!reachable) {
    syncState = 'offline';
    renderSyncUI();
    scheduleAutoReconnect();
    return;
  }
  if (firestorePoisoned) {
    if (hasValidPinnedSession() && readRestAuth()?.refreshToken) {
      await syncViaRestFallbackIfNeeded(false);
    }
    return;
  }
  setFirestoreNetworkOffline(false);
  if (!auth) {
    initPromise = null;
    ensureInitialized();
  } else if (auth.currentUser && !activeStationId && !unauthGateMessage) {
    handleSignedInUser(auth.currentUser);
  } else if (!auth.currentUser && hasValidPinnedSession() && readRestAuth()?.refreshToken) {
    await syncViaRestFallbackIfNeeded(false);
  } else if (activeStationId) {
    await flushOfflineQueue();
    if (!isCollector()) await pushLocalDiff(false);
    if (!isCollector() && typeof window !== 'undefined' && window.AlmunirAppUpdater?.checkOnSync) {
      window.AlmunirAppUpdater.checkOnSync(activeStationDoc, {
        isOwner: isBootstrappedAdmin(currentUser) || myRole === 'owner',
        autoApply: true,
      }).catch(() => {});
    }
  } else {
    renderSyncUI();
  }
}

let _collectorMembershipCheckInFlight = false;
async function checkCollectorMembershipNow() {
  if (_collectorMembershipCheckInFlight) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const sid = activeStationId || pinnedSession?.stationId || '';
  const uid = currentUser?.uid || pinnedSession?.uid || '';
  const colNow = myRole === 'collector' || pinnedSession?.role === 'collector';
  if (!sid || !uid || !colNow || unauthGateMessage) return;

  _collectorMembershipCheckInFlight = true;
  try {
    let memData = null;
    let memMissingOrDenied = false;
    let stationData = null;
    let stationMissingOrDenied = false;

    if (db && auth?.currentUser && !firestorePoisoned) {
      try {
        const memRef = doc(db, 'stations', sid, 'members', uid);
        const memSnap = typeof getDocFromServer === 'function' ? await getDocFromServer(memRef) : await getDoc(memRef);
        if (!memSnap.exists()) memMissingOrDenied = true;
        else memData = memSnap.data() || {};
      } catch (err) {
        if (err?.code === 'permission-denied') memMissingOrDenied = true;
      }

      if (!memMissingOrDenied && memData?.status !== 'disabled') {
        try {
          const stRef = doc(db, 'stations', sid);
          const stSnap = typeof getDocFromServer === 'function' ? await getDocFromServer(stRef) : await getDoc(stRef);
          if (!stSnap.exists()) stationMissingOrDenied = true;
          else stationData = stSnap.data() || {};
        } catch (err) {
          if (err?.code === 'permission-denied') stationMissingOrDenied = true;
        }
      }
    } else if (readRestAuth()?.refreshToken || readRestAuth()?.idToken) {
      try {
        const memRes = await restGetDocJson(`stations/${sid}/members/${uid}`);
        if (memRes?.status === 'missing' || memRes?.status === 'denied') memMissingOrDenied = true;
        else if (memRes?.data) memData = memRes.data;
      } catch {}
      if (!memMissingOrDenied && memData?.status !== 'disabled') {
        try {
          const stRes = await restGetDocJson(`stations/${sid}`);
          if (stRes?.status === 'missing' || stRes?.status === 'denied') stationMissingOrDenied = true;
          else if (stRes?.data) stationData = stRes.data;
        } catch {}
      }
    }

    if (memMissingOrDenied) {
      await kickSuspendedOrDisabledSession('تم حذف حسابك من هذه المحطة من قِبل الإدارة.', sid);
      return;
    }
    if (memData?.status === 'disabled') {
      await kickSuspendedOrDisabledSession('تم إيقاف حسابك مؤقتاً من قِبل إدارة المحطة. تواصل مع المدير لإعادة التفعيل.');
      return;
    }
    if (stationMissingOrDenied || stationData?.status === 'suspended') {
      await kickSuspendedOrDisabledSession('هذه المحطة موقوفة أو تمت إزالتها من النظام.');
      return;
    }
    if (memData?.role && memData.role !== myRole && myRole) {
      setTimeout(() => {
        connectToStation(sid, activeHandleUserSeq);
      }, 0);
    }
  } finally {
    _collectorMembershipCheckInFlight = false;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('error', (ev) => {
    const err = ev?.error || ev?.message;
    if (err && isFirestoreInternalAssertionError(err)) {
      ev.preventDefault?.();
      markFirestorePoisoned(err);
    }
  });

  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev?.reason;
    if (reason && isFirestoreInternalAssertionError(reason)) {
      ev.preventDefault?.();
      markFirestorePoisoned(reason);
    }
  });

  window.addEventListener('online', () => {
    _lastNetProbeFailAt = 0;
    tryReconnectIfNeeded();
    checkCollectorMembershipNow().catch(() => {});
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      tryReconnectIfNeeded();
      checkCollectorMembershipNow().catch(() => {});
    }
  });

  setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if ((activeStationId || pinnedSession?.stationId) && (myRole === 'collector' || pinnedSession?.role === 'collector')) {
      checkCollectorMembershipNow().catch(() => {});
    }
  }, 20000);

  window.addEventListener('offline', () => {
    setFirestoreNetworkOffline(true);
    syncState = 'offline';
    renderSyncUI();
  });

  window.AlmunirCloudSync = {
    signIn,
    signInWithPassword,
    sendOwnerPasswordReset,
    setOwnerPassword,
    publishAppUpdate,
    publishCurrentVersionNow,
    clearAppUpdate,
    checkAppUpdateNow,
    getCollectorUpdateShareMessage,
    copyCollectorUpdateMessage,
    shareCollectorUpdateWhatsApp,
    createStaffPasswordAccount,
    copyLastCreatedCreds,
    clearLastCreatedCreds: () => {
      lastCreatedShareText = '';
    },
    openLoginGate,
    dismissLoginGate,
    isAccessGranted,
    openEmailProviderHelpModal,
    signInWithSavedAccount: () => signIn({ selectAccount: false }),
    signInSwitchAccount: () => signIn({ selectAccount: true }),
    signOut: () => handleSignOut(false),
    confirmSignOutNow: () => performSignOutNow(),
    createPrimaryStation: () => createStationWorkspace(true),
    createNewStation: () => openNewStationModal(),
    openNewStationModal,
    createCustomStation,
    refreshStationsList,
    toggleStationStatus,
    deleteStation,
    executeDeleteStation,
    joinStationById,
    switchStation,
    inviteEmail,
    revokeInvite,
    updateMemberRole,
    updateMemberAssignment,
    disableMember,
    reactivateMember,
    removeMember,
    leaveStation: () => {
      if (currentUser?.uid) removeMember(currentUser.uid, currentUser.email || '');
    },
    pushAllLocalNow,
    flushOfflineQueue,
    wipeStationCloudData,
    clearActivityLog,
    clearActivityLogNow,
    suggestUniqueCollectorCode: suggestCollectorCode,
    refreshStaffCodeSuggestion: ensureStaffCodeInputFilled,
    recordFieldOperation: enqueueFieldOperation,
    recordAccountingActivity: enqueueFieldOperation,
    getActivityLog: () => activityList.slice(),
    copyJoinLink,
    getFixedStationLink,
    notifyLocalChange: schedulePush,
    openPanel,
    onHeaderAction: () => {
      const signedIn = Boolean(currentUser || (pinnedSession && pinnedSession.stationId));
      if (!signedIn && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        openLoginGate();
      } else {
        openPanel('sync');
      }
    },
    openActivityLog: () => openPanel('activity'),
    setActivityQuickRange,
    setActivitySubTab,
    toggleActivitySort,
    drillIntoActivityActor,
    handleActivityBackBtn,
    toggleActivityAdvFilters,
    toggleActivityReportMenu,
    closeActivityReportMenu,
    shiftActivityPeriod,
    onActivityMonthPick,
    onActivityCustomDate,
    resetActivityFilters,
    showMoreActivityRows,
    exportActivityCsv,
    renderSyncUI,
    renderActivityUI,
    isConnected: () => Boolean((currentUser && activeStationId) || (pinnedSession && pinnedSession.stationId)),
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
    isAccountant,
    isFullMember,
    canManageStation,
    canViewActivityLog,
    canToggleCustomerStatus,
    canAssignRole,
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

import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  onSnapshotsInSync,
  collection,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  runTransaction,
  onSnapshot,
  query,
  orderBy,
  where,
  limit,
  serverTimestamp,
  addDoc,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

const BOOTSTRAP_OWNER_EMAIL = 'bijoydutta871@gmail.com';

const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

let app = null;
let auth = null;
let db = null;
let googleProvider = null;
let persistenceMode = 'memory';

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
        auth?.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function isOfflineError(error) {
  const code = String(error?.code || '').toLowerCase();
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('client is offline') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('offline')
  );
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore currently offline — using persistent local cache.');
    }
  }
}

async function loadFirebaseConfig() {
  const candidates = [
    new URL('../firebase-applet-config.json', import.meta.url).href,
    './firebase-applet-config.json',
    '/firebase-applet-config.json',
  ];
  let lastErr = null;
  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Could not load firebase-applet-config.json');
}

const cleanStr = (v, max = 120) => String(v ?? '').slice(0, max);
const isValidDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isValidTime = (s) => typeof s === 'string' && /^\d{2}:\d{2}$/.test(s);

function cleanNestedValue(val) {
  if (val === undefined || val === null) return '';
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') return val.slice(0, 300);
  if (Array.isArray(val)) return val.slice(0, 100).map(cleanNestedValue);
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined) continue;
      out[String(k).slice(0, 64)] = cleanNestedValue(v);
    }
    return out;
  }
  return '';
}

function normalizeMap(obj, maxKeys) {
  const src = obj && typeof obj === 'object' ? obj : {};
  const entries = Object.entries(src).slice(0, maxKeys);
  const out = {};
  for (const [k, v] of entries) {
    if (v === undefined) continue;
    out[String(k).slice(0, 64)] = cleanNestedValue(v);
  }
  return out;
}

function deepClone(v) {
  if (v === null || v === undefined || typeof v !== 'object') return v;
  try {
    return JSON.parse(JSON.stringify(v));
  } catch {
    return Array.isArray(v) ? v.map(deepClone) : { ...v };
  }
}

function stableEq(a, b) {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if ((a == null || a === '') && (b == null || b === '')) return true;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] !== kb[i]) return false;
    if (!stableEq(a[ka[i]], b[kb[i]])) return false;
  }
  return true;
}

const SHEET_FIELD_LABELS = {
  prev: 'সাবেক',
  note: 'বাড়তি নোট',
  cut: 'জমার শেষ সময়',
  torn: 'ছেঁড়া নোট',
  coin: 'কয়েন',
  expr: 'কমিশন হিসাব',
  lock: 'Save/লক অবস্থা',
  arch: 'আর্কাইভ অবস্থা',
  j: 'জমা তালিকা',
  v: 'বিবরণ ও টাকা',
  c1: 'নোট গণনা (সেল শিট)',
  c2: 'নোট গণনা (ক্যাশ মিলান)',
  'l.kho': 'স্টাফ খোরাকী',
  'l.ap': 'স্টাফ আপ্যায়ন',
  'l.kh': 'স্টাফ খরচ',
  'l.com': 'আপ্যায়ন/কমিশন',
  'l.bib': 'বিবিধ খরচ',
  'l.extra': 'অতিরিক্ত আইটেম',
  'l.sal': 'বেতন হিসাব',
  'l.ex': 'Expenses',
  'l.sus': 'Suspenses',
  'l.bank': 'Bank Details',
};

function labelForPath(pathStr) {
  if (SHEET_FIELD_LABELS[pathStr]) return SHEET_FIELD_LABELS[pathStr];
  const parts = pathStr.split('.');
  if (parts[0] === 'l' && parts[1]) {
    return SHEET_FIELD_LABELS[`l.${parts[1]}`] || parts[1];
  }
  return SHEET_FIELD_LABELS[parts[0]] || pathStr;
}

function summarizeVal(v) {
  if (v === undefined || v === null || v === '') return 'খালি';
  if (typeof v === 'boolean') return v ? 'হ্যাঁ' : 'না';
  if (typeof v === 'number' || typeof v === 'string') return String(v);
  if (typeof v === 'object') {
    if (v.x) return 'মুছে ফেলা';
    const parts = [];
    if (v.n) parts.push(v.n);
    if (v.a !== undefined && v.a !== '') parts.push(String(v.a) + ' ৳');
    if (v.t) parts.push(v.t);
    if (v.m) parts.push(v.m);
    if (parts.length) return parts.join(' · ');
    return 'পরিবর্তিত';
  }
  return String(v);
}

const MERGE_SCALARS = ['prev', 'note', 'cut', 'torn', 'coin', 'expr', 'lock', 'arch'];
const MERGE_MAPS = ['j', 'v', 'c1', 'c2'];

function mergeMap3Way(baseMap, localMap, remoteMap, pathPrefix, conflicts, localWins, remoteWins) {
  const b = baseMap && typeof baseMap === 'object' ? baseMap : {};
  const l = localMap && typeof localMap === 'object' ? localMap : {};
  const r = remoteMap && typeof remoteMap === 'object' ? remoteMap : {};
  const keys = new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)]);
  for (const k of keys) {
    if (k === '_a') {
      if (b._a || l._a || r._a) {
        localWins._a = 1;
        remoteWins._a = 1;
      }
      continue;
    }
    const bv = b[k];
    const lv = l[k];
    const rv = r[k];
    const lChanged = !stableEq(bv, lv);
    const rChanged = !stableEq(bv, rv);

    if (!lChanged && !rChanged) {
      if (rv !== undefined) {
        localWins[k] = deepClone(rv);
        remoteWins[k] = deepClone(rv);
      }
    } else if (lChanged && !rChanged) {
      if (lv !== undefined) {
        localWins[k] = deepClone(lv);
        remoteWins[k] = deepClone(lv);
      }
    } else if (!lChanged && rChanged) {
      if (rv !== undefined) {
        localWins[k] = deepClone(rv);
        remoteWins[k] = deepClone(rv);
      }
    } else if (stableEq(lv, rv)) {
      if (lv !== undefined) {
        localWins[k] = deepClone(lv);
        remoteWins[k] = deepClone(lv);
      }
    } else {
      // Both sides changed this exact entry to different values
      if (lv && rv && typeof lv === 'object' && typeof rv === 'object' && !lv.x && !rv.x) {
        // Attempt nested row-field merge for objects (e.g. amount vs note description)
        const subL = {};
        const subR = {};
        const subConflicts = [];
        mergeMap3Way(bv, lv, rv, `${pathPrefix}.${k}`, subConflicts, subL, subR);
        localWins[k] = subL;
        remoteWins[k] = subR;
        conflicts.push(...subConflicts);
      } else {
        if (lv !== undefined) localWins[k] = deepClone(lv);
        if (rv !== undefined) remoteWins[k] = deepClone(rv);
        conflicts.push({
          path: pathPrefix,
          key: k,
          label: labelForPath(pathPrefix),
          mine: summarizeVal(lv),
          remote: summarizeVal(rv),
        });
      }
    }
  }
}

export function threeWayMergeSheet(baseEncoded, localEncoded, remoteEncoded) {
  const base = baseEncoded && typeof baseEncoded === 'object' ? baseEncoded : {};
  const local = localEncoded && typeof localEncoded === 'object' ? localEncoded : {};
  const remote = remoteEncoded && typeof remoteEncoded === 'object' ? remoteEncoded : {};
  const conflicts = [];
  const mergedLocalWins = {
    date: local.date || remote.date || base.date || '',
    by: local.by || remote.by || '',
    byUid: local.byUid || remote.byUid || '',
  };
  const mergedRemoteWins = {
    date: remote.date || local.date || base.date || '',
    by: remote.by || local.by || '',
    byUid: remote.byUid || local.byUid || '',
  };

  for (const f of MERGE_SCALARS) {
    const bv = base[f];
    const lv = local[f];
    const rv = remote[f];
    const lChanged = !stableEq(bv, lv);
    const rChanged = !stableEq(bv, rv);

    if (lChanged && rChanged && !stableEq(lv, rv)) {
      mergedLocalWins[f] = lv;
      mergedRemoteWins[f] = rv;
      conflicts.push({
        path: f,
        key: f,
        label: labelForPath(f),
        mine: summarizeVal(lv),
        remote: summarizeVal(rv),
      });
    } else if (lChanged) {
      mergedLocalWins[f] = lv;
      mergedRemoteWins[f] = lv;
    } else {
      mergedLocalWins[f] = rv !== undefined ? rv : lv;
      mergedRemoteWins[f] = rv !== undefined ? rv : lv;
    }
  }

  for (const m of MERGE_MAPS) {
    const ml = {};
    const mr = {};
    mergeMap3Way(base[m], local[m], remote[m], m, conflicts, ml, mr);
    mergedLocalWins[m] = ml;
    mergedRemoteWins[m] = mr;
  }

  // Merge detail sub-maps inside `l` (kho, ap, kh, com, bib, extra, sal, ex, sus, bank)
  const bl = base.l && typeof base.l === 'object' ? base.l : {};
  const ll = local.l && typeof local.l === 'object' ? local.l : {};
  const rl = remote.l && typeof remote.l === 'object' ? remote.l : {};
  const lKeys = new Set([...Object.keys(bl), ...Object.keys(ll), ...Object.keys(rl)]);
  const outLL = {};
  const outLR = {};
  for (const lk of lKeys) {
    const subL = {};
    const subR = {};
    mergeMap3Way(bl[lk], ll[lk], rl[lk], `l.${lk}`, conflicts, subL, subR);
    outLL[lk] = subL;
    outLR[lk] = subR;
  }
  mergedLocalWins.l = outLL;
  mergedRemoteWins.l = outLR;

  // Deduplicate conflicts by label+mine+remote so UI stays crisp
  const seen = new Set();
  const uniqueConflicts = conflicts.filter((c) => {
    const sig = `${c.path}|${c.key}|${c.mine}|${c.remote}`;
    if (seen.has(sig)) return false;
    seen.add(sig);
    return true;
  });

  return {
    conflicts: uniqueConflicts,
    mergedLocalWins,
    mergedRemoteWins,
  };
}

function tsToMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000 + Math.floor((ts.nanoseconds || 0) / 1e6);
  if (typeof ts === 'number') return ts;
  return 0;
}

function normalizeSheetPayload(encodedSheet, dateId, user, displayName, isCreate) {
  const s = encodedSheet || {};
  const payload = {
    date: dateId,
    prev: cleanStr(s.prev, 30),
    note: cleanStr(s.note, 30),
    cut: isValidTime(s.cut) ? s.cut : '21:30',
    torn: cleanStr(s.torn, 30),
    coin: cleanStr(s.coin, 30),
    expr: cleanStr(s.expr, 200),
    lock: Boolean(s.lock),
    arch: Boolean(s.arch),
    by: cleanStr(s.by, 120),
    byUid: cleanStr(s.byUid || (s.lock ? user.uid : ''), 128),
    updatedByUid: user.uid,
    updatedByName: cleanStr(displayName || user.displayName || user.email || 'User', 120),
    j: normalizeMap(s.j, 100),
    v: normalizeMap(s.v, 30),
    c1: normalizeMap(s.c1, 20),
    c2: normalizeMap(s.c2, 20),
    l: normalizeMap(s.l, 15),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    payload.createdAt = serverTimestamp();
  }
  return payload;
}

function extractSheetCore(data) {
  const d = data || {};
  return {
    date: d.date || '',
    prev: d.prev ?? '',
    note: d.note ?? '',
    cut: d.cut || '21:30',
    torn: d.torn ?? '',
    coin: d.coin ?? '',
    expr: d.expr ?? '',
    lock: Boolean(d.lock),
    arch: Boolean(d.arch),
    by: d.by || '',
    byUid: d.byUid || '',
    j: d.j || {},
    v: d.v || {},
    c1: d.c1 || {},
    c2: d.c2 || {},
    l: d.l || {},
  };
}

function makeBackupSnapshotSheet(encodedSheet, dateId) {
  const s = encodedSheet || {};
  return {
    date: dateId,
    prev: cleanStr(s.prev, 30),
    note: cleanStr(s.note, 30),
    cut: isValidTime(s.cut) ? s.cut : '21:30',
    torn: cleanStr(s.torn, 30),
    coin: cleanStr(s.coin, 30),
    expr: cleanStr(s.expr, 200),
    lock: Boolean(s.lock),
    arch: Boolean(s.arch),
    by: cleanStr(s.by, 120),
    byUid: cleanStr(s.byUid, 128),
    j: normalizeMap(s.j, 100),
    v: normalizeMap(s.v, 30),
    c1: normalizeMap(s.c1, 20),
    c2: normalizeMap(s.c2, 20),
    l: normalizeMap(s.l, 15),
  };
}

let unsubs = [];
const clearListeners = () => {
  while (unsubs.length) {
    try { unsubs.pop()(); } catch {}
  }
};

const knownRemoteSheets = new Set();
const lastSavedJson = new Map();
const remoteSheetMeta = new Map(); // dateId -> { updatedAtMs, updatedByUid, updatedByName }
let currentUser = null;
let currentMember = null;
let handlers = null;

function isOwnerMember(m, u) {
  if (!u || !u.emailVerified) return false;
  if (u.email === BOOTSTRAP_OWNER_EMAIL) return true;
  return Boolean(m && m.active === true && m.role === 'owner');
}

function isManagerMember(m) {
  return Boolean(m && m.active === true && m.role === 'manager');
}

function currentRole() {
  if (isOwnerMember(currentMember, currentUser)) return 'owner';
  if (isManagerMember(currentMember)) return 'manager';
  return currentMember?.role || 'pending';
}

async function ensureMemberDoc(user) {
  const path = `members/${user.uid}`;
  try {
    const ref = doc(db, 'members', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data();
    }
    const isBoot = user.emailVerified && user.email === BOOTSTRAP_OWNER_EMAIL;
    const data = {
      uid: user.uid,
      displayName: cleanStr(user.displayName || user.email?.split('@')[0] || 'User', 100),
      email: cleanStr(user.email, 200),
      phone: '',
      photoURL: cleanStr(user.photoURL || '', 500),
      role: isBoot ? 'owner' : 'pending',
      active: isBoot,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, data);
    return { ...data, createdAt: new Date(), updatedAt: new Date() };
  } catch (error) {
    if (isOfflineError(error)) {
      const isBoot = user.emailVerified && user.email === BOOTSTRAP_OWNER_EMAIL;
      return {
        uid: user.uid,
        displayName: cleanStr(user.displayName || user.email?.split('@')[0] || 'User', 100),
        email: cleanStr(user.email, 200),
        role: isBoot ? 'owner' : 'pending',
        active: isBoot,
        _offlineFallback: true,
      };
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function attachDataListeners() {
  clearListeners();
  if (!currentUser || !currentMember) return;
  const role = currentRole();
  const active = isOwnerMember(currentMember, currentUser) || isManagerMember(currentMember);
  if (!active) return;

  // 1. Live config/main listener with cache/pending metadata
  const cfgRef = doc(db, 'config', 'main');
  unsubs.push(
    onSnapshot(
      cfgRef,
      { includeMetadataChanges: true },
      (snap) => {
        const meta = {
          fromCache: snap.metadata.fromCache,
          hasPendingWrites: snap.metadata.hasPendingWrites,
        };
        if (snap.exists()) {
          handlers?.onConfig?.(snap.data(), meta);
        } else {
          handlers?.onConfig?.(null, meta);
        }
      },
      (err) => {
        try { handleFirestoreError(err, OperationType.GET, 'config/main'); } catch {}
        handlers?.onError?.('কনফিগ লোড করা যায়নি');
      }
    )
  );

  // 2. Live sheets listener (most recent 120 days) with cache & pending write metadata
  const sheetsQ = query(collection(db, 'sheets'), orderBy('date', 'desc'), limit(120));
  unsubs.push(
    onSnapshot(
      sheetsQ,
      { includeMetadataChanges: true },
      (snap) => {
        const docs = [];
        snap.docs.forEach((d) => {
          const data = d.data();
          knownRemoteSheets.add(d.id);
          remoteSheetMeta.set(d.id, {
            updatedAtMs: tsToMillis(data.updatedAt),
            updatedByUid: data.updatedByUid || '',
            updatedByName: data.updatedByName || '',
            hasPendingWrites: d.metadata.hasPendingWrites,
            fromCache: d.metadata.fromCache,
          });
          docs.push({
            id: d.id,
            data,
            meta: {
              updatedAtMs: tsToMillis(data.updatedAt),
              updatedByUid: data.updatedByUid || '',
              updatedByName: data.updatedByName || '',
              hasPendingWrites: d.metadata.hasPendingWrites,
              fromCache: d.metadata.fromCache,
            },
          });
        });
        handlers?.onSheets?.(docs, !snap.metadata.fromCache, snap.metadata.hasPendingWrites);
      },
      (err) => {
        try { handleFirestoreError(err, OperationType.LIST, 'sheets'); } catch {}
        handlers?.onError?.('শিট সিঙ্ক করা যায়নি');
      }
    )
  );

  // 3. Snapshots-in-sync notification (fires once offline queued writes finish syncing)
  unsubs.push(
    onSnapshotsInSync(db, () => {
      handlers?.onSyncStatus?.({
        inSync: true,
        fromCache: false,
        hasPendingWrites: false,
        persistenceMode,
      });
    })
  );

  // 4. Owner-only live team members & secrets load
  if (role === 'owner') {
    const membersQ = query(collection(db, 'members'), limit(50));
    unsubs.push(
      onSnapshot(
        membersQ,
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          handlers?.onMembers?.(list);
        },
        (err) => {
          try { handleFirestoreError(err, OperationType.LIST, 'members'); } catch {}
        }
      )
    );
    getDoc(doc(db, 'config', 'ownerSecrets'))
      .then((snap) => {
        if (snap.exists()) handlers?.onOwnerSecrets?.(snap.data().entries || []);
      })
      .catch((err) => {
        if (!isOfflineError(err)) {
          try { handleFirestoreError(err, OperationType.GET, 'config/ownerSecrets'); } catch {}
        }
      });
  }
}

export const DohaCloud = {
  threeWayMergeSheet,

  getPersistenceMode() {
    return persistenceMode;
  },

  getRemoteMeta(dateId) {
    return remoteSheetMeta.get(dateId) || null;
  },

  _initPromise: null,
  _initError: null,

  async init(cb) {
    handlers = cb;
    this._initError = null;
    this._initPromise = (async () => {
      try {
        const cfg = await loadFirebaseConfig();
        app = getApps().length ? getApp() : initializeApp(cfg);
        auth = getAuth(app);

        try {
          db = initializeFirestore(
            app,
            {
              localCache: persistentLocalCache({
                tabManager: persistentMultipleTabManager(),
              }),
            },
            cfg.firestoreDatabaseId
          );
          persistenceMode = 'indexeddb-multi-tab';
        } catch (err) {
          db = getFirestore(app, cfg.firestoreDatabaseId);
          persistenceMode = 'memory';
          console.warn('Firestore persistent cache unavailable, falling back to memory:', err);
        }

        handlers?.onSyncStatus?.({
          inSync: false,
          fromCache: typeof navigator !== 'undefined' ? !navigator.onLine : false,
          hasPendingWrites: false,
          persistenceMode,
        });

        googleProvider = new GoogleAuthProvider();
        googleProvider.setCustomParameters({ prompt: 'select_account' });
        testConnection();

        onAuthStateChanged(auth, async (user) => {
          clearListeners();
          knownRemoteSheets.clear();
          lastSavedJson.clear();
          remoteSheetMeta.clear();
          currentUser = user;
          currentMember = null;

          if (!user) {
            handlers?.onAuth?.({ ready: true, user: null, member: null, role: null, active: false });
            return;
          }

          if (!user.emailVerified) {
            handlers?.onAuth?.({ ready: true, user, member: null, role: 'pending', active: false, unverified: true });
            return;
          }

          try {
            currentMember = await ensureMemberDoc(user);
          } catch {
            handlers?.onError?.('অ্যাকাউন্ট প্রোফাইল তৈরি করা যায়নি');
            handlers?.onAuth?.({ ready: true, user, member: null, role: 'pending', active: false });
            return;
          }

          let dataAttached = false;
          const memberRef = doc(db, 'members', user.uid);
          const memberUnsub = onSnapshot(
            memberRef,
            { includeMetadataChanges: true },
            (snap) => {
              if (snap.exists()) {
                currentMember = snap.data();
              }
              const role = currentRole();
              const active = isOwnerMember(currentMember, user) || isManagerMember(currentMember);
              handlers?.onAuth?.({ ready: true, user, member: currentMember, role, active });
              if (active && !dataAttached) {
                dataAttached = true;
                attachDataListeners();
              } else if (!active && dataAttached) {
                dataAttached = false;
                clearListeners();
              }
            },
            (err) => {
              if (!isOfflineError(err)) {
                try { handleFirestoreError(err, OperationType.GET, `members/${user.uid}`); } catch {}
                handlers?.onAuth?.({ ready: true, user, member: null, role: 'pending', active: false });
              }
            }
          );
          this._memberUnsub?.();
          this._memberUnsub = memberUnsub;
        });
      } catch (err) {
        this._initError = err;
        console.error('Firebase init failed:', err);
        handlers?.onAuth?.({ ready: true, user: null, member: null, role: null, active: false });
        handlers?.onError?.('Firebase চালু করা যায়নি — পেজটি রিলোড করুন');
      }
    })();
    return this._initPromise;
  },

  signIn() {
    // Call signInWithPopup synchronously in click gesture when auth is already ready
    if (auth && googleProvider) {
      return signInWithPopup(auth, googleProvider);
    }
    return (async () => {
      if (this._initPromise) await this._initPromise;
      if (!auth || !googleProvider) {
        const err = new Error(this._initError?.message || 'Firebase Auth not initialized');
        err.code = 'auth/not-ready';
        throw err;
      }
      return signInWithPopup(auth, googleProvider);
    })();
  },

  async signOut() {
    clearListeners();
    this._memberUnsub?.();
    this._memberUnsub = null;
    if (!auth) return;
    return signOut(auth);
  },

  getState() {
    return {
      user: currentUser,
      member: currentMember,
      role: currentRole(),
      active: isOwnerMember(currentMember, currentUser) || isManagerMember(currentMember),
      persistenceMode,
    };
  },

  async saveSheet(dateId, encodedSheet, displayName, opts = false) {
    if (!currentUser || !isValidDate(dateId)) return { ok: false };
    if (!(isOwnerMember(currentMember, currentUser) || isManagerMember(currentMember))) return { ok: false };

    const forceWrite = typeof opts === 'boolean' ? opts : Boolean(opts?.forceWrite);
    const baseSheet = typeof opts === 'object' ? opts?.baseSheet || null : null;
    const expectedUpdatedAtMs = typeof opts === 'object' ? opts?.expectedUpdatedAtMs || 0 : 0;

    const isCreate = !knownRemoteSheets.has(dateId);
    const payload = normalizeSheetPayload(encodedSheet, dateId, currentUser, displayName, isCreate);
    const compareCopy = { ...payload };
    delete compareCopy.createdAt;
    delete compareCopy.updatedAt;
    const jsonKey = JSON.stringify(compareCopy);
    if (!forceWrite && lastSavedJson.get(dateId) === jsonKey) {
      return { ok: true, skipped: true };
    }

    const ref = doc(db, 'sheets', dateId);
    const online = typeof navigator === 'undefined' || navigator.onLine;

    // Online optimistic concurrency control with automatic 3-way merge
    if (online && !forceWrite && !isCreate && baseSheet) {
      try {
        const txResult = await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) {
            const createPayload = normalizeSheetPayload(encodedSheet, dateId, currentUser, displayName, true);
            tx.set(ref, createPayload);
            return { ok: true, created: true };
          }
          const serverData = snap.data();
          const serverMs = tsToMillis(serverData.updatedAt);
          const changedByOther =
            serverData.updatedByUid && serverData.updatedByUid !== currentUser.uid;
          const versionAdvanced =
            expectedUpdatedAtMs > 0 && serverMs > expectedUpdatedAtMs;

          if (versionAdvanced || changedByOther) {
            const remoteCore = extractSheetCore(serverData);
            const localCore = extractSheetCore(encodedSheet);
            const baseCore = extractSheetCore(baseSheet);
            if (!stableEq(baseCore, remoteCore)) {
              const { conflicts, mergedLocalWins, mergedRemoteWins } = threeWayMergeSheet(
                baseCore,
                localCore,
                remoteCore
              );
              if (conflicts.length > 0) {
                return {
                  ok: false,
                  status: 'conflict',
                  dateId,
                  conflicts,
                  remoteBy: serverData.updatedByName || 'অন্য ব্যবহারকারী',
                  remoteAt: serverMs,
                  remote: remoteCore,
                  local: localCore,
                  mergedLocalWins,
                  mergedRemoteWins,
                };
              }
              // Zero true conflicts: commit clean 3-way auto-merged result atomically
              const mergedPayload = normalizeSheetPayload(
                mergedLocalWins,
                dateId,
                currentUser,
                displayName,
                false
              );
              if (mergedPayload.arch && !isOwnerMember(currentMember, currentUser)) {
                mergedPayload.arch = Boolean(serverData.arch);
              }
              tx.update(ref, mergedPayload);
              return { ok: true, merged: true, mergedSheet: mergedLocalWins, remoteBy: serverData.updatedByName || '' };
            }
          }

          tx.update(ref, payload);
          return { ok: true };
        });

        if (txResult?.ok) {
          knownRemoteSheets.add(dateId);
          lastSavedJson.set(dateId, jsonKey);
        }
        return txResult;
      } catch (error) {
        if (!isOfflineError(error)) {
          handleFirestoreError(error, OperationType.UPDATE, `sheets/${dateId}`);
        }
        // If network dropped mid-transaction, fall through to offline-persistent write
      }
    }

    // Offline-persistent write (queues automatically in IndexedDB & syncs when online)
    try {
      const writePromise = isCreate
        ? setDoc(ref, payload)
        : updateDoc(ref, payload).catch((err) => {
            if (err?.code === 'not-found') {
              payload.createdAt = serverTimestamp();
              return setDoc(ref, payload);
            }
            throw err;
          });

      if (!online) {
        // In Firestore Web SDK, setDoc/updateDoc Promises stay pending until server ACK.
        // Dispatch immediately so IndexedDB stores the mutation, without blocking the UI queue.
        if (isCreate) knownRemoteSheets.add(dateId);
        writePromise
          .then(() => {
            knownRemoteSheets.add(dateId);
            lastSavedJson.set(dateId, jsonKey);
          })
          .catch((error) => {
            if (!isOfflineError(error)) {
              try {
                handleFirestoreError(
                  error,
                  isCreate ? OperationType.CREATE : OperationType.UPDATE,
                  `sheets/${dateId}`
                );
              } catch {}
            }
          });
        return { ok: true, queuedOffline: true };
      }

      await writePromise;
      knownRemoteSheets.add(dateId);
      lastSavedJson.set(dateId, jsonKey);
      return { ok: true, queuedOffline: false };
    } catch (error) {
      if (isOfflineError(error)) {
        return { ok: true, queuedOffline: true };
      }
      handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, `sheets/${dateId}`);
    }
  },

  async deleteSheet(dateId) {
    if (!isOwnerMember(currentMember, currentUser) || !isValidDate(dateId)) return false;
    try {
      await deleteDoc(doc(db, 'sheets', dateId));
      knownRemoteSheets.delete(dateId);
      lastSavedJson.delete(dateId);
      remoteSheetMeta.delete(dateId);
      return true;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `sheets/${dateId}`);
    }
  },

  async saveConfigMain({ mg, ow, cut, lastAutoBackupDate, updateBackupStamp }, displayName) {
    if (!isOwnerMember(currentMember, currentUser)) return false;
    const ref = doc(db, 'config', 'main');
    const cleanMg = (Array.isArray(mg) ? mg : []).slice(0, 30).map((m, i) => ({
      id: cleanStr(m.id || `m${i + 1}`, 40),
      n: cleanStr(m.n || 'ম্যানেজার', 100),
      ph: cleanStr(m.ph || '', 30),
      r: m.r === 'o' ? 'o' : '',
    }));
    const cleanOw = (Array.isArray(ow) ? ow : []).slice(0, 20).map((o, i) => ({
      id: cleanStr(o.id || `o${i + 1}`, 40),
      n: cleanStr(o.n || 'Owner', 100),
      ph: cleanStr(o.ph || '', 30),
      email: cleanStr(o.email || '', 200),
    }));
    const payload = {
      mg: cleanMg,
      ow: cleanOw,
      cut: isValidTime(cut) ? cut : '21:30',
      updatedByUid: currentUser.uid,
      updatedByName: cleanStr(displayName || currentUser.displayName || currentUser.email || 'Owner', 120),
      updatedAt: serverTimestamp(),
    };
    if (updateBackupStamp && lastAutoBackupDate) {
      payload.lastAutoBackupDate = cleanStr(lastAutoBackupDate, 10);
      payload.lastAutoBackupAt = serverTimestamp();
    }
    try {
      await setDoc(ref, payload, { merge: true });
      return true;
    } catch (error) {
      if (isOfflineError(error)) return true;
      handleFirestoreError(error, OperationType.WRITE, 'config/main');
    }
  },

  async saveOwnerSecrets(entries) {
    if (!isOwnerMember(currentMember, currentUser)) return false;
    const cleanEntries = (Array.isArray(entries) ? entries : []).slice(0, 20).map((o, i) => ({
      id: cleanStr(o.id || `o${i + 1}`, 40),
      c: cleanStr(o.c || '', 60),
      h: cleanStr(o.h || '', 200),
    }));
    try {
      await setDoc(doc(db, 'config', 'ownerSecrets'), {
        entries: cleanEntries,
        updatedByUid: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      return true;
    } catch (error) {
      if (isOfflineError(error)) return true;
      handleFirestoreError(error, OperationType.WRITE, 'config/ownerSecrets');
    }
  },

  async appendLog(sheetDate, actorName, action, details = '') {
    if (!currentUser) return false;
    const role = currentRole();
    if (role !== 'owner' && role !== 'manager') return false;
    const validTarget = isValidDate(sheetDate) || ['config', 'backup', 'team'].includes(sheetDate) ? sheetDate : 'config';
    try {
      await addDoc(collection(db, 'activityLogs'), {
        sheetDate: validTarget,
        actorUid: currentUser.uid,
        actorName: cleanStr(actorName || currentUser.displayName || currentUser.email || 'User', 120),
        actorRole: role,
        action: cleanStr(action || 'update', 120),
        details: cleanStr(details || '', 300),
        createdAt: serverTimestamp(),
      });
      return true;
    } catch (error) {
      if (isOfflineError(error)) return false;
      handleFirestoreError(error, OperationType.CREATE, 'activityLogs');
    }
  },

  async loadAllHistory() {
    if (!(isOwnerMember(currentMember, currentUser) || isManagerMember(currentMember))) return [];
    try {
      const q = query(collection(db, 'sheets'), orderBy('date', 'desc'), limit(800));
      const snap = await getDocs(q);
      return snap.docs.map((d) => {
        const data = d.data();
        knownRemoteSheets.add(d.id);
        remoteSheetMeta.set(d.id, {
          updatedAtMs: tsToMillis(data.updatedAt),
          updatedByUid: data.updatedByUid || '',
          updatedByName: data.updatedByName || '',
          hasPendingWrites: d.metadata.hasPendingWrites,
          fromCache: d.metadata.fromCache,
        });
        return {
          id: d.id,
          data,
          meta: {
            updatedAtMs: tsToMillis(data.updatedAt),
            updatedByUid: data.updatedByUid || '',
            updatedByName: data.updatedByName || '',
            hasPendingWrites: d.metadata.hasPendingWrites,
            fromCache: d.metadata.fromCache,
          },
        };
      });
    } catch (error) {
      if (isOfflineError(error)) return [];
      handleFirestoreError(error, OperationType.LIST, 'sheets');
    }
  },

  async loadMonthSheets(monthKey) {
    if (!(isOwnerMember(currentMember, currentUser) || isManagerMember(currentMember))) return [];
    if (!/^\d{4}-\d{2}$/.test(monthKey)) return [];
    try {
      const q = query(
        collection(db, 'sheets'),
        where('date', '>=', `${monthKey}-01`),
        where('date', '<=', `${monthKey}-31`),
        limit(35)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => {
        const data = d.data();
        knownRemoteSheets.add(d.id);
        remoteSheetMeta.set(d.id, {
          updatedAtMs: tsToMillis(data.updatedAt),
          updatedByUid: data.updatedByUid || '',
          updatedByName: data.updatedByName || '',
          hasPendingWrites: d.metadata.hasPendingWrites,
          fromCache: d.metadata.fromCache,
        });
        return {
          id: d.id,
          data,
          meta: {
            updatedAtMs: tsToMillis(data.updatedAt),
            updatedByUid: data.updatedByUid || '',
            updatedByName: data.updatedByName || '',
            hasPendingWrites: d.metadata.hasPendingWrites,
            fromCache: d.metadata.fromCache,
          },
        };
      });
    } catch (error) {
      if (isOfflineError(error)) return [];
      handleFirestoreError(error, OperationType.LIST, 'sheets');
    }
  },

  async loadActivityLogs(maxCount = 150) {
    if (!isOwnerMember(currentMember, currentUser)) return [];
    try {
      const q = query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(Math.min(maxCount, 300)));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch (error) {
      if (isOfflineError(error)) return [];
      handleFirestoreError(error, OperationType.LIST, 'activityLogs');
    }
  },

  async loadBackups() {
    if (!isOwnerMember(currentMember, currentUser)) return [];
    try {
      const q = query(collection(db, 'backups'), orderBy('createdAt', 'desc'), limit(36));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch (error) {
      if (isOfflineError(error)) return [];
      handleFirestoreError(error, OperationType.LIST, 'backups');
    }
  },

  async saveMonthlyBackup(monthKey, kind, encodedSheetsMap, totalSale, displayName) {
    if (!isOwnerMember(currentMember, currentUser)) return false;
    if (!/^\d{4}-\d{2}$/.test(monthKey)) return false;
    const backupId = `${kind === 'auto' ? 'auto' : 'manual'}_${monthKey.replace('-', '_')}`;
    const safeSheets = {};
    const keys = Object.keys(encodedSheetsMap || {}).slice(0, 31);
    for (const k of keys) {
      if (isValidDate(k)) {
        safeSheets[k] = makeBackupSnapshotSheet(encodedSheetsMap[k], k);
      }
    }
    try {
      await setDoc(doc(db, 'backups', backupId), {
        month: monthKey,
        kind: kind === 'auto' ? 'auto' : 'manual',
        sheetCount: Object.keys(safeSheets).length,
        totalSale: Number(totalSale) || 0,
        sheets: safeSheets,
        createdByUid: currentUser.uid,
        createdByName: cleanStr(displayName || currentUser.displayName || currentUser.email || 'Owner', 120),
        createdAt: serverTimestamp(),
      });
      return backupId;
    } catch (error) {
      if (isOfflineError(error)) return false;
      handleFirestoreError(error, OperationType.WRITE, `backups/${backupId}`);
    }
  },

  async updateMemberRole(targetUid, role, active) {
    if (!isOwnerMember(currentMember, currentUser)) return false;
    if (!['owner', 'manager', 'pending'].includes(role)) return false;
    try {
      await updateDoc(doc(db, 'members', targetUid), {
        role,
        active: Boolean(active),
        updatedAt: serverTimestamp(),
      });
      return true;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `members/${targetUid}`);
    }
  },

  async deleteMember(targetUid) {
    if (!isOwnerMember(currentMember, currentUser) || targetUid === currentUser.uid) return false;
    try {
      await deleteDoc(doc(db, 'members', targetUid));
      return true;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `members/${targetUid}`);
    }
  },
};

window.DohaCloud = DohaCloud;
window.dispatchEvent(new Event('doha-cloud-ready'));

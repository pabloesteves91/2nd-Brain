// Cloud-Sync über Firebase Auth + Firestore (Notizen) + Storage (Bilder).
// Lokal (IndexedDB) bleibt die Quelle; Firestore ist der Abgleich zwischen Geräten.
import { FIREBASE_CONFIG, APP_VERSION } from './config.js';
import { db } from './db.js';
import { removeImage } from './images.js';
import { isNative, appleSignIn } from './native.js';
import { isPlus, setFirebaseGift, grantEarlyAccount } from './plus.js';
import { t, lang } from './i18n.js';
import { extractTags, adoptCategories } from './tags.js';
import { initShared, startShared, stopShared, pushShared, leaveAllShared } from './shared.js';
import { settings, setSetting, DEFAULTS, SYNC_KEYS } from './settings.js';

const V = '10.12.2';
const CDN = `https://www.gstatic.com/firebasejs/${V}`;
const NOTE_FIELDS = ['id', 'text', 'images', 'created_at', 'updated_at', 'day', 'category', 'pinned', 'status', 'sort_order', 'deleted', 'tags', 'remind_at', 'edited_day', 'shared_id', 'marks'];

export const syncEnabled = !!FIREBASE_CONFIG;

let fb;          // { auth, fs, st, A (auth), F (firestore), S (storage) }
let readyUser;   // Promise auf den ersten Auth-Status
let running = false;
let again = false;
let timer;
let status = { state: 'idle', at: null, error: null };

function setStatus(s) {
  status = { ...status, ...s };
  document.dispatchEvent(new CustomEvent('sync-status', { detail: status }));
}
export const syncStatus = () => status;

async function load() {
  if (fb) return fb;
  const [{ initializeApp }, A, F, S] = await Promise.all([
    import(`${CDN}/firebase-app.js`),
    import(`${CDN}/firebase-auth.js`),
    import(`${CDN}/firebase-firestore.js`),
    import(`${CDN}/firebase-storage.js`),
  ]);
  const app = initializeApp(FIREBASE_CONFIG);
  // In der iOS-App (WKWebView) ohne Popup/Redirect-Resolver initialisieren – sonst hängt Auth.
  const auth = isNative()
    ? A.initializeAuth(app, { persistence: A.indexedDBLocalPersistence })
    : A.getAuth(app);
  if (!isNative()) await A.setPersistence(auth, A.indexedDBLocalPersistence).catch(() => {});
  fb = { auth, fs: F.getFirestore(app), st: S.getStorage(app), A, F, S };
  readyUser = new Promise(resolve => {
    const off = A.onAuthStateChanged(auth, u => { off(); resolve(u); });
  });
  A.onAuthStateChanged(auth, async u => {
    document.dispatchEvent(new CustomEvent('auth-changed', { detail: u }));
    grantEarlyAccount(u);
    await checkGift(u);
    if (u) scheduleSync(0);
    if (u && isPlus()) startShared(u.uid); else stopShared();
  });
  // Ergebnis eines Redirect-Logins (iOS-Homescreen-App) abholen
  if (!isNative()) A.getRedirectResult(auth).catch(err => setStatus({ state: 'error', error: msg(err) }));
  return fb;
}

// Feedback aus den Einstellungen – auch ohne Konto. Lesen nur in der Firebase-Konsole (firestore.rules).
export async function sendFeedback(text) {
  const t = String(text || '').trim().slice(0, 2000);
  if (!t) return;
  const { fs, F, auth } = await load();
  const platform = !isNative() ? 'web' : navigator.maxTouchPoints === 0 ? 'mac' : 'ios';
  await F.addDoc(F.collection(fs, 'feedback'), {
    text: t, created_at: F.serverTimestamp(), app: APP_VERSION, platform, uid: auth.currentUser?.uid ?? null,
  });
}

// In der Firebase-Konsole geschenktes Plus: plusGifts/{E-Mail} oder plusGifts/{UID}, Felder note, until (optional).
async function checkGift(user) {
  if (!user) return setFirebaseGift(null);
  const { fs, F } = fb;
  for (const id of [user.email?.toLowerCase(), user.uid].filter(Boolean)) {
    try {
      const snap = await F.getDoc(F.doc(fs, 'plusGifts', id));
      if (snap.exists()) {
        const d = snap.data();
        const until = d.until?.toDate ? d.until.toDate().toISOString() : d.until || null;
        return setFirebaseGift({ note: String(d.note || ''), until });
      }
    } catch { return; } // offline → letzten Stand behalten
  }
  setFirebaseGift(null);
}

export async function initSync() {
  if (!syncEnabled) return;
  try { await load(); } catch (err) { setStatus({ state: 'error', error: t('Firebase konnte nicht geladen werden (offline?)') }); }
}

export async function currentUser() {
  if (!syncEnabled) return null;
  await load();
  await readyUser;
  return fb.auth.currentUser;
}

function msg(err) {
  const code = err?.code || '';
  if (code.includes('configuration-not-found') || code.includes('operation-not-allowed')) return t('Diese Anmeldeart ist in Firebase noch nicht aktiviert (Authentication → Sign-in method).');
  if (code.includes('wrong-password') || code.includes('invalid-credential')) return t('E-Mail oder Passwort falsch.');
  if (code.includes('email-already-in-use')) return t('Diese E-Mail ist schon registriert – bitte anmelden.');
  if (code.includes('weak-password')) return t('Passwort zu kurz (mind. 6 Zeichen).');
  if (code.includes('invalid-email')) return t('Ungültige E-Mail.');
  if (code.includes('unauthorized-domain')) return t('Diese Domain ist in Firebase nicht freigegeben (Authentication → Settings → Authorized domains).');
  if (code.includes('popup-closed')) return t('Anmeldung abgebrochen.');
  if (code.includes('permission-denied')) return t('Kein Zugriff – Firestore-Regeln prüfen (firestore.rules).');
  if (code.includes('storage/unauthorized')) return t('Kein Zugriff auf Bilder – Storage-Regeln prüfen (storage.rules).');
  return err?.message || String(err);
}

export async function signInGoogle() {
  const { auth, A } = await load();
  const provider = new A.GoogleAuthProvider();
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  try {
    if (standalone) await A.signInWithRedirect(auth, provider);
    else await A.signInWithPopup(auth, provider);
  } catch (err) { throw new Error(msg(err)); }
}

// „Passwort vergessen“: Firebase schickt einen Link zum Zurücksetzen (Mail in der App-Sprache).
export async function resetPassword(email) {
  const { auth, A } = await load();
  auth.languageCode = lang();
  try { await A.sendPasswordResetEmail(auth, email); }
  catch (err) { if (!String(err?.code).includes('user-not-found')) throw new Error(msg(err)); } // nicht verraten, ob es das Konto gibt
}

export async function signInEmail(email, password, create = false) {
  const { auth, A } = await load();
  try {
    if (create) await A.createUserWithEmailAndPassword(auth, email, password);
    else await A.signInWithEmailAndPassword(auth, email, password);
  } catch (err) { throw new Error(msg(err)); }
}

export async function signInApple() {
  const { auth, A } = await load();
  try {
    const { idToken, rawNonce } = await appleSignIn();
    const credential = new A.OAuthProvider('apple.com').credential({ idToken, rawNonce });
    await A.signInWithCredential(auth, credential);
  } catch (err) {
    if (String(err?.message || err).includes('1001')) throw new Error(t('Anmeldung abgebrochen.'));
    throw new Error(msg(err));
  }
}

// Konto inkl. aller Cloud-Daten löschen (App-Store-Pflicht).
export async function deleteAccount() {
  const { auth, A, fs, F, st, S } = await load();
  const user = auth.currentUser;
  if (!user) return;
  while (running) await new Promise(r => setTimeout(r, 200));
  running = true; // kein Sync währenddessen – er würde Notizen wieder hochladen
  try {
    await leaveAllShared();
    const { items } = await S.listAll(S.ref(st, `users/${user.uid}/images`)); // alle, auch von längst gelöschten Notizen
    for (const item of items) await deleteCloudImage(item);
    for (const col of ['notes', 'meta']) {
      for (const d of (await F.getDocs(F.collection(fs, 'users', user.uid, col))).docs) await F.deleteDoc(d.ref);
    }
    await A.deleteUser(user);
  } catch (err) {
    if (err?.code === 'auth/requires-recent-login') throw new Error(t('Bitte ab- und wieder anmelden und dann erneut löschen.'));
    throw new Error(msg(err));
  } finally { running = false; again = false; }
  await db.setMeta('lastPull', 0);
  await db.setMeta('syncUser', null);
}

export async function signOut() {
  const { auth, A } = await load();
  await A.signOut(auth);
  await db.setMeta('lastPull', 0);
  await db.setMeta('syncUser', null);
}

export function scheduleSync(delay = 2500) {
  if (!syncEnabled) return;
  clearTimeout(timer);
  timer = setTimeout(syncNow, delay);
}

export async function syncNow() {
  if (!syncEnabled) return;
  if (running) { again = true; return; }
  if (!navigator.onLine) { setStatus({ state: 'offline' }); return; }
  running = true;
  try {
    const { auth } = await load();
    await readyUser;
    const user = auth.currentUser;
    if (!user) { setStatus({ state: 'signed-out' }); return; }
    if (!isPlus()) { setStatus({ state: 'plus' }); return; } // Sync gehört zu Plus – Notizen bleiben lokal

    // Anderer Account als beim letzten Sync → alles neu abgleichen
    if ((await db.getMeta('syncUser')) !== user.uid) {
      await db.setMeta('lastPull', 0);
      for (const n of await db.all('notes')) await db.put('notes', { ...n, dirty: true });
      for (const i of await db.all('images')) await db.put('images', { ...i, dirty: true });
      await db.setMeta('syncUser', user.uid);
    }

    setStatus({ state: 'syncing', error: null });
    await push(user.uid);
    const changed = await pull(user.uid);
    if (await purgeDeleted()) await push(user.uid); // erst nach dem Abholen: ein anderes Gerät könnte neuer sein
    await emptyImageTrash(user.uid);
    await syncCategories(user.uid);
    setStatus({ state: 'ok', at: new Date().toISOString() });
    if (changed) document.dispatchEvent(new CustomEvent('remote-changed'));
  } catch (err) {
    console.error(err);
    setStatus({ state: 'error', error: msg(err) });
  } finally {
    running = false;
    if (again) { again = false; scheduleSync(500); }
  }
}

async function push(uid) {
  const { fs, F } = fb;

  const { st, S } = fb;
  for (const img of (await db.all('images')).filter(i => i.dirty && i.blob)) {
    await S.uploadBytes(S.ref(st, imagePath(uid, img.id)), img.blob, {
      contentType: img.blob.type || 'image/jpeg',
      customMetadata: { note_id: img.note_id },
    });
    const now = await db.get('images', img.id);
    if (now) await db.put('images', { ...now, dirty: false });
  }

  const dirty = (await db.all('notes')).filter(n => n.dirty);
  for (let i = 0; i < dirty.length; i += 400) {
    const batch = F.writeBatch(fs);
    for (const n of dirty.slice(i, i + 400)) {
      const row = Object.fromEntries(NOTE_FIELDS.map(k => [k, n[k] ?? null]));
      row.marks = n.marks?.length ? JSON.stringify(n.marks) : null; // Firestore kann keine verschachtelten Listen
      if (n.deleted && !n.shared_id) Object.assign(row, { text: '', tags: [], marks: null }); // Gelöschtes nicht in der Cloud behalten
      batch.set(F.doc(fs, 'users', uid, 'notes', n.id), { ...row, server_updated_at: F.serverTimestamp() });
    }
    await batch.commit();
    for (const n of dirty.slice(i, i + 400)) {
      const now = await db.get('notes', n.id);
      if (now && now.updated_at === n.updated_at) await db.put('notes', { ...now, dirty: false });
    }
  }
}

// Gelöschte Notizen endgültig leeren (auch solche aus älteren Versionen). Eine Minute Abstand wegen „Rückgängig“.
// Geteilte ausgenommen: ein leerer Text würde dort als Änderung für alle gelten.
async function purgeDeleted() {
  const old = (await db.all('notes')).filter(n => n.deleted && !n.shared_id && (n.text || n.images?.length)
    && Date.now() - Date.parse(n.updated_at) > 60000);
  for (const n of old) {
    for (const id of n.images || []) await removeImage(id);
    await db.put('notes', { ...n, text: '', images: [], tags: [], marks: [], dirty: true });
  }
  return old.length > 0;
}

const deleteCloudImage = ref => fb.S.deleteObject(ref).catch(err => { if (err?.code !== 'storage/object-not-found') throw err; });

async function emptyImageTrash(uid) {
  const ids = (await db.getMeta('imgTrash')) || [];
  for (const id of ids) await deleteCloudImage(fb.S.ref(fb.st, imagePath(uid, id)));
  if (ids.length) await db.setMeta('imgTrash', ((await db.getMeta('imgTrash')) || []).filter(id => !ids.includes(id)));
}

// Eigene Kategorien (#Tags) geräteübergreifend: neuere Liste gewinnt. Ein Gerät, das die Liste noch nie
// geändert hat (z. B. nach Neuinstallation), übernimmt die Cloud-Liste und ergänzt eigene Einträge.
async function syncCategories(uid) {
  const { fs, F } = fb;
  const ref = F.doc(fs, 'users', uid, 'meta', 'prefs');
  const remote = (await F.getDoc(ref)).data() || {};
  const s = settings();
  const localAt = s.categoriesAt || 0;
  const remoteAt = remote.categoriesAt || 0;
  const remoteCats = Array.isArray(remote.categories) ? remote.categories : null;
  if (remoteCats && (localAt === 0 || remoteAt > localAt)) {
    // Neuinstallation: Standardliste nicht zurückholen, nur wirklich eigene lokale Einträge behalten
    const own = s.categories.filter(c => !DEFAULTS.categories.includes(c));
    const merged = localAt === 0 ? [...new Set([...remoteCats, ...own])] : remoteCats;
    setSetting('categories', merged); // setzt categoriesAt = jetzt
    if (localAt === 0 && merged.length !== remoteCats.length) await F.setDoc(ref, { categories: merged, categoriesAt: settings().categoriesAt }, { merge: true });
    else setSetting('categoriesAt', remoteAt);
    document.dispatchEvent(new CustomEvent('remote-changed'));
  } else if (localAt > remoteAt || !remoteCats) {
    const at = localAt || Date.now();
    if (!localAt) setSetting('categoriesAt', at);
    await F.setDoc(ref, { categories: s.categories, categoriesAt: at }, { merge: true });
  }
  await syncPrefs(ref, remote);
}

// Übrige Einstellungen (SYNC_KEYS): wie die Kategorien – die zuletzt geänderte Fassung gewinnt.
async function syncPrefs(ref, remote) {
  const { F } = fb;
  const s = settings();
  const localAt = s.prefsAt || 0;
  const remoteAt = remote.prefsAt || 0;
  if (remote.prefs && remoteAt > localAt) {
    for (const k of SYNC_KEYS) if (k in remote.prefs && remote.prefs[k] !== s[k]) setSetting(k, remote.prefs[k]);
    setSetting('prefsAt', remoteAt);
  } else if (localAt > remoteAt) {
    await F.setDoc(ref, { prefs: Object.fromEntries(SYNC_KEYS.map(k => [k, s[k]])), prefsAt: localAt }, { merge: true });
  }
}

let lastCatsAt = `${settings().categoriesAt || 0}|${settings().prefsAt || 0}`;
document.addEventListener('settings-changed', () => {
  const at = `${settings().categoriesAt || 0}|${settings().prefsAt || 0}`;
  if (at !== lastCatsAt) { lastCatsAt = at; scheduleSync(1500); }
});

const imagePath = (uid, id) => `users/${uid}/images/${id}.jpg`;

async function pull(uid) {
  const { fs, F, st, S } = fb;
  const last = (await db.getMeta('lastPull')) || 0;
  const q = F.query(
    F.collection(fs, 'users', uid, 'notes'),
    F.where('server_updated_at', '>', F.Timestamp.fromMillis(last)),
    F.orderBy('server_updated_at'),
  );
  const snap = await F.getDocs(q);
  let max = last;
  let changed = false;
  const needImages = new Set();
  const pulled = [];

  for (const d of snap.docs) {
    const remote = d.data();
    const ts = remote.server_updated_at?.toMillis?.() ?? 0;
    if (ts > max) max = ts;
    delete remote.server_updated_at;
    const local = await db.get('notes', d.id);
    if (local?.dirty && local.updated_at >= remote.updated_at) continue; // lokal neuer
    if (!local || remote.updated_at > local.updated_at || (!local.dirty && remote.updated_at !== local.updated_at)) {
      try { remote.marks = remote.marks ? JSON.parse(remote.marks) : []; } catch { remote.marks = []; }
      await db.put('notes', { ...remote, images: remote.images || [], tags: remote.tags || extractTags(remote.text || ''), dirty: false });
      pulled.push(remote);
      changed = true;
    }
    if (!remote.deleted) for (const id of remote.images || []) needImages.add([id, d.id]);
  }

  // Fehlende Bilder nachladen
  for (const [id, note_id] of needImages) {
    if (await db.get('images', id)) continue;
    try {
      const blob = await S.getBlob(S.ref(st, imagePath(uid, id)));
      await db.put('images', { id, note_id, blob, dirty: false });
      changed = true;
    } catch (err) {
      if (err?.code !== 'storage/object-not-found') throw err;
    }
  }

  adoptCategories(pulled); // Kategorien anderer Geräte auch in die eigene Liste
  await db.setMeta('lastPull', max);
  return changed;
}

// Geteilte Notizen: Zugriff auf Firebase und Hochladen nach dem Speichern
initShared(load);
document.addEventListener('shared-changed', e => { if (isPlus()) pushShared(e.detail); });
document.addEventListener('plus-changed', async () => { const u = await currentUser(); if (u && isPlus()) startShared(u.uid); else stopShared(); });

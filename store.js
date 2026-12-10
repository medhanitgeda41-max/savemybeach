// Shared data: cases, guards, bins, cleanups.
// Demo mode keeps it in localStorage (syncs across tabs of one phone).
// With config.firebase set, it syncs live between phones through Firestore (free tier).
const C = window.SMB_CONFIG;
const COLS = ['cases', 'guards', 'bins', 'cleanups'];
const KEY = 'smb_db';
const OUTBOX = 'smb_outbox';          // changes made while the cloud could not be reached
const listeners = new Set();
const pending = new Set();             // 'col/id' written but not yet confirmed by the server
let fb = null;

function readOutbox() { try { return JSON.parse(localStorage.getItem(OUTBOX) || '{}'); } catch { return {}; } }
function addOutbox(col, obj) {
  const o = readOutbox(); (o[col] ??= {});
  o[col][obj.id] = { ...(o[col][obj.id] || {}), ...obj };
  try { localStorage.setItem(OUTBOX, JSON.stringify(o)); } catch (e) { console.error('outbox full', e); }
}
function sendCloud(col, obj) {
  const key = col + '/' + obj.id; pending.add(key);
  return fb.setDoc(fb.doc(fb.db, col, obj.id), JSON.parse(JSON.stringify(obj)), { merge: true })
    .then(() => { pending.delete(key); emit(col); })
    .catch(e => { pending.delete(key); console.error('sync', e); addOutbox(col, obj); emit(col); });
}
async function flushOutbox() {
  const o = readOutbox(); localStorage.removeItem(OUTBOX);
  for (const [col, items] of Object.entries(o)) for (const obj of Object.values(items)) sendCloud(col, obj);
}

export const store = {
  mode: 'local',
  data: Object.fromEntries(COLS.map(c => [c, {}])),
  list(col) { return Object.values(this.data[col]); },
  get(col, id) { return this.data[col][id]; },
  on(cb) { listeners.add(cb); return () => listeners.delete(cb); },
  put(col, obj) {
    const next = { ...(this.data[col][obj.id] || {}), ...obj, updatedAt: Date.now() };
    this.data[col][obj.id] = next;
    // send only the changed fields (photos are not re-uploaded on every tap)
    if (fb) sendCloud(col, { ...obj, updatedAt: next.updatedAt });
    else { saveLocal(); if (cloudConfigured()) { addOutbox(col, { ...obj, updatedAt: next.updatedAt }); pending.add(col + '/' + obj.id); } }
    emit(col);
    return next;
  },
  // true while a change is only on this phone (offline or not yet confirmed by the server)
  isPending(col, id) { return pending.has(col + '/' + id) || !!(readOutbox()[col] || {})[id]; },
  resetLocal() { localStorage.removeItem(KEY); loadLocal(); emit('all'); },
  async init() {
    if (cloudConfigured()) {
      try { await initFirebase(); return; } catch (e) { console.error('Firebase could not start (offline?)', e); this.mode = 'offline'; }
      // keep trying: as soon as the phone is online again, connect and send what waited in the outbox
      const retry = async () => { if (fb) return; try { await initFirebase(); removeEventListener('online', retry); emit('all'); } catch {} };
      addEventListener('online', retry); setInterval(() => navigator.onLine && retry(), 30000);
    }
    loadLocal();
    for (const [col, items] of Object.entries(readOutbox())) for (const obj of Object.values(items)) { store.data[col] ??= {}; store.data[col][obj.id] = { ...(store.data[col][obj.id] || {}), ...obj }; pending.add(col + '/' + obj.id); }
    addEventListener('storage', e => { if (e.key === KEY) { loadLocal(); emit('all'); } });
  }
};

function cloudConfigured() { return !!(C.firebase && C.firebase.apiKey); }

function emit(col) { listeners.forEach(cb => { try { cb(col); } catch (e) { console.error(e); } }); }

function loadLocal() {
  let d = {};
  try { d = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch {}
  for (const c of COLS) store.data[c] = d[c] || {};
}

function saveLocal() {
  const cases = Object.values(store.data.cases).sort((a, b) => b.createdAt - a.createdAt);
  for (const c of cases.slice(80)) delete store.data.cases[c.id];
  for (let tries = 0; tries < 20; tries++) {
    try { localStorage.setItem(KEY, JSON.stringify(store.data)); return; }
    catch {
      // Storage full: drop photos from the oldest closed cases first.
      const old = cases.filter(c => c.photo && ['resolved', 'dismissed'].includes(c.status)).pop()
        || cases.filter(c => c.photo).pop();
      if (!old) return;
      delete old.photo; delete old.afterPhoto;
    }
  }
}

async function initFirebase() {
  const v = '10.12.2';
  const app = await import(`https://www.gstatic.com/firebasejs/${v}/firebase-app.js`);
  const fs = await import(`https://www.gstatic.com/firebasejs/${v}/firebase-firestore.js`);
  const a = app.initializeApp(C.firebase);
  let db;
  try { db = fs.initializeFirestore(a, { localCache: fs.persistentLocalCache() }); } // keeps working with bad signal
  catch { db = fs.getFirestore(a); }
  fb = { db, doc: fs.doc, setDoc: fs.setDoc };
  store.mode = 'cloud';
  flushOutbox();
  await Promise.all(COLS.map(col => new Promise(resolve => {
    const ref = col === 'cases'
      ? fs.query(fs.collection(db, col), fs.orderBy('createdAt', 'desc'), fs.limit(300))
      : fs.collection(db, col);
    fs.onSnapshot(ref, snap => {
      const o = {};
      snap.forEach(d => { o[d.id] = d.data(); });
      store.data[col] = o;
      emit(col);
      resolve();
    }, err => { console.error('sync', col, err); resolve(); });
    setTimeout(resolve, 5000);         // offline with an empty cache: don't wait forever
  })));
}

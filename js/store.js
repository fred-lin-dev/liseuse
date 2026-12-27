// Stockage : livres et fichiers dans le navigateur (IndexedDB) ; textes écrits aussi
// synchronisés dans l'espace privé du compte quand l'application tourne dans claude.ai.
const mem = { books: new Map(), files: new Map(), texts: new Map() };
let idb = null;
export let durable = true;

const ready = new Promise(res => {
  const fail = () => { durable = false; res(); };
  try {
    const r = indexedDB.open('liseuse', 1);
    r.onupgradeneeded = () => { for (const s of ['books', 'files', 'texts']) r.result.createObjectStore(s, { keyPath: 'id' }); };
    r.onsuccess = () => { idb = r.result; navigator.storage?.persist?.().catch(() => {}); res(); };
    r.onerror = fail;
  } catch { fail(); }
});

async function run(store, mode, fn, alt) {
  await ready;
  if (!idb) return alt(mem[store]);
  return new Promise((res, rej) => {
    const tx = idb.transaction(store, mode), q = fn(tx.objectStore(store));
    tx.oncomplete = () => res(q.result);
    tx.onerror = tx.onabort = () => rej(tx.error || new Error('stockage'));
  });
}
export const get = (s, id) => run(s, 'readonly', o => o.get(id), m => m.get(id));
export const all = s => run(s, 'readonly', o => o.getAll(), m => [...m.values()]);
export const put = (s, v) => run(s, 'readwrite', o => o.put(v), m => { m.set(v.id, v); });
export const del = (s, id) => run(s, 'readwrite', o => o.delete(id), m => { m.delete(id); });

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const pref = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('liseuse-' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('liseuse-' + k, JSON.stringify(v)); } catch {} },
};

// ---- synchronisation des textes ----
let col = null, base = '';
const busy = {}, again = {};
const listeners = new Set();
export const onTexts = f => listeners.add(f);
export const cloudState = id => !col ? 'local' : busy[id] ? 'busy' : failed.has(id) ? 'local' : 'cloud';
const failed = new Set();
const tell = id => listeners.forEach(f => f(id));

async function push(id) {
  if (!col) return;
  if (busy[id]) { again[id] = true; return; }
  const t = await get('texts', id);
  if (!t) return;
  busy[id] = true;
  try {
    const { title, html, updated, created, bookId = '', bookTitle = '' } = t;
    await col.db.doc(base + '/' + id).set({ title, html, updated, created, bookId, bookTitle });
    failed.delete(id);
  } catch { failed.add(id); }
  busy[id] = false;
  tell(id);
  if (again[id]) { again[id] = false; push(id); }
}
export async function saveText(t) {
  const old = await get('texts', t.id);
  await put('texts', { ...t, seen: old?.seen || t.seen });
  push(t.id);
}
export async function removeText(id) {
  await del('texts', id);
  pref.set('suppr', [...pref.get('suppr', []), id]);
  if (col) dropRemote(id);
}
async function dropRemote(id) {
  try { await col.db.doc(base + '/' + id).delete(); pref.set('suppr', pref.get('suppr', []).filter(x => x !== id)); } catch {}
}
async function merge(snap) {
  if (snap.metadata?.fromCache) return;
  const gone = pref.get('suppr', []), seen = new Set();
  for (const d of snap.docs) {
    const r = d.data(), id = d.id;
    seen.add(id);
    if (gone.includes(id)) { dropRemote(id); continue; }
    const l = await get('texts', id);
    if (!l || r.updated > l.updated) { await put('texts', { ...r, id, seen: true }); tell(id); }
    else {
      if (!l.seen) await put('texts', { ...l, seen: true });
      if (l.updated > r.updated && !busy[id]) push(id);
    }
  }
  for (const l of await all('texts')) if (!seen.has(l.id)) {
    if (l.seen) { await del('texts', l.id); tell(l.id); } else if (!busy[l.id]) push(l.id);
  }
}
export async function initCloud() {
  if (!window.claude?.use) return;
  try {
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    const id = db && user && await user.id();
    if (!id) return;
    base = 'data/users/' + id;
    col = { db };
    let chain = Promise.resolve();
    db.collection(base).onSnapshot(s => { chain = chain.then(() => merge(s)).catch(() => {}); }, () => { col = null; tell(); });
    tell();
  } catch { col = null; }
}

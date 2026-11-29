// Local store: the whole dataset lives in memory and is saved to IndexedDB
// (falling back to localStorage). Every record carries `_u` (last change)
// so two devices can be merged record by record during sync.
export const COLLECTIONS = ['categories', 'holdings', 'lots', 'checklist', 'wishes', 'transactions', 'valuations', 'sources', 'budgets', 'goals', 'fairs'];

const DB_NAME = 'collezioni';
const KEY = 'dataset';
let state = emptyState();
const listeners = new Set();

function emptyState() {
  const s = { version: 1, settings: {}, tombstones: {} };
  for (const c of COLLECTIONS) s[c] = [];
  return s;
}

function idb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('no idb'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function readRaw() {
  try {
    const db = await idb();
    return await new Promise((res, rej) => { const r = db.transaction('kv').objectStore('kv').get(KEY); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  } catch {
    try { return JSON.parse(localStorage.getItem(DB_NAME) || 'null'); } catch { return null; }
  }
}
async function writeRaw(value) {
  try {
    const db = await idb();
    await new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(value, KEY); t.oncomplete = res; t.onerror = () => rej(t.error); });
  } catch {
    try { localStorage.setItem(DB_NAME, JSON.stringify(value)); } catch { /* storage unavailable: data stays for this visit only */ }
  }
}

function normalize(data) {
  const s = emptyState();
  if (!data || typeof data !== 'object') return s;
  for (const c of COLLECTIONS) s[c] = Array.isArray(data[c]) ? data[c].filter((r) => r && r.id) : [];
  s.settings = data.settings && typeof data.settings === 'object' ? data.settings : {};
  s.tombstones = data.tombstones && typeof data.tombstones === 'object' ? data.tombstones : {};
  return s;
}

export async function load() {
  const raw = await readRaw();
  if (raw) { state = normalize(raw); return { seeded: false }; }
  // First run: start from the bundled inventory if this copy ships one.
  try {
    const res = await fetch('data/seed.json', { cache: 'no-store' });
    if (res.ok) {
      const seed = await res.json();
      state = normalize(seed);
      stamp(state, '2026-11-29T00:00:00.000Z');
      await save();
      return { seeded: true };
    }
  } catch { /* no seed in this copy */ }
  state = emptyState();
  return { seeded: false };
}

function stamp(s, ts) { for (const c of COLLECTIONS) for (const r of s[c]) if (!r._u) r._u = ts; }

let saveTimer;
async function save() { await writeRaw(state); }
function changed(meta = {}) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 150);
  for (const fn of listeners) fn(state, meta);
}

export const get = () => state;
export const all = (c) => state[c];
export const byId = (c, id) => state[c].find((r) => r.id === id);
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function put(c, rec) {
  rec._u = new Date().toISOString();
  const i = state[c].findIndex((r) => r.id === rec.id);
  if (i >= 0) state[c][i] = rec; else state[c].push(rec);
  delete state.tombstones[`${c}:${rec.id}`];
  changed();
  return rec;
}
export function remove(c, id) {
  state[c] = state[c].filter((r) => r.id !== id);
  state.tombstones[`${c}:${id}`] = new Date().toISOString();
  changed();
}
export function setSetting(key, value) {
  state.settings = { ...state.settings, [key]: value, _u: new Date().toISOString() };
  changed();
}

// Replace everything (import). Returns counts for the confirmation text.
export function replaceAll(data) {
  state = normalize(data);
  stamp(state, new Date().toISOString());
  changed();
  return Object.fromEntries(COLLECTIONS.map((c) => [c, state[c].length]));
}

// Merge a remote copy into the local one: newer record wins, deletions travel as tombstones.
export function merge(remote) {
  const r = normalize(remote);
  const out = emptyState();
  const tomb = { ...r.tombstones };
  for (const [k, v] of Object.entries(state.tombstones)) if (!tomb[k] || tomb[k] < v) tomb[k] = v;
  for (const c of COLLECTIONS) {
    const map = new Map();
    for (const rec of [...r[c], ...state[c]]) {
      const cur = map.get(rec.id);
      if (!cur || (rec._u || '') > (cur._u || '')) map.set(rec.id, rec);
    }
    out[c] = [...map.values()].filter((rec) => { const t = tomb[`${c}:${rec.id}`]; return !t || (rec._u || '') > t; });
  }
  const ls = state.settings || {}; const rs = r.settings || {};
  out.settings = (rs._u || '') > (ls._u || '') ? { ...ls, ...rs } : { ...rs, ...ls };
  out.tombstones = tomb;
  state = out;
  changed({ fromSync: true });
  return state;
}

export function exportAll() { return JSON.parse(JSON.stringify(state)); }

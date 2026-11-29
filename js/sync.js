// Sync through a private GitHub repository: the whole dataset is one JSON file.
// The access token stays in this browser only (localStorage) and is never synced.
import * as store from './store.js';

const CFG_KEY = 'collezioni-sync';
const API = 'https://api.github.com';

export function config() {
  try { return JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch { return null; }
}
export function saveConfig(cfg) {
  try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch { /* ignore */ }
}
export function clearConfig() { try { localStorage.removeItem(CFG_KEY); } catch { /* ignore */ } }
export const configured = () => { const c = config(); return !!(c && c.owner && c.repo && c.token); };

const b64encode = (text) => { const bytes = new TextEncoder().encode(text); let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(bin); };

function headers(cfg, accept = 'application/vnd.github+json') {
  return { Authorization: `Bearer ${cfg.token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' };
}
const fileUrl = (cfg) => `${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encodeURIComponent(cfg.path || 'collezioni.json')}`;

async function pull(cfg) {
  const meta = await fetch(`${fileUrl(cfg)}?ref=${encodeURIComponent(cfg.branch || 'main')}`, { headers: headers(cfg), cache: 'no-store' });
  if (meta.status === 404) return { sha: null, data: null };
  if (meta.status === 401 || meta.status === 403) throw new Error('Accesso negato: controlla il token.');
  if (!meta.ok) throw new Error(`GitHub ha risposto ${meta.status}.`);
  const { sha } = await meta.json();
  const raw = await fetch(`${fileUrl(cfg)}?ref=${encodeURIComponent(cfg.branch || 'main')}`, { headers: headers(cfg, 'application/vnd.github.raw+json'), cache: 'no-store' });
  if (!raw.ok) throw new Error(`Lettura non riuscita (${raw.status}).`);
  return { sha, data: await raw.json() };
}

async function push(cfg, sha) {
  const body = { message: `Aggiornamento dati ${new Date().toISOString()}`, content: b64encode(JSON.stringify(store.exportAll(), null, 1)), branch: cfg.branch || 'main' };
  if (sha) body.sha = sha;
  const res = await fetch(fileUrl(cfg), { method: 'PUT', headers: { ...headers(cfg), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (res.status === 409 || res.status === 422) return 'conflict';
  if (!res.ok) throw new Error(`Salvataggio non riuscito (${res.status}).`);
  return 'ok';
}

let running = null;
export async function syncNow() {
  const cfg = config();
  if (!cfg || !cfg.token) throw new Error('Sincronizzazione non configurata.');
  if (running) return running;
  running = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { sha, data } = await pull(cfg);
      if (data) store.merge(data);
      const r = await push(cfg, sha);
      if (r === 'ok') { const at = new Date().toISOString(); saveConfig({ ...cfg, lastSync: at }); return at; }
    }
    throw new Error('Un altro dispositivo stava salvando. Riprova tra un momento.');
  })();
  try { return await running; } finally { running = null; }
}

// Quietly sync a few seconds after the last change.
let timer;
export function scheduleSync(onDone) {
  if (!configured()) return;
  clearTimeout(timer);
  timer = setTimeout(async () => { try { await syncNow(); onDone && onDone(null); } catch (e) { onDone && onDone(e); } }, 4000);
}

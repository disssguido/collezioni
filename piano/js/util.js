// Small helpers shared by every view.
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const isNum = (v) => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
export const sum = (arr) => Math.round(arr.reduce((a, b) => a + (isNum(b) ? Number(b) : 0), 0) * 100) / 100;

// Euro amounts: "14.880 €", "1.260,50 €". Unknown stays unknown, never zero.
export const eur = (v) => {
  if (!isNum(v)) return 'Non noto';
  const n = Number(v);
  const whole = Math.abs(n - Math.round(n)) < 0.005;
  const [int, dec] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '−' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${whole ? '' : ',' + dec} €`;
};
// Accepts "1.050", "1050", "1050,50", "1.050,50 €".
export const parseEuro = (s) => {
  let t = String(s ?? '').replace(/[€\s]/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
export const thisMonth = () => today().slice(0, 7);
export const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${pad2((t % 12) + 1)}`; };
export const monthsBetween = (a, b) => { const [ya, ma] = a.split('-').map(Number); const [yb, mb] = b.split('-').map(Number); return (yb - ya) * 12 + (mb - ma); };
const MONTHS = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const MON = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
export const monthLabel = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
export const monthShort = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MON[m - 1]} ${y}`; };
export const dateLabel = (d) => { if (!d) return ''; if (/^\d{4}-\d{2}$/.test(d)) return monthLabel(d); const [y, m, dd] = d.split('-'); return `${Number(dd)} ${MON[Number(m) - 1]} ${y}`; };
export const inMonths = (n) => (n <= 0 ? 'Questo mese' : n === 1 ? 'Tra 1 mese' : `Tra ${n} mesi`);
export const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
export const pad2 = (n) => String(n).padStart(2, '0');
export const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);
export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export const download = (name, text, type = 'application/json') => {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
};

let toastTimer;
export const toast = (msg) => {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2600);
};

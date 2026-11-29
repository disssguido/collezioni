// Small helpers shared by every view.
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Unknown stays unknown: null/undefined never becomes 0. Thousands always grouped (1.260,09 €).
export const eur = (v) => {
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return 'Non noto';
  const n = Number(v); const [int, dec] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '−' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec} €`;
};
export const isNum = (v) => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
export const sum = (arr) => Math.round(arr.reduce((a, b) => a + (isNum(b) ? Number(b) : 0), 0) * 100) / 100;

export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const MON = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
export const monthName = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
export const monShort = (ym) => MON[Number(ym.slice(5, 7)) - 1];
// Dates may be known only to the month ("2026-11").
export const dateLabel = (d) => {
  if (!d) return 'Data non nota';
  if (/^\d{4}-\d{2}$/.test(d)) return monthName(d);
  const [y, m, dd] = d.split('-');
  return `${dd}.${m}.${y.slice(2)}`;
};
export const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const toCSV = (rows) => {
  if (!rows.length) return '';
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v) => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [keys.join(','), ...rows.map((r) => keys.map((k) => cell(r[k])).join(','))].join('\n');
};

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
  if (!el) { el = document.createElement('div'); el.className = 'toast mono'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2600);
};

export const pad2 = (n) => String(n).padStart(2, '0');
export const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);

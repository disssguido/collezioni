// The accumulation plan: balance, order of purchases and projections. Pure functions, no DOM.
import { sum, isNum, addMonths, monthsBetween } from './util.js';

export const priceOf = (g) => (isNum(g.foundPrice) ? Number(g.foundPrice) : isNum(g.wantPrice) ? Number(g.wantPrice) : null);
// Cards still to buy, in plan order: phases in the order set by the user, then position inside the phase.
export function open(goals, names = []) {
  const rank = (n) => { const i = names.findIndex((p) => p.n === Number(n)); return i < 0 ? 999 + (Number(n) || 0) : i; };
  return goals.filter((g) => g.status !== 'acquistata' && g.status !== 'wishlist')
    .sort((a, b) => rank(a.phase) - rank(b.phase) || (Number(a.order) || 0) - (Number(b.order) || 0) || a.name.localeCompare(b.name));
}
export const wishlist = (goals) => goals.filter((g) => g.status === 'wishlist').sort((a, b) => a.name.localeCompare(b.name));

// Money set aside = everything deposited minus what was paid for cards bought with the plan.
export function balance(state) {
  const paid = state.goals.filter((g) => g.status === 'acquistata').map((g) => g.boughtPrice);
  const ins = sum(state.deposits.filter((d) => d.kind !== 'uscita').map((d) => d.amount));
  const outs = sum(state.deposits.filter((d) => d.kind === 'uscita').map((d) => d.amount));
  return Math.round((ins - outs - sum(paid)) * 100) / 100;
}

// Month by month: the monthly amount arrives, and each card is bought as soon as the money covers it, in plan order.
// If this month's deposit has not been made yet, it is counted in the current month.
export function simulate(state, now, monthly) {
  const M = Number(monthly) || 0;
  const doneThisMonth = state.deposits.some((d) => d.kind === 'mensile' && d.month === now);
  let B = balance(state) + (doneThisMonth ? 0 : M);
  let m = now;
  const eta = {}; let end = now; let unknown = 0; let never = false;
  for (const g of open(state.goals, state.settings.phases || [])) {
    const p = priceOf(g);
    if (p === null) { unknown++; continue; }
    if (never) { eta[g.id] = null; continue; }
    if (B < p && M <= 0) { never = true; eta[g.id] = null; continue; }
    while (B < p) { m = addMonths(m, 1); B += M; }
    B -= p; eta[g.id] = m; end = m;
  }
  return { eta, end: never ? null : end, months: never ? null : monthsBetween(now, end), unknown, left: B };
}

export function totals(state) {
  const goals = open(state.goals, state.settings.phases || []);
  const total = sum(goals.map(priceOf));
  const bal = balance(state);
  return { total, bal, missing: Math.max(0, Math.round((total - bal) * 100) / 100), pct: total > 0 ? Math.min(100, Math.floor((Math.max(0, bal) / total) * 100)) : 100, count: goals.length };
}

export function phases(state) {
  const names = state.settings.phases || [];
  const goals = open(state.goals, names);
  const nums = [...new Set([...names.map((p) => p.n), ...goals.map((g) => Number(g.phase) || 0)])];
  // Phases are kept in the order the user gives them in settings; unknown ones go last.
  const pos = (n) => { const i = names.findIndex((p) => p.n === n); return i < 0 ? 999 + n : i; };
  nums.sort((a, b) => pos(a) - pos(b));
  return nums.map((n) => ({ n, name: (names.find((p) => p.n === n) || {}).name || (n ? `Fase ${n}` : 'Senza fase'), goals: goals.filter((g) => (Number(g.phase) || 0) === n) }));
}

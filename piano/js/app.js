// Piano d'accumulo: Magic cards to buy, money set aside each month, and when each card arrives.
import * as store from './store.js';
import * as sync from './sync.js';
import * as scry from './scry.js';
import * as plan from './plan.js';
import { esc, eur, parseEuro, isNum, today, thisMonth, addMonths, monthLabel, monthShort, dateLabel, inMonths, monthsBetween, uid, norm, safeUrl, download, toast } from './util.js';

const $app = document.getElementById('app');
const $nav = document.getElementById('nav');
const $sheet = document.getElementById('sheet');
const S = () => store.get();
const monthly = () => (isNum(S().settings.monthly) ? Number(S().settings.monthly) : 0);

const TABS = [
  ['piano', 'Piano'], ['obiettivi', 'Obiettivi'], ['catalogo', 'Catalogo'], ['portafoglio', 'Portafoglio'],
];
const NAV_ICON = {
  piano: '<path d="M4 18V11l8-6 8 6v7"/><path d="M9 18v-5h6v5"/>',
  obiettivi: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>',
  catalogo: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  portafoglio: '<rect x="6" y="3.5" width="12" height="17" rx="2.5"/><path d="M9.5 8h5"/>',
};
const ui = { goalFilter: 'tutti', catTab: 'rl', q: '', results: null, searching: false };

// ---------- shared bits ----------
const badge = (text, kind = '') => `<span class="badge ${kind}">${esc(text)}</span>`;
const rlBadge = (on) => (on ? badge('Reserved List', 'rl') : '');
const thumb = (src, alt = '') => (safeUrl(src) ? `<img class="thumb" src="${esc(src)}" alt="" loading="lazy">` : '<span class="thumb empty" aria-hidden="true"></span>');
const mk = () => scry.market();
const imgOf = (g, m = mk()) => (m[g.id] && m[g.id].thumb) || g.thumb || null;
const bigImgOf = (g, m = mk()) => (m[g.id] && m[g.id].img) || g.img || null;
const isRl = (g, m = mk()) => (typeof g.rl === 'boolean' ? g.rl : !!(m[g.id] && m[g.id].rl));
const sim = () => plan.simulate(S(), thisMonth(), monthly());
const etaText = (ym) => (ym ? `${monthShort(ym)}` : 'Mai, col versamento attuale');

function header(title, right = '') {
  return `<header class="top"><h1>${esc(title)}</h1>${right}</header>`;
}

// ---------- Piano (home) ----------
// What the cards are worth: price paid for cards bought with the plan, plus the value of cards already owned
// (the value the user typed, otherwise today's Scryfall price).
function cardsValue() {
  const st = S(); const m = mk();
  let v = 0; let unknown = 0;
  for (const g of st.goals.filter((x) => x.status === 'acquistata')) { if (isNum(g.boughtPrice)) v += Number(g.boughtPrice); else unknown++; }
  for (const o of st.owned) {
    const each = isNum(o.value) ? Number(o.value) : m[o.id] && isNum(m[o.id].eur) ? m[o.id].eur : null;
    if (each === null) unknown++; else v += each * (Number(o.qty) || 1);
  }
  return { v: Math.round(v * 100) / 100, unknown };
}

function donut(parts) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.v), 0);
  const R = 52; const C = 2 * Math.PI * R; let off = 0;
  const rings = total > 0 ? parts.filter((p) => p.v > 0).map((p) => {
    const len = (p.v / total) * C;
    const el = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${p.color}" stroke-width="22" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`;
    off += len; return el;
  }).join('') : '';
  return `<svg class="donut" viewBox="0 0 140 140" role="img" aria-label="${esc(parts.map((p) => `${p.label} ${eur(p.v)}`).join(', '))}"><circle r="${R}" cx="70" cy="70" fill="none" stroke="var(--grey-soft)" stroke-width="22"/>${rings}</svg>`;
}

function firstSteps() {
  const st = S();
  const steps = [
    [isNum(st.settings.monthly), 'Decidi quanto versi al mese', '<button class="btn small-btn" data-act="set-monthly">Imposta</button>'],
    [(st.settings.phases || []).length > 0, 'Crea le tue fasi', '<button class="btn small-btn" data-act="phases">Crea</button>'],
    [st.goals.length > 0, 'Aggiungi le carte che vuoi', '<a class="btn small-btn" href="#catalogo">Aggiungi</a>'],
    [st.deposits.length > 0, 'Segna quanto hai già da parte', '<button class="btn small-btn" data-act="extra">Segna</button>'],
  ];
  if (steps.every((s) => s[0])) return '';
  return `<section class="card"><h2>Primi passi</h2><ul class="list">${steps.map(([done, label, btn]) => `<li class="li"><span class="check${done ? ' on' : ''}" aria-hidden="true">${done ? '✓' : ''}</span><p class="grow${done ? ' muted' : ''}">${label}</p>${done ? '' : btn}</li>`).join('')}</ul></section>`;
}

// Months in a row with the monthly deposit, counting back from this month (or last month, if this one is still open).
function streak(st = S()) {
  const months = new Set(st.deposits.filter((d) => d.kind === 'mensile').map((d) => d.month));
  let m = thisMonth();
  if (!months.has(m)) m = addMonths(m, -1);
  let n = 0;
  while (months.has(m)) { n++; m = addMonths(m, -1); }
  return n;
}
const ICON = {
  check: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};

// The phases as a path: done (no cards left), the current one, then the ones still to come.
function journey(st, r, bal) {
  const all = plan.phases(st);
  const bought = st.goals.filter((g) => g.status === 'acquistata');
  const list = all.filter((p) => p.goals.length || bought.some((g) => (Number(g.phase) || 0) === p.n));
  if (!list.length) return '';
  const curIdx = list.findIndex((p) => p.goals.length);
  const now = thisMonth();
  return `<section class="journey-wrap">
    <div class="spread"><h2 class="h2b">Il tuo percorso</h2><a class="link" href="#progressi">Progressi</a></div>
    <ol class="journey">${list.map((p, i) => {
      const state = curIdx < 0 || i < curIdx ? 'done' : i === curIdx ? 'cur' : 'fut';
      const got = bought.filter((g) => (Number(g.phase) || 0) === p.n);
      const tot = sumPrices(p.goals);
      const last = p.goals.filter((g) => g.id in r.eta).pop();
      const ym = last ? r.eta[last.id] : null;
      const kicker = state === 'done' ? 'Completata' : state === 'cur' ? 'In corso' : ym ? `Da ${monthLabel(ym).toLowerCase()}` : 'Da fare';
      const pct = state === 'cur' && tot > 0 ? Math.min(100, Math.round((Math.max(0, bal) / tot) * 100)) : 0;
      const next = state === 'cur' ? p.goals[0] : null;
      return `<li class="step ${state}">
        <span class="node" aria-hidden="true">${state === 'done' ? ICON.check : i + 1}</span>
        <a class="step-card" href="#obiettivi">
          <span class="kicker">Fase ${i + 1} · ${esc(kicker)}</span>
          <span class="step-name">${esc(p.name)}</span>
          <span class="step-sub">${state === 'done' ? `${got.length} ${got.length === 1 ? 'carta comprata' : 'carte comprate'}` : `${p.goals.length} ${p.goals.length === 1 ? 'carta' : 'carte'} · ${eur(tot)}`}${state !== 'done' && ym ? ` · fine ${monthShort(ym)}` : ''}</span>
          ${state === 'cur' ? `<span class="bar on-white" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></span>
          ${next ? `<span class="step-next">Prossima: ${esc(next.name)}${r.eta[next.id] ? `, ${monthLabel(r.eta[next.id]).toLowerCase()}` : ''}</span>` : ''}` : ''}
        </a></li>`;
    }).join('')}</ol>
  </section>`;
}

function viewPiano() {
  const st = S();
  const t = plan.totals(st);
  const r = sim();
  const now = thisMonth();
  const done = st.deposits.some((d) => d.kind === 'mensile' && d.month === now);
  const next = plan.open(st.goals, st.settings.phases || [])[0];
  const M = monthly();
  const alt = [M, M + 100, M + 250].map((v) => ({ v, r: plan.simulate(st, now, v) }));
  const recent = [...st.deposits].sort((a, b) => (b.date || b.month).localeCompare(a.date || a.month)).slice(0, 4);
  const cv = cardsValue();
  const liquid = Math.max(0, t.bal);
  const css = getComputedStyle(document.documentElement);
  const cLiquid = css.getPropertyValue('--orange').trim() || '#F47D31';
  const cCards = css.getPropertyValue('--blue').trim() || '#2F6BEF';
  const s = streak(st);
  const monthName = monthLabel(now).split(' ')[0];

  return `<section class="hs-hero">
    <span class="sun" aria-hidden="true"></span>
    <div class="hs-top"><span class="hello">Il tuo piano</span><a class="hs-link" href="#regole">Regole</a></div>
    <p class="hs-label">Messi da parte</p>
    <p class="hs-big">${eur(t.bal)}</p>
    ${s ? `<span class="chip">${s === 1 ? '1 mese di fila' : `${s} mesi di fila`}</span>` : ''}
  </section>
  <section class="hs-sheet">
    ${M ? `<button class="pill" data-act="deposit">${done ? 'Versa ancora' : `Versa ${eur(M)} di ${monthName.toLowerCase()}`}</button>` : '<button class="pill" data-act="set-monthly">Decidi quanto versi al mese</button>'}
    <p class="hint">${M ? (done ? `${monthName} versato.` : `${monthName} non ancora versato.`) : 'Poi qui versi ogni mese.'} <button class="link-btn inline" data-act="extra">Aggiungi extra</button> · <button class="link-btn inline" data-act="out">Uscita</button></p>
  </section>
  ${firstSteps()}
  ${journey(st, r, t.bal)}

  ${next ? nextCard(next, t.bal, r) : ''}

  ${t.count ? `<section class="card">
    <div class="spread"><h2>Piano completo</h2><strong>${t.pct}%</strong></div>
    <div class="bar" role="progressbar" aria-valuenow="${t.pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${t.pct}%"></span></div>
    <div class="spread small"><span>${eur(Math.max(0, t.bal))} di ${eur(t.total)}</span><span>mancano ${eur(t.missing)}</span></div>
    <div class="spread pt">
      <div><p class="label">Fine prevista</p><p class="mid">${r.end ? monthLabel(r.end) : '—'}</p></div>
      <div class="right"><p class="label">${t.count === 1 ? '1 carta da prendere' : `${t.count} carte da prendere`}</p><p class="mid">${r.end ? inMonths(r.months) : 'Imposta il versamento'}</p></div>
    </div>
    ${r.unknown ? `<p class="note warn">${r.unknown === 1 ? '1 carta non ha un prezzo e non è contata' : `${r.unknown} carte non hanno un prezzo e non sono contate`} nella previsione.</p>` : ''}
  </section>` : ''}

  <section class="card">
    <h2>Il tuo patrimonio</h2>
    <div class="pie">
      ${donut([{ label: 'Liquidità', v: liquid, color: cLiquid }, { label: 'In carte', v: cv.v, color: cCards }])}
      <div class="grow">
        <p class="label">Totale</p><p class="mid">${eur(liquid + cv.v)}</p>
        <ul class="legend">
          <li><span class="dot" style="background:${cLiquid}"></span><span class="grow">Liquidità</span><strong>${eur(liquid)}</strong></li>
          <li><span class="dot" style="background:${cCards}"></span><span class="grow">In carte</span><strong>${eur(cv.v)}</strong></li>
        </ul>
        ${cv.unknown ? `<p class="muted small">${cv.unknown === 1 ? '1 carta senza valore' : `${cv.unknown} carte senza valore`}: <a class="link" href="#portafoglio">aggiungilo</a></p>` : ''}
      </div>
    </div>
  </section>

  ${M > 0 && r.end && t.count ? `<section class="card">
    <h2>Se versi di più</h2>
    <table class="tbl"><thead><tr><th>Al mese</th><th>Finisci</th><th class="right">Differenza</th></tr></thead><tbody>
    ${alt.map(({ v, r: x }, i) => `<tr${i === 0 ? ' class="cur"' : ''}><td>${eur(v)}${i === 0 ? ' <span class="muted small">ora</span>' : ''}</td><td>${x.end ? monthLabel(x.end) : '—'}</td><td class="right">${i === 0 ? '—' : x.end ? (monthsBetween(x.end, r.end) > 0 ? `${monthsBetween(x.end, r.end)} ${monthsBetween(x.end, r.end) === 1 ? 'mese' : 'mesi'} prima` : 'Uguale') : '—'}</td></tr>`).join('')}
    </tbody></table>
    <p class="muted small">Gli extra che aggiungi accorciano il piano allo stesso modo.</p>
  </section>` : ''}

  <section class="card">
    <div class="spread"><h2>Movimenti</h2>${st.deposits.length > 4 ? '<a class="link" href="#versamenti">Vedi tutti</a>' : ''}</div>
    ${recent.length ? `<ul class="list">${recent.map(depositRow).join('')}</ul>` : '<p class="muted">Nessun movimento ancora.</p>'}
  </section>`;
}

// ---------- Progressi ----------
function viewProgressi() {
  const st = S();
  const ins = st.deposits.filter((d) => d.kind !== 'uscita');
  const total = ins.reduce((a, d) => a + Number(d.amount || 0), 0);
  const nMonthly = st.deposits.filter((d) => d.kind === 'mensile').length;
  const t = plan.totals(st);
  const spent = st.goals.filter((g) => g.status === 'acquistata').reduce((a, g) => a + (Number(g.boughtPrice) || 0), 0);
  const whole = t.total + spent;
  const pSpent = whole > 0 ? Math.min(100, (spent / whole) * 100) : 0;
  const pSaved = whole > 0 ? Math.min(100 - pSpent, (Math.max(0, t.bal) / whole) * 100) : 0;
  const y = thisMonth().slice(0, 4);
  const months = new Set(st.deposits.filter((d) => d.kind === 'mensile').map((d) => d.month));
  const MON = ['G', 'F', 'M', 'A', 'M', 'G', 'L', 'A', 'S', 'O', 'N', 'D'];
  const cur = Number(thisMonth().slice(5, 7));
  const inYear = MON.filter((_, i) => months.has(`${y}-${String(i + 1).padStart(2, '0')}`)).length;
  const s = streak(st);
  const goal = s < 3 ? 3 : s < 6 ? 6 : s < 12 ? 12 : s < 24 ? 24 : (Math.floor(s / 12) + 1) * 12;
  const best = (() => { const ms = [...months].sort(); let b = 0; let c = 0; let prev = null; for (const m of ms) { c = prev && addMonths(prev, 1) === m ? c + 1 : 1; b = Math.max(b, c); prev = m; } return b; })();
  return `${back('#piano', 'Piano')}${header('Progressi')}
  <section class="card">
    <p class="label">Totale versato</p>
    <p class="hs-big ink">${eur(total)}</p>
    <p class="muted small">${nMonthly} ${nMonthly === 1 ? 'versamento mensile' : 'versamenti mensili'}${whole > 0 ? ` · ${Math.round(pSpent + pSaved)}% del piano` : ''}</p>
    ${whole > 0 ? `<div class="bar two on-white"><span style="width:${pSpent}%"></span><span class="soft" style="width:${pSaved}%"></span></div>
    <ul class="legend">
      <li><span class="sq"></span><span class="grow">Speso in carte</span><strong>${eur(spent)}</strong></li>
      <li><span class="sq soft"></span><span class="grow">Messi da parte</span><strong>${eur(Math.max(0, t.bal))}</strong></li>
      <li><span class="sq empty"></span><span class="grow">Mancano</span><strong>${eur(t.missing)}</strong></li>
    </ul>` : ''}
  </section>
  <section class="card">
    <div class="spread"><h2>Il tuo ${y}</h2><span class="muted small">${inYear} ${inYear === 1 ? 'mese' : 'mesi'} su 12</span></div>
    <div class="months" role="img" aria-label="Mesi versati nel ${y}: ${inYear} su 12">${MON.map((l, i) => {
      const on = months.has(`${y}-${String(i + 1).padStart(2, '0')}`);
      return `<span class="mcol"><span class="mbar${on ? ' on' : ''}"></span><span class="mlab${i + 1 === cur ? ' now' : ''}">${l}</span></span>`;
    }).join('')}</div>
    <p class="muted small">Ogni barra arancione è un mese in cui hai fatto il versamento.</p>
  </section>
  <section class="card">
    <div class="streak"><span class="streak-n">${s}</span><div><p class="strong">${s === 1 ? 'mese di fila' : 'mesi di fila'}</p><p class="muted small">${s && s >= best ? 'È il tuo record' : `Il tuo record: ${best}`}</p></div></div>
    <div class="spread small"><span class="muted">Prossimo traguardo: ${goal} mesi</span><strong>${s}/${goal}</strong></div>
    <div class="bar on-white"><span style="width:${Math.round((s / goal) * 100)}%"></span></div>
  </section>`;
}

// Full screen after the monthly deposit: a sun rising from the bottom, one action.
function celebrate(amount) {
  const st = S();
  const s = streak(st);
  const bal = plan.balance(st);
  const next = plan.open(st.goals, st.settings.phases || [])[0];
  const p = next ? plan.priceOf(next) : null;
  const can = next && p !== null && bal >= p;
  const el = document.createElement('div');
  el.className = 'done-screen';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Versamento fatto');
  el.innerHTML = `<div class="done-text"><p class="muted">Versamento fatto</p><p class="done-big">+${eur(amount)}</p>${s ? `<p class="done-streak">${s === 1 ? '1 mese di fila' : `${s} mesi di fila`}</p>` : ''}<p class="muted">Ora hai ${eur(bal)} da parte.</p></div>
  <div class="done-sun"><div class="done-actions">${can ? `<p class="strong">${esc(next.name)} è alla portata</p><a class="pill white" href="#carta-${esc(next.id)}" data-act="done-close">Vai alla carta</a>` : next ? `<p class="strong">Prossima: ${esc(next.name)}</p>` : ''}<button class="link-btn white" data-act="done-close">Chiudi</button></div></div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
}

const sumPrices = (goals) => goals.reduce((a, g) => a + (plan.priceOf(g) || 0), 0);

function nextCard(g, bal, r) {
  const p = plan.priceOf(g);
  const can = p !== null && bal >= p;
  const ym = r.eta[g.id];
  return `<section class="card">
    <h2>Prossimo acquisto</h2>
    <a class="li tap" href="#carta-${esc(g.id)}">${thumb(imgOf(g), g.name)}<div class="grow"><p class="strong">${esc(g.name)}</p><p class="muted small">${esc(g.setName || g.setCode || '')}</p><div class="badges">${rlBadge(isRl(g))}</div></div><div class="right"><p class="strong">${eur(p)}</p><p class="small ${can ? 'ok' : 'muted'}">${can ? 'Puoi comprarla ora' : p === null ? 'Senza prezzo' : `Non ancora${ym ? ' · ' + monthLabel(ym) : ''}`}</p></div></a>
  </section>`;
}

const KIND = { mensile: 'Versamento mensile', extra: 'Extra', uscita: 'Uscita' };
function depositRow(d) {
  const out = d.kind === 'uscita';
  return `<li><button class="li tap wide" data-act="edit-deposit" data-id="${esc(d.id)}"><div class="grow"><p class="strong">${KIND[d.kind] || 'Versamento'}</p><p class="muted small">${esc(d.date ? dateLabel(d.date) : monthLabel(d.month))}${d.note ? ' · ' + esc(d.note) : ''}</p></div><p class="strong${out ? ' neg' : ''}">${out ? '−' : '+'}${eur(d.amount)}</p><span class="chev">›</span></button></li>`;
}

function viewVersamenti() {
  const ds = [...S().deposits].sort((a, b) => (b.date || b.month).localeCompare(a.date || a.month));
  const tot = ds.reduce((a, d) => a + (d.kind === 'uscita' ? -1 : 1) * Number(d.amount || 0), 0);
  return `${back('#piano', 'Piano')}${header('Movimenti')}
  <section class="card"><p class="muted">Versato al netto delle uscite: <strong>${eur(tot)}</strong></p>
  ${ds.length ? `<ul class="list">${ds.map(depositRow).join('')}</ul>` : '<p class="muted">Nessun movimento.</p>'}</section>`;
}

// ---------- Obiettivi ----------
const closedKey = 'piano-closed';
const closed = (() => { try { return new Set(JSON.parse(localStorage.getItem(closedKey) || '[]')); } catch { return new Set(); } })();
const saveClosed = () => { try { localStorage.setItem(closedKey, JSON.stringify([...closed])); } catch { /* ignore */ } };

function viewObiettivi() {
  const st = S();
  const m = mk();
  const t = plan.totals(st);
  const r = sim();
  const goals = plan.open(st.goals, st.settings.phases || []);
  const reach = goals.filter((g) => { const p = plan.priceOf(g); return p !== null && p <= t.bal; }).length;
  const f = ui.goalFilter;
  const keep = (g) => (f === 'tutti' ? true : f === 'rl' ? isRl(g, m) : !isRl(g, m));
  const phases = plan.phases(st);
  const wish = plan.wishlist(st.goals).filter(keep);
  const bought = st.goals.filter((g) => g.status === 'acquistata' && keep(g));
  const section = (key, title, sub, inner, tools = '') => `<details class="card fold" data-fold="${esc(key)}"${closed.has(key) ? '' : ' open'}>
    <summary><span class="grow"><span class="h2">${esc(title)}</span><span class="muted small sub">${sub}</span></span><span class="chev fold-chev" aria-hidden="true">›</span></summary>
    ${tools}${inner}</details>`;

  return `${header('Obiettivi', '<button class="btn small-btn" data-act="new-goal">+ Aggiungi</button>')}
  <div class="tiles">
    <div class="tile"><p class="label">Carte nel piano</p><p class="mid">${goals.length}</p></div>
    <div class="tile"><p class="label">Totale</p><p class="mid">${eur(t.total)}</p></div>
    <div class="tile"><p class="label">Alla portata</p><p class="mid">${reach}</p></div>
  </div>
  ${seg('goalFilter', [['tutti', 'Tutte'], ['rl', 'Reserved List'], ['altre', 'Altre']], f)}
  ${phases.map((p) => {
    const gs = p.goals.filter(keep);
    return section(`ph-${p.n}`, p.name, `${gs.length} ${gs.length === 1 ? 'carta' : 'carte'} · ${eur(sumPrices(gs))}`,
      gs.length ? `<ul class="list">${gs.map((g) => goalRow(g, r, t.bal, m)).join('')}</ul>` : `<p class="muted small">${p.goals.length ? 'Nessuna carta con questo filtro.' : 'Fase vuota. Aggiungi carte dal Catalogo o spostale qui dalla Wishlist.'}</p>`,
      `<div class="row gap tools"><button class="btn small-btn" data-act="phase-edit" data-n="${p.n}">Rinomina</button><button class="btn small-btn" data-act="phase-move" data-n="${p.n}" data-dir="-1">↑</button><button class="btn small-btn" data-act="phase-move" data-n="${p.n}" data-dir="1">↓</button><button class="btn small-btn danger" data-act="phase-del" data-n="${p.n}">Elimina fase</button></div>`);
  }).join('')}
  <button class="btn dashed" data-act="phase-new">+ Nuova fase</button>
  ${section('wishlist', 'Wishlist', `${wish.length} ${wish.length === 1 ? 'carta' : 'carte'} · fuori dal piano, non conta nei calcoli`,
    wish.length ? `<ul class="list">${wish.map((g) => goalRow(g, r, t.bal, m)).join('')}</ul>` : '<p class="muted small">Qui metti le carte che ti piacciono ma che non hai ancora deciso dove inserire.</p>')}
  ${bought.length ? section('bought', 'Comprate col piano', `${bought.length} · ${eur(bought.reduce((a, g) => a + (Number(g.boughtPrice) || 0), 0))}`, `<ul class="list">${bought.map((g) => `<li><a class="li tap" href="#carta-${esc(g.id)}">${thumb(imgOf(g, m), g.name)}<div class="grow"><p class="strong">${esc(g.name)}</p><p class="muted small">${esc(g.setName || g.setCode || '')}</p></div><div class="right"><p class="strong">${eur(g.boughtPrice)}</p><p class="muted small">${esc(dateLabel(g.boughtDate))}</p></div></a></li>`).join('')}</ul>`) : ''}`;
}

function goalRow(g, r, bal, m) {
  const p = plan.priceOf(g);
  const wish = g.status === 'wishlist';
  const can = !wish && p !== null && bal >= p;
  const ym = r.eta[g.id];
  return `<li class="row-li"><a class="li tap grow" href="#carta-${esc(g.id)}">${thumb(imgOf(g, m), g.name)}<div class="grow"><p class="strong">${esc(g.name)}</p><p class="muted small">${esc(g.setName || g.setCode || '')}</p><div class="badges">${rlBadge(isRl(g, m))}${g.warning ? badge('Attenzione', 'warn') : ''}${isNum(g.foundPrice) ? badge('Prezzo trovato') : ''}</div></div><div class="right"><p class="strong">${eur(p)}</p><p class="small ${can ? 'ok' : 'muted'}">${wish ? '' : can ? 'Puoi comprarla' : p === null ? 'Senza prezzo' : ym ? etaText(ym) : '—'}</p></div></a><button class="icon-btn move" data-act="move-to" data-id="${esc(g.id)}" aria-label="Sposta ${esc(g.name)}" title="Sposta">⇅</button></li>`;
}

function seg(key, opts, cur) {
  return `<div class="seg" role="tablist">${opts.map(([v, l]) => `<button role="tab" aria-selected="${v === cur}" class="${v === cur ? 'on' : ''}" data-act="seg" data-key="${key}" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;
}

// ---------- Scheda carta ----------
function viewCarta(id) {
  const st = S();
  const g = store.byId('goals', id);
  if (!g) return `${back('#obiettivi', 'Obiettivi')}<section class="card"><p class="muted">Questa carta non è più nel piano.</p></section>`;
  const m = mk();
  const info = m[g.id] || {};
  const r = sim();
  const bal = plan.balance(st);
  const p = plan.priceOf(g);
  const bought = g.status === 'acquistata';
  const wish = g.status === 'wishlist';
  const can = !bought && !wish && p !== null && bal >= p;
  const phase = plan.phases(st).find((x) => x.n === (Number(g.phase) || 0));
  const ym = r.eta[g.id];
  const big = bigImgOf(g, m);
  return `${back(bought ? '#portafoglio' : '#obiettivi', bought ? 'Portafoglio' : 'Obiettivi')}
  <section class="card">
    <div class="detail">
      ${safeUrl(big) ? `<img class="card-img" src="${esc(big)}" alt="${esc(g.name)}">` : '<div class="card-img empty">Immagine non disponibile</div>'}
      <div class="grow">
        <h1 class="h1">${esc(g.name)}</h1>
        <p class="muted">${esc(info.setName || g.setName || g.setCode || 'Edizione non scelta')}${info.year ? ' · ' + esc(info.year) : ''}</p>
        <div class="badges">${rlBadge(isRl(g, m))}${bought ? badge('Acquistata', 'ok') : wish ? badge('Wishlist') : phase ? badge(phase.name) : ''}</div>
        <button class="link-btn" data-act="edition" data-id="${esc(g.id)}">Cambia edizione</button>
      </div>
    </div>
  </section>

  ${g.warning ? `<div class="box warn"><strong>Attenzione.</strong> ${esc(g.warning)}</div>` : ''}

  <section class="card">
    <h2>Prezzi</h2>
    <dl class="kv">
      <div><dt>Prezzo voluto</dt><dd>${eur(g.wantPrice)}</dd></div>
      <div><dt>Prezzo trovato</dt><dd>${isNum(g.foundPrice) ? `${eur(g.foundPrice)}<span class="muted small"> · ${esc(dateLabel(g.foundDate))}${g.foundWhere ? ' · ' + esc(g.foundWhere) : ''}</span>` : '<span class="muted">Nessuno</span>'}</dd></div>
      <div><dt>Mercato (Scryfall)</dt><dd>${info.missing ? '<span class="muted">Non trovata</span>' : isNum(info.eur) ? `${eur(info.eur)}<span class="muted small"> · oggi</span>` : '<span class="muted">Non noto</span>'}</dd></div>
      ${bought ? `<div><dt>Pagata</dt><dd>${eur(g.boughtPrice)}<span class="muted small"> · ${esc(dateLabel(g.boughtDate))}</span></dd></div>` : wish ? '<div><dt>Prevista</dt><dd><span class="muted">Nella wishlist, fuori dal piano</span></dd></div>' : `<div><dt>Prevista</dt><dd>${p === null ? '<span class="muted">Serve un prezzo</span>' : ym ? `${monthLabel(ym)} <span class="muted small">· ${inMonths(monthsBetween(thisMonth(), ym))}</span>` : '<span class="muted">Mai, col versamento attuale</span>'}</dd></div>`}
    </dl>
    <p class="muted small">Il piano usa il prezzo trovato se c’è, altrimenti quello voluto.</p>
  </section>

  ${bought || wish ? '' : can ? `<div class="box ok"><strong>Puoi comprarla ora.</strong> Hai ${eur(bal)} da parte, ti restano ${eur(bal - p)} dopo l’acquisto.</div>`
    : p !== null ? `<div class="box"><strong>Ti mancano ${eur(Math.max(0, p - Math.max(0, bal)))}</strong> per comprarla subito.</div>` : ''}

  ${g.notes ? `<section class="card"><h2>Note</h2><p>${esc(g.notes)}</p></section>` : ''}

  <div class="stack">
    ${bought ? `<button class="btn" data-act="unbuy" data-id="${esc(g.id)}">Rimetti tra gli obiettivi</button>`
    : `<button class="btn primary" data-act="buy" data-id="${esc(g.id)}">Segna come acquistata</button>
    <button class="btn" data-act="found" data-id="${esc(g.id)}">Aggiorna prezzo trovato</button>
    <button class="btn" data-act="move-to" data-id="${esc(g.id)}">${wish ? 'Metti in una fase del piano' : 'Sposta in un’altra fase o nella wishlist'}</button>
    ${wish ? '' : `<div class="row gap"><button class="btn grow" data-act="move" data-dir="-1" data-id="${esc(g.id)}">↑ Compra prima</button><button class="btn grow" data-act="move" data-dir="1" data-id="${esc(g.id)}">↓ Compra dopo</button></div>`}`}
    <button class="btn" data-act="edit-goal" data-id="${esc(g.id)}">Modifica</button>
    ${safeUrl(info.url) ? `<a class="btn ghost" href="${esc(info.url)}" target="_blank" rel="noopener">Apri su Scryfall</a>` : ''}
    <button class="btn danger ghost" data-act="del-goal" data-id="${esc(g.id)}">Elimina la carta</button>
  </div>`;
}
const back = (href, label) => `<a class="back" href="${href}">‹ ${esc(label)}</a>`;

// ---------- Catalogo ----------
let rlCache = null; let setsCache = null; let loadErr = null; let loading = '';
function statusOf(c) {
  const st = S(); const n = norm(c.name);
  if (st.owned.some((o) => norm(o.name) === n) || st.goals.some((g) => g.status === 'acquistata' && norm(g.name) === n)) return 'own';
  if (st.goals.some((g) => g.status !== 'acquistata' && norm(g.name) === n)) return 'plan';
  return null;
}
function cardRow(c) {
  const s = statusOf(c);
  const right = s === 'own' ? badge('Posseduta', 'grey') : s === 'plan' ? badge('Nel piano', 'ok') : `<button class="btn small-btn" data-act="add-card" data-card="${esc(JSON.stringify(c))}">+ Aggiungi</button>`;
  return `<li class="li">${thumb(c.thumb, c.name)}<div class="grow"><p class="strong">${esc(c.name)}</p><p class="muted small">${esc(c.setName)}${c.num ? ' · #' + esc(c.num) : ''} · ${isNum(c.eur) ? eur(c.eur) : 'prezzo non noto'}</p>${c.rl ? `<div class="badges">${rlBadge(true)}</div>` : ''}</div>${right}</li>`;
}

function viewCatalogo() {
  const q = norm(ui.q);
  const top = `${header('Catalogo')}
  <label class="search"><span class="sr">Cerca</span><input id="q" type="search" placeholder="${ui.catTab === 'rl' ? 'Cerca nella Reserved List' : 'Cerca un’espansione o una carta'}" value="${esc(ui.q)}" autocomplete="off"></label>
  ${seg('catTab', [['rl', 'Reserved List'], ['esp', 'Espansioni']], ui.catTab)}`;
  if (loadErr) return `${top}<section class="card"><p>Non riesco a raggiungere Scryfall (${esc(loadErr)}).</p><button class="btn" data-act="retry">Riprova</button></section>`;

  if (ui.catTab === 'rl') {
    if (!rlCache) { loadRl(); return `${top}<section class="card"><p class="muted">${esc(loading || 'Carico la Reserved List da Scryfall…')}</p></section>`; }
    const list = q ? rlCache.filter((c) => norm(c.name).includes(q) || norm(c.setName).includes(q)) : rlCache;
    return `${top}<p class="muted small pad">${list.length} carte${q ? ' trovate' : ' nella Reserved List'}. Prezzo: l’edizione più comune su Scryfall.</p>
    <section class="card flush"><ul class="list">${list.slice(0, 300).map(cardRow).join('')}</ul>${list.length > 300 ? '<p class="muted small pad">Scrivi nel campo di ricerca per restringere.</p>' : ''}</section>`;
  }

  if (!setsCache) { loadSets(); return `${top}<section class="card"><p class="muted">Carico le espansioni da Scryfall…</p></section>`; }
  const sets = q ? setsCache.filter((s) => norm(s.name).includes(q) || s.code === q) : setsCache;
  const byYear = new Map();
  for (const s of sets) { const y = s.date.slice(0, 4); if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(s); }
  return `${top}
  ${q.length >= 2 ? `<section class="card"><button class="btn" data-act="search-all">Cerca «${esc(ui.q)}» tra tutte le carte</button>${ui.searching ? '<p class="muted">Cerco…</p>' : ''}${ui.results ? (ui.results.length ? `<ul class="list">${ui.results.map(cardRow).join('')}</ul>` : '<p class="muted">Nessuna carta trovata.</p>') : ''}</section>` : ''}
  ${[...byYear.entries()].map(([y, ss]) => `<section class="card flush"><h2 class="pad">${y}</h2><ul class="list">${ss.map((s) => `<li><a class="li tap" href="#set-${esc(s.code)}">${safeUrl(s.icon) ? `<img class="set-icon" src="${esc(s.icon)}" alt="" loading="lazy">` : ''}<div class="grow"><p class="strong">${esc(s.name)}</p><p class="muted small">${esc(s.code.toUpperCase())} · ${esc(dateLabel(s.date))}</p></div>${badge(String(s.count), 'grey')}<span class="chev">›</span></a></li>`).join('')}</ul></section>`).join('') || '<section class="card"><p class="muted">Nessuna espansione con questo nome.</p></section>'}`;
}
async function loadRl() {
  if (loading) return;
  loading = 'Carico la Reserved List da Scryfall…';
  try { rlCache = await scry.reservedList((n, tot) => { loading = `Carico la Reserved List da Scryfall… ${n}${tot ? ' di ' + tot : ''}`; if (route() === 'catalogo') softRender(); }); loadErr = null; } catch (e) { loadErr = e.message; }
  loading = ''; render();
}
async function loadSets() {
  if (loading) return;
  loading = 'sets';
  try { setsCache = await scry.sets(); loadErr = null; } catch (e) { loadErr = e.message; }
  loading = ''; render();
}
const setState = {};
function viewSet(code) {
  const s = (setsCache || []).find((x) => x.code === code);
  const name = s ? s.name : code.toUpperCase();
  const cards = setState[code];
  if (!cards) {
    if (!setState['loading:' + code]) {
      setState['loading:' + code] = true;
      scry.setCards(code).then((c) => { setState[code] = c; }).catch((e) => { setState[code] = { error: e.message }; }).finally(() => { delete setState['loading:' + code]; render(); });
    }
    return `${back('#catalogo', 'Espansioni')}${header(name)}<section class="card"><p class="muted">Carico le carte da Scryfall…</p></section>`;
  }
  if (cards.error) return `${back('#catalogo', 'Espansioni')}${header(name)}<section class="card"><p>Non riesco a caricare le carte (${esc(cards.error)}).</p></section>`;
  const q = norm(ui.q);
  const list = q ? cards.filter((c) => norm(c.name).includes(q)) : cards;
  return `${back('#catalogo', 'Espansioni')}${header(name)}
  <p class="muted small pad">${s ? esc(dateLabel(s.date)) + ' · ' : ''}${cards.length} carte${cards.some((c) => c.rl) ? ` · ${cards.filter((c) => c.rl).length} nella Reserved List` : ''}</p>
  <section class="card flush"><ul class="list">${list.map(cardRow).join('')}</ul></section>`;
}

// ---------- Portafoglio ----------
function viewPortafoglio() {
  const st = S();
  const m = mk();
  const bought = st.goals.filter((g) => g.status === 'acquistata');
  const owned = [...st.owned].sort((a, b) => a.name.localeCompare(b.name));
  const nCards = owned.reduce((a, o) => a + (Number(o.qty) || 1), 0) + bought.length;
  const nRl = owned.filter((o) => o.rl).reduce((a, o) => a + (Number(o.qty) || 1), 0) + bought.filter((g) => isRl(g, m)).length;
  const cv = cardsValue();
  const valOf = (o) => (isNum(o.value) ? { v: Number(o.value), est: false } : m[o.id] && isNum(m[o.id].eur) ? { v: m[o.id].eur, est: true } : null);
  return `${header('Portafoglio', '<button class="btn small-btn" data-act="new-owned">+ Aggiungi</button>')}
  <div class="tiles">
    <div class="tile"><p class="label">Carte</p><p class="mid">${nCards}</p></div>
    <div class="tile"><p class="label">Reserved List</p><p class="mid">${nRl}</p></div>
    <div class="tile"><p class="label">Valore</p><p class="mid">${eur(cv.v)}</p></div>
  </div>
  ${bought.length ? `<section class="card"><h2>Comprate col piano</h2><ul class="list">${bought.map((g) => `<li><a class="li tap" href="#carta-${esc(g.id)}">${thumb(imgOf(g, m), g.name)}<div class="grow"><p class="strong">${esc(g.name)}</p><p class="muted small">${esc(g.setName || g.setCode || '')}</p><div class="badges">${rlBadge(isRl(g, m))}</div></div><div class="right"><p class="strong">${eur(g.boughtPrice)}</p><p class="muted small">${esc(dateLabel(g.boughtDate))}</p></div></a></li>`).join('')}</ul></section>` : ''}
  <section class="card"><h2>Già acquistate</h2><p class="muted small">Prese prima del piano: non tolgono soldi dal fondo. Il valore serve solo per il grafico del patrimonio; se non lo scrivi uso il prezzo di Scryfall.</p>
  ${owned.length ? `<ul class="list">${owned.map((o) => `<li class="li">${thumb(o.thumb, o.name)}<div class="grow"><p class="strong">${esc(o.name)}${Number(o.qty) > 1 ? ` <span class="muted">× ${Number(o.qty)}</span>` : ''}</p><p class="muted small">${esc(o.setName || '')}${o.note ? ' · ' + esc(o.note) : ''}</p><div class="badges">${rlBadge(o.rl)}${badge('Già acquistata', 'grey')}</div></div><div class="right"><p class="strong">${(() => { const v = valOf(o); return v ? eur(v.v * (Number(o.qty) || 1)) : '—'; })()}</p><p class="muted small">${(() => { const v = valOf(o); return v ? (v.est ? 'stima Scryfall' : 'tuo valore') : 'senza valore'; })()}</p></div><button class="icon-btn" data-act="edit-owned" data-id="${esc(o.id)}" aria-label="Modifica">✎</button></li>`).join('')}</ul>` : '<p class="muted">Nessuna carta.</p>'}
  </section>`;
}

// ---------- Regole (settings) ----------
function viewRegole() {
  const st = S();
  const cfg = sync.config() || {};
  const linked = sync.configured();
  const phases = st.settings.phases || [];
  return `${back('#piano', 'Piano')}${header('Regole')}
  <section class="card"><h2>Versamento mensile</h2>
    <form class="form" data-form="monthly"><label>Quanto metti da parte ogni mese<input name="monthly" inputmode="decimal" value="${esc(isNum(st.settings.monthly) ? String(st.settings.monthly).replace('.', ',') : '')}" placeholder="500"></label><button class="btn primary">Salva</button></form>
    <p class="muted small">La previsione compra le carte nell’ordine delle fasi, appena i soldi messi da parte bastano.</p>
  </section>
  <section class="card"><h2>Fasi</h2>
    ${phases.length ? `<ol class="plain">${phases.map((p) => `<li>${esc(p.name)}</li>`).join('')}</ol>` : '<p class="muted">Nessuna fase ancora.</p>'}
    <p class="muted small">Le fasi si creano, rinominano, spostano ed eliminano nella pagina Obiettivi.</p>
    <a class="btn" href="#obiettivi">Vai agli obiettivi</a>
  </section>
  <section class="card"><h2>Archivio privato</h2>
    ${linked ? `<p>Collegato a <strong>${esc(cfg.owner)}/${esc(cfg.repo)}</strong>, file <code>piano.json</code>.</p><p class="muted small">${cfg.lastSync ? 'Ultima sincronizzazione: ' + esc(new Date(cfg.lastSync).toLocaleString('it-IT')) : 'Mai sincronizzato.'}</p>
    <div class="row gap"><button class="btn primary" data-act="sync">Sincronizza ora</button><button class="btn ghost" data-act="unlink">Scollega</button></div>`
    : `<p class="muted small">Il piano si salva in questo browser. Collega il tuo repository privato per averlo su tutti i dispositivi. Il token resta solo in questo browser.</p>
    <form class="form" data-form="link"><label>Utente GitHub<input name="owner" value="${esc(cfg.owner || guessOwner())}" autocapitalize="off" autocomplete="off"></label><label>Repository privato<input name="repo" value="${esc(cfg.repo || 'collezioni-dati')}" autocapitalize="off" autocomplete="off"></label><label>Token<input name="token" type="password" autocomplete="off" placeholder="github_pat_…"></label><button class="btn primary">Collega</button></form>`}
  </section>
  <section class="card"><h2>Copia di sicurezza</h2><button class="btn" data-act="export">Scarica il piano (JSON)</button><button class="btn ghost" data-act="refresh-prices">Aggiorna i prezzi di mercato</button></section>
  <section class="card"><h2>Ricomincia da zero</h2><p class="muted small">Cancella obiettivi, fasi, movimenti e portafoglio, qui e nell’archivio privato.</p><button class="btn danger ghost" data-act="wipe">Cancella tutti i dati</button></section>`;
}
const guessOwner = () => { const m = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname); return m ? m[1] : ''; };

// ---------- sheets (forms that slide up) ----------
function openSheet(title, body, onSubmit) {
  $sheet.innerHTML = `<div class="backdrop" data-act="close"></div><div class="panel" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="spread"><h2>${esc(title)}</h2><button class="icon-btn" data-act="close" aria-label="Chiudi">×</button></div>${body}</div>`;
  $sheet.hidden = false;
  const form = $sheet.querySelector('form');
  if (form) {
    form.addEventListener('submit', (e) => { e.preventDefault(); const ok = onSubmit(Object.fromEntries(new FormData(form)), e.submitter); if (ok !== false) closeSheet(); });
    const first = form.querySelector('input:not([type=hidden]),select'); if (first) setTimeout(() => first.focus(), 50);
  }
}
function closeSheet() { $sheet.hidden = true; $sheet.innerHTML = ''; }

const KIND_TITLE = { mensile: 'Versa il mese', extra: 'Aggiungi extra', uscita: 'Registra un’uscita' };
function depositSheet(kind, d = null) {
  const M = monthly();
  const amount = d ? d.amount : kind === 'mensile' ? M : '';
  openSheet(d ? 'Modifica movimento' : KIND_TITLE[kind], `<form class="form">
    ${d ? `<label>Tipo<select name="kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}"${k === d.kind ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
    <label>Importo<input name="amount" inputmode="decimal" required value="${isNum(amount) && amount !== '' ? esc(String(amount).replace('.', ',')) : ''}" placeholder="0"></label>
    <label>Data<input name="date" type="date" value="${esc(d ? (d.date || d.month + '-01') : today())}" required></label>
    <label>Nota (facoltativa)<input name="note" value="${esc(d && d.note ? d.note : '')}" placeholder="${kind === 'extra' ? 'Es. vendita doppioni, saldo iniziale' : kind === 'uscita' ? 'Es. spesi per altro' : ''}"></label>
    ${kind === 'uscita' && !d ? '<p class="muted small">Un’uscita toglie soldi dal fondo. Per le carte del piano usa “Segna come acquistata”.</p>' : ''}
    <button class="btn primary" name="go" value="save">${d ? 'Salva' : kind === 'uscita' ? 'Registra l’uscita' : kind === 'extra' ? 'Aggiungi l’extra' : 'Aggiungi il versamento'}</button>
    ${d ? '<button class="btn danger ghost" name="go" value="del">Elimina il movimento</button>' : ''}</form>`, (v, btn) => {
    if (d && btn && btn.value === 'del') { store.remove('deposits', d.id); toast('Movimento eliminato.'); return; }
    const n = parseEuro(v.amount);
    if (!n || n <= 0) { toast('Scrivi un importo valido.'); return false; }
    const k = v.kind || kind;
    store.put('deposits', { ...(d || { id: uid('DEP') }), kind: k, amount: n, date: v.date, month: v.date.slice(0, 7), note: v.note.trim() || null });
    if (!d && k === 'mensile') { setTimeout(() => celebrate(n), 50); return; }
    toast(d ? 'Movimento salvato.' : k === 'uscita' ? `Uscita di ${eur(n)} registrata.` : `${eur(n)} messi da parte.`);
  });
}

function monthlySheet() {
  const st = S();
  openSheet('Versamento mensile', `<form class="form"><label>Quanto metti da parte ogni mese<input name="monthly" inputmode="decimal" value="${esc(isNum(st.settings.monthly) ? String(st.settings.monthly).replace('.', ',') : '')}" placeholder="Es. 500"></label><p class="muted small">La previsione aggiunge questa cifra ogni mese e compra le carte nell’ordine delle fasi, appena i soldi bastano.</p><button class="btn primary">Salva</button></form>`, (v) => {
    const n = parseEuro(v.monthly); if (n === null || n < 0) { toast('Scrivi un importo valido.'); return false; }
    store.setSetting('monthly', n); toast('Versamento mensile salvato.');
  });
}

// Where a card goes: one of the phases, a new phase, or the wishlist (outside the plan).
function phaseSelect(cur) {
  const ph = S().settings.phases || [];
  const sel = cur === 'wishlist' ? 'wishlist' : ph.some((p) => p.n === Number(cur)) ? String(cur) : ph.length ? String(ph[ph.length - 1].n) : 'new';
  return `<label>Dove la metti<select name="phase">${ph.map((p) => `<option value="${p.n}"${sel === String(p.n) ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}<option value="wishlist"${sel === 'wishlist' ? ' selected' : ''}>Wishlist (fuori dal piano)</option><option value="new"${sel === 'new' ? ' selected' : ''}>Nuova fase…</option></select></label><label class="newphase">Nome della nuova fase<input name="phaseName" placeholder="Es. Fase ${ph.length + 1}"></label>`;
}
function wirePhaseSelect() {
  const sel = $sheet.querySelector('select[name=phase]'); const np = $sheet.querySelector('.newphase');
  if (!sel || !np) return;
  const upd = () => { np.hidden = sel.value !== 'new'; }; sel.addEventListener('change', upd); upd();
}
function newPhase(name) {
  const ph = [...(S().settings.phases || [])];
  const n = ph.reduce((a, p) => Math.max(a, p.n), 0) + 1;
  ph.push({ n, name: (name || '').trim() || `Fase ${ph.length + 1}` });
  store.setSetting('phases', ph);
  return n;
}
// Returns the fields to merge into a goal for the chosen place.
function placeFrom(v, g = null) {
  if (v.phase === 'wishlist') return { status: 'wishlist', phase: null };
  const phase = v.phase === 'new' ? newPhase(v.phaseName) : Number(v.phase);
  const same = g && g.status !== 'wishlist' && Number(g.phase) === phase;
  return { status: 'obiettivo', phase, order: same ? g.order : nextOrder(phase) };
}
const nextOrder = (phase) => S().goals.filter((g) => Number(g.phase) === phase).reduce((a, g) => Math.max(a, Number(g.order) || 0), 0) + 1;

function addCardSheet(c) {
  openSheet(c.name, `<p class="muted small">${esc(c.setName)} · mercato ${isNum(c.eur) ? eur(c.eur) : 'non noto'}${c.rl ? ' · Reserved List' : ''}</p>
  <form class="form">
    <label>Prezzo che vuoi pagare<input name="price" inputmode="decimal" value="${isNum(c.eur) ? esc(String(Math.round(c.eur))) : ''}" placeholder="Es. 450"></label>
    ${phaseSelect(null)}
    <button class="btn primary" name="go" value="plan">Aggiungi</button>
    <button class="btn" name="go" value="own">Ce l’ho già (portafoglio)</button>
  </form>`, (v, btn) => {
    if (btn && btn.value === 'own') {
      store.put('owned', { id: uid('OWN'), name: c.name, setName: c.setName, setCode: c.set, scryfallId: c.id, thumb: c.thumb, rl: c.rl, qty: 1, value: null, source: 'prima del piano' });
      toast(`${c.name} è nel portafoglio.`); refreshPrices(); return;
    }
    const place = placeFrom(v);
    store.put('goals', { id: uid('G'), name: c.name, setName: c.setName, setCode: c.set, scryfallId: c.id, thumb: c.thumb, img: c.img, rl: c.rl, wantPrice: parseEuro(v.price), ...place });
    toast(place.status === 'wishlist' ? `${c.name} è nella wishlist.` : `${c.name} aggiunta al piano.`);
  });
  wirePhaseSelect();
}

// A card typed by hand, for when Scryfall is not reachable or the card is unusual.
function newGoalSheet() {
  openSheet('Aggiungi una carta', `<a class="btn" href="#catalogo" data-act="close-go">Cerca nel catalogo (Reserved List ed espansioni)</a>
  <p class="muted small">Oppure scrivila a mano:</p>
  <form class="form">
    <label>Nome<input name="name" required placeholder="Es. Bayou"></label>
    <label>Edizione (facoltativa)<input name="set" placeholder="Es. Revised"></label>
    <label>Prezzo che vuoi pagare<input name="price" inputmode="decimal" placeholder="Es. 500"></label>
    <label class="check-row"><input type="checkbox" name="rl"> È nella Reserved List</label>
    ${phaseSelect(null)}
    <button class="btn primary">Aggiungi</button></form>`, (v) => {
    const place = placeFrom(v);
    store.put('goals', { id: uid('G'), name: v.name.trim(), setName: v.set.trim() || null, setCode: null, rl: !!v.rl, wantPrice: parseEuro(v.price), ...place });
    toast(`${v.name.trim()} aggiunta.`);
  });
  wirePhaseSelect();
}

function moveToSheet(g) {
  const ph = S().settings.phases || [];
  const cur = g.status === 'wishlist' ? 'wishlist' : String(g.phase);
  const opt = (val, label) => `<li><button class="li tap wide" data-act="place" data-id="${esc(g.id)}" data-place="${esc(val)}"><span class="grow strong">${esc(label)}</span>${val === cur ? badge('Ora qui', 'ok') : '<span class="chev">›</span>'}</button></li>`;
  openSheet(`Sposta ${g.name}`, `<ul class="list">${ph.map((p) => opt(String(p.n), p.name)).join('')}${opt('wishlist', 'Wishlist (fuori dal piano)')}</ul>
  <form class="form"><label>Oppure in una nuova fase<input name="phaseName" placeholder="Es. Fase ${ph.length + 1}"></label><button class="btn">Crea la fase e spostala</button></form>`, (v) => {
    store.put('goals', { ...g, ...placeFrom({ phase: 'new', phaseName: v.phaseName }, g) });
    toast('Spostata.');
  });
}

function phaseNameSheet(p) {
  openSheet(p ? 'Rinomina la fase' : 'Nuova fase', `<form class="form"><label>Nome<input name="name" required value="${esc(p ? p.name : '')}" placeholder="Es. Base nera"></label><button class="btn primary">${p ? 'Salva' : 'Crea la fase'}</button></form>`, (v) => {
    if (!p) { newPhase(v.name); toast('Fase creata.'); return; }
    store.setSetting('phases', (S().settings.phases || []).map((x) => (x.n === p.n ? { ...x, name: v.name.trim() || x.name } : x)));
  });
}

function phaseDelete(p) {
  const n = S().goals.filter((g) => g.status === 'obiettivo' && Number(g.phase) === p.n).length;
  confirmSheet('Elimina la fase', n ? `Elimino “${p.name}”? Le sue ${n === 1 ? 'carta va' : `${n} carte vanno`} nella wishlist, non si perde niente.` : `Elimino “${p.name}”?`, 'Elimina la fase', () => {
    for (const g of S().goals.filter((x) => x.status === 'obiettivo' && Number(x.phase) === p.n)) store.put('goals', { ...g, status: 'wishlist', phase: null });
    store.setSetting('phases', (S().settings.phases || []).filter((x) => x.n !== p.n));
  });
}

function phaseMove(n, dir) {
  const ph = [...(S().settings.phases || [])];
  const i = ph.findIndex((p) => p.n === n); const j = i + dir;
  if (i < 0 || j < 0 || j >= ph.length) return;
  [ph[i], ph[j]] = [ph[j], ph[i]];
  store.setSetting('phases', ph);
}

function editGoalSheet(g) {
  openSheet('Modifica', `<form class="form">
    <label>Nome<input name="name" value="${esc(g.name)}" required></label>
    <label>Prezzo che vuoi pagare<input name="want" inputmode="decimal" value="${isNum(g.wantPrice) ? esc(String(g.wantPrice).replace('.', ',')) : ''}"></label>
    <label>Edizione<input name="set" value="${esc(g.setName || '')}"></label>
    <label class="check-row"><input type="checkbox" name="rl"${g.rl ? ' checked' : ''}> È nella Reserved List</label>
    ${g.status === 'acquistata' ? '' : phaseSelect(g.status === 'wishlist' ? 'wishlist' : g.phase)}
    <label>Avviso (facoltativo)<input name="warning" value="${esc(g.warning || '')}"></label>
    <label>Note<textarea name="notes" rows="3">${esc(g.notes || '')}</textarea></label>
    <button class="btn primary">Salva</button></form>`, (v) => {
    const place = g.status === 'acquistata' ? {} : placeFrom(v, g);
    store.put('goals', { ...g, ...place, name: v.name.trim() || g.name, setName: v.set.trim() || null, rl: !!v.rl, wantPrice: parseEuro(v.want), warning: v.warning.trim() || null, notes: v.notes.trim() || null });
  });
  wirePhaseSelect();
}

function foundSheet(g) {
  openSheet('Prezzo trovato', `<form class="form">
    <label>Prezzo<input name="price" inputmode="decimal" value="${isNum(g.foundPrice) ? esc(String(g.foundPrice).replace('.', ',')) : ''}" placeholder="Lascia vuoto per toglierlo"></label>
    <label>Dove (facoltativo)<input name="where" value="${esc(g.foundWhere || '')}" placeholder="Es. Cardmarket, fiera di Novegro"></label>
    <button class="btn primary">Salva</button></form>`, (v) => {
    const p = parseEuro(v.price);
    store.put('goals', { ...g, foundPrice: p, foundDate: p === null ? null : today(), foundWhere: p === null ? null : (v.where.trim() || null) });
  });
}

function buySheet(g) {
  const p = plan.priceOf(g);
  openSheet('Segna come acquistata', `<form class="form">
    <label>Quanto l’hai pagata<input name="price" inputmode="decimal" required value="${isNum(p) ? esc(String(p).replace('.', ',')) : ''}"></label>
    <label>Data<input name="date" type="date" value="${today()}" required></label>
    <p class="muted small">L’importo esce dai soldi messi da parte.</p>
    <button class="btn primary">Conferma l’acquisto</button></form>`, (v) => {
    const paid = parseEuro(v.price);
    if (paid === null) { toast('Scrivi quanto l’hai pagata.'); return false; }
    store.put('goals', { ...g, status: 'acquistata', boughtPrice: paid, boughtDate: v.date });
    toast(`${g.name} comprata. Complimenti!`);
  });
}

function confirmSheet(title, text, label, fn) {
  openSheet(title, `<form class="form"><p>${esc(text)}</p><button class="btn danger">${esc(label)}</button><button type="button" class="btn ghost" data-act="close">Annulla</button></form>`, fn);
}

async function editionSheet(g) {
  openSheet('Scegli l’edizione', '<p class="muted">Carico le edizioni da Scryfall…</p>');
  let eds;
  try { eds = await scry.editions(g.name); } catch (e) { $sheet.querySelector('.panel p').textContent = `Non riesco a raggiungere Scryfall (${e.message}).`; return; }
  if ($sheet.hidden) return;
  const panel = $sheet.querySelector('.panel');
  panel.querySelector('p').remove();
  panel.insertAdjacentHTML('beforeend', eds.length ? `<p class="muted small">Bordo oro (World Championship) e carte giganti sono escluse.</p><ul class="list">${eds.map((c) => `<li><button class="li tap wide" data-act="pick-ed" data-id="${esc(g.id)}" data-card="${esc(JSON.stringify(c))}">${thumb(c.thumb, c.name)}<div class="grow"><p class="strong">${esc(c.setName)}</p><p class="muted small">${esc(c.year)} · #${esc(c.num)}${c.lang && c.lang !== 'en' ? ' · ' + esc(c.lang.toUpperCase()) : ''}</p></div><p class="strong">${isNum(c.eur) ? eur(c.eur) : '—'}</p></button></li>`).join('')}</ul>` : '<p class="muted">Nessuna edizione trovata con questo nome.</p>');
}

function ownedSheet(o) {
  const est = mk()[o.id];
  openSheet(o.name || 'Carta posseduta', `<form class="form">
    <label>Nome<input name="name" required value="${esc(o.name || '')}"></label>
    <label>Edizione<input name="set" value="${esc(o.setName || '')}"></label>
    <label class="check-row"><input type="checkbox" name="rl"${o.rl ? ' checked' : ''}> È nella Reserved List</label>
    <label>Valore di una copia (facoltativo)<input name="value" inputmode="decimal" value="${isNum(o.value) ? esc(String(o.value).replace('.', ',')) : ''}" placeholder="${est && isNum(est.eur) ? 'Scryfall: ' + esc(eur(est.eur)) : 'Es. 300'}"></label>
    <label>Quante copie<input name="qty" inputmode="numeric" value="${esc(String(o.qty || 1))}"></label>
    <label>Nota<input name="note" value="${esc(o.note || '')}"></label>
    <button class="btn primary" name="go" value="save">Salva</button>
    <button class="btn danger ghost" name="go" value="del">Togli dal portafoglio</button></form>`, (v, btn) => {
    if (btn && btn.value === 'del') { store.remove('owned', o.id); return; }
    if (!o.id) o = { ...o, id: uid('OWN'), source: 'prima del piano' };
    store.put('owned', { ...o, name: v.name.trim(), setName: v.set.trim() || null, rl: !!v.rl, value: parseEuro(v.value), qty: Math.max(1, parseInt(v.qty, 10) || 1), note: v.note.trim() || null });
  });
  if (!o.id) { const del = $sheet.querySelector('button[value=del]'); if (del) del.remove(); }
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  const g = id ? store.byId('goals', id) : null;
  switch (act) {
    case 'close': e.preventDefault(); closeSheet(); break;
    case 'deposit': depositSheet('mensile'); break;
    case 'extra': depositSheet('extra'); break;
    case 'out': depositSheet('uscita'); break;
    case 'edit-deposit': { const d = store.byId('deposits', id); if (d) depositSheet(d.kind, d); break; }
    case 'set-monthly': monthlySheet(); break;
    case 'close-go': closeSheet(); break;
    case 'done-close': { const ds = document.querySelector('.done-screen'); if (ds) ds.remove(); break; }
    case 'new-goal': newGoalSheet(); break;
    case 'new-owned': ownedSheet({ name: '', qty: 1, rl: false }); break;
    case 'move-to': if (g) moveToSheet(g); break;
    case 'place': if (g) { store.put('goals', { ...g, ...placeFrom({ phase: el.dataset.place }, g) }); closeSheet(); toast('Spostata.'); } break;
    case 'phases': case 'phase-new': phaseNameSheet(null); break;
    case 'phase-edit': { const p = (S().settings.phases || []).find((x) => x.n === Number(el.dataset.n)); if (p) phaseNameSheet(p); break; }
    case 'phase-del': { const p = (S().settings.phases || []).find((x) => x.n === Number(el.dataset.n)); if (p) phaseDelete(p); break; }
    case 'phase-move': phaseMove(Number(el.dataset.n), Number(el.dataset.dir)); break;
    case 'wipe': confirmSheet('Cancella tutti i dati', 'Cancello obiettivi, fasi, movimenti e portafoglio? Non si può annullare (ti conviene prima scaricare la copia di sicurezza).', 'Cancella tutto', wipeAll); break;
    case 'seg': ui[el.dataset.key] = el.dataset.v; ui.results = null; render(); break;
    case 'add-card': addCardSheet(JSON.parse(el.dataset.card)); break;
    case 'buy': if (g) buySheet(g); break;
    case 'unbuy': if (g) confirmSheet('Rimetti tra gli obiettivi', `Riporto ${g.name} tra le carte da comprare? I ${eur(g.boughtPrice)} pagati tornano tra i soldi messi da parte.`, 'Rimetti', () => store.put('goals', { ...g, status: 'obiettivo', boughtPrice: null, boughtDate: null })); break;
    case 'found': if (g) foundSheet(g); break;
    case 'edit-goal': if (g) editGoalSheet(g); break;
    case 'del-goal': if (g) confirmSheet('Elimina la carta', `Elimino ${g.name}? Se vuoi solo tenerla da parte, spostala nella wishlist.`, 'Elimina', () => { store.remove('goals', id); location.hash = '#obiettivi'; }); break;
    case 'move': if (g) moveGoal(g, Number(el.dataset.dir)); break;
    case 'edition': if (g) editionSheet(g); break;
    case 'pick-ed': { const c = JSON.parse(el.dataset.card); if (g) { store.put('goals', { ...g, setName: c.setName, setCode: c.set, scryfallId: c.id, thumb: c.thumb, img: c.img, rl: c.rl }); scry.forgetMarket(g.id); closeSheet(); refreshPrices(); } break; }
    case 'edit-owned': { const o = store.byId('owned', id); if (o) ownedSheet(o); break; }
    case 'search-all': runSearch(); break;
    case 'retry': loadErr = null; rlCache = null; setsCache = null; render(); break;
    case 'sync': doSync(true); break;
    case 'unlink': sync.clearConfig(); render(); break;
    case 'export': download(`piano-${today()}.json`, JSON.stringify(store.exportAll(), null, 1)); break;
    case 'refresh-prices': refreshPrices(true).then(() => toast('Prezzi aggiornati.')); break;
    default: break;
  }
});

document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  const v = Object.fromEntries(new FormData(f));
  if (f.dataset.form === 'monthly') {
    const n = parseEuro(v.monthly); if (n === null || n < 0) { toast('Scrivi un importo valido.'); return; }
    store.setSetting('monthly', n); toast('Versamento mensile salvato.');
  } else if (f.dataset.form === 'link') {
    if (!v.owner || !v.repo || !v.token) { toast('Servono utente, repository e token.'); return; }
    sync.saveConfig({ ...(sync.config() || {}), owner: v.owner.trim(), repo: v.repo.trim(), token: v.token.trim(), branch: 'main' });
    doSync(true);
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id !== 'q') return;
  ui.q = e.target.value; ui.results = null;
  clearTimeout(ui.t); ui.t = setTimeout(() => softRender(true), 150);
});
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!(d instanceof HTMLDetailsElement) || !d.dataset.fold) return;
  if (d.open) closed.delete(d.dataset.fold); else closed.add(d.dataset.fold);
  saveClosed();
}, true);

function wipeAll() {
  const st = S();
  for (const c of store.COLLECTIONS) for (const r of [...st[c]]) store.remove(c, r.id);
  store.setSetting('monthly', null);
  store.setSetting('phases', []);
  toast('Dati cancellati. Si riparte da zero.');
  location.hash = '#piano';
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$sheet.hidden) closeSheet(); });

function moveGoal(g, dir) {
  const same = plan.open(S().goals, S().settings.phases || []).filter((x) => (Number(x.phase) || 0) === (Number(g.phase) || 0));
  same.forEach((x, i) => { x._o = i; });
  const i = same.findIndex((x) => x.id === g.id);
  const j = i + dir;
  if (j < 0 || j >= same.length) { toast(dir < 0 ? 'È già la prima della fase.' : 'È già l’ultima della fase.'); return; }
  [same[i], same[j]] = [same[j], same[i]];
  same.forEach((x, k) => { delete x._o; if (Number(x.order) !== k + 1) store.put('goals', { ...x, order: k + 1 }); });
  toast(dir < 0 ? 'Spostata prima.' : 'Spostata dopo.');
}

async function runSearch() {
  ui.searching = true; ui.results = null; render();
  try { ui.results = await scry.search(ui.q); } catch (e) { toast(e.message); ui.results = []; }
  ui.searching = false; render();
}

async function refreshPrices(force = false) {
  const items = [...S().goals, ...S().owned].filter((x) => x.name);
  if (!items.length) return;
  try { const { changed } = await scry.refreshMarket(items, force); if (changed) render(); } catch { /* offline: keep last prices */ }
}

async function doSync(loud) {
  if (!sync.configured()) return;
  setSyncDot('busy');
  try { await sync.syncNow(); setSyncDot('ok'); if (loud) toast('Piano sincronizzato.'); refreshPrices(); } catch (e) { setSyncDot('err'); if (loud) toast(e.message); }
  render();
}
function setSyncDot(s) { document.documentElement.dataset.sync = s; }

// ---------- routing and render ----------
const route = () => (location.hash || '#piano').slice(1);
function tabOf(r) {
  if (r.startsWith('carta-')) { const g = store.byId('goals', r.slice(6)); return g && g.status === 'acquistata' ? 'portafoglio' : 'obiettivi'; }
  if (r.startsWith('set-')) return 'catalogo';
  if (r === 'regole' || r === 'versamenti' || r === 'progressi') return 'piano';
  return TABS.some(([k]) => k === r) ? r : 'piano';
}
function viewFor(r) {
  if (r.startsWith('carta-')) return viewCarta(r.slice(6));
  if (r.startsWith('set-')) return viewSet(r.slice(4));
  return ({ piano: viewPiano, obiettivi: viewObiettivi, catalogo: viewCatalogo, portafoglio: viewPortafoglio, regole: viewRegole, versamenti: viewVersamenti, progressi: viewProgressi }[r] || viewPiano)();
}
let lastRoute = null;
function render() {
  const r = route();
  const tab = tabOf(r);
  $nav.innerHTML = TABS.map(([k, l]) => `<a href="#${k}" class="${k === tab ? 'on' : ''}"${k === tab ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="${k === tab ? 2.2 : 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NAV_ICON[k]}</svg><span>${l}</span></a>`).join('');
  const focusQ = document.activeElement && document.activeElement.id === 'q';
  const pos = focusQ ? document.activeElement.selectionStart : null;
  $app.innerHTML = viewFor(r);
  if (r !== lastRoute) window.scrollTo(0, 0);
  lastRoute = r;
  if (focusQ) { const q = document.getElementById('q'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch { /* ignore */ } } }
}
// Re-render while typing without losing the cursor.
function softRender() { render(); }

window.addEventListener('hashchange', () => { if (!route().startsWith('set-') && route() !== 'catalogo') { ui.q = ''; ui.results = null; } closeSheet(); render(); });

store.onChange((_s, meta) => { render(); if (!meta.fromSync) sync.scheduleSync((err) => setSyncDot(err ? 'err' : 'ok')); });

(async function start() {
  await store.load();
  render();
  if (sync.configured()) doSync(false); else refreshPrices();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();

import * as store from './store.js';
import * as sync from './sync.js';
import { searchMagic, searchYugioh, isJapaneseOcgCode, lookupMagicByCode, lookupYugiohByName } from './api.js';
import { esc, eur, isNum, sum, today, addDays, monthName, monShort, dateLabel, uid, toCSV, download, toast, pad2, safeUrl } from './util.js';

const app = document.getElementById('app');
const nav = document.getElementById('nav');
const sheet = document.getElementById('sheet');

// ---------------------------------------------------------------- UI state (per device)
const ui = { cat: 'tutte', view: 'galleria', showChecklist: false, q: '', month: today().slice(0, 7), period: null, showArchive: false, showPastFairs: false, showLots: false, country: 'Tutti', showChecks: false };
try { Object.assign(ui, JSON.parse(localStorage.getItem('collezioni-ui') || '{}'), { month: today().slice(0, 7), q: '' }); } catch { /* ignore */ }
const saveUi = () => { try { localStorage.setItem('collezioni-ui', JSON.stringify({ cat: ui.cat, view: ui.view, showChecklist: ui.showChecklist, period: ui.period })); } catch { /* ignore */ } };

// ---------------------------------------------------------------- vocab
const STATUS = { posseduta: ['Posseduta', '●'], da_verificare: ['Da verificare', '◌'], non_posseduta: ['Non posseduta', '○'] };
const WISH = {
  idea: ['Idea', '○'], mipiace: ['Mi piace e basta', '○'], attesa: ['In attesa', '○'], rivedere: ['Da rivedere', '●'],
  pronto: ['Deciso', '●'], acquistato: ['Acquistato', '●'], archiviato: ['Archiviato', '◌'],
};
const DEFAULT_SPEND = [{ id: 'collezione', name: 'Collezione' }, { id: 'gioco', name: 'Gioco' }, { id: 'aperture', name: 'Aperture' }, { id: 'accessori', name: 'Accessori' }];
const CONDITIONS = ['', 'Mint', 'Near Mint', 'EX+', 'EX', 'Circa EX', 'Good', 'Light Played', 'Played', 'Poor'];
const PERIODS = [['mese', 'Mese'], ['trimestre', 'Trimestre'], ['anno', 'Anno']];
const MONTHS_IN = { mese: 1, trimestre: 3, anno: 12 };
const tag = ([label, dot], cls = '') => `<span class="tag ${cls}">[${dot} ${esc(label)}]</span>`;
const statusTag = (s) => tag(STATUS[s] || [s || 'Stato non indicato', '◌']);
const wishState = (w) => (w.state === 'attesa' && w.waitUntil && w.waitUntil <= today() ? 'rivedere' : w.state || 'idea');
const WISH_ORDER = ['rivedere', 'pronto', 'attesa', 'idea', 'mipiace', 'acquistato', 'archiviato'];
const openWish = (w) => !['acquistato', 'archiviato'].includes(w.state);

// ---------------------------------------------------------------- categories
const cats = (kind) => store.all('categories').filter((c) => !kind || c.kind === kind).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'it'));
const catById = (id) => store.byId('categories', id);
const spendCats = () => (Array.isArray(store.get().settings.spendCats) ? store.get().settings.spendCats : DEFAULT_SPEND);
const spendName = (id) => (spendCats().find((c) => c.id === id) || {}).name || 'Senza categoria';
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'cat';
const cleanColName = (s) => String(s).replace(/,\s*cartella app\s*'?([^']+)'?/i, ' $1').trim();

// Older data has a free-text `collection` on cards and no wants lists.
// Ids are derived from names, so two devices migrating the same data agree.
function ensureCategories() {
  const S = store.get();
  if (!S.holdings.length && !S.wishes.length) return;
  const have = new Set(S.categories.map((c) => c.id));
  const needCol = S.holdings.filter((h) => !('categoryId' in h));
  const needWish = S.wishes.filter((w) => !('categoryId' in w));
  if (!needCol.length && !needWish.length) return;
  let order = S.categories.length;
  const ensure = (id, name, kind) => { if (!have.has(id) && !S.tombstones[`categories:${id}`]) { store.put('categories', { id, name, kind, order: order++ }); have.add(id); } return id; };
  for (const h of needCol) {
    const name = h.collection ? cleanColName(h.collection) : 'Senza nome';
    const id = ensure(`CAT-${slug(name)}`, name, 'collezione');
    store.put('holdings', { ...h, categoryId: have.has(id) ? id : null });
  }
  if (needWish.length) {
    const wl = cats('wants')[0];
    const id = wl ? wl.id : ensure('CAT-wants', 'Wants', 'wants');
    for (const w of needWish) store.put('wishes', { ...w, categoryId: id });
  }
}

// ---------------------------------------------------------------- routing
const ROUTES = ['home', 'carte', 'soldi', 'fiere'];
const NAV_LABEL = { home: 'Home', carte: 'Carte', soldi: 'Soldi', fiere: 'Fiere' };
function route() {
  const h = (location.hash || '').slice(1);
  if (h.startsWith('carta-')) return { name: 'carta', id: decodeURIComponent(h.slice(6)) };
  if (h === 'impostazioni' || h === 'dati') return { name: 'impostazioni' };
  if (h === 'collezione') return { name: 'carte' };
  if (h === 'desideri') { const w = cats('wants')[0]; if (w) ui.cat = w.id; return { name: 'carte' }; }
  return { name: ROUTES.includes(h) ? h : 'home' };
}
const go = (hash) => { if (location.hash === `#${hash}`) render(); else location.hash = hash; };

// ---------------------------------------------------------------- shared bits
const art = (rec, { big = false } = {}) => {
  const photo = rec.photoFront;
  const img = photo || safeUrl(big ? rec.image : rec.imageSmall || rec.image);
  if (img) return `<div class="art"><img src="${esc(img)}" alt="${esc(rec.name)}" loading="lazy" decoding="async">${photo ? '' : '<span class="ref">Immagine di riferimento</span>'}</div>`;
  return `<div class="art"><span class="ph">[Nessuna immagine]</span></div>`;
};
const bar = (left, right = '') => `<div class="bar"><span class="brand">${esc(left)}</span><span class="bar-r">${right}</span></div>`;
const sec = (title, right = '') => `<div class="sec"><h2 class="h3">${esc(title)}</h2><span class="bar-r">${right}</span></div>`;
const holdingMeta = (h) => [h.variant, h.code, h.set].filter(Boolean).slice(0, 2).join(' / ');
const chipsRow = (act, opts, cur, label) => `<div class="chips" role="group" aria-label="${esc(label)}">${opts.map(([v, l]) => `<button class="chip" data-act="${act}" data-v="${esc(v)}" aria-pressed="${String(v) === String(cur)}">${esc(l)}</button>`).join('')}</div>`;

// ---------------------------------------------------------------- money helpers
function periodRange(ym, period) {
  const [y, m] = ym.split('-').map(Number);
  if (period === 'anno') return { from: `${y}-01`, to: `${y}-12`, label: String(y), short: `nel ${y}` };
  if (period === 'trimestre') { const a = Math.floor((m - 1) / 3) * 3 + 1; return { from: `${y}-${pad2(a)}`, to: `${y}-${pad2(a + 2)}`, label: `${monShort(`${y}-${pad2(a)}`)}–${monShort(`${y}-${pad2(a + 2)}`)} ${y}`, short: 'questo trimestre' }; }
  return { from: ym, to: ym, label: monthName(ym), short: `a ${monthName(ym).split(' ')[0]}` };
}
const inRange = (d, r) => { if (!d) return false; const ym = d.slice(0, 7); return ym >= r.from && ym <= r.to; };
const txTotal = (t) => (isNum(t.amount) ? Number(t.amount) : 0) + (isNum(t.shipping) && t.shippingSeparate ? Number(t.shipping) : 0);
const spendOf = (list) => sum(list.filter((t) => t.kind !== 'vendita').map(txTotal));
const theBudget = () => store.all('budgets').find((b) => b.id === 'budget') || null;
const curPeriod = () => ui.period || (theBudget() && theBudget().period) || 'mese';
// The budget is set for one period; other periods scale it by months.
function capFor(period) {
  const b = theBudget();
  if (!b || !isNum(b.cap)) return null;
  return Math.round((Number(b.cap) / MONTHS_IN[b.period || 'mese']) * MONTHS_IN[period] * 100) / 100;
}
const savedOf = (g) => sum((g.deposits || []).map((d) => d.amount));

function budgetBlock({ compact = false } = {}) {
  const S = store.get();
  const period = curPeriod();
  const r = periodRange(ui.month, period);
  const spent = spendOf(S.transactions.filter((t) => inRange(t.date, r)));
  const cap = capFor(period);
  const head = cap === null
    ? `<div class="big-num">${eur(spent)}</div><p class="mono">Spesi ${esc(r.short)}. Nessun budget impostato.</p>`
    : spent > cap
      ? `<div class="big-num warn-ink">−${eur(spent - cap).replace('−', '')}</div><p class="mono">${tag(['Oltre il budget', '◌'], 'warn')} Spesi ${eur(spent)} su ${eur(cap)} ${esc(r.short)}.</p>`
      : `<div class="big-num">${eur(cap - spent)}</div><p class="mono">Rimangono ${esc(r.short)}. Spesi ${eur(spent)} su ${eur(cap)}.</p>`;
  return `
    ${chipsRow('period', PERIODS, period, 'Periodo')}
    ${compact ? '' : `<div class="row" style="margin-top:12px"><button class="link" data-act="month" data-d="-1" aria-label="Periodo precedente">[←]</button><span class="mono">${esc(r.label)}</span><button class="link" data-act="month" data-d="1" aria-label="Periodo successivo">[→]</button></div>`}
    ${head}
    ${cap === null ? '' : `<div class="meter ${spent > cap ? 'over' : ''}"><b style="width:${Math.min(100, (spent / (cap || 1)) * 100)}%"></b></div>`}
    <div class="acts"><button class="act" data-act="budget">[✎] ${cap === null ? 'Imposta budget' : 'Budget'}</button><button class="act" data-act="add-tx">[+] Spesa</button></div>`;
}

function goalLine(g) {
  const S = store.get();
  if (g.type === 'risparmio') {
    const saved = savedOf(g); const tgt = isNum(g.amount) ? Number(g.amount) : null;
    const w = g.wishId ? store.byId('wishes', g.wishId) : null;
    return `<div class="item"><div class="grow">
      <div class="h3">${esc(g.title)}</div>
      ${w ? `<div class="mono s mute">Per: ${esc(w.name)}</div>` : ''}
      ${tgt ? `<div class="meter"><b style="width:${Math.min(100, (saved / tgt) * 100)}%"></b></div>` : ''}
      <p class="mono">Messi da parte ${eur(saved)}${tgt ? ` di ${eur(tgt)}` : ''}${tgt && saved >= tgt ? ` ${tag(['Raggiunto', '●'])}` : ''}</p>
      <div class="acts"><button class="act" data-act="g-save" data-id="${esc(g.id)}">[+] Metti da parte</button><button class="act text" data-act="edit-goal" data-id="${esc(g.id)}">[✎]</button></div>
    </div></div>`;
  }
  const gr = { from: (g.from || '0000-01').slice(0, 7), to: (g.to || '9999-12').slice(0, 7) };
  const list = S.transactions.filter((t) => inRange(t.date, gr) && (!g.category || t.category === g.category));
  const val = spendOf(list);
  const count = list.filter((t) => t.kind !== 'vendita').length;
  return `<div class="item"><div class="grow">
    <div class="h3">${esc(g.title)}</div>
    <div class="mono s mute">${esc(g.category ? spendName(g.category) : 'Tutte le spese')} / ${dateLabel(g.from)} – ${dateLabel(g.to)}</div>
    ${g.type === 'pausa'
      ? `<p class="mono">${count ? `${count} ${count === 1 ? 'acquisto' : 'acquisti'} nel periodo` : 'Nessun acquisto nel periodo'}</p>`
      : `<div class="meter ${val > g.amount ? 'over' : ''}"><b style="width:${Math.min(100, (val / (g.amount || 1)) * 100)}%"></b></div>
         <p class="mono">${val > g.amount ? tag([`Oltre di ${eur(val - g.amount)}`, '◌'], 'warn') : `${eur(val)} di ${eur(g.amount)}`}</p>`}
    <div class="acts"><button class="act text" data-act="edit-goal" data-id="${esc(g.id)}">[✎] Modifica</button></div>
  </div></div>`;
}

// ---------------------------------------------------------------- HOME (dashboard)
function catTile(c) {
  const S = store.get();
  const items = c.kind === 'wants' ? S.wishes.filter((w) => w.categoryId === c.id && openWish(w)) : S.holdings.filter((h) => h.categoryId === c.id);
  const pics = items.filter((x) => x.photoFront || x.imageSmall || x.image).slice(0, 3);
  const n = c.kind === 'wants' ? items.length : sum(items.map((h) => (isNum(h.copiesMin) ? h.copiesMin : 1)));
  return `<button class="cat" data-act="goto-cat" data-id="${esc(c.id)}">
    <div class="fan">${pics.length ? pics.map((p) => art(p)).join('') : `<span class="ph mono s mute">${items.length ? '[Senza immagini]' : '[Vuota]'}</span>`}</div>
    <span class="row"><span class="name">${esc(c.name)}</span><span class="count">${n}</span></span>
    <span class="tag">[${c.kind === 'wants' ? '♡ Wants' : '● Collezione'}]</span>
  </button>`;
}

function viewHome() {
  const S = store.get();
  if (!S.holdings.length && !S.wishes.length && !sync.configured()) {
    return `${bar('Collezioni', '<a class="link" href="#impostazioni">[⚙] Impostazioni</a>')}
      <h1 class="display">Ciao.</h1>
      <div class="empty"><p class="h3">Qui non ci sono ancora dati.</p>
      <p class="note" style="font-size:15px;line-height:1.5">Se li hai già su un altro dispositivo, collega la sincronizzazione e arrivano da soli. Altrimenti aggiungi la prima carta.</p>
      <div class="acts"><a class="act solid" href="#impostazioni">[↻] Collega i miei dati</a><button class="act" data-act="add-card">[+] Aggiungi una carta</button></div></div>`;
  }
  const all = [...cats('collezione'), ...cats('wants')];
  const goals = S.goals.slice().sort((a, b) => (a.type === 'risparmio' ? 0 : 1) - (b.type === 'risparmio' ? 0 : 1));
  const wants = S.wishes.filter(openWish).sort((a, b) => WISH_ORDER.indexOf(wishState(a)) - WISH_ORDER.indexOf(wishState(b)) || (a.name || '').localeCompare(b.name || ''));
  const t = today();
  const fair = S.fairs.filter((f) => (f.end || f.start || '') >= t).sort((a, b) => (a.start || '').localeCompare(b.start || ''))[0];
  return `
  ${bar('Collezioni', '<a class="link" href="#impostazioni">[⚙] Impostazioni</a>')}

  ${sec('Categorie', '<button class="link" data-act="categories">[✎] Modifica</button>')}
  <div class="cats">${all.map(catTile).join('')}
    <button class="cat new" data-act="new-cat"><div class="fan"><span class="mono">[+] Nuova</span></div><span class="name mute">Crea una categoria</span></button>
  </div>

  ${sec('Budget')}
  ${budgetBlock({ compact: true })}

  ${sec('Obiettivi', '<button class="link" data-act="add-goal">[+] Nuovo</button>')}
  ${goals.length ? `<div class="list">${goals.map(goalLine).join('')}</div>` : `<p class="mono mute note">Nessun obiettivo. Per esempio: mettere da parte i soldi per una carta.</p>`}

  ${sec('Wants', wants.length > 4 ? `<button class="link" data-act="goto-wants">Tutti (${wants.length})</button>` : '')}
  ${wants.length ? `<div class="list">${wants.slice(0, 4).map((w) => `
    <div class="item click" data-act="wish" data-id="${esc(w.id)}"><div class="mini">${art(w)}<div class="grow"><div class="name">${esc(w.name)}</div>${tag(WISH[wishState(w)])}</div></div>
    <div class="mono" style="text-align:right">${isNum(w.maxPrice) ? `Max<br>${eur(w.maxPrice)}` : ''}</div></div>`).join('')}</div>` : `<p class="mono mute note">Nessun want aperto.</p>`}

  ${fair ? `${sec('Prossima fiera', '<a class="link" href="#fiere">Tutte</a>')}
    <div class="list"><div class="item"><div class="grow"><div class="mono">${esc(dateLabel(fair.start))}${fair.end && fair.end !== fair.start ? ` – ${esc(dateLabel(fair.end))}` : ''}</div>
    <div class="h3" style="margin:4px 0">${esc(fair.name)}</div><div class="mono s mute">${esc([fair.city, fair.country].filter(Boolean).join(' / '))}</div></div></div></div>` : ''}`;
}

// ---------------------------------------------------------------- CARTE
function viewCarte() {
  const S = store.get();
  const colCats = cats('collezione'); const wantCats = cats('wants');
  const orphans = S.holdings.filter((h) => !h.categoryId || !catById(h.categoryId));
  if (ui.cat !== 'tutte' && ui.cat !== 'senza' && !catById(ui.cat)) ui.cat = 'tutte';
  const cur = catById(ui.cat);
  const isWants = cur && cur.kind === 'wants';
  const q = ui.q.trim().toLowerCase();
  const match = (x) => !q || [x.name, x.code, x.variant, x.set, x.detail].join(' ').toLowerCase().includes(q);

  const chips = `<div class="chips" role="group" aria-label="Categorie">
    <button class="chip" data-act="cat" data-v="tutte" aria-pressed="${ui.cat === 'tutte'}">Tutte le carte</button>
    ${colCats.map((c) => `<button class="chip" data-act="cat" data-v="${esc(c.id)}" aria-pressed="${ui.cat === c.id}">${esc(c.name)}</button>`).join('')}
    ${orphans.length ? `<button class="chip" data-act="cat" data-v="senza" aria-pressed="${ui.cat === 'senza'}">Senza categoria</button>` : ''}
    ${wantCats.map((c) => `<button class="chip" data-act="cat" data-v="${esc(c.id)}" aria-pressed="${ui.cat === c.id}">♡ ${esc(c.name)}</button>`).join('')}
  </div>`;
  const head = (title, countText, extra = '') => `
    ${bar('Carte', `<button class="link" data-act="categories">[✎] Categorie</button><button class="link" data-act="${isWants ? 'add-wish' : 'add-card'}">[+] Aggiungi</button>`)}
    ${chips}
    <h1 class="display">${esc(title)}</h1>
    <div class="row"><span class="mono">[${countText}]</span>${extra}</div>
    <label class="field"><span>Cerca per nome o codice</span><input id="q" type="search" value="${esc(ui.q)}" autocomplete="off"></label>`;

  if (isWants) {
    const list = S.wishes.filter((w) => w.categoryId === cur.id && match(w));
    const open = list.filter(openWish).sort((a, b) => WISH_ORDER.indexOf(wishState(a)) - WISH_ORDER.indexOf(wishState(b)));
    const closed = list.filter((w) => !openWish(w));
    return `${head(cur.name, `${open.length} ${open.length === 1 ? 'want' : 'wants'}`)}
      ${open.length ? `<div class="grid">${open.map((w) => `<button class="tile" data-act="wish" data-id="${esc(w.id)}">${art(w)}<span class="name">${esc(w.name)}</span><span class="meta">${esc(w.detail || '')}</span>${tag(WISH[wishState(w)])}${isNum(w.maxPrice) ? `<span class="meta">Max ${eur(w.maxPrice)}</span>` : ''}</button>`).join('')}</div>`
        : `<div class="empty"><p class="h3">Nessun want qui.</p><p class="mono mute note">Premi [+] Aggiungi e cerca una carta.</p></div>`}
      ${closed.length ? `<p class="note"><button class="link" data-act="archive">${ui.showArchive ? '[−] Nascondi archivio' : `[+] Archivio (${closed.length})`}</button></p>
        ${ui.showArchive ? `<div class="list">${closed.map((w) => `<div class="item click" data-act="wish" data-id="${esc(w.id)}"><div class="grow"><div class="name">${esc(w.name)}</div><span class="mono s mute">${esc(w.outcomeNote || '')}</span></div>${tag(WISH[w.state])}</div>`).join('')}</div>` : ''}` : ''}`;
  }

  let items = ui.cat === 'tutte' ? S.holdings : ui.cat === 'senza' ? orphans : S.holdings.filter((h) => h.categoryId === ui.cat);
  items = items.filter(match);
  const isDmg = cur && /maga nera/i.test(cur.name) && S.checklist.length;
  const ghosts = isDmg && ui.showChecklist ? S.checklist.filter(match) : [];
  const total = items.length;
  const copies = sum(items.map((h) => (isNum(h.copiesMin) ? h.copiesMin : 1)));
  const title = cur ? cur.name : ui.cat === 'senza' ? 'Senza categoria' : 'Tutte le carte';

  let body;
  if (!total && !ghosts.length) {
    body = `<div class="empty"><p class="h3">Nessuna carta qui.</p><p class="mono mute note">Premi [+] Aggiungi e cerca una carta per nome o codice.</p></div>`;
  } else if (ui.view === 'tabella') {
    body = `<div class="scroll-x"><table class="t"><thead><tr><th>Nome</th><th>Codice</th><th>Variante</th><th>Lingua</th><th class="num">Copie</th><th>Stato</th></tr></thead><tbody>
      ${items.map((h) => `<tr class="click" data-act="open" data-id="${esc(h.id)}"><td><b>${esc(h.name)}</b></td><td class="mono s">${esc(h.code || '')}</td><td>${esc(h.variant || '')}</td><td>${esc(h.language || '')}</td><td class="num">${h.copiesMin ?? '?'}${h.copiesExact ? '' : '+'}</td><td>${statusTag(h.status)}</td></tr>`).join('')}
      ${ghosts.map((c) => `<tr><td>${esc(c.name)}</td><td class="mono s">${esc(c.code || '')}</td><td>${esc(c.variant || '')}</td><td></td><td class="num">0</td><td>${statusTag('non_posseduta')}</td></tr>`).join('')}
      </tbody></table></div>`;
  } else {
    body = `<div class="grid">${items.map((h) => `
      <button class="tile" data-act="open" data-id="${esc(h.id)}">${art(h)}
        <span class="name">${esc(h.name)}</span><span class="meta">${esc(holdingMeta(h))}</span>
        ${h.status === 'posseduta' ? '' : statusTag(h.status)}</button>`).join('')}
      ${ghosts.map((c) => `<div class="tile ghost"><div class="art"><span class="ph">[Checklist]</span></div><span class="name">${esc(c.name)}</span><span class="meta">${esc([c.variant, c.code].filter(Boolean).join(' / '))}</span>${statusTag('non_posseduta')}</div>`).join('')}</div>`;
  }
  const lots = S.lots.filter((l) => ui.cat === 'tutte' || S.holdings.some((h) => h.lotId === l.id && h.categoryId === ui.cat));
  const missing = items.some((h) => !h.image && !h.photoFront);
  return `${head(title, `${total} ${total === 1 ? 'carta' : 'carte'}${copies !== total ? `, ${copies} copie` : ''}`,
    `<span class="mono"><button class="link ${ui.view === 'galleria' ? 'on' : 'mute'}" data-act="view" data-v="galleria">Galleria</button> / <button class="link ${ui.view === 'tabella' ? 'on' : 'mute'}" data-act="view" data-v="tabella">Tabella</button></span>`)}
    ${missing || isDmg ? `<div class="acts">${missing ? '<button class="act text" data-act="fill-images">[⌕] Trova le immagini mancanti</button>' : ''}${isDmg ? `<button class="act text" data-act="checklist">${ui.showChecklist ? '[−] Nascondi checklist' : '[+] Mostra la checklist'}</button>` : ''}</div>` : ''}
    ${body}
    ${lots.length ? `<p class="note"><button class="link" data-act="lots">${ui.showLots ? '[−] Nascondi lotti e set' : `[+] Lotti e set (${lots.length})`}</button></p>
      ${ui.showLots ? `<div class="list">${lots.map((l) => `<div class="item"><div class="grow"><div class="name">${esc(l.name)}</div><div class="mono s mute">${esc([l.type, l.completeness].filter(Boolean).join(' / '))}</div><span class="tag">[${l.sealed ? '● Sigillato' : '○ Non sigillato'}]</span></div><div class="amt">${eur(l.cost)}</div></div>`).join('')}</div>
      <p class="mono s mute note">Il costo di un lotto si conta una volta sola.</p>` : ''}` : ''}`;
}

// ---------------------------------------------------------------- CARTA (detail)
function viewCarta(id) {
  const S = store.get();
  const h = store.byId('holdings', id);
  if (!h) return `${bar('Carte', '<a class="link" href="#carte">Chiudi</a>')}<p class="h3 note">Questa carta non c'è più.</p>`;
  const lot = h.lotId ? store.byId('lots', h.lotId) : null;
  const vals = S.valuations.filter((v) => v.holdingId === h.id);
  const tx = S.transactions.filter((t) => (t.links || []).includes(h.id));
  const c = catById(h.categoryId);
  const kv = (rows) => `<dl class="kv">${rows.filter(([, v]) => v !== undefined).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v === null || v === '' ? '<span class="mute">Non noto</span>' : esc(v)}</dd>`).join('')}</dl>`;
  return `
  ${bar(c ? c.name : 'Carte', '<a class="link" href="#carte">Chiudi</a>')}
  <div class="detail" style="margin-top:14px">
    <div class="detail-img">
      ${h.photoFront ? `<div class="art"><img src="${esc(h.photoFront)}" alt="Foto fronte di ${esc(h.name)}"></div>` : art(h, { big: true })}
      <div class="acts">
        <button class="act" data-act="find-image" data-id="${esc(h.id)}">[⌕] Immagine</button>
        <label class="act">[+] Foto fronte<input class="sr" type="file" accept="image/*" data-photo="photoFront" data-id="${esc(h.id)}"></label>
        <label class="act">[+] Foto retro<input class="sr" type="file" accept="image/*" data-photo="photoBack" data-id="${esc(h.id)}"></label>
        ${h.photoBack ? `<button class="act text" data-act="show-back" data-id="${esc(h.id)}">Vedi retro</button>` : ''}
      </div>
    </div>
    <div>
      <div class="code">${esc(h.name)}</div>
      <p class="mono">${esc(h.code || '')}</p>
      ${statusTag(h.status)}
      <hr class="rule">
      ${kv([['Categoria', c ? c.name : null], ['Gioco', h.game], ['Variante', h.variant], ['Set', h.set], ['Rarità', h.rarity], ['Lingua', h.language],
        ['Copie', h.copiesMin === null || h.copiesMin === undefined ? null : `${h.copiesMin}${h.copiesExact ? '' : ', numero esatto non noto'}`],
        ['Condizione', h.condition], ['Costo pagato', h.cost === null || h.cost === undefined ? (lot ? `Nel lotto: ${lot.name}` : null) : eur(h.cost)]])}
      ${h.reason ? `<hr class="rule"><p class="mono">[Perché l'ho scelta]</p><p class="note body">${esc(h.reason)}</p>` : ''}
      ${h.notes ? `<hr class="rule"><p class="mono">[Note]</p><p class="note body">${esc(h.notes)}</p>` : ''}
      ${vals.length ? `<hr class="rule"><p class="mono">[Stime di mercato, non sono spesa]</p>${kv(vals.map((v) => [`${v.type || 'stima'} ${dateLabel(v.date)}`, `${eur(v.amount)}${v.unit ? ` / ${v.unit}` : ''}`]))}` : ''}
      ${tx.length ? `<hr class="rule"><p class="mono">[Spese collegate]</p>${kv(tx.map((t) => [dateLabel(t.date), eur(t.amount)]))}` : ''}
      <p class="mono s mute note">Fonte: ${esc(h.source || 'non indicata')}. Aggiornata ${esc(h.updated || (h._u || '').slice(0, 10))}.</p>
      <div class="acts" style="margin-top:22px">
        <button class="act solid" data-act="edit-card" data-id="${esc(h.id)}">[✎] Modifica</button>
        <button class="act" data-act="del-card" data-id="${esc(h.id)}">[×] Elimina</button>
      </div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- SOLDI
function viewSoldi() {
  const S = store.get();
  const period = curPeriod();
  const r = periodRange(ui.month, period);
  const txs = S.transactions.filter((t) => inRange(t.date, r)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const sales = sum(txs.filter((t) => t.kind === 'vendita').map((t) => t.amount));
  const known = new Set(spendCats().map((c) => c.id));
  const byCat = spendCats().map((c) => [c.name, spendOf(txs.filter((t) => t.category === c.id))]).filter(([, v]) => v);
  const noCat = spendOf(txs.filter((t) => !t.category || !known.has(t.category)));
  if (noCat) byCat.push(['Senza categoria', noCat]);
  const planned = S.wishes.filter((w) => (w.state === 'pronto' || (w.state === 'attesa' && w.waitUntil && inRange(w.waitUntil, r))) && isNum(w.maxPrice));

  const months = [];
  { const [y, m] = ui.month.split('-').map(Number); for (let i = 11; i >= 0; i--) months.push(new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7)); }
  const mv = months.map((ym) => spendOf(S.transactions.filter((t) => t.date && t.date.slice(0, 7) === ym)));
  const maxV = Math.max(1, ...mv);

  return `
  ${bar('Soldi', '<button class="link" data-act="spend-cats">[✎] Categorie di spesa</button>')}
  <h1 class="display">Soldi</h1>
  ${budgetBlock()}
  ${planned.length ? `<p class="mono s mute note">Wants decisi o in attesa in questo periodo: fino a ${eur(sum(planned.map((w) => w.maxPrice)))}.</p>` : ''}
  ${sales ? `<p class="mono s mute note">Vendite nel periodo: ${eur(sales)}. Non riducono la spesa.</p>` : ''}

  ${byCat.length ? `${sec('Per categoria')}<div class="list">${byCat.map(([n, v]) => `<div class="item"><span class="name">${esc(n)}</span><span class="amt s">${eur(v)}</span></div>`).join('')}</div>` : ''}

  ${sec('Spese', '<button class="link" data-act="add-tx">[+] Spesa</button>')}
  <div class="list">
    ${txs.length ? txs.map((t) => `
    <div class="item click" data-act="edit-tx" data-id="${esc(t.id)}"><div class="grow">
      <div class="name">${esc(t.description || t.place || 'Spesa')}</div>
      <div class="mono s mute">${esc([dateLabel(t.date), t.kind === 'vendita' ? 'Vendita' : t.kind === 'apertura' ? 'Apertura' : null, t.category ? spendName(t.category) : null].filter(Boolean).join(' / '))}</div>
    </div><div class="amt s">${t.kind === 'vendita' ? '+' : ''}${eur(txTotal(t))}</div></div>`).join('') : `<div class="empty"><p class="mono mute">Nessuna spesa in questo periodo.</p></div>`}
  </div>

  ${sec('Obiettivi', '<button class="link" data-act="add-goal">[+] Nuovo</button>')}
  ${S.goals.length ? `<div class="list">${S.goals.map(goalLine).join('')}</div>` : '<p class="mono mute note">Nessun obiettivo.</p>'}

  ${sec('Ultimi 12 mesi')}
  <div class="months" role="img" aria-label="Spesa per mese, ultimi 12 mesi">
    ${months.map((ym, i) => `<div class="m" title="${esc(monthName(ym))}: ${esc(eur(mv[i]))}"><span class="mono s">${mv[i] ? Math.round(mv[i]) : ''}</span><b style="height:${(mv[i] / maxV) * 100}%"></b></div>`).join('')}
  </div>
  <div class="months lab">${months.map((ym) => `<span class="mono s ${ym === ui.month ? '' : 'mute'}">${monShort(ym)}</span>`).join('')}</div>`;
}

// ---------------------------------------------------------------- FIERE
function viewFiere() {
  const S = store.get();
  const t = today();
  const countries = ['Tutti', ...new Set(S.fairs.map((f) => f.country).filter(Boolean))];
  if (!countries.includes(ui.country)) ui.country = 'Tutti';
  const inC = (f) => ui.country === 'Tutti' || f.country === ui.country;
  const up = S.fairs.filter((f) => inC(f) && (f.end || f.start || '') >= t).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  const past = S.fairs.filter((f) => inC(f) && (f.end || f.start || '') < t).sort((a, b) => (b.start || '').localeCompare(a.start || ''));
  const item = (f) => `
    <div class="item"><div class="grow">
      <div class="mono">${esc(dateLabel(f.start))}${f.end && f.end !== f.start ? ` – ${esc(dateLabel(f.end))}` : ''}</div>
      <div class="h3" style="margin:4px 0">${esc(f.name)}</div>
      <div class="mono s mute">${esc([f.city, f.country, f.venue].filter(Boolean).join(' / '))}</div>
      <div class="acts">${safeUrl(f.url) ? `<a class="act text" href="${esc(f.url)}" target="_blank" rel="noopener">[↗] Sito</a>` : ''}<button class="act text" data-act="edit-fair" data-id="${esc(f.id)}">[✎] Modifica</button></div>
    </div></div>`;
  return `
  ${bar('Fiere', `<button class="link" data-act="add-fair">[+] Aggiungi</button>`)}
  <h1 class="display">Fiere</h1>
  <p class="mono s mute">Italia ed Europa. Controlla date e luoghi sul sito prima di partire.</p>
  ${countries.length > 2 ? chipsRow('country', countries.map((c) => [c, c]), ui.country, 'Paese') : ''}
  ${up.length ? `<div class="list" style="margin-top:14px">${up.map(item).join('')}</div>` : `<div class="empty"><p class="h3">Nessuna fiera in elenco.</p></div>`}
  ${past.length ? `<p class="note"><button class="link" data-act="past-fairs">${ui.showPastFairs ? '[−] Nascondi passate' : `[+] Passate (${past.length})`}</button></p>${ui.showPastFairs ? `<div class="list">${past.map(item).join('')}</div>` : ''}` : ''}`;
}

// ---------------------------------------------------------------- IMPOSTAZIONI
function checks() {
  const S = store.get();
  const h = (id) => S.holdings.find((x) => x.id === id);
  const lot1 = S.lots.find((l) => l.id === 'LOT-001');
  const nov = S.transactions.filter((t) => /^TX-2026-11-0[1-6]$/.test(t.id));
  return [
    ['Le due Dark Ritual FBB restano una voce con 2 copie', h('MTG-001') ? h('MTG-001').copiesMin === 2 : null],
    ['Il lotto Yawgmoth + Lake costa 300 € una volta sola', lot1 ? sum([lot1.cost, ...S.holdings.filter((x) => x.lotId === 'LOT-001').map((x) => x.cost)]) === 300 : null],
    ['17 voci Maga Nera possedute dal PDF', S.holdings.filter((x) => /^JP-\d+$/.test(x.id) && x.status === 'posseduta').length === 17],
    ['ALIN-JP004 Secret non rende posseduta la 25th (JP-064)', !h('JP-064')],
    ['I sei movimenti di novembre 2026 fanno 1.260,09 €', nov.length === 6 ? sum(nov.map((t) => t.amount)) === 1260.09 : null],
    ['La bustina The Dark aperta non è sigillata', S.lots.find((l) => l.id === 'MTG-OPEN-001') ? !S.lots.find((l) => l.id === 'MTG-OPEN-001').sealed : null],
    ['Esper Affinity provato non è tra le carte possedute', !S.holdings.some((x) => /esper/i.test(x.name || ''))],
    ['Nessuna voce della checklist compare tra le possedute', !S.checklist.some((c) => h(c.id))],
    ['Nessun want è contato come carta posseduta', !S.wishes.some((w) => h(w.id))],
  ];
}
const LABEL = { categories: 'Categorie', holdings: 'Carte', lots: 'Lotti e set', checklist: 'Checklist Maga Nera', wishes: 'Wants', transactions: 'Spese', valuations: 'Stime di mercato', sources: 'Fonti', budgets: 'Budget', goals: 'Obiettivi', fairs: 'Fiere' };
function viewImpostazioni() {
  const S = store.get();
  const cfg = sync.config();
  const counts = store.COLLECTIONS.map((c) => [c, S[c].length]);
  const ck = checks();
  const bad = ck.filter(([, ok]) => ok === false).length;
  return `
  ${bar('Impostazioni', '<a class="link" href="#home">Chiudi</a>')}
  <h1 class="display">Impo<br>stazioni</h1>
  ${sec('Categorie')}
  <div class="acts"><button class="act" data-act="categories">[✎] Collezioni e wants</button><button class="act" data-act="spend-cats">[✎] Categorie di spesa</button></div>
  ${sec('Sincronizzazione')}
  ${sync.configured() ? `<p class="mono">[● Attiva] ${esc(cfg.owner)}/${esc(cfg.repo)}</p><p class="mono s mute">Ultima: ${cfg.lastSync ? esc(new Date(cfg.lastSync).toLocaleString('it-IT')) : 'mai'}</p>
    <div class="acts"><button class="act solid" data-act="sync-now">[↻] Sincronizza ora</button><button class="act" data-act="sync-setup">[✎] Modifica</button><button class="act text" data-act="sync-off">[×] Disattiva qui</button></div>`
    : `<p class="mono s mute">Non attiva: i dati restano su questo dispositivo.</p><div class="acts"><button class="act solid" data-act="sync-setup">[+] Attiva sincronizzazione</button></div>`}
  ${sec('Esporta e importa')}
  <div class="acts"><button class="act solid" data-act="export-json">[↓] Tutto in JSON</button>
    ${counts.filter(([, n]) => n).map(([c]) => `<button class="act" data-act="export-csv" data-c="${c}">[↓] ${esc(LABEL[c])} CSV</button>`).join('')}
    <label class="act">[↑] Importa JSON<input id="import-file" class="sr" type="file" accept="application/json,.json"></label></div>
  ${sec('Controlli', `<button class="link" data-act="toggle-checks">${ui.showChecks ? '[−] Nascondi' : '[+] Mostra'}</button>`)}
  <p class="mono">${bad ? tag([`${bad} da controllare`, '◌'], 'warn') : tag([`Tutti OK (${ck.length})`, '●'])}</p>
  ${ui.showChecks ? `<div class="list">${ck.map(([t, ok]) => `<div class="item"><span class="body">${esc(t)}</span><span class="tag ${ok === false ? 'warn' : ''}">[${ok === null ? '○ Dato assente' : ok ? '● OK' : '◌ Da controllare'}]</span></div>`).join('')}</div>
    <div class="list" style="margin-top:14px">${counts.map(([c, n]) => `<div class="item"><span class="mono">${esc(LABEL[c])}</span><span class="mono">${n}</span></div>`).join('')}</div>
    ${S.sources.length ? `<p class="mono section-label">[Fonti]</p><div class="list">${S.sources.map((s) => `<div class="item"><div class="grow"><div class="mono">${esc(s.id)} / ${esc(s.type)}</div><div class="body">${esc(s.description)}</div></div></div>`).join('')}</div>` : ''}` : ''}`;
}

// ---------------------------------------------------------------- render
function render() {
  const r = route();
  document.body.className = r.name === 'carta' ? 'green' : '';
  app.className = `app ${r.name === 'carta' ? 'green-scope' : ''}`;
  const html = r.name === 'carta' ? viewCarta(r.id) : r.name === 'carte' ? viewCarte() : r.name === 'soldi' ? viewSoldi() : r.name === 'fiere' ? viewFiere() : r.name === 'impostazioni' ? viewImpostazioni() : viewHome();
  const focusId = document.activeElement && document.activeElement.id;
  const caret = focusId === 'q' ? document.activeElement.selectionStart : null;
  app.innerHTML = html;
  if (focusId === 'q') { const el = document.getElementById('q'); if (el) { el.focus(); try { el.setSelectionRange(caret, caret); } catch { /* ignore */ } } }
  const active = r.name === 'carta' ? 'carte' : r.name;
  nav.innerHTML = ROUTES.map((k) => `<a href="#${k}" ${k === active ? 'aria-current="page"' : ''}>${NAV_LABEL[k]}</a>`).join('');
  document.querySelector('meta[name="theme-color"]').setAttribute('content', r.name === 'carta' ? '#1D2B22' : '#FFFFFF');
}

// ---------------------------------------------------------------- sheets (forms)
let sheetCtx = null;
function openSheet(html, ctx = {}) {
  sheetCtx = ctx;
  sheet.innerHTML = `<div class="panel" role="dialog" aria-modal="true">${bar(ctx.title || '', '<button class="link" data-act="close">Chiudi</button>')}${html}</div>`;
  sheet.hidden = false;
  document.body.style.overflow = 'hidden';
  const first = sheet.querySelector('input:not([type=file]):not(.sr), select, textarea');
  if (first && !ctx.noFocus) first.focus();
}
function closeSheet() { sheet.hidden = true; sheet.innerHTML = ''; sheetCtx = null; document.body.style.overflow = ''; }

const field = (name, label, value = '', type = 'text', extra = '') => `<label class="field"><span>${esc(label)}</span><input id="f-${name}" name="${name}" type="${type}" value="${esc(value ?? '')}" ${extra}></label>`;
const area = (name, label, value = '') => `<label class="field"><span>${esc(label)}</span><textarea id="f-${name}" name="${name}">${esc(value ?? '')}</textarea></label>`;
const select = (name, label, opts, value) => `<label class="field"><span>${esc(label)}</span><select id="f-${name}" name="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
const numOrNull = (v) => (v === '' || v === null || v === undefined ? null : Number(String(v).replace(',', '.')));

// --- categories manager
function openCategories() {
  const S = store.get();
  const row = (c) => {
    const n = c.kind === 'wants' ? S.wishes.filter((w) => w.categoryId === c.id).length : S.holdings.filter((h) => h.categoryId === c.id).length;
    return `<div class="item click" data-act="edit-cat" data-id="${esc(c.id)}"><span class="name">${esc(c.name)}</span><span class="mono mute">${n} [✎]</span></div>`;
  };
  openSheet(`<h3>Categorie</h3>
    <p class="mono s mute">Collezioni per le carte che hai, liste wants per quelle che vorresti. Tocca per rinominare o eliminare.</p>
    <p class="mono section-label">[● Collezioni]</p>
    <div class="list">${cats('collezione').map(row).join('') || '<div class="item"><span class="mono mute">Nessuna</span></div>'}</div>
    <p class="mono section-label">[♡ Wants]</p>
    <div class="list">${cats('wants').map(row).join('') || '<div class="item"><span class="mono mute">Nessuna</span></div>'}</div>
    <div class="acts"><button class="act solid" data-act="new-cat" data-kind="collezione">[+] Nuova collezione</button><button class="act" data-act="new-cat" data-kind="wants">[+] Nuova lista wants</button></div>`, { title: 'Carte', noFocus: true });
}
function openCatForm(id = null, kind = 'collezione') {
  const c = id ? catById(id) : null;
  const S = store.get();
  const k = c ? c.kind : kind;
  const used = c ? (k === 'wants' ? S.wishes.filter((w) => w.categoryId === c.id).length : S.holdings.filter((h) => h.categoryId === c.id).length) : 0;
  const others = cats(k).filter((x) => !c || x.id !== c.id);
  openSheet(`<h3>${c ? 'Categoria' : k === 'wants' ? 'Nuova lista wants' : 'Nuova collezione'}</h3>
    <form data-form="cat">
      ${field('name', 'Nome', c ? c.name : '', 'text', 'required placeholder="Es. Maga Nera, Commander, Da scambiare"')}
      ${c ? '' : select('kind', 'Tipo', [['collezione', 'Collezione (carte che ho)'], ['wants', 'Wants (carte che vorrei)']], k)}
      <div class="acts"><button class="act solid" type="submit">[✓] Salva</button>${c ? '<button class="act" type="button" data-act="cat-del">[×] Elimina</button>' : ''}</div>
      <div id="cat-del-box" hidden>
        ${used ? `<div class="warnbox mono s">${used === 1 ? (k === 'wants' ? '1 want sta' : '1 carta sta') : `${used} ${k === 'wants' ? 'wants stanno' : 'carte stanno'}`} in questa categoria. Dove ${used === 1 ? 'la' : 'le'} sposto?</div>
          ${select('moveTo', 'Sposta in', [...others.map((x) => [x.id, x.name]), ['', 'Senza categoria']], others[0] ? others[0].id : '')}` : '<p class="mono s mute note">La categoria è vuota.</p>'}
        <div class="acts"><button class="act solid" type="button" data-act="cat-del-confirm">[×] Elimina la categoria</button></div>
      </div>
    </form>`, { title: 'Categorie', id, kind: k });
}
function openSpendCats() {
  openSheet(`<h3>Categorie di spesa</h3>
    <p class="mono s mute">Servono a vedere dove vanno i soldi. Rinominale, aggiungine, toglile.</p>
    <div class="list">${spendCats().map((c) => `<div class="item click" data-act="edit-spend" data-id="${esc(c.id)}"><span class="name">${esc(c.name)}</span><span class="mono mute">[✎]</span></div>`).join('')}</div>
    <div class="acts"><button class="act solid" data-act="edit-spend" data-id="">[+] Nuova categoria di spesa</button></div>`, { title: 'Soldi', noFocus: true });
}
function openSpendForm(id) {
  const c = id ? spendCats().find((x) => x.id === id) : null;
  const used = c ? store.all('transactions').filter((t) => t.category === c.id).length : 0;
  openSheet(`<h3>${c ? 'Categoria di spesa' : 'Nuova categoria di spesa'}</h3>
    <form data-form="spend">
      ${field('name', 'Nome', c ? c.name : '', 'text', 'required placeholder="Es. Sleeves e bustine"')}
      <div class="acts"><button class="act solid" type="submit">[✓] Salva</button>${c ? `<button class="act" type="button" data-act="spend-del" data-id="${esc(c.id)}">[×] Elimina</button>` : ''}</div>
      ${c && used ? `<p class="mono s mute note">Se la elimini, le ${used} spese collegate restano, senza categoria.</p>` : ''}
    </form>`, { title: 'Soldi', id });
}

// --- add card: search step
function openAddCard({ attachTo = null, game = null, q = '', asWish = false } = {}) {
  const h = attachTo ? store.byId('holdings', attachTo) : null;
  const g = game || (h && h.game === 'Magic' ? 'Magic' : h ? 'Yu-Gi-Oh!' : (store.get().settings.lastGame || 'Magic'));
  const query = q || (h ? (h.game === 'Magic' ? h.name : h.name.replace(/\s*\(.*\)$/, '')) : '');
  openSheet(`
    <h3>${attachTo ? 'Immagine di riferimento' : asWish ? 'Nuovo want' : 'Aggiungi una carta'}</h3>
    ${chipsRow('pick-game', [['Magic', 'Magic'], ['Yu-Gi-Oh!', 'Yu-Gi-Oh!']], g, 'Gioco')}
    <form data-form="search"><label class="field"><span>${g === 'Magic' ? 'Nome o codice (es. dark ritual set:leb)' : 'Nome inglese o codice (es. LOB-EN001)'}</span><input id="f-q" name="q" type="search" value="${esc(query)}" autocomplete="off" required></label>
    <div class="acts"><button class="act solid" type="submit">[⌕] Cerca</button>${attachTo ? '' : '<button class="act" type="button" data-act="manual-card">[+] Inserisci a mano</button>'}</div></form>
    <div id="results"></div>`, { title: 'Ricerca', game: g, attachTo, asWish });
  if (query) doSearch(query);
}
async function doSearch(q) {
  const box = document.getElementById('results');
  if (!box) return;
  box.innerHTML = '<p class="mono note">Cerco…</p>';
  const g = sheetCtx.game;
  try {
    const res = g === 'Magic' ? await searchMagic(q) : await searchYugioh(q);
    sheetCtx.results = res;
    const jp = g !== 'Magic' && isJapaneseOcgCode(q);
    if (!res.length) { box.innerHTML = `<p class="note">${jp ? 'I codici giapponesi non sono nel database. Cerca per nome inglese, poi scrivi tu il codice.' : 'Nessun risultato. Prova con il nome inglese o con meno parole.'}</p>`; return; }
    box.innerHTML = `<p class="mono s mute note">${res.length} risultati${jp ? '. Codice giapponese: correggilo poi nella scheda.' : ''}</p><div class="results">${res.map((c, i) => `
      <button class="tile" data-act="pick-result" data-i="${i}">${art(c)}<span class="name">${esc(c.printedName && c.printedName !== c.name ? `${c.name} / ${c.printedName}` : c.name)}</span>
      <span class="meta">${esc([c.set, c.code, c.language].filter(Boolean).join(' / ') || (c.altArt ? 'Illustrazione alternativa' : ''))}</span></button>`).join('')}</div>`;
  } catch {
    box.innerHTML = `<p class="note">La ricerca non ha risposto. Controlla la connessione e riprova, oppure inserisci la carta a mano.</p>`;
  }
}

// --- card form (new or edit)
const defaultCol = () => { const c = catById(ui.cat); return c && c.kind === 'collezione' ? c.id : (cats('collezione')[0] || {}).id || ''; };
const defaultWants = () => { const c = catById(ui.cat); return c && c.kind === 'wants' ? c.id : (cats('wants')[0] || {}).id || ''; };
function openCardForm(pre = {}, { id = null } = {}) {
  const S = store.get();
  const h = id ? store.byId('holdings', id) : null;
  const v = { game: 'Magic', status: 'posseduta', copiesMin: 1, copiesExact: true, categoryId: defaultCol(), ...pre, ...(h || {}) };
  const sets = pre.sets && pre.sets.length ? pre.sets : null;
  openSheet(`
    <h3>${h ? 'Modifica carta' : 'Nuova carta'}</h3>
    ${v.image || v.imageSmall ? `<div style="max-width:120px;margin-top:10px">${art(v)}</div>` : ''}
    <form data-form="card">
      ${field('name', 'Nome', v.name, 'text', 'required')}
      ${select('categoryId', 'Collezione', [...cats('collezione').map((c) => [c.id, c.name]), ['', 'Senza categoria'], ['__new', '+ Nuova collezione…']], v.categoryId || '')}
      <div id="newcat-box" hidden>${field('newCat', 'Nome della nuova collezione', '')}</div>
      <div class="two">${field('copiesMin', 'Copie', v.copiesMin ?? '', 'number', 'min="0" step="1" inputmode="numeric"')}${field('cost', 'Costo pagato (€)', v.cost ?? '', 'text', 'inputmode="decimal" placeholder="Vuoto = non noto"')}</div>
      ${sets ? select('setpick', 'Stampa dal database', [['', 'Scegli una stampa, o scrivi sotto'], ...sets.map((s, i) => [String(i), `${s.code} / ${s.name}${s.rarity ? ` / ${s.rarity}` : ''}`])], '') : ''}
      <details ${h ? 'open' : ''}><summary class="mono">[+] Altri dettagli</summary>
        ${select('game', 'Gioco', [['Magic', 'Magic'], ['Yu-Gi-Oh!', 'Yu-Gi-Oh!'], ['Altro', 'Altro']], v.game)}
        <div class="two">${field('code', 'Codice', v.code)}${field('set', 'Set / edizione', v.set)}</div>
        <div class="two">${field('variant', 'Variante', v.variant)}${field('rarity', 'Rarità', v.rarity)}</div>
        <div class="two">${field('language', 'Lingua', v.language)}${select('condition', 'Condizione', CONDITIONS.map((c) => [c, c || 'Non nota']).concat(v.condition && !CONDITIONS.includes(v.condition) ? [[v.condition, v.condition]] : []), v.condition || '')}</div>
        <div class="two">${select('copiesExact', 'Numero copie', [['1', 'Esatto'], ['0', 'Almeno questo']], v.copiesExact ? '1' : '0')}${select('status', 'Stato', [['posseduta', 'Posseduta'], ['da_verificare', 'Da verificare']], v.status)}</div>
        ${select('lotId', 'Parte di un lotto', [['', 'No'], ...S.lots.map((l) => [l.id, l.name])], v.lotId || '')}
        ${area('reason', "Perché l'ho scelta", v.reason)}
        ${area('notes', 'Note', v.notes)}
      </details>
      <div class="acts"><button class="act solid" type="submit">[✓] ${h ? 'Salva' : 'Aggiungi'}</button>${h ? '' : '<button class="act" type="button" data-act="card-to-wish">[♡] Mettila nei wants</button>'}</div>
    </form>`, { title: h ? 'Scheda' : 'Nuova carta', id, pre });
}
function readCardForm(form) {
  const f = Object.fromEntries(new FormData(form));
  const t = (k) => (f[k] || '').trim() || null;
  return {
    name: f.name.trim(), game: f.game, code: t('code'), set: t('set'), variant: t('variant'), rarity: t('rarity'), language: t('language'), condition: f.condition || null,
    copiesMin: numOrNull(f.copiesMin), copiesExact: f.copiesExact === '1', status: f.status, categoryId: f.categoryId || null,
    lotId: f.lotId || null, cost: numOrNull(f.cost), reason: t('reason'), notes: t('notes'), newCat: t('newCat'),
  };
}
function resolveNewCat(data, kind) {
  if (data.categoryId !== '__new') return data.categoryId;
  if (!data.newCat) return (cats(kind)[0] || {}).id || null;
  const ex = cats(kind).find((c) => c.name.toLowerCase() === data.newCat.toLowerCase());
  if (ex) return ex.id;
  const c = store.put('categories', { id: uid('CAT'), name: data.newCat, kind, order: store.all('categories').length });
  return c.id;
}

// --- wish sheet and forms
function openWishSheet(id) {
  const w = store.byId('wishes', id);
  if (!w) return;
  const st = wishState(w);
  const goal = store.all('goals').find((g) => g.wishId === w.id && g.type === 'risparmio');
  const acts = {
    idea: `<button class="act solid" data-act="w-wait" data-id="${esc(w.id)}">[Metti in attesa]</button><button class="act" data-act="w-like" data-id="${esc(w.id)}">[Mi piace e basta]</button>`,
    mipiace: `<button class="act" data-act="w-wait" data-id="${esc(w.id)}">[Vorrei comprarla]</button>`,
    attesa: '',
    rivedere: `<button class="act solid" data-act="w-yes" data-id="${esc(w.id)}">[Ancora sì]</button><button class="act" data-act="w-no" data-id="${esc(w.id)}">[Non più]</button><button class="act" data-act="w-later" data-id="${esc(w.id)}">[Rimanda]</button>`,
    pronto: `<button class="act solid" data-act="w-buy" data-id="${esc(w.id)}">[€] L'ho comprata</button><button class="act" data-act="w-no" data-id="${esc(w.id)}">[Non più]</button>`,
  }[st] || '';
  const hint = {
    idea: 'Vuoi comprarla, o ti piace e basta? Se vuoi comprarla, scegli quanto aspettare prima di decidere.',
    attesa: `La ritrovi da rivedere dal ${dateLabel(w.waitUntil)}.`,
    rivedere: "L'attesa che avevi scelto è finita. La vuoi ancora?",
    pronto: 'Hai deciso. Segna la spesa solo quando la compri davvero.',
  }[st];
  openSheet(`
    <div class="wish-head">${art(w)}<div><h3>${esc(w.name)}</h3>${tag(WISH[st])}</div></div>
    ${hint ? `<p class="note body">${esc(hint)}</p>` : ''}
    <dl class="kv">${w.detail ? `<dt>Versione</dt><dd>${esc(w.detail)}</dd>` : ''}<dt>Prezzo max</dt><dd>${eur(w.maxPrice)}</dd>${w.reason ? `<dt>Perché</dt><dd>${esc(w.reason)}</dd>` : ''}<dt>Lista</dt><dd>${esc((catById(w.categoryId) || {}).name || 'Senza categoria')}</dd></dl>
    ${goal ? `<p class="mono note">Risparmio: ${eur(savedOf(goal))}${isNum(goal.amount) ? ` di ${eur(goal.amount)}` : ''}</p>` : ''}
    <div class="acts">${acts}</div>
    <div class="acts">${openWish(w) && !goal ? `<button class="act text" data-act="w-goal" data-id="${esc(w.id)}">[+] Risparmia per questa</button>` : ''}<button class="act text" data-act="w-edit" data-id="${esc(w.id)}">[✎] Modifica</button></div>`, { title: 'Wants', id, noFocus: true });
}
function openWishForm(id = null, pre = {}) {
  const w = id ? store.byId('wishes', id) : null;
  const v = { game: 'Magic', categoryId: defaultWants(), ...pre, ...(w || {}) };
  openSheet(`<h3>${w ? 'Modifica want' : 'Nuovo want'}</h3>
    ${v.image || v.imageSmall ? `<div style="max-width:120px;margin-top:10px">${art(v)}</div>` : ''}
    <form data-form="wish">
      ${field('name', 'Carta o oggetto', v.name, 'text', 'required')}
      ${select('categoryId', 'Lista', [...cats('wants').map((c) => [c.id, c.name]), ['__new', '+ Nuova lista…']], v.categoryId || '')}
      <div id="newcat-box" hidden>${field('newCat', 'Nome della nuova lista', '')}</div>
      ${field('maxPrice', 'Prezzo massimo (€)', v.maxPrice ?? '', 'text', 'inputmode="decimal" placeholder="Vuoto = non deciso"')}
      ${area('reason', 'Perché la vuoi', v.reason)}
      <details><summary class="mono">[+] Altri dettagli</summary>
        ${select('game', 'Gioco', [['Magic', 'Magic'], ['Yu-Gi-Oh!', 'Yu-Gi-Oh!'], ['Accessori', 'Accessori'], ['Altro', 'Altro']], v.game)}
        ${field('detail', 'Versione / dettaglio', v.detail)}
        ${select('category', 'Categoria di spesa', [['', 'Da decidere'], ...spendCats().map((c) => [c.id, c.name])], v.spendCategory || '')}
        ${w && w.state === 'attesa' ? field('waitUntil', 'Rivedi dal', v.waitUntil || '', 'date') : ''}
        ${area('notes', 'Note', v.notes)}
      </details>
      <div class="acts"><button class="act solid" type="submit">[✓] Salva</button>${w ? `<button class="act" type="button" data-act="w-delete" data-id="${esc(w.id)}">[×] Elimina</button>` : ''}</div>
    </form>`, { title: 'Wants', id, pre });
}
function openWaitForm(id) {
  const w = store.byId('wishes', id);
  openSheet(`<h3>Metti in attesa</h3>
    <p class="mono s mute">Scegli tu quanto aspettare. Quando arriva la data la ritrovi da rivedere: nessun avviso, nessun conto alla rovescia.</p>
    <form data-form="wait">
      ${area('reason', 'Perché la vuoi', w.reason)}
      ${field('maxPrice', 'Prezzo massimo (€)', w.maxPrice ?? '', 'text', 'inputmode="decimal" required')}
      <label class="field"><span>Attesa</span></label>
      <div class="chips" role="group" aria-label="Durata attesa">${[7, 30, 60, 90].map((d) => `<button class="chip" type="button" data-act="wait-days" data-d="${d}" aria-pressed="false">${d} giorni</button>`).join('')}</div>
      ${field('waitUntil', 'Rivedi dal', '', 'date', 'required')}
      <div class="acts"><button class="act solid" type="submit">[✓] Metti in attesa</button></div>
    </form>`, { title: w.name, id });
}
function openOutcomeForm(id, kind) {
  const w = store.byId('wishes', id);
  openSheet(`<h3>${kind === 'no' ? 'Non più' : 'Rimanda'}</h3>
    <form data-form="${kind === 'no' ? 'w-no' : 'w-later'}">
      ${kind === 'no' ? area('outcomeNote', 'Una riga per te, facoltativa', '') : `${field('waitUntil', 'Rivedi dal', addDays(today(), 30), 'date', 'required')}`}
      <div class="acts"><button class="act solid" type="submit">[✓] Conferma</button></div>
    </form>`, { title: w.name, id });
}

// --- spending
function openTxForm(id = null, pre = {}) {
  const S = store.get();
  const t = id ? store.byId('transactions', id) : null;
  const v = { kind: 'acquisto', date: today(), currency: 'EUR', links: [], ...pre, ...(t || {}) };
  const linkOpts = [...S.holdings.map((h) => [h.id, `${h.name}${h.code ? ` / ${h.code}` : ''}`]), ...S.lots.map((l) => [l.id, `Lotto: ${l.name}`])];
  openSheet(`<h3>${t ? 'Spesa' : 'Nuova spesa'}</h3>
    <form data-form="tx">
      <div class="two">${field('amount', 'Importo (€)', v.amount ?? '', 'text', 'inputmode="decimal" required')}${field('date', 'Data', v.date, 'text', 'required pattern="\\d{4}-\\d{2}(-\\d{2})?" placeholder="AAAA-MM-GG"')}</div>
      ${field('description', 'Cosa', v.description, 'text', 'placeholder="Es. Dark Ritual, sleeves"')}
      ${select('category', 'Categoria', [['', 'Nessuna'], ...spendCats().map((c) => [c.id, c.name]), ...(v.category && !spendCats().some((c) => c.id === v.category) ? [[v.category, v.category]] : [])], v.category || '')}
      ${pre.wishId ? `<label class="field"><span>Aggiungi alla collezione</span><select name="toCollection" id="f-toCollection">${cats('collezione').map((c) => `<option value="${esc(c.id)}">Sì, in ${esc(c.name)}</option>`).join('')}<option value="">No</option></select></label>` : ''}
      <div id="tx-warn"></div>
      <details ${t ? 'open' : ''}><summary class="mono">[+] Altri dettagli</summary>
        <div class="two">${field('shipping', 'Spedizione (€), se a parte', v.shippingSeparate ? v.shipping ?? '' : '', 'text', 'inputmode="decimal"')}${select('kind', 'Tipo', [['acquisto', 'Acquisto'], ['apertura', 'Apertura bustine'], ['vendita', 'Vendita']], v.kind)}</div>
        ${field('place', 'Dove', v.place, 'text', 'placeholder="Fiera, negozio, online"')}
        ${select('link', 'Collega a una carta o un lotto', [['', 'Nessuno'], ...linkOpts], (v.links || [])[0] || '')}
        ${area('notes', 'Note', v.notes)}
      </details>
      <div class="acts"><button class="act solid" type="submit">[✓] Salva</button>${t ? `<button class="act" type="button" data-act="del-tx" data-id="${esc(t.id)}">[×] Elimina</button>` : ''}</div>
    </form>`, { title: 'Soldi', id, pre });
  txWarn();
}
function txWarn() {
  const form = sheet.querySelector('form[data-form="tx"]');
  const box = document.getElementById('tx-warn');
  if (!form || !box) return;
  const amt = numOrNull(form.amount.value);
  const msgs = [];
  const wish = sheetCtx.pre && sheetCtx.pre.wishId ? store.byId('wishes', sheetCtx.pre.wishId) : null;
  if (wish && isNum(amt) && isNum(wish.maxPrice) && amt > wish.maxPrice) msgs.push(`Supera di ${eur(amt - wish.maxPrice)} il prezzo massimo che avevi deciso (${eur(wish.maxPrice)}).`);
  const b = theBudget();
  if (b && isNum(b.cap) && isNum(amt) && form.kind.value !== 'vendita') {
    const r = periodRange((form.date.value || today()).slice(0, 7), b.period || 'mese');
    const spent = spendOf(store.all('transactions').filter((t) => inRange(t.date, r) && t.id !== sheetCtx.id));
    if (spent + amt > b.cap) msgs.push(`Con questa spesa arrivi a ${eur(spent + amt)}, oltre il budget di ${eur(b.cap)}.`);
  }
  box.innerHTML = msgs.length ? `<div class="warnbox mono s">${msgs.map(esc).join('<br>')}<br>Puoi salvare comunque.</div>` : '';
}

// --- budget & goals
function openBudgetForm() {
  const b = theBudget() || { period: 'mese' };
  openSheet(`<h3>Budget</h3>
    <p class="mono s mute">Quanto vuoi spendere al massimo. Lo scegli tu e lo cambi quando vuoi.</p>
    <form data-form="budget">
      <div class="two">${field('cap', 'Cifra (€)', b.cap ?? '', 'text', 'inputmode="decimal" placeholder="Vuoto = nessun budget"')}${select('period', 'Ogni', PERIODS.map(([v, l]) => [v, l.toLowerCase()]), b.period)}</div>
      ${area('why', 'Perché questa cifra (facoltativo)', b.why)}
      <div class="acts"><button class="act solid" type="submit">[✓] Salva</button></div>
    </form>`, { title: 'Soldi' });
}
function openGoalForm(id = null, pre = {}) {
  const g = id ? store.byId('goals', id) : null;
  const v = { type: 'risparmio', from: today(), to: addDays(today(), 30), ...pre, ...(g || {}) };
  const wishes = store.all('wishes').filter(openWish);
  openSheet(`<h3>${g ? 'Obiettivo' : 'Nuovo obiettivo'}</h3>
    <form data-form="goal">
      ${select('type', 'Tipo', [['risparmio', 'Mettere da parte per una carta'], ['tetto', 'Non superare una cifra'], ['pausa', 'Pausa dagli acquisti']], v.type)}
      ${field('title', 'Nome', v.title, 'text', 'required placeholder="Es. Black Lotus, Fiera di Monaco"')}
      <div data-for="risparmio tetto">${field('amount', 'Cifra (€)', v.amount ?? '', 'text', 'inputmode="decimal"')}</div>
      <div data-for="risparmio">${select('wishId', 'Collegato a un want', [['', 'Nessuno'], ...wishes.map((w) => [w.id, w.name])], v.wishId || '')}</div>
      <div data-for="tetto pausa">
        ${select('category', 'Categoria di spesa', [['', 'Tutte'], ...spendCats().map((c) => [c.id, c.name])], v.category || '')}
        <div class="two">${field('from', 'Dal', v.from, 'date')}${field('to', 'Al', v.to, 'date')}</div>
      </div>
      ${area('note', 'Nota', v.note)}
      <div class="acts"><button class="act solid" type="submit">[✓] Salva</button>${g ? `<button class="act" type="button" data-act="del-goal" data-id="${esc(g.id)}">[×] Elimina</button>` : ''}</div>
    </form>`, { title: 'Obiettivi', id });
  goalFields();
}
function goalFields() {
  const form = sheet.querySelector('form[data-form="goal"]');
  if (!form) return;
  const t = form.type.value;
  form.querySelectorAll('[data-for]').forEach((el) => { el.hidden = !el.dataset.for.split(' ').includes(t); });
}
function openSaveForm(id) {
  const g = store.byId('goals', id);
  openSheet(`<h3>Metti da parte</h3>
    <p class="mono s mute">${esc(g.title)}: ${eur(savedOf(g))}${isNum(g.amount) ? ` di ${eur(g.amount)}` : ''}. I soldi messi da parte non sono spesa.</p>
    <form data-form="save">
      ${field('amount', 'Quanto (€). Un numero negativo li toglie', '', 'text', 'inputmode="decimal" required')}
      <div class="acts"><button class="act solid" type="submit">[✓] Aggiungi</button></div>
    </form>`, { title: 'Obiettivi', id });
}

// --- fairs
function openFairForm(id = null) {
  const f = id ? store.byId('fairs', id) : null;
  const v = { country: 'Italia', ...(f || {}) };
  openSheet(`<h3>${f ? 'Fiera' : 'Nuova fiera'}</h3>
    <form data-form="fair">
      ${field('name', 'Nome', v.name, 'text', 'required')}
      <div class="two">${field('start', 'Dal', v.start, 'date', 'required')}${field('end', 'Al', v.end, 'date')}</div>
      <div class="two">${field('city', 'Città', v.city)}${field('country', 'Paese', v.country)}</div>
      ${field('venue', 'Luogo', v.venue)}
      ${field('url', 'Sito (https://…)', v.url, 'url')}
      ${area('notes', 'Note', v.notes)}
      <div class="acts"><button class="act solid" type="submit">[✓] Salva</button>${f ? `<button class="act" type="button" data-act="del-fair" data-id="${esc(f.id)}">[×] Elimina</button>` : ''}</div>
    </form>`, { title: 'Fiere', id });
}

// --- sync setup
function openSyncForm() {
  const c = sync.config() || {};
  // On GitHub Pages the address already names the owner (nome.github.io).
  const host = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname);
  const owner = c.owner || (host ? host[1] : '');
  openSheet(`<h3>Sincronizzazione</h3>
    <p class="mono s mute">Telefono e computer vedono gli stessi dati. Il token resta solo su questo dispositivo.</p>
    <form data-form="sync">
      ${field('owner', 'Nome utente GitHub', owner, 'text', 'required autocapitalize="off" autocomplete="off"')}
      ${field('repo', 'Repository dei dati', c.repo || 'collezioni-dati', 'text', 'required autocapitalize="off" autocomplete="off"')}
      ${field('token', 'Token di accesso (inizia con github_pat_)', c.token, 'password', 'required autocomplete="off"')}
      <div class="acts"><button class="act solid" type="submit">[↻] Collega e sincronizza</button></div>
    </form>`, { title: 'Impostazioni' });
}

// --- photos: shrink before saving so the dataset stays light
function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 720; const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.78));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Immagine non leggibile')); };
    img.src = url;
  });
}

// ---------------------------------------------------------------- events
let pendingDelete = null;
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) { if (e.target === sheet) closeSheet(); return; }
  const a = el.dataset.act; const id = el.dataset.id;
  const S = store.get();
  switch (a) {
    case 'close': closeSheet(); break;
    case 'open': go(`carta-${encodeURIComponent(id)}`); break;
    case 'view': ui.view = el.dataset.v; saveUi(); render(); break;
    case 'cat': ui.cat = el.dataset.v; ui.showArchive = false; saveUi(); render(); break;
    case 'goto-cat': ui.cat = id; saveUi(); go('carte'); break;
    case 'goto-wants': { const w = cats('wants')[0]; if (w) { ui.cat = w.id; saveUi(); } go('carte'); break; }
    case 'categories': openCategories(); break;
    case 'new-cat': openCatForm(null, el.dataset.kind || 'collezione'); break;
    case 'edit-cat': openCatForm(id); break;
    case 'cat-del': { const box = document.getElementById('cat-del-box'); box.hidden = false; el.hidden = true; break; }
    case 'cat-del-confirm': {
      const c = catById(sheetCtx.id); if (!c) break;
      const sel = sheet.querySelector('#f-moveTo'); const to = sel ? sel.value || null : null;
      const coll = c.kind === 'wants' ? 'wishes' : 'holdings';
      for (const r of S[coll].filter((x) => x.categoryId === c.id)) store.put(coll, { ...r, categoryId: to });
      store.remove('categories', c.id);
      if (ui.cat === c.id) ui.cat = 'tutte';
      toast('Categoria eliminata'); openCategories(); render(); break;
    }
    case 'spend-cats': openSpendCats(); break;
    case 'edit-spend': openSpendForm(id || null); break;
    case 'spend-del': {
      store.setSetting('spendCats', spendCats().filter((c) => c.id !== id));
      for (const t of S.transactions.filter((x) => x.category === id)) store.put('transactions', { ...t, category: null });
      openSpendCats(); render(); break;
    }
    case 'checklist': ui.showChecklist = !ui.showChecklist; saveUi(); render(); break;
    case 'lots': ui.showLots = !ui.showLots; render(); break;
    case 'toggle-checks': ui.showChecks = !ui.showChecks; render(); break;
    case 'add-card': openAddCard(); break;
    case 'add-wish': openAddCard({ asWish: true }); break;
    case 'fill-images': {
      el.disabled = true;
      const todo = S.holdings.filter((h) => !h.image && !h.photoFront && h.name);
      let found = 0;
      for (const [i, h] of todo.entries()) {
        el.textContent = `[⌕] Cerco ${i + 1} di ${todo.length}…`;
        try {
          const r = h.game === 'Magic' ? await lookupMagicByCode(h.code) : h.game === 'Yu-Gi-Oh!' ? await lookupYugiohByName(h.name) : null;
          if (r) { store.put('holdings', { ...store.byId('holdings', h.id), ...r }); found++; }
        } catch { /* skip this one */ }
        await new Promise((res) => setTimeout(res, 120)); // be gentle with the databases
      }
      toast(`${found} immagini trovate su ${todo.length}`);
      render();
      break;
    }
    case 'find-image': openAddCard({ attachTo: id }); break;
    case 'pick-game': store.setSetting('lastGame', el.dataset.v); openAddCard({ attachTo: sheetCtx.attachTo, asWish: sheetCtx.asWish, game: el.dataset.v, q: (document.getElementById('f-q') || {}).value || '' }); break;
    case 'manual-card': if (sheetCtx.asWish) openWishForm(null, { game: sheetCtx.game }); else openCardForm({ game: sheetCtx.game }); break;
    case 'pick-result': {
      const c = sheetCtx.results[Number(el.dataset.i)];
      if (sheetCtx.attachTo) {
        const h = store.byId('holdings', sheetCtx.attachTo);
        store.put('holdings', { ...h, image: c.image, imageSmall: c.imageSmall, imageSource: c.source });
        closeSheet(); toast('Immagine aggiunta'); render();
      } else if (sheetCtx.asWish) {
        openWishForm(null, { name: c.name, game: c.game, detail: [c.set, c.code].filter(Boolean).join(' / ') || null, image: c.image, imageSmall: c.imageSmall });
      } else {
        openCardForm({ name: c.name, game: c.game, code: c.code, set: c.set, language: c.language, rarity: c.rarity, image: c.image, imageSmall: c.imageSmall, imageSource: c.source, extId: c.extId, sets: c.sets, priceEur: c.priceEur, sourceLink: c.link });
      }
      break;
    }
    case 'edit-card': openCardForm({}, { id }); break;
    case 'del-card':
      if (pendingDelete === id) { store.remove('holdings', id); pendingDelete = null; toast('Carta eliminata'); go('carte'); }
      else { pendingDelete = id; el.textContent = '[×] Premi ancora per eliminare'; setTimeout(() => { if (pendingDelete === id) { pendingDelete = null; render(); } }, 4000); }
      break;
    case 'show-back': {
      const h = store.byId('holdings', id);
      openSheet(`<div class="art" style="margin-top:12px"><img src="${esc(h.photoBack)}" alt="Retro di ${esc(h.name)}"></div>`, { title: 'Retro', noFocus: true });
      break;
    }
    case 'card-to-wish': {
      const f = readCardForm(sheet.querySelector('form[data-form="card"]'));
      const p = sheetCtx.pre || {};
      const catId = defaultWants() || resolveNewCat({ categoryId: '__new', newCat: 'Wants' }, 'wants');
      store.put('wishes', { id: uid('DES'), categoryId: catId, game: f.game, name: f.name, detail: [f.code, f.set, f.variant].filter(Boolean).join(' / ') || null, reason: f.reason, notes: f.notes, added: today(), state: 'idea', image: p.image || null, imageSmall: p.imageSmall || null, source: 'Inserita nell\'app' });
      closeSheet(); toast('Aggiunta ai wants'); ui.cat = catId; saveUi(); go('carte'); break;
    }
    case 'wish': openWishSheet(id); break;
    case 'w-edit': openWishForm(id); break;
    case 'w-like': store.put('wishes', { ...store.byId('wishes', id), state: 'mipiace' }); openWishSheet(id); render(); break;
    case 'w-wait': openWaitForm(id); break;
    case 'w-goal': { const w = store.byId('wishes', id); openGoalForm(null, { type: 'risparmio', title: w.name, amount: w.maxPrice, wishId: w.id }); break; }
    case 'wait-days': {
      sheet.querySelectorAll('[data-act="wait-days"]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
      sheet.querySelector('#f-waitUntil').value = addDays(today(), Number(el.dataset.d));
      break;
    }
    case 'w-yes': store.put('wishes', { ...store.byId('wishes', id), state: 'pronto', decided: today() }); toast('Segnato come deciso'); openWishSheet(id); render(); break;
    case 'w-no': openOutcomeForm(id, 'no'); break;
    case 'w-later': openOutcomeForm(id, 'later'); break;
    case 'w-buy': { const w = store.byId('wishes', id); openTxForm(null, { wishId: id, description: w.name, category: w.spendCategory || '' }); break; }
    case 'w-delete': store.remove('wishes', id); closeSheet(); render(); break;
    case 'archive': ui.showArchive = !ui.showArchive; render(); break;
    case 'period': ui.period = el.dataset.v; saveUi(); render(); break;
    case 'month': {
      const step = MONTHS_IN[curPeriod()] * Number(el.dataset.d);
      const [y, m] = ui.month.split('-').map(Number); ui.month = new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 7); render(); break;
    }
    case 'add-tx': openTxForm(); break;
    case 'edit-tx': openTxForm(id); break;
    case 'del-tx': store.remove('transactions', id); closeSheet(); render(); break;
    case 'budget': openBudgetForm(); break;
    case 'add-goal': openGoalForm(); break;
    case 'edit-goal': openGoalForm(id); break;
    case 'g-save': openSaveForm(id); break;
    case 'del-goal': store.remove('goals', id); closeSheet(); render(); break;
    case 'add-fair': openFairForm(); break;
    case 'edit-fair': openFairForm(id); break;
    case 'del-fair': store.remove('fairs', id); closeSheet(); render(); break;
    case 'country': ui.country = el.dataset.v; render(); break;
    case 'past-fairs': ui.showPastFairs = !ui.showPastFairs; render(); break;
    case 'export-json': download(`collezioni-${today()}.json`, JSON.stringify(store.exportAll(), null, 1)); break;
    case 'export-csv': { const c = el.dataset.c; download(`collezioni-${c}-${today()}.csv`, toCSV(S[c].map(({ photoFront, photoBack, ...r }) => r)), 'text/csv'); break; }
    case 'import-replace': store.replaceAll(sheetCtx.data); ensureCategories(); closeSheet(); toast('Dati sostituiti'); render(); break;
    case 'import-merge': store.merge(sheetCtx.data); ensureCategories(); closeSheet(); toast('Dati uniti'); render(); break;
    case 'sync-setup': openSyncForm(); break;
    case 'sync-off': sync.clearConfig(); render(); toast('Sincronizzazione disattivata su questo dispositivo'); break;
    case 'sync-now': el.disabled = true; try { await sync.syncNow(); ensureCategories(); toast('Sincronizzato'); } catch (err) { toast(err.message); } render(); break;
    default: break;
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const f = Object.fromEntries(new FormData(form));
  const kind = form.dataset.form;
  if (kind === 'search') { doSearch(f.q); return; }
  if (kind === 'cat') {
    const name = f.name.trim(); if (!name) return;
    if (sheetCtx.id) store.put('categories', { ...catById(sheetCtx.id), name });
    else { const c = store.put('categories', { id: uid('CAT'), name, kind: f.kind || sheetCtx.kind, order: store.all('categories').length }); ui.cat = c.id; saveUi(); }
    openCategories(); render(); return;
  }
  if (kind === 'spend') {
    const name = f.name.trim(); if (!name) return;
    const list = spendCats().slice();
    if (sheetCtx.id) { const i = list.findIndex((c) => c.id === sheetCtx.id); list[i] = { ...list[i], name }; } else list.push({ id: uid('SPE'), name });
    store.setSetting('spendCats', list); openSpendCats(); render(); return;
  }
  if (kind === 'card') {
    const data = readCardForm(form);
    data.categoryId = resolveNewCat(data, 'collezione'); delete data.newCat;
    const p = sheetCtx.pre || {};
    if (form.setpick && form.setpick.value !== '' && p.sets) { const s = p.sets[Number(form.setpick.value)]; if (!form.code.value.trim()) data.code = s.code; if (!form.set.value.trim()) data.set = s.name; if (!form.rarity.value.trim()) data.rarity = s.rarity; }
    if (sheetCtx.id) {
      store.put('holdings', { ...store.byId('holdings', sheetCtx.id), ...data, updated: today() });
      closeSheet(); render();
    } else {
      const rec = { id: uid(data.game === 'Magic' ? 'MTG' : data.game === 'Yu-Gi-Oh!' ? 'YGO' : 'ALT'), ...data, image: p.image || null, imageSmall: p.imageSmall || null, imageSource: p.imageSource || null, extId: p.extId || null, source: 'Inserita nell\'app', updated: today() };
      store.put('holdings', rec);
      if (isNum(p.priceEur)) store.put('valuations', { id: uid('VAL'), holdingId: rec.id, amount: p.priceEur, currency: 'EUR', date: today(), type: 'stima Scryfall', unit: 'Unitario, stampa del database', source: p.sourceLink || 'Scryfall', notes: 'Prezzo di riferimento del database: non è costo pagato né prezzo di vendita.' });
      closeSheet(); toast('Aggiunta'); go(`carta-${encodeURIComponent(rec.id)}`);
    }
    return;
  }
  if (kind === 'wish') {
    const w = sheetCtx.id ? store.byId('wishes', sheetCtx.id) : { id: uid('DES'), added: today(), state: 'idea', source: 'Inserita nell\'app', image: (sheetCtx.pre || {}).image || null, imageSmall: (sheetCtx.pre || {}).imageSmall || null };
    const categoryId = resolveNewCat({ categoryId: f.categoryId, newCat: (f.newCat || '').trim() || null }, 'wants');
    const rec = store.put('wishes', { ...w, categoryId, name: f.name.trim(), game: f.game, detail: (f.detail || '').trim() || null, spendCategory: f.category || null, reason: (f.reason || '').trim() || null, notes: (f.notes || '').trim() || null,
      maxPrice: numOrNull(f.maxPrice), ...(f.waitUntil ? { waitUntil: f.waitUntil } : {}) });
    if (!sheetCtx.id) { ui.cat = categoryId; saveUi(); }
    openWishSheet(rec.id); render(); return;
  }
  if (kind === 'wait') {
    const w = store.byId('wishes', sheetCtx.id);
    store.put('wishes', { ...w, state: 'attesa', reason: f.reason.trim() || w.reason, maxPrice: numOrNull(f.maxPrice), waitUntil: f.waitUntil, waitSince: today() });
    toast(`In attesa fino al ${dateLabel(f.waitUntil)}`); openWishSheet(w.id); render(); return;
  }
  if (kind === 'w-no') { const w = store.byId('wishes', sheetCtx.id); store.put('wishes', { ...w, state: 'archiviato', outcomeNote: f.outcomeNote.trim() || null, closed: today() }); closeSheet(); render(); return; }
  if (kind === 'w-later') { const w = store.byId('wishes', sheetCtx.id); store.put('wishes', { ...w, state: 'attesa', waitUntil: f.waitUntil }); openWishSheet(w.id); render(); return; }
  if (kind === 'tx') {
    const t = sheetCtx.id ? store.byId('transactions', sheetCtx.id) : { id: uid('TX'), source: 'Inserito nell\'app' };
    const ship = numOrNull(f.shipping);
    const rec = { ...t, amount: numOrNull(f.amount), date: f.date, kind: f.kind, category: f.category || null, place: (f.place || '').trim() || null, description: (f.description || '').trim() || null, notes: (f.notes || '').trim() || null, currency: 'EUR',
      shipping: isNum(ship) ? ship : t.shipping ?? null, shippingSeparate: isNum(ship), links: f.link ? [f.link] : (t.links || []), reconciliation: f.link ? 'Collegato' : t.reconciliation || 'Da associare' };
    const p = sheetCtx.pre || {};
    if (p.wishId) {
      const w = store.byId('wishes', p.wishId);
      // The want is closed and, only if asked, a new card is created: the want itself never becomes a card.
      if (f.toCollection) {
        const h = { id: uid(w.game === 'Magic' ? 'MTG' : w.game === 'Yu-Gi-Oh!' ? 'YGO' : 'ALT'), categoryId: f.toCollection, game: w.game, name: w.name, variant: w.detail || null, status: 'posseduta', copiesMin: 1, copiesExact: true, cost: rec.amount, image: w.image || null, imageSmall: w.imageSmall || null, reason: w.reason || null, source: 'Acquisto da want', updated: today() };
        store.put('holdings', h); rec.links = [h.id]; rec.reconciliation = 'Collegato';
      }
      store.put('wishes', { ...w, state: 'acquistato', closed: today(), outcomeNote: `Acquistato a ${eur(rec.amount)}` });
    }
    store.put('transactions', rec);
    closeSheet(); toast('Spesa salvata'); render(); return;
  }
  if (kind === 'budget') {
    const old = theBudget() || {};
    store.put('budgets', { ...old, id: 'budget', period: f.period, cap: numOrNull(f.cap), why: f.why.trim() || null, since: today() });
    ui.period = f.period; saveUi();
    closeSheet(); render(); return;
  }
  if (kind === 'goal') {
    const g = sheetCtx.id ? store.byId('goals', sheetCtx.id) : { id: uid('OBJ'), deposits: [] };
    const base = { ...g, title: f.title.trim(), type: f.type, amount: numOrNull(f.amount), note: f.note.trim() || null };
    if (f.type === 'risparmio') Object.assign(base, { wishId: f.wishId || null });
    else Object.assign(base, { category: f.category || null, from: f.from || today(), to: f.to || addDays(today(), 30) });
    store.put('goals', base);
    closeSheet(); render(); return;
  }
  if (kind === 'save') {
    const g = store.byId('goals', sheetCtx.id); const amt = numOrNull(f.amount);
    if (!isNum(amt)) return;
    store.put('goals', { ...g, deposits: [...(g.deposits || []), { date: today(), amount: amt }] });
    closeSheet(); toast(`Messi da parte: ${eur(savedOf(store.byId('goals', g.id)))}`); render(); return;
  }
  if (kind === 'fair') {
    const x = sheetCtx.id ? store.byId('fairs', sheetCtx.id) : { id: uid('FIE'), source: 'Inserita a mano' };
    store.put('fairs', { ...x, name: f.name.trim(), start: f.start, end: f.end || null, city: f.city.trim() || null, country: f.country.trim() || null, venue: f.venue.trim() || null, url: f.url.trim() || null, notes: f.notes.trim() || null });
    closeSheet(); render(); return;
  }
  if (kind === 'sync') {
    sync.saveConfig({ owner: f.owner.trim(), repo: f.repo.trim(), token: f.token.trim(), path: 'collezioni.json', branch: 'main' });
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = '[↻] Collego…';
    try { await sync.syncNow(); ensureCategories(); closeSheet(); toast('Sincronizzazione attiva'); go('home'); } catch (err) { btn.disabled = false; btn.textContent = '[↻] Collega e sincronizza'; toast(err.message); }
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'q') { ui.q = e.target.value; render(); }
  if (e.target.closest && e.target.closest('form[data-form="tx"]')) txWarn();
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'f-categoryId') { const box = document.getElementById('newcat-box'); if (box) { box.hidden = t.value !== '__new'; if (!box.hidden) box.querySelector('input').focus(); } }
  if (t.id === 'f-type' && t.closest('form[data-form="goal"]')) goalFields();
  if (t.dataset && t.dataset.photo && t.files && t.files[0]) {
    try { const data = await readPhoto(t.files[0]); const h = store.byId('holdings', t.dataset.id); store.put('holdings', { ...h, [t.dataset.photo]: data }); toast('Foto salvata'); render(); } catch (err) { toast(err.message); }
  }
  if (t.id === 'import-file' && t.files && t.files[0]) {
    try {
      const data = JSON.parse(await t.files[0].text());
      const n = (c) => (Array.isArray(data[c]) ? data[c].length : 0);
      openSheet(`<h3>Importa</h3><p class="mono">Il file contiene: ${n('holdings')} carte, ${n('wishes')} wants, ${n('transactions')} spese, ${n('fairs')} fiere.</p>
        <p class="mono s mute note">Unisci tiene i dati di entrambi e sceglie la versione più recente di ogni voce. Sostituisci cancella quelli attuali.</p>
        <div class="acts"><button class="act solid" data-act="import-merge">[+] Unisci</button><button class="act" data-act="import-replace">[!] Sostituisci tutto</button></div>`, { title: 'Importa', data, noFocus: true });
    } catch { toast('Il file non è un JSON valido'); }
    t.value = '';
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });
window.addEventListener('hashchange', () => { closeSheet(); window.scrollTo(0, 0); render(); });

// ---------------------------------------------------------------- boot
store.onChange((s, meta) => {
  if (meta.fromSync) { ensureCategories(); return; }
  sync.scheduleSync((err) => { if (err) toast(err.message); else if (route().name === 'impostazioni') render(); });
});
(async () => {
  await store.load();
  ensureCategories();
  render();
  if (sync.configured()) { try { await sync.syncNow(); ensureCategories(); render(); } catch (err) { toast(err.message); } }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();

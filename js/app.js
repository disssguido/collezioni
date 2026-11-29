import * as store from './store.js';
import * as sync from './sync.js';
import { searchMagic, searchYugioh, isJapaneseOcgCode, lookupMagicByCode, lookupYugiohByName } from './api.js';
import { esc, eur, isNum, sum, today, addDays, monthName, monShort, dateLabel, uid, toCSV, download, toast, pad2, safeUrl } from './util.js';

const app = document.getElementById('app');
const nav = document.getElementById('nav');
const sheet = document.getElementById('sheet');

// ---------------------------------------------------------------- UI state (per device)
const ui = {
  collection: 'Tutto', view: 'galleria', showChecklist: false, q: '',
  month: today().slice(0, 7), showArchive: false, showPastFairs: false, country: 'Tutti',
};
try { Object.assign(ui, JSON.parse(localStorage.getItem('collezioni-ui') || '{}'), { month: today().slice(0, 7) }); } catch { /* ignore */ }
const saveUi = () => { try { localStorage.setItem('collezioni-ui', JSON.stringify({ collection: ui.collection, view: ui.view, showChecklist: ui.showChecklist })); } catch { /* ignore */ } };

// ---------------------------------------------------------------- vocab
const STATUS = {
  posseduta: ['Posseduta', '●'], da_verificare: ['Da verificare', '◌'], non_posseduta: ['Non posseduta', '○'],
};
const WISH = {
  idea: ['Idea', '○'], mipiace: ['Mi piace e basta', '○'], attesa: ['In attesa', '○'], rivedere: ['Da rivedere', '●'],
  pronto: ['Deciso', '●'], acquistato: ['Acquistato', '●'], archiviato: ['Archiviato', '◌'],
};
const CATS = { collezione: 'Collezione', gioco: 'Gioco', aperture: 'Aperture', accessori: 'Accessori' };
const CONDITIONS = ['', 'Mint', 'Near Mint', 'EX+', 'EX', 'Circa EX', 'Good', 'Light Played', 'Played', 'Poor'];
const tag = ([label, dot], cls = '') => `<span class="tag ${cls}">[${dot} ${esc(label)}]</span>`;
const statusTag = (s) => tag(STATUS[s] || [s || 'Stato non indicato', '◌']);
const wishState = (w) => (w.state === 'attesa' && w.waitUntil && w.waitUntil <= today() ? 'rivedere' : w.state || 'idea');

// ---------------------------------------------------------------- routing
const ROUTES = ['collezione', 'desideri', 'soldi', 'fiere', 'dati'];
const NAV_LABEL = { collezione: 'Collezione', desideri: 'Desideri', soldi: 'Soldi', fiere: 'Fiere', dati: 'Dati' };
function route() {
  const h = (location.hash || '').slice(1);
  if (h.startsWith('carta-')) return { name: 'carta', id: decodeURIComponent(h.slice(6)) };
  return { name: ROUTES.includes(h) ? h : 'collezione' };
}
const go = (hash) => { if (location.hash === `#${hash}`) render(); else location.hash = hash; };

// ---------------------------------------------------------------- shared bits
const art = (rec, { big = false } = {}) => {
  const photo = rec.photoFront;
  const img = photo || safeUrl(big ? rec.image : rec.imageSmall || rec.image);
  if (img) {
    return `<div class="art"><img src="${esc(img)}" alt="${esc(rec.name)}" loading="lazy" decoding="async">${photo ? '' : '<span class="ref">Immagine di riferimento</span>'}</div>`;
  }
  return `<div class="art"><span class="ph">[Nessuna immagine]</span></div>`;
};
const bar = (left, right = '') => `<div class="bar"><span class="brand">${esc(left)}</span><span>${right}</span></div>`;
const holdingMeta = (h) => [h.variant, h.code, h.set].filter(Boolean).slice(0, 2).join(' / ');

// ---------------------------------------------------------------- COLLEZIONE
function viewCollezione() {
  const S = store.get();
  const cols = ['Tutto', ...new Set(S.holdings.map((h) => h.collection).filter(Boolean))];
  if (!cols.includes(ui.collection)) ui.collection = 'Tutto';
  const q = ui.q.trim().toLowerCase();
  let items = S.holdings.filter((h) => ui.collection === 'Tutto' || h.collection === ui.collection);
  if (q) items = items.filter((h) => [h.name, h.code, h.variant, h.set].join(' ').toLowerCase().includes(q));
  const owned = items.filter((h) => h.status === 'posseduta').length;
  const isDmg = ui.collection === 'Maga Nera';
  let ghosts = [];
  if (isDmg && ui.showChecklist) {
    ghosts = S.checklist.filter((c) => !q || [c.name, c.code, c.variant].join(' ').toLowerCase().includes(q));
  }
  const title = ui.collection === 'Tutto' ? 'Tutto' : ui.collection.replace(/, cartella app.*$/, '');
  const total = items.length;

  let body;
  if (!S.holdings.length && !sync.configured()) {
    body = `<div class="empty"><p class="h3">La collezione è ancora vuota su questo dispositivo.</p><p class="mono mute note">Se hai già i tuoi dati, apri [Dati] e attiva la sincronizzazione: le carte arrivano da sole. Altrimenti premi [+] Aggiungi.</p><p><a class="act" href="#dati">[→] Vai a Dati</a></p></div>`;
  } else if (!total && !ghosts.length) {
    body = `<div class="empty"><p class="h3">Nessuna carta qui.</p><p class="mono mute note">Premi [+] Aggiungi e cerca una carta per nome o codice.</p></div>`;
  } else if (ui.view === 'tabella') {
    body = `<div class="scroll-x"><table class="t"><thead><tr><th>Nome</th><th>Codice</th><th>Variante</th><th>Lingua</th><th class="num">Copie</th><th>Stato</th></tr></thead><tbody>
      ${items.map((h) => `<tr class="click" data-act="open" data-id="${esc(h.id)}"><td><b>${esc(h.name)}</b></td><td class="mono s">${esc(h.code || '')}</td><td>${esc(h.variant || '')}</td><td>${esc(h.language || '')}</td><td class="num">${h.copiesMin ?? '?'}${h.copiesExact ? '' : '+'}</td><td>${statusTag(h.status)}</td></tr>`).join('')}
      ${ghosts.map((c) => `<tr><td>${esc(c.name)}</td><td class="mono s">${esc(c.code || '')}</td><td>${esc(c.variant || '')}</td><td></td><td class="num">0</td><td>${statusTag('non_posseduta')}</td></tr>`).join('')}
      </tbody></table></div>`;
  } else {
    body = `<div class="grid">${items.map((h, i) => `
      <button class="tile" data-act="open" data-id="${esc(h.id)}">
        <span class="mono s">${pad2(i + 1)}/${pad2(total)}</span>
        ${art(h)}
        <span class="name">${esc(h.name)}</span>
        <span class="meta">${esc(holdingMeta(h))}</span>
        ${statusTag(h.status)}
      </button>`).join('')}
      ${ghosts.map((c) => `
      <div class="tile ghost">
        <span class="mono s">${esc(c.id)}</span>
        <div class="art"><span class="ph">[Checklist]</span></div>
        <span class="name">${esc(c.name)}</span>
        <span class="meta">${esc([c.variant, c.code].filter(Boolean).join(' / '))}</span>
        ${statusTag('non_posseduta')}
      </div>`).join('')}</div>`;
  }

  const lots = S.lots.filter((l) => ui.collection === 'Tutto' || S.holdings.some((h) => h.lotId === l.id && h.collection === ui.collection));
  return `
  ${bar('Le mie collezioni', `<button class="link" data-act="add-card">[+] Aggiungi</button>`)}
  <h1 class="display">${esc(title)}</h1>
  <div class="row"><span class="mono">[${owned} ${owned === 1 ? 'voce posseduta' : 'voci possedute'}${total - owned ? `, ${total - owned} da verificare` : ''}]</span>
    <span class="mono"><button class="link ${ui.view === 'galleria' ? 'on' : 'mute'}" data-act="view" data-v="galleria">Galleria</button> / <button class="link ${ui.view === 'tabella' ? 'on' : 'mute'}" data-act="view" data-v="tabella">Tabella</button></span></div>
  <hr class="rule">
  <div class="filters" role="group" aria-label="Collezioni">
    ${cols.map((c) => `<button class="filter" data-act="col" data-c="${esc(c)}" aria-pressed="${c === ui.collection}"><i></i>${esc(c.replace(/, cartella app.*$/, ''))}</button>`).join('')}
  </div>
  <label class="field"><span>Filtra per nome o codice</span><input id="q" type="search" value="${esc(ui.q)}" autocomplete="off"></label>
  ${items.some((h) => !h.image && !h.photoFront) ? `<p class="note"><button class="link" data-act="fill-images">[⌕] Cerca le immagini di riferimento mancanti</button></p>` : ''}
  ${isDmg ? `<p class="note"><button class="link" data-act="checklist">${ui.showChecklist ? '[−] Nascondi checklist' : '[+] Mostra anche la checklist'}</button> <span class="mono s mute">Le voci della checklist restano non possedute.</span></p>` : `<p class="mono s mute note">Mostro solo ciò che possiedi o devi verificare.</p>`}
  ${body}
  ${lots.length ? `<h2 class="h2">Lotti e set</h2><div class="list">${lots.map((l) => `
    <div class="item"><div class="grow"><div class="h3">${esc(l.name)}</div>
      <div class="mono s mute">${esc(l.type || '')}${l.completeness ? ` / ${esc(l.completeness)}` : ''}</div>
      <span class="tag">[${l.sealed ? '● Sigillato' : '○ Non sigillato'}]</span></div>
      <div class="amt">${eur(l.cost)}</div></div>`).join('')}</div>
    <p class="mono s mute note">Il costo di un lotto si conta una volta e non viene diviso tra le carte.</p>` : ''}`;
}

// ---------------------------------------------------------------- CARTA (detail)
function viewCarta(id) {
  const S = store.get();
  const h = store.byId('holdings', id);
  if (!h) return `${bar('Collezione', '<a class="link" href="#collezione">Chiudi</a>')}<p class="h3 note">Questa carta non c'è più.</p>`;
  const lot = h.lotId ? store.byId('lots', h.lotId) : null;
  const vals = S.valuations.filter((v) => v.holdingId === h.id);
  const tx = S.transactions.filter((t) => (t.links || []).includes(h.id));
  const kv = (rows) => `<dl class="kv">${rows.filter(([, v]) => v !== undefined).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v === null || v === '' ? '<span class="mute">Non noto</span>' : esc(v)}</dd>`).join('')}</dl>`;
  return `
  ${bar(h.collection ? h.collection.replace(/, cartella app.*$/, '') : 'Collezione', '<a class="link" href="#collezione">Chiudi</a>')}
  <div class="detail" style="margin-top:14px">
    <div class="detail-img">
      ${h.photoFront ? `<div class="art"><img src="${esc(h.photoFront)}" alt="Foto fronte di ${esc(h.name)}"></div>` : art(h, { big: true })}
      <div class="row" style="margin-top:10px"><span class="name">${esc(h.name)}</span>
        <span class="mono">${h.photoBack ? `<button class="link" data-act="show-back" data-id="${esc(h.id)}">Retro</button>` : ''}</span></div>
      <div class="acts">
        <button class="act" data-act="find-image" data-id="${esc(h.id)}">[⌕] Immagine di riferimento</button>
        <label class="act">[+] Foto fronte<input class="sr" type="file" accept="image/*" data-photo="photoFront" data-id="${esc(h.id)}"></label>
        <label class="act">[+] Foto retro<input class="sr" type="file" accept="image/*" data-photo="photoBack" data-id="${esc(h.id)}"></label>
      </div>
    </div>
    <div>
      <div class="code">${esc(h.code || h.name)}</div>
      ${statusTag(h.status)}
      <hr class="rule">
      <p class="mono">[Scheda]</p>
      ${kv([['Gioco', h.game], ['Variante', h.variant], ['Set', h.set], ['Rarità', h.rarity], ['Lingua', h.language],
        ['Copie', h.copiesMin === null || h.copiesMin === undefined ? null : `${h.copiesMin}${h.copiesExact ? '' : ', numero esatto non noto'}`],
        ['Condizione', h.condition], ['Costo pagato', h.cost === null || h.cost === undefined ? (lot ? `Nel lotto: ${lot.name}` : null) : eur(h.cost)],
        ['Fonte', h.source], ['Aggiornata', h.updated || (h._u || '').slice(0, 10)]])}
      ${h.reason ? `<hr class="rule"><p class="h3">Perché l'ho scelta</p><p class="mono note">${esc(h.reason)}</p>` : ''}
      ${h.notes ? `<hr class="rule"><p class="mono">[Note e cose da verificare]</p><p class="note" style="font-size:14px;line-height:1.5">${esc(h.notes)}</p>` : ''}
      ${vals.length ? `<hr class="rule"><p class="mono">[Stime di mercato, non sono spesa]</p>${kv(vals.map((v) => [`${v.type || 'stima'} ${dateLabel(v.date)}`, `${eur(v.amount)}${v.unit ? ` / ${v.unit}` : ''}`]))}` : ''}
      ${tx.length ? `<hr class="rule"><p class="mono">[Movimenti collegati]</p>${kv(tx.map((t) => [dateLabel(t.date), eur(t.amount)]))}` : ''}
      <div class="acts" style="margin-top:22px">
        <button class="act solid" data-act="edit-card" data-id="${esc(h.id)}">[✎] Modifica</button>
        <button class="act" data-act="del-card" data-id="${esc(h.id)}">[×] Elimina</button>
      </div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- DESIDERI
function viewDesideri() {
  const S = store.get();
  const groups = { rivedere: [], pronto: [], attesa: [], idea: [], mipiace: [], acquistato: [], archiviato: [] };
  for (const w of S.wishes) (groups[wishState(w)] || groups.idea).push(w);
  groups.attesa.sort((a, b) => (a.waitUntil || '').localeCompare(b.waitUntil || ''));

  const ticket = (w) => `
    <article class="ticket" style="--notch:150px">
      ${art(w)}
      <div class="tname">${esc(w.name)}</div>
      <div class="row">${tag(WISH.rivedere)}<span class="mono mute">Dal ${dateLabel(w.waitUntil)}</span></div>
      <hr class="rule hair">
      ${w.reason ? `<p class="mono" style="font-size:12px">${esc(w.reason)}</p>` : ''}
      <dl class="kv"><dt>Prezzo max</dt><dd>${eur(w.maxPrice)}</dd><dt>In lista dal</dt><dd>${dateLabel(w.added)}</dd>${w.detail ? `<dt>Versione</dt><dd>${esc(w.detail)}</dd>` : ''}</dl>
      <p class="h3" style="margin-top:18px;font-size:16px">La vuoi ancora?</p>
      <div class="acts">
        <button class="act" data-act="w-yes" data-id="${esc(w.id)}">[Ancora sì]</button>
        <button class="act" data-act="w-no" data-id="${esc(w.id)}">[Non più]</button>
        <button class="act" data-act="w-later" data-id="${esc(w.id)}">[Rimanda]</button>
      </div>
    </article>`;
  const line = (w, actions) => `
    <div class="item"><div class="grow">
      <div class="h3">${esc(w.name)}</div>
      <div class="mono s mute" style="margin:4px 0">${esc([w.detail, w.reason].filter(Boolean).join(' / '))}</div>
      ${tag(WISH[wishState(w)])}${w.originalState && wishState(w) === 'idea' ? ` <span class="tag">[${esc(w.originalState)}]</span>` : ''}
      <div class="acts">${actions}</div></div>
      ${w.state === 'attesa' || w.state === 'pronto' ? `<div class="mono" style="text-align:right">${w.waitUntil && w.state === 'attesa' ? `Rivedi dal<br>${dateLabel(w.waitUntil)}` : ''}${isNum(w.maxPrice) ? `<br>Max ${eur(w.maxPrice)}` : ''}</div>` : ''}
    </div>`;
  const section = (n, title, sub, list, render) => list.length ? `
    <p class="mono section-label">${pad2(n)} / ${esc(title)}</p>${sub ? `<p class="mono s mute">${esc(sub)}</p>` : ''}
    ${render(list)}` : '';
  let n = 0;
  return `
  ${bar('Desideri', `<button class="link" data-act="add-wish">[+] Nuovo</button>`)}
  <h1 class="display">Aspet<br>tare.</h1>
  <p class="mono s mute">Da qui non si compra nulla. Un desiderio diventa spesa solo dopo l'attesa che scegli tu.</p>
  <hr class="rule">
  ${S.wishes.length ? '' : '<div class="empty"><p class="h3">Nessun desiderio.</p><p class="mono mute note">Aggiungine uno con [+] Nuovo, oppure dalla ricerca carte.</p></div>'}
  ${section(++n, 'Da rivedere', "L'attesa che avevi scelto è finita. Decidi quando vuoi.", groups.rivedere, (l) => l.map(ticket).join(''))}
  ${section(++n, 'Deciso', 'Hai confermato dopo l\'attesa. Registra la spesa solo quando compri davvero.', groups.pronto, (l) => `<div class="list">${l.map((w) => line(w, `<button class="act" data-act="w-buy" data-id="${esc(w.id)}">[€] Registra acquisto</button><button class="act text" data-act="w-no" data-id="${esc(w.id)}">[Non più]</button>`)).join('')}</div>`)}
  ${section(++n, 'In attesa', null, groups.attesa, (l) => `<div class="list">${l.map((w) => line(w, `<button class="act text" data-act="w-edit" data-id="${esc(w.id)}">[✎] Modifica</button>`)).join('')}</div>`)}
  ${section(++n, 'Idee', 'Vuoi comprarla, o ti piace e basta?', groups.idea, (l) => `<div class="list">${l.map((w) => line(w, `<button class="act" data-act="w-wait" data-id="${esc(w.id)}">[Metti in attesa]</button><button class="act" data-act="w-like" data-id="${esc(w.id)}">[Mi piace e basta]</button><button class="act text" data-act="w-edit" data-id="${esc(w.id)}">[✎]</button>`)).join('')}</div>`)}
  ${section(++n, 'Mi piace e basta', 'Belle da guardare, senza prezzo e senza attesa.', groups.mipiace, (l) => `<div class="list">${l.map((w) => line(w, `<button class="act text" data-act="w-wait" data-id="${esc(w.id)}">[Vorrei comprarla]</button><button class="act text" data-act="w-edit" data-id="${esc(w.id)}">[✎]</button>`)).join('')}</div>`)}
  ${groups.acquistato.length + groups.archiviato.length ? `<p class="note"><button class="link" data-act="archive">${ui.showArchive ? '[−] Nascondi archivio' : `[+] Archivio (${groups.acquistato.length + groups.archiviato.length})`}</button></p>
    ${ui.showArchive ? `<div class="list">${[...groups.acquistato, ...groups.archiviato].map((w) => line(w, w.outcomeNote ? `<span class="mono s mute">${esc(w.outcomeNote)}</span>` : '')).join('')}</div>` : ''}` : ''}`;
}

// ---------------------------------------------------------------- SOLDI
function periodRange(ym, period) {
  const [y, m] = ym.split('-').map(Number);
  if (period === 'anno') return { from: `${y}-01`, to: `${y}-12`, label: String(y) };
  if (period === 'trimestre') { const q = Math.floor((m - 1) / 3); const a = q * 3 + 1; return { from: `${y}-${pad2(a)}`, to: `${y}-${pad2(a + 2)}`, label: `${monShort(`${y}-${pad2(a)}`)}–${monShort(`${y}-${pad2(a + 2)}`)} ${y}` }; }
  return { from: ym, to: ym, label: monthName(ym) };
}
const inRange = (d, r) => { if (!d) return false; const ym = d.slice(0, 7); return ym >= r.from && ym <= r.to; };
const txTotal = (t) => (isNum(t.amount) ? Number(t.amount) : 0) + (isNum(t.shipping) && t.shippingSeparate ? Number(t.shipping) : 0);
const spendOf = (list) => sum(list.filter((t) => t.kind !== 'vendita').map(txTotal));

function viewSoldi() {
  const S = store.get();
  const budget = S.budgets.find((b) => b.id === 'budget') || null;
  const period = (budget && budget.period) || 'mese';
  const r = periodRange(ui.month, period);
  const txs = S.transactions.filter((t) => inRange(t.date, r)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const spent = spendOf(txs);
  const sales = sum(txs.filter((t) => t.kind === 'vendita').map((t) => t.amount));
  const unlinked = txs.filter((t) => !(t.links && t.links.length)).length;
  const planned = S.wishes.filter((w) => (w.state === 'pronto' || (w.state === 'attesa' && w.waitUntil && inRange(w.waitUntil, r))) && isNum(w.maxPrice));
  const plannedSum = sum(planned.map((w) => w.maxPrice));
  const cap = budget && isNum(budget.cap) ? Number(budget.cap) : null;
  const byCat = Object.keys(CATS).map((k) => [k, spendOf(txs.filter((t) => t.category === k))]);
  const noCat = spendOf(txs.filter((t) => !t.category));

  // last 12 months chart
  const months = [];
  { const [y, m] = ui.month.split('-').map(Number); for (let i = 11; i >= 0; i--) { const d = new Date(Date.UTC(y, m - 1 - i, 1)); months.push(d.toISOString().slice(0, 7)); } }
  const mv = months.map((ym) => spendOf(S.transactions.filter((t) => t.date && t.date.slice(0, 7) === ym)));
  const maxV = Math.max(1, ...mv, cap && period === 'mese' ? cap : 0);

  const goals = S.goals.map((g) => {
    const gr = { from: (g.from || '0000-01').slice(0, 7), to: (g.to || '9999-12').slice(0, 7) };
    const list = S.transactions.filter((t) => inRange(t.date, gr) && (!g.category || t.category === g.category));
    const val = spendOf(list);
    return { g, val, count: list.filter((t) => t.kind !== 'vendita').length };
  });

  const capLine = cap === null
    ? `<p class="mono s mute note">Il confronto compare quando scegli tu un budget.</p>`
    : (() => { const pct = Math.min(100, (spent / cap) * 100); const over = spent > cap; return `<div class="meter ${over ? 'over' : ''}"><b style="width:${pct}%"></b></div>
      <p class="mono">${over ? `<span class="tag warn">[◌ Oltre il budget di ${eur(spent - cap)}]</span>` : `Restano ${eur(cap - spent)} su ${eur(cap)}`}</p>`; })();

  return `
  ${bar('Soldi', `<button class="link" data-act="add-tx">[+] Movimento</button>`)}
  <div class="row" style="margin-top:14px"><button class="link" data-act="month" data-d="-1">[←]</button><span class="mono">${esc(r.label)}</span><button class="link" data-act="month" data-d="1">[→]</button></div>
  <p class="mono section-label">[Speso nel periodo]</p>
  <div class="big-num">${eur(spent)}</div>
  <p class="mono s mute">${txs.length} ${txs.length === 1 ? 'movimento' : 'movimenti'}${unlinked ? `, ${unlinked} da collegare a carte o lotti` : ''}.${sales ? ` Vendite: ${eur(sales)}, tenute separate dalla spesa.` : ''}</p>
  ${capLine}
  <div class="split" style="margin-top:14px">
    <div><span class="mono s mute">[Budget ${esc(period === 'mese' ? 'del mese' : period === 'trimestre' ? 'del trimestre' : "dell'anno")}]</span><div class="v">${cap === null ? 'Non impostato' : eur(cap)}</div></div>
    <div><span class="mono s mute">[Previsto dai desideri]</span><div class="v">${planned.length ? eur(plannedSum) : 'Nessuno'}</div></div>
    ${byCat.map(([k, v]) => `<div><span class="mono s mute">[${CATS[k]}${budget && budget.quotas && isNum(budget.quotas[k]) ? ` / quota ${eur(budget.quotas[k])}` : ''}]</span><div class="v">${eur(v)}</div></div>`).join('')}
    ${noCat ? `<div><span class="mono s mute">[Senza categoria]</span><div class="v">${eur(noCat)}</div></div><div></div>` : ''}
  </div>
  <div class="acts"><button class="act" data-act="budget">[✎] ${cap === null ? 'Imposta budget' : 'Modifica budget'}</button><button class="act" data-act="add-goal">[+] Obiettivo</button></div>
  ${planned.length ? `<p class="mono s mute note">Previsto: desideri decisi, o in attesa che finisce in questo periodo, al loro prezzo massimo.</p>` : ''}

  <h2 class="h2">Ultimi 12 mesi</h2>
  <div class="months" role="img" aria-label="Spesa per mese, ultimi 12 mesi">
    ${months.map((ym, i) => `<div class="m ${ym === ui.month ? 'cur' : ''}" title="${esc(monthName(ym))}: ${esc(eur(mv[i]))}"><span class="mono s">${mv[i] ? Math.round(mv[i]) : ''}</span><b style="height:${(mv[i] / maxV) * 100}%"></b></div>`).join('')}
  </div>
  <div class="months lab" style="height:auto;border:0;margin-top:4px">${months.map((ym) => `<span class="mono s ${ym === ui.month ? '' : 'mute'}" style="text-align:center">${monShort(ym)}</span>`).join('')}</div>
  ${cap !== null && period === 'mese' ? `<p class="mono s mute note">Budget mensile: ${eur(cap)}.</p>` : ''}

  ${goals.length ? `<h2 class="h2">Obiettivi</h2><div class="list">${goals.map(({ g, val, count }) => `
    <div class="item"><div class="grow"><div class="h3">${esc(g.title)}</div>
      <div class="mono s mute">${esc(g.category ? CATS[g.category] : 'Tutte le categorie')} / ${dateLabel(g.from)} – ${dateLabel(g.to)}</div>
      ${g.type === 'pausa'
        ? `<p class="mono">${count ? `${count} ${count === 1 ? 'acquisto' : 'acquisti'} nel periodo` : 'Nessun acquisto nel periodo'}</p>`
        : `<div class="meter ${val > g.amount ? 'over' : ''}"><b style="width:${Math.min(100, (val / (g.amount || 1)) * 100)}%"></b></div>
           <p class="mono">${val > g.amount ? `<span class="tag warn">[◌ Oltre di ${eur(val - g.amount)}]</span>` : `${eur(val)} di ${eur(g.amount)}`}</p>`}
      ${g.note ? `<p class="mono s mute">${esc(g.note)}</p>` : ''}
      <div class="acts"><button class="act text" data-act="edit-goal" data-id="${esc(g.id)}">[✎] Modifica</button></div></div></div>`).join('')}</div>` : ''}

  <h2 class="h2">Movimenti</h2>
  <div class="list">
    ${txs.length ? txs.map((t) => `
    <div class="item click" data-act="edit-tx" data-id="${esc(t.id)}"><div class="grow">
      <div class="mono">${esc(dateLabel(t.date))}${t.place ? ` / ${esc(t.place)}` : ''}</div>
      <div class="mono s mute">${esc([t.kind === 'vendita' ? 'Vendita' : t.kind === 'apertura' ? 'Apertura' : null, t.category ? CATS[t.category] : null, t.description, t.notes].filter(Boolean).join(' / ').slice(0, 160))}</div>
      ${t.links && t.links.length ? tag(['Collegato', '●']) : tag(['Da collegare', '◌'])}
    </div><div class="amt">${t.kind === 'vendita' ? '+' : ''}${eur(txTotal(t))}</div></div>`).join('') : `<div class="empty"><p class="mono mute">Nessun movimento in questo periodo.</p></div>`}
  </div>
  <p class="mono s mute note">Le stime di mercato stanno nella scheda carta e non riducono la spesa.</p>`;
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
      <div class="mono s mute">${esc([f.games, f.notes].filter(Boolean).join(' / '))}</div>
      <div class="acts">${safeUrl(f.url) ? `<a class="act text" href="${esc(f.url)}" target="_blank" rel="noopener">[↗] Dettagli e sito</a>` : ''}<button class="act text" data-act="edit-fair" data-id="${esc(f.id)}">[✎] Modifica</button></div>
      <span class="tag">[${f.verified ? `● Fonte letta il ${esc(dateLabel(f.verified))}` : '◌ Inserita a mano'}]</span>
    </div></div>`;
  return `
  ${bar('Fiere', `<button class="link" data-act="add-fair">[+] Aggiungi</button>`)}
  <h1 class="display">Fiere</h1>
  <p class="mono s mute">Italia ed Europa. Date e luoghi vengono dagli elenchi e dai siti delle fiere: controllali prima di partire.</p>
  <hr class="rule">
  ${countries.length > 2 ? `<div class="filters" role="group" aria-label="Paese">${countries.map((c) => `<button class="filter" data-act="country" data-c="${esc(c)}" aria-pressed="${c === ui.country}"><i></i>${esc(c)}</button>`).join('')}</div>` : ''}
  ${up.length ? `<div class="list">${up.map(item).join('')}</div>` : `<div class="empty"><p class="h3">Nessuna fiera in elenco.</p><p class="mono mute note">L'elenco si aggiorna con una ricerca periodica. Puoi anche aggiungerne una a mano.</p></div>`}
  ${past.length ? `<p class="note"><button class="link" data-act="past-fairs">${ui.showPastFairs ? '[−] Nascondi passate' : `[+] Passate (${past.length})`}</button></p>${ui.showPastFairs ? `<div class="list">${past.map(item).join('')}</div>` : ''}` : ''}`;
}

// ---------------------------------------------------------------- DATI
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
  ];
}
function viewDati() {
  const S = store.get();
  const cfg = sync.config();
  const counts = store.COLLECTIONS.map((c) => [c, S[c].length]);
  const label = { holdings: 'Carte', lots: 'Lotti e set', checklist: 'Checklist Maga Nera', wishes: 'Desideri', transactions: 'Movimenti', valuations: 'Stime di mercato', sources: 'Fonti', budgets: 'Budget', goals: 'Obiettivi', fairs: 'Fiere' };
  return `
  ${bar('Dati')}
  <h1 class="display">Dati</h1>
  <h2 class="h2">Sincronizzazione</h2>
  ${sync.configured() ? `<p class="mono">[● Attiva] ${esc(cfg.owner)}/${esc(cfg.repo)}</p><p class="mono s mute">Ultima: ${cfg.lastSync ? esc(new Date(cfg.lastSync).toLocaleString('it-IT')) : 'mai'}</p>
    <div class="acts"><button class="act solid" data-act="sync-now">[↻] Sincronizza ora</button><button class="act" data-act="sync-setup">[✎] Impostazioni</button><button class="act text" data-act="sync-off">[×] Disattiva su questo dispositivo</button></div>`
    : `<p class="mono s mute">Non attiva: i dati restano su questo dispositivo. Con GitHub telefono e computer vedono gli stessi dati.</p><div class="acts"><button class="act solid" data-act="sync-setup">[+] Attiva sincronizzazione</button></div>`}
  <h2 class="h2">Esporta</h2>
  <div class="acts"><button class="act solid" data-act="export-json">[↓] Tutto in JSON</button>
    ${counts.filter(([, n]) => n).map(([c]) => `<button class="act" data-act="export-csv" data-c="${c}">[↓] ${esc(label[c])} CSV</button>`).join('')}</div>
  <h2 class="h2">Importa</h2>
  <p class="mono s mute">Da un file JSON esportato da questa app. Prima di cambiare qualcosa ti mostro cosa contiene.</p>
  <div class="acts"><label class="act">[↑] Scegli file JSON<input id="import-file" class="sr" type="file" accept="application/json,.json"></label></div>
  <h2 class="h2">Contenuto</h2>
  <div class="list">${counts.map(([c, n]) => `<div class="item"><span class="mono">${esc(label[c])}</span><span class="mono">${n}</span></div>`).join('')}</div>
  <h2 class="h2">Controlli</h2>
  <div class="list">${checks().map(([t, ok]) => `<div class="item"><span style="font-size:14px">${esc(t)}</span><span class="tag ${ok === false ? 'warn' : ''}">[${ok === null ? '○ Dato assente' : ok ? '● OK' : '◌ Da controllare'}]</span></div>`).join('')}</div>
  <h2 class="h2">Fonti</h2>
  <div class="list">${S.sources.map((s) => `<div class="item"><div class="grow"><div class="mono">${esc(s.id)} / ${esc(s.type)}</div><div style="font-size:14px;margin-top:4px">${esc(s.description)}</div><div class="mono s mute">${esc(s.certainty || '')}</div></div></div>`).join('')}</div>`;
}

// ---------------------------------------------------------------- render
function render() {
  const r = route();
  document.body.className = r.name === 'carta' ? 'green' : r.name === 'desideri' ? 'warm' : '';
  app.className = `app ${r.name === 'carta' ? 'green-scope' : ''}`;
  const html = r.name === 'carta' ? viewCarta(r.id) : r.name === 'desideri' ? viewDesideri() : r.name === 'soldi' ? viewSoldi() : r.name === 'fiere' ? viewFiere() : r.name === 'dati' ? viewDati() : viewCollezione();
  const focusId = document.activeElement && document.activeElement.id;
  const caret = focusId === 'q' ? document.activeElement.selectionStart : null;
  app.innerHTML = html;
  if (focusId === 'q') { const el = document.getElementById('q'); if (el) { el.focus(); try { el.setSelectionRange(caret, caret); } catch { /* ignore */ } } }
  const active = r.name === 'carta' ? 'collezione' : r.name;
  nav.innerHTML = ROUTES.map((k) => `<a href="#${k}" ${k === active ? 'aria-current="page"' : ''}>${NAV_LABEL[k]}</a>`).join('');
  document.querySelector('meta[name="theme-color"]').setAttribute('content', r.name === 'carta' ? '#1D2B22' : r.name === 'desideri' ? '#D9D7D2' : '#FFFFFF');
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

// --- add card: search step
function openAddCard({ attachTo = null, game = null, q = '' } = {}) {
  const h = attachTo ? store.byId('holdings', attachTo) : null;
  const g = game || (h && h.game === 'Magic' ? 'Magic' : h ? 'Yu-Gi-Oh!' : (store.get().settings.lastGame || 'Magic'));
  const query = q || (h ? (h.game === 'Magic' ? h.name : h.name.replace(/\s*\(.*\)$/, '')) : '');
  openSheet(`
    <h3>${attachTo ? 'Immagine di riferimento' : 'Aggiungi una carta'}</h3>
    <p class="mono s mute">${attachTo ? "Scegli l'illustrazione più vicina alla tua copia. Resta indicata come immagine di riferimento." : 'Cerca per nome o codice. Immagine e dati arrivano dal database, tu aggiungi copie, lingua e costo.'}</p>
    <div class="chips" role="group" aria-label="Gioco">${['Magic', 'Yu-Gi-Oh!'].map((x) => `<button class="chip" data-act="pick-game" data-g="${x}" aria-pressed="${x === g}">${x}</button>`).join('')}</div>
    <form data-form="search"><label class="field"><span>${g === 'Magic' ? 'Nome, oppure sintassi Scryfall (es. dark ritual set:leb)' : 'Nome inglese, oppure codice TCG (es. LOB-EN001)'}</span><input id="f-q" name="q" type="search" value="${esc(query)}" autocomplete="off" required></label>
    <div class="acts"><button class="act solid" type="submit">[⌕] Cerca</button>${attachTo ? '' : '<button class="act" type="button" data-act="manual-card">[+] Inserisci a mano</button>'}</div></form>
    <div id="results"></div>`, { title: 'Ricerca', game: g, attachTo });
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
    if (!res.length) {
      box.innerHTML = `<p class="note">${jp ? 'I codici giapponesi (OCG) non sono nel database. Cerca la carta per nome inglese: poi scrivi tu il codice giapponese.' : 'Nessun risultato. Prova con il nome inglese o con meno parole.'}</p>`;
      return;
    }
    box.innerHTML = `${jp ? '<p class="mono s mute note">Codice giapponese: scegli l\'illustrazione, poi correggi il codice nella scheda.</p>' : ''}<p class="mono s mute note">${res.length} risultati</p><div class="results">${res.map((c, i) => `
      <button class="tile" data-act="pick-result" data-i="${i}">${art(c)}<span class="name">${esc(c.printedName && c.printedName !== c.name ? `${c.name} / ${c.printedName}` : c.name)}</span>
      <span class="meta">${esc([c.set, c.code, c.language].filter(Boolean).join(' / ') || (c.altArt ? 'Illustrazione alternativa' : ''))}</span></button>`).join('')}</div>`;
  } catch (e) {
    box.innerHTML = `<p class="note">La ricerca non ha risposto. Controlla la connessione e riprova, oppure inserisci la carta a mano.</p>`;
  }
}

// --- card form (new or edit)
function openCardForm(pre = {}, { id = null } = {}) {
  const S = store.get();
  const h = id ? store.byId('holdings', id) : null;
  const v = { game: 'Magic', status: 'posseduta', copiesMin: 1, copiesExact: true, ...pre, ...(h || {}) };
  const cols = [...new Set(S.holdings.map((x) => x.collection).filter(Boolean))];
  const sets = pre.sets && pre.sets.length ? pre.sets : null;
  openSheet(`
    <h3>${h ? 'Modifica carta' : 'Nuova carta'}</h3>
    ${v.image || v.imageSmall ? `<div style="max-width:140px;margin-top:10px">${art(v)}</div>` : ''}
    <form data-form="card">
      ${field('name', 'Nome', v.name, 'text', 'required')}
      ${select('game', 'Gioco', [['Magic', 'Magic'], ['Yu-Gi-Oh!', 'Yu-Gi-Oh!'], ['Altro', 'Altro']], v.game)}
      ${sets ? select('setpick', 'Stampa dal database', [['', 'Scegli una stampa, o scrivi sotto'], ...sets.map((s, i) => [String(i), `${s.code} / ${s.name}${s.rarity ? ` / ${s.rarity}` : ''}`])], '') : ''}
      <div class="two">${field('code', 'Codice', v.code)}${field('set', 'Set / edizione', v.set)}</div>
      <div class="two">${field('variant', 'Variante / illustrazione', v.variant)}${field('rarity', 'Rarità', v.rarity)}</div>
      <div class="two">${field('language', 'Lingua', v.language)}${select('condition', 'Condizione', CONDITIONS.map((c) => [c, c || 'Non nota']).concat(v.condition && !CONDITIONS.includes(v.condition) ? [[v.condition, v.condition]] : []), v.condition || '')}</div>
      <div class="two">${field('copiesMin', 'Copie', v.copiesMin ?? '', 'number', 'min="0" step="1" inputmode="numeric"')}${select('copiesExact', 'Numero copie', [['1', 'Esatto'], ['0', 'Almeno questo']], v.copiesExact ? '1' : '0')}</div>
      ${select('status', 'Stato', [['posseduta', 'Posseduta'], ['da_verificare', 'Da verificare']], v.status)}
      <label class="field"><span>Collezione</span><input id="f-collection" name="collection" list="cols" value="${esc(v.collection || '')}"><datalist id="cols">${cols.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
      ${select('lotId', 'Lotto o set', [['', 'Nessuno'], ...S.lots.map((l) => [l.id, l.name])], v.lotId || '')}
      ${field('cost', 'Costo pagato (€). Vuoto = non noto', v.cost ?? '', 'text', 'inputmode="decimal"')}
      ${area('reason', "Perché l'ho scelta", v.reason)}
      ${area('notes', 'Note', v.notes)}
      <div class="acts"><button class="act solid" type="submit">[✓] ${h ? 'Salva' : 'Aggiungi alla collezione'}</button>${h ? '' : '<button class="act" type="button" data-act="card-to-wish">[♡] Salva come desiderio</button>'}</div>
      <p class="mono s mute note">Se la carta è dentro un lotto già pagato, lascia vuoto il costo: il lotto si conta una volta.</p>
    </form>`, { title: h ? 'Scheda' : 'Nuova carta', id, pre });
}
function readCardForm(form) {
  const f = Object.fromEntries(new FormData(form));
  return {
    name: f.name.trim(), game: f.game, code: f.code.trim() || null, set: f.set.trim() || null, variant: f.variant.trim() || null,
    rarity: f.rarity.trim() || null, language: f.language.trim() || null, condition: f.condition || null,
    copiesMin: numOrNull(f.copiesMin), copiesExact: f.copiesExact === '1', status: f.status, collection: f.collection.trim() || null,
    lotId: f.lotId || null, cost: numOrNull(f.cost), reason: f.reason.trim() || null, notes: f.notes.trim() || null,
  };
}

// --- wish forms
function openWishForm(id = null, pre = {}) {
  const w = id ? store.byId('wishes', id) : null;
  const v = { game: 'Magic', ...pre, ...(w || {}) };
  openSheet(`<h3>${w ? 'Modifica desiderio' : 'Nuovo desiderio'}</h3>
    <form data-form="wish">
      ${field('name', 'Carta o oggetto', v.name, 'text', 'required')}
      ${select('game', 'Gioco', [['Magic', 'Magic'], ['Yu-Gi-Oh!', 'Yu-Gi-Oh!'], ['Accessori', 'Accessori'], ['Altro', 'Altro']], v.game)}
      ${field('detail', 'Versione / dettaglio', v.detail)}
      ${select('category', 'Categoria di spesa', [['', 'Da decidere'], ...Object.entries(CATS)], v.spendCategory || '')}
      ${area('reason', 'Perché la vuoi', v.reason)}
      ${w && (w.state === 'attesa' || w.state === 'pronto') ? `${field('maxPrice', 'Prezzo massimo (€)', v.maxPrice ?? '', 'text', 'inputmode="decimal"')}${field('waitUntil', 'Rivedi dal', v.waitUntil || '', 'date')}` : ''}
      ${area('notes', 'Note', v.notes)}
      <div class="acts"><button class="act solid" type="submit">[✓] Salva</button>${w ? `<button class="act" type="button" data-act="w-delete" data-id="${esc(w.id)}">[×] Elimina</button>` : ''}</div>
    </form>`, { title: 'Desideri', id, pre });
}
function openWaitForm(id) {
  const w = store.byId('wishes', id);
  openSheet(`<h3>Metti in attesa</h3>
    <p class="mono s mute">${esc(w.name)}. Scegli tu quanto aspettare: quando arriva la data, la ritrovi in "Da rivedere". Nessun avviso, nessun conto alla rovescia.</p>
    <form data-form="wait">
      ${area('reason', 'Perché la vuoi', w.reason)}
      ${field('maxPrice', 'Prezzo massimo (€)', w.maxPrice ?? '', 'text', 'inputmode="decimal" required')}
      <label class="field"><span>Attesa</span></label>
      <div class="chips" role="group" aria-label="Durata attesa">${[7, 30, 60, 90].map((d) => `<button class="chip" type="button" data-act="wait-days" data-d="${d}" aria-pressed="false">${d} giorni</button>`).join('')}</div>
      ${field('waitUntil', 'Rivedi dal', '', 'date', 'required')}
      <div class="acts"><button class="act solid" type="submit">[✓] Metti in attesa</button></div>
    </form>`, { title: 'Attesa', id });
}
function openOutcomeForm(id, kind) {
  const w = store.byId('wishes', id);
  openSheet(`<h3>${kind === 'no' ? 'Non più' : 'Rimanda'}</h3>
    <form data-form="${kind === 'no' ? 'w-no' : 'w-later'}">
      ${kind === 'no' ? area('outcomeNote', 'Una riga per te, facoltativa', '') : `${field('waitUntil', 'Rivedi dal', addDays(today(), 30), 'date', 'required')}`}
      <div class="acts"><button class="act solid" type="submit">[✓] Conferma</button></div>
    </form>`, { title: w.name, id });
}

// --- transactions
function openTxForm(id = null, pre = {}) {
  const S = store.get();
  const t = id ? store.byId('transactions', id) : null;
  const v = { kind: 'acquisto', date: today(), currency: 'EUR', links: [], ...pre, ...(t || {}) };
  const linkOpts = [...S.holdings.map((h) => [h.id, `${h.name}${h.code ? ` / ${h.code}` : ''}`]), ...S.lots.map((l) => [l.id, `Lotto: ${l.name}`])];
  openSheet(`<h3>${t ? 'Movimento' : 'Nuovo movimento'}</h3>
    <form data-form="tx">
      <div class="two">${field('amount', 'Importo pagato (€)', v.amount ?? '', 'text', 'inputmode="decimal" required')}${field('date', 'Data (o solo mese AAAA-MM)', v.date, 'text', 'required pattern="\\d{4}-\\d{2}(-\\d{2})?"')}</div>
      <div class="two">${field('shipping', 'Spedizione (€), se a parte', v.shippingSeparate ? v.shipping ?? '' : '', 'text', 'inputmode="decimal"')}${select('kind', 'Tipo', [['acquisto', 'Acquisto'], ['apertura', 'Apertura (intrattenimento)'], ['vendita', 'Vendita']], v.kind)}</div>
      ${select('category', 'Categoria', [['', 'Non assegnata'], ...Object.entries(CATS)], v.category || '')}
      ${field('place', 'Dove (fiera, negozio, online)', v.place)}
      ${field('description', 'Cosa', v.description)}
      ${select('link', 'Collega a una carta o un lotto', [['', 'Nessuno per ora'], ...linkOpts], (v.links || [])[0] || '')}
      ${pre.wishId ? `<label class="field"><span>Aggiungi alla collezione</span><select name="toCollection" id="f-toCollection"><option value="1">Sì, crea la carta</option><option value="0">No</option></select></label>` : ''}
      <div id="tx-warn"></div>
      ${area('notes', 'Note', v.notes)}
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
  if (wish && isNum(amt) && isNum(wish.maxPrice) && amt > wish.maxPrice) msgs.push(`Supera il prezzo massimo che avevi deciso (${eur(wish.maxPrice)}) di ${eur(amt - wish.maxPrice)}.`);
  const budget = store.all('budgets').find((b) => b.id === 'budget');
  if (budget && isNum(budget.cap) && isNum(amt) && form.kind.value !== 'vendita') {
    const r = periodRange((form.date.value || today()).slice(0, 7), budget.period || 'mese');
    const spent = spendOf(store.all('transactions').filter((t) => inRange(t.date, r) && t.id !== sheetCtx.id));
    if (spent + amt > budget.cap) msgs.push(`Con questo movimento il periodo arriva a ${eur(spent + amt)}, oltre il budget di ${eur(budget.cap)}.`);
  }
  box.innerHTML = msgs.length ? `<div class="warnbox mono s">${msgs.map(esc).join('<br>')}<br>Puoi salvare comunque: scrivi due righe nelle note, se vuoi.</div>` : '';
}

// --- budget & goals
function openBudgetForm() {
  const b = store.all('budgets').find((x) => x.id === 'budget') || { period: 'mese', quotas: {} };
  openSheet(`<h3>Budget</h3>
    <p class="mono s mute">Lo scegli tu. Un tetto unico per tutto; le quote sono facoltative e stanno dentro il tetto, non si aggiungono.</p>
    <form data-form="budget">
      ${select('period', 'Periodo', [['mese', 'Mese'], ['trimestre', 'Trimestre'], ['anno', 'Anno']], b.period)}
      ${field('cap', 'Tetto complessivo (€). Vuoto = nessun budget', b.cap ?? '', 'text', 'inputmode="decimal"')}
      <div class="two">${field('q_collezione', 'Quota collezione (€)', b.quotas?.collezione ?? '', 'text', 'inputmode="decimal"')}${field('q_gioco', 'Quota gioco (€)', b.quotas?.gioco ?? '', 'text', 'inputmode="decimal"')}</div>
      <div class="two">${field('q_aperture', 'Quota aperture (€)', b.quotas?.aperture ?? '', 'text', 'inputmode="decimal"')}${field('q_accessori', 'Quota accessori (€)', b.quotas?.accessori ?? '', 'text', 'inputmode="decimal"')}</div>
      ${area('why', 'Perché questo budget', b.why)}
      <div id="quota-warn"></div>
      <div class="acts"><button class="act solid" type="submit">[✓] Salva</button></div>
    </form>`, { title: 'Soldi' });
}
function openGoalForm(id = null) {
  const g = id ? store.byId('goals', id) : null;
  const v = { type: 'tetto', from: today(), to: addDays(today(), 30), ...(g || {}) };
  openSheet(`<h3>${g ? 'Obiettivo' : 'Nuovo obiettivo'}</h3>
    <form data-form="goal">
      ${field('title', 'Nome', v.title, 'text', 'required placeholder="Es. Fiera di primavera: massimo 300 €"')}
      ${select('type', 'Tipo', [['tetto', 'Non superare una cifra'], ['pausa', 'Pausa dagli acquisti']], v.type)}
      ${field('amount', 'Cifra (€), per il tetto', v.amount ?? '', 'text', 'inputmode="decimal"')}
      ${select('category', 'Categoria', [['', 'Tutte'], ...Object.entries(CATS)], v.category || '')}
      <div class="two">${field('from', 'Dal', v.from, 'date', 'required')}${field('to', 'Al', v.to, 'date', 'required')}</div>
      ${area('note', 'Nota', v.note)}
      <div class="acts"><button class="act solid" type="submit">[✓] Salva</button>${g ? `<button class="act" type="button" data-act="del-goal" data-id="${esc(g.id)}">[×] Elimina</button>` : ''}</div>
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
      ${field('games', 'Giochi', v.games)}
      ${field('url', 'Sito ufficiale (https://…)', v.url, 'url')}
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
    <p class="mono s mute">Serve un repository privato su GitHub e un token di accesso. Il token resta solo su questo dispositivo.</p>
    <form data-form="sync">
      ${field('owner', 'Nome utente GitHub', owner, 'text', 'required autocapitalize="off" autocomplete="off"')}
      ${field('repo', 'Repository dei dati', c.repo || 'collezioni-dati', 'text', 'required autocapitalize="off" autocomplete="off"')}
      ${field('token', 'Token di accesso (inizia con github_pat_)', c.token, 'password', 'required autocomplete="off"')}
      <div class="acts"><button class="act solid" type="submit">[↻] Collega e sincronizza</button></div>
    </form>`, { title: 'Dati' });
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
    case 'col': ui.collection = el.dataset.c; saveUi(); render(); break;
    case 'checklist': ui.showChecklist = !ui.showChecklist; saveUi(); render(); break;
    case 'add-card': openAddCard(); break;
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
      toast(`${found} immagini di riferimento trovate su ${todo.length}`);
      render();
      break;
    }
    case 'find-image': openAddCard({ attachTo: id }); break;
    case 'pick-game': sheetCtx.game = el.dataset.g; store.setSetting('lastGame', el.dataset.g); openAddCard({ attachTo: sheetCtx.attachTo, game: el.dataset.g, q: (document.getElementById('f-q') || {}).value || '' }); break;
    case 'manual-card': openCardForm({ game: sheetCtx.game }); break;
    case 'pick-result': {
      const c = sheetCtx.results[Number(el.dataset.i)];
      if (sheetCtx.attachTo) {
        const h = store.byId('holdings', sheetCtx.attachTo);
        store.put('holdings', { ...h, image: c.image, imageSmall: c.imageSmall, imageSource: c.source });
        closeSheet(); toast('Immagine di riferimento aggiunta'); render();
      } else {
        openCardForm({ name: c.name, game: c.game, code: c.code, set: c.set, language: c.language, rarity: c.rarity, image: c.image, imageSmall: c.imageSmall, imageSource: c.source, extId: c.extId, sets: c.sets, priceEur: c.priceEur, sourceLink: c.link });
      }
      break;
    }
    case 'edit-card': openCardForm({}, { id }); break;
    case 'del-card':
      if (pendingDelete === id) { store.remove('holdings', id); pendingDelete = null; toast('Carta eliminata'); go('collezione'); }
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
      store.put('wishes', { id: uid('DES'), game: f.game, name: f.name, detail: [f.code, f.set, f.variant].filter(Boolean).join(' / ') || null, reason: f.reason, notes: f.notes, added: today(), state: 'idea', image: p.image || null, imageSmall: p.imageSmall || null, source: 'Inserita nell\'app' });
      closeSheet(); toast('Aggiunta ai desideri'); go('desideri'); break;
    }
    case 'add-wish': openWishForm(); break;
    case 'w-edit': openWishForm(id); break;
    case 'w-like': store.put('wishes', { ...store.byId('wishes', id), state: 'mipiace' }); render(); break;
    case 'w-wait': openWaitForm(id); break;
    case 'wait-days': {
      sheet.querySelectorAll('[data-act="wait-days"]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
      sheet.querySelector('#f-waitUntil').value = addDays(today(), Number(el.dataset.d));
      break;
    }
    case 'w-yes': store.put('wishes', { ...store.byId('wishes', id), state: 'pronto', decided: today() }); toast('Segnato come deciso'); render(); break;
    case 'w-no': openOutcomeForm(id, 'no'); break;
    case 'w-later': openOutcomeForm(id, 'later'); break;
    case 'w-buy': { const w = store.byId('wishes', id); openTxForm(null, { wishId: id, description: w.name, category: w.spendCategory || '' }); break; }
    case 'w-delete': store.remove('wishes', id); closeSheet(); render(); break;
    case 'archive': ui.showArchive = !ui.showArchive; render(); break;
    case 'month': { const [y, m] = ui.month.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + Number(el.dataset.d), 1)); ui.month = d.toISOString().slice(0, 7); render(); break; }
    case 'add-tx': openTxForm(); break;
    case 'edit-tx': openTxForm(id); break;
    case 'del-tx': store.remove('transactions', id); closeSheet(); render(); break;
    case 'budget': openBudgetForm(); break;
    case 'add-goal': openGoalForm(); break;
    case 'edit-goal': openGoalForm(id); break;
    case 'del-goal': store.remove('goals', id); closeSheet(); render(); break;
    case 'add-fair': openFairForm(); break;
    case 'edit-fair': openFairForm(id); break;
    case 'del-fair': store.remove('fairs', id); closeSheet(); render(); break;
    case 'country': ui.country = el.dataset.c; render(); break;
    case 'past-fairs': ui.showPastFairs = !ui.showPastFairs; render(); break;
    case 'export-json': download(`collezioni-${today()}.json`, JSON.stringify(store.exportAll(), null, 1)); break;
    case 'export-csv': { const c = el.dataset.c; download(`collezioni-${c}-${today()}.csv`, toCSV(S[c].map(({ photoFront, photoBack, ...r }) => r)), 'text/csv'); break; }
    case 'import-replace': store.replaceAll(sheetCtx.data); closeSheet(); toast('Dati sostituiti'); render(); break;
    case 'import-merge': store.merge(sheetCtx.data); closeSheet(); toast('Dati uniti'); render(); break;
    case 'sync-setup': openSyncForm(); break;
    case 'sync-off': sync.clearConfig(); render(); toast('Sincronizzazione disattivata su questo dispositivo'); break;
    case 'sync-now': el.disabled = true; try { await sync.syncNow(); toast('Sincronizzato'); } catch (err) { toast(err.message); } render(); break;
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
  if (kind === 'card') {
    const data = readCardForm(form);
    const p = sheetCtx.pre || {};
    if (form.setpick && form.setpick.value !== '' && p.sets) { const s = p.sets[Number(form.setpick.value)]; if (!form.code.value.trim()) data.code = s.code; if (!form.set.value.trim()) data.set = s.name; if (!form.rarity.value.trim()) data.rarity = s.rarity; }
    if (sheetCtx.id) {
      store.put('holdings', { ...store.byId('holdings', sheetCtx.id), ...data, updated: today() });
      closeSheet(); render();
    } else {
      const rec = { id: uid(data.game === 'Magic' ? 'MTG' : data.game === 'Yu-Gi-Oh!' ? 'YGO' : 'ALT'), ...data, image: p.image || null, imageSmall: p.imageSmall || null, imageSource: p.imageSource || null, extId: p.extId || null, source: 'Inserita nell\'app', updated: today() };
      store.put('holdings', rec);
      if (isNum(p.priceEur)) store.put('valuations', { id: uid('VAL'), holdingId: rec.id, amount: p.priceEur, currency: 'EUR', date: today(), type: 'stima Scryfall', unit: 'Unitario, stampa del database', source: p.sourceLink || 'Scryfall', notes: 'Prezzo di riferimento del database: non è costo pagato né prezzo di vendita.' });
      closeSheet(); toast('Aggiunta alla collezione'); go(`carta-${encodeURIComponent(rec.id)}`);
    }
    return;
  }
  if (kind === 'wish') {
    const w = sheetCtx.id ? store.byId('wishes', sheetCtx.id) : { id: uid('DES'), added: today(), state: 'idea', source: 'Inserita nell\'app' };
    store.put('wishes', { ...w, name: f.name.trim(), game: f.game, detail: f.detail.trim() || null, spendCategory: f.category || null, reason: f.reason.trim() || null, notes: f.notes.trim() || null,
      ...(f.maxPrice !== undefined ? { maxPrice: numOrNull(f.maxPrice) } : {}), ...(f.waitUntil !== undefined && f.waitUntil ? { waitUntil: f.waitUntil } : {}) });
    closeSheet(); render(); return;
  }
  if (kind === 'wait') {
    const w = store.byId('wishes', sheetCtx.id);
    store.put('wishes', { ...w, state: 'attesa', reason: f.reason.trim() || w.reason, maxPrice: numOrNull(f.maxPrice), waitUntil: f.waitUntil, waitSince: today() });
    closeSheet(); toast(`In attesa fino al ${dateLabel(f.waitUntil)}`); render(); return;
  }
  if (kind === 'w-no') { const w = store.byId('wishes', sheetCtx.id); store.put('wishes', { ...w, state: 'archiviato', outcomeNote: f.outcomeNote.trim() || null, closed: today() }); closeSheet(); render(); return; }
  if (kind === 'w-later') { const w = store.byId('wishes', sheetCtx.id); store.put('wishes', { ...w, state: 'attesa', waitUntil: f.waitUntil }); closeSheet(); render(); return; }
  if (kind === 'tx') {
    const t = sheetCtx.id ? store.byId('transactions', sheetCtx.id) : { id: uid('TX'), source: 'Inserito nell\'app' };
    const ship = numOrNull(f.shipping);
    const rec = { ...t, amount: numOrNull(f.amount), date: f.date, kind: f.kind, category: f.category || null, place: f.place.trim() || null, description: f.description.trim() || null, notes: f.notes.trim() || null, currency: 'EUR',
      shipping: isNum(ship) ? ship : t.shipping ?? null, shippingSeparate: isNum(ship), links: f.link ? [f.link] : (t.links || []), reconciliation: f.link ? 'Collegato' : t.reconciliation || 'Da associare' };
    const p = sheetCtx.pre || {};
    if (p.wishId) {
      const w = store.byId('wishes', p.wishId);
      if (f.toCollection === '1') {
        const h = { id: uid(w.game === 'Magic' ? 'MTG' : w.game === 'Yu-Gi-Oh!' ? 'YGO' : 'ALT'), game: w.game, name: w.name, variant: w.detail || null, status: 'posseduta', copiesMin: 1, copiesExact: true, cost: rec.amount, image: w.image || null, imageSmall: w.imageSmall || null, reason: w.reason || null, source: 'Acquisto da desiderio', updated: today() };
        store.put('holdings', h); rec.links = [h.id]; rec.reconciliation = 'Collegato';
      }
      store.put('wishes', { ...w, state: 'acquistato', closed: today(), outcomeNote: `Acquistato a ${eur(rec.amount)}${f.notes ? `: ${f.notes.trim()}` : ''}` });
    }
    store.put('transactions', rec);
    closeSheet(); toast('Movimento salvato'); if (p.wishId) go('soldi'); else render(); return;
  }
  if (kind === 'budget') {
    const quotas = { collezione: numOrNull(f.q_collezione), gioco: numOrNull(f.q_gioco), aperture: numOrNull(f.q_aperture), accessori: numOrNull(f.q_accessori) };
    const cap = numOrNull(f.cap);
    const qsum = sum(Object.values(quotas));
    if (isNum(cap) && qsum > cap) { document.getElementById('quota-warn').innerHTML = `<div class="warnbox mono s">Le quote sommano ${esc(eur(qsum))}, più del tetto di ${esc(eur(cap))}. Le quote stanno dentro il tetto: abbassale o alza il tetto.</div>`; return; }
    store.put('budgets', { id: 'budget', period: f.period, cap, quotas, why: f.why.trim() || null, since: today() });
    closeSheet(); render(); return;
  }
  if (kind === 'goal') {
    const g = sheetCtx.id ? store.byId('goals', sheetCtx.id) : { id: uid('OBJ') };
    store.put('goals', { ...g, title: f.title.trim(), type: f.type, amount: numOrNull(f.amount), category: f.category || null, from: f.from, to: f.to, note: f.note.trim() || null });
    closeSheet(); render(); return;
  }
  if (kind === 'fair') {
    const x = sheetCtx.id ? store.byId('fairs', sheetCtx.id) : { id: uid('FIE'), source: 'Inserita a mano' };
    store.put('fairs', { ...x, name: f.name.trim(), start: f.start, end: f.end || null, city: f.city.trim() || null, country: f.country.trim() || null, venue: f.venue.trim() || null, games: f.games.trim() || null, url: f.url.trim() || null, notes: f.notes.trim() || null });
    closeSheet(); render(); return;
  }
  if (kind === 'sync') {
    sync.saveConfig({ owner: f.owner.trim(), repo: f.repo.trim(), token: f.token.trim(), path: 'collezioni.json', branch: 'main' });
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = '[↻] Collego…';
    try { await sync.syncNow(); closeSheet(); toast('Sincronizzazione attiva'); render(); } catch (err) { btn.disabled = false; btn.textContent = '[↻] Collega e sincronizza'; toast(err.message); }
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'q') { ui.q = e.target.value; render(); }
  if (e.target.closest && e.target.closest('form[data-form="tx"]')) txWarn();
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.photo && t.files && t.files[0]) {
    try { const data = await readPhoto(t.files[0]); const h = store.byId('holdings', t.dataset.id); store.put('holdings', { ...h, [t.dataset.photo]: data }); toast('Foto salvata'); render(); } catch (err) { toast(err.message); }
  }
  if (t.id === 'import-file' && t.files && t.files[0]) {
    try {
      const data = JSON.parse(await t.files[0].text());
      const n = (c) => (Array.isArray(data[c]) ? data[c].length : 0);
      openSheet(`<h3>Importa</h3><p class="mono">Il file contiene: ${n('holdings')} carte, ${n('lots')} lotti, ${n('wishes')} desideri, ${n('transactions')} movimenti, ${n('fairs')} fiere.</p>
        <p class="mono s mute note">Unisci tiene i dati di entrambi e sceglie la versione più recente di ogni voce. Sostituisci cancella quelli attuali.</p>
        <div class="acts"><button class="act solid" data-act="import-merge">[+] Unisci</button><button class="act" data-act="import-replace">[!] Sostituisci tutto</button></div>`, { title: 'Dati', data, noFocus: true });
    } catch { toast('Il file non è un JSON valido'); }
    t.value = '';
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });
window.addEventListener('hashchange', () => { closeSheet(); window.scrollTo(0, 0); render(); });

// ---------------------------------------------------------------- boot
store.onChange((s, meta) => { if (!meta.fromSync) sync.scheduleSync((err) => { if (err) toast(err.message); else if (route().name === 'dati') render(); }); });
(async () => {
  await store.load();
  render();
  if (sync.configured()) { try { await sync.syncNow(); render(); } catch (err) { toast(err.message); } }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();

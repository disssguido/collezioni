// Scryfall: Reserved List, expansions, card search, editions and market prices (EUR).
// Requests are spaced 120 ms apart as Scryfall asks; results are cached in this browser.
const API = 'https://api.scryfall.com';
const DAY = 24 * 3600 * 1000;
const MAIN_TYPES = new Set(['core', 'expansion', 'masters', 'draft_innovation', 'commander', 'starter', 'funny', 'masterpiece', 'duel_deck', 'from_the_vault', 'spellbook', 'premium_deck', 'box', 'arsenal', 'planechase', 'archenemy']);

let last = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(url, opts = {}) {
  const gap = last + 120 - Date.now();
  last = Date.now() + Math.max(0, gap);
  if (gap > 0) await wait(gap);
  const res = await fetch(url, { ...opts, headers: { Accept: 'application/json', ...(opts.headers || {}) } });
  if (res.status === 404) return { object: 'list', data: [], has_more: false };
  if (!res.ok) throw new Error(`Scryfall ha risposto ${res.status}.`);
  return res.json();
}

const cacheGet = (key, maxAge) => {
  try { const v = JSON.parse(localStorage.getItem(key) || 'null'); if (v && Date.now() - v.at < maxAge) return v.data; } catch { /* ignore */ }
  return null;
};
const cacheSet = (key, data) => { try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), data })); } catch { /* full or blocked */ } };
const mem = new Map();

// Keep only what the app shows.
export function slim(c) {
  const face = c.card_faces && c.card_faces[0];
  const img = (c.image_uris || (face && face.image_uris) || {});
  return {
    id: c.id, name: c.name, set: c.set, setName: c.set_name, year: (c.released_at || '').slice(0, 4),
    num: c.collector_number, rl: !!c.reserved, img: img.normal || img.small || null, thumb: img.small || null,
    eur: c.prices && c.prices.eur ? Number(c.prices.eur) : null,
    eurFoil: c.prices && c.prices.eur_foil ? Number(c.prices.eur_foil) : null,
    gold: c.border_color === 'gold', oversized: !!c.oversized, digital: !!c.digital,
    lang: c.lang, url: c.scryfall_uri || null,
  };
}

async function searchAll(q, extra = '', onPage) {
  let url = `${API}/cards/search?q=${encodeURIComponent(q)}${extra}`;
  const out = [];
  while (url) {
    const page = await req(url);
    for (const c of page.data || []) out.push(slim(c));
    onPage && onPage(out.length, page.total_cards);
    url = page.has_more ? page.next_page : null;
  }
  return out;
}

// The whole Reserved List, one entry per card (cheapest known edition price shown).
export async function reservedList(onPage) {
  const hit = cacheGet('piano-rl', 7 * DAY);
  if (hit) return hit;
  const cards = await searchAll('is:reserved', '&unique=cards&order=name', onPage);
  cacheSet('piano-rl', cards);
  return cards;
}

export async function sets() {
  const hit = cacheGet('piano-sets', 7 * DAY);
  if (hit) return hit;
  const res = await req(`${API}/sets`);
  const now = new Date().toISOString().slice(0, 10);
  const list = (res.data || [])
    .filter((s) => MAIN_TYPES.has(s.set_type) && !s.digital && s.card_count > 0 && (s.released_at || '9999') <= now)
    .map((s) => ({ code: s.code, name: s.name, date: s.released_at, count: s.card_count, icon: s.icon_svg_uri }))
    .sort((a, b) => a.date.localeCompare(b.date));
  cacheSet('piano-sets', list);
  return list;
}

export async function setCards(code, onPage) {
  const key = `set:${code}`;
  if (mem.has(key)) return mem.get(key);
  const cards = await searchAll(`e:${code}`, '&unique=prints&order=set', onPage);
  mem.set(key, cards);
  return cards;
}

export async function search(q) {
  const key = `q:${q}`;
  if (mem.has(key)) return mem.get(key);
  const page = await req(`${API}/cards/search?q=${encodeURIComponent(q)}&unique=cards&order=name`);
  const cards = (page.data || []).slice(0, 60).map(slim);
  mem.set(key, cards);
  return cards;
}

// Every paper edition of a card, without gold borders (World Championship decks) and oversized cards.
export async function editions(name) {
  const key = `ed:${name}`;
  if (mem.has(key)) return mem.get(key);
  const cards = (await searchAll(`!"${name}" -is:digital`, '&unique=prints&order=released&dir=asc'))
    .filter((c) => !c.gold && !c.oversized && !c.digital);
  mem.set(key, cards);
  return cards;
}

// Market prices for the goals, at most once a day per device. Not synced: each device asks Scryfall itself.
const MKEY = 'piano-market';
export const market = () => { try { return JSON.parse(localStorage.getItem(MKEY) || '{}'); } catch { return {}; } };
const saveMarket = (m) => { try { localStorage.setItem(MKEY, JSON.stringify(m)); } catch { /* ignore */ } };
export function forgetMarket(goalId) { const m = market(); delete m[goalId]; saveMarket(m); }

export async function refreshMarket(goals, force = false) {
  const m = market();
  const due = goals.filter((g) => force || !m[g.id] || Date.now() - m[g.id].at > DAY || m[g.id].key !== keyOf(g));
  if (!due.length) return { m, changed: false };
  for (let i = 0; i < due.length; i += 75) {
    const chunk = due.slice(i, i + 75);
    const ids = chunk.map((g) => (g.scryfallId ? { id: g.scryfallId } : g.setCode ? { name: g.name, set: g.setCode } : { name: g.name }));
    let found = [];
    try {
      const res = await req(`${API}/cards/collection`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifiers: ids }) });
      found = (res.data || []).map(slim);
    } catch {
      // Fallback: one request per card.
      for (const g of chunk) {
        try {
          const u = g.scryfallId ? `${API}/cards/${g.scryfallId}` : `${API}/cards/named?exact=${encodeURIComponent(g.name)}${g.setCode ? `&set=${g.setCode}` : ''}`;
          const c = await req(u); if (c && c.id) found.push(slim(c));
        } catch { /* skip */ }
      }
    }
    for (const g of chunk) {
      const c = found.find((x) => (g.scryfallId ? x.id === g.scryfallId : nameEq(x.name, g.name) && (!g.setCode || x.set === g.setCode.toLowerCase())));
      m[g.id] = c ? { at: Date.now(), key: keyOf(g), eur: c.eur, img: c.img, thumb: c.thumb, sfid: c.id, url: c.url, rl: c.rl, setName: c.setName, year: c.year } : { at: Date.now(), key: keyOf(g), missing: true };
    }
  }
  saveMarket(m);
  return { m, changed: true };
}
const keyOf = (g) => `${g.scryfallId || ''}|${g.name}|${g.setCode || ''}`;
const nameEq = (a, b) => String(a).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() === String(b).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

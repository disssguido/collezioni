// Card databases. Both answer browser requests directly (CORS).
// Scryfall: Magic. YGOPRODeck: Yu-Gi-Oh! (TCG data; Japanese OCG prints are entered by hand).
const SCRY = 'https://api.scryfall.com';
const YGO = 'https://db.ygoprodeck.com/api/v7';

async function getJSON(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function searchMagic(q, { prints = true } = {}) {
  const url = `${SCRY}/cards/search?q=${encodeURIComponent(q)}&unique=${prints ? 'prints' : 'cards'}&include_multilingual=true&order=released&dir=asc`;
  const data = await getJSON(url);
  if (!data || !data.data) return [];
  return data.data.slice(0, 60).map((c) => {
    const face = c.image_uris || (c.card_faces && c.card_faces[0] && c.card_faces[0].image_uris) || {};
    return {
      source: 'Scryfall', game: 'Magic', extId: c.id, name: c.printed_name && c.lang !== 'en' ? `${c.name}` : c.name,
      printedName: c.printed_name || null, set: c.set_name, code: `${String(c.set).toUpperCase()} #${c.collector_number}`,
      language: langName(c.lang), rarity: c.rarity, image: face.normal || null, imageSmall: face.small || face.normal || null,
      priceEur: c.prices && c.prices.eur ? Number(c.prices.eur) : null, released: c.released_at, link: c.scryfall_uri,
      sets: null,
    };
  });
}

const LANGS = { en: 'Inglese', ja: 'Giapponese', it: 'Italiano', de: 'Tedesco', fr: 'Francese', es: 'Spagnolo', pt: 'Portoghese', ru: 'Russo', ko: 'Coreano', zhs: 'Cinese semplificato', zht: 'Cinese tradizionale' };
const langName = (l) => LANGS[l] || l;

const YGO_CODE = /^[A-Z0-9]{2,6}-[A-Z]{0,3}\d{2,4}$/i;

export async function searchYugioh(q) {
  const term = q.trim();
  if (YGO_CODE.test(term) && !/-JP/i.test(term)) {
    const info = await getJSON(`${YGO}/cardsetsinfo.php?setcode=${encodeURIComponent(term.toUpperCase())}`);
    if (info && info.name) {
      const full = await getJSON(`${YGO}/cardinfo.php?id=${info.id}`);
      if (full && full.data) return ygoRows(full.data, term.toUpperCase());
    }
  }
  const data = await getJSON(`${YGO}/cardinfo.php?fname=${encodeURIComponent(term)}`);
  if (!data || !data.data) return [];
  return ygoRows(data.data.slice(0, 30));
}

function ygoRows(cards, preferCode) {
  const out = [];
  for (const c of cards) {
    const sets = (c.card_sets || []).map((s) => ({ name: s.set_name, code: s.set_code, rarity: s.set_rarity }));
    for (const img of c.card_images || []) {
      out.push({
        source: 'YGOPRODeck', game: 'Yu-Gi-Oh!', extId: String(img.id), name: c.name, set: null, code: preferCode || null,
        language: null, rarity: null, image: img.image_url || null, imageSmall: img.image_url_small || img.image_url || null,
        priceEur: null, link: c.ygoprodeck_url || null, sets, altArt: (c.card_images || []).length > 1,
      });
    }
  }
  return out.slice(0, 60);
}

export const isJapaneseOcgCode = (q) => /-JP/i.test(q || '');

// Reference image for an item already in the inventory (no user choice needed).
export async function lookupMagicByCode(code) {
  const m = /^([A-Z0-9]{2,6})\s*#\s*([0-9a-z★]+)$/i.exec((code || '').trim());
  if (!m) return null;
  const c = await getJSON(`${SCRY}/cards/${m[1].toLowerCase()}/${encodeURIComponent(m[2])}`);
  if (!c) return null;
  const face = c.image_uris || (c.card_faces && c.card_faces[0] && c.card_faces[0].image_uris) || {};
  return face.normal ? { image: face.normal, imageSmall: face.small || face.normal, imageSource: 'Scryfall' } : null;
}
export async function lookupYugiohByName(name) {
  const clean = (name || '').replace(/\s*\(.*\)\s*$/, '').trim();
  if (!clean) return null;
  let data = await getJSON(`${YGO}/cardinfo.php?name=${encodeURIComponent(clean)}`);
  if (!data || !data.data) data = await getJSON(`${YGO}/cardinfo.php?fname=${encodeURIComponent(clean)}`);
  const c = data && data.data && data.data[0];
  const img = c && c.card_images && c.card_images[0];
  return img ? { image: img.image_url, imageSmall: img.image_url_small || img.image_url, imageSource: 'YGOPRODeck' } : null;
}

'use strict';
// What a perk, offering, item, killer power or add-on does, for the text you get
// by pointing at it. It comes from the Dead by Daylight Wiki on wiki.gg, asked
// for one thing at a time and kept for a while.

const API = 'https://deadbydaylight.wiki.gg/api.php';
// The wiki's own functions that give just the description. The stats site calls
// both a survivor's item and a killer's power "power", so for those both are tried.
const CALLS = {
  perk: ['getPerkDescription'],
  offering: ['getOfferingDescription'],
  item: ['getItemDescription', 'getPowerDescription'],
  'add-on': ['getAddonDescription'],
};
const KEEP = 7 * 24 * 60 * 60 * 1000;
const KEEP_NONE = 24 * 60 * 60 * 1000; // The wiki may not have something new yet.
const TIMEOUT = 15 * 1000;
const LONGEST = 700; // letters; killer powers have a whole page of text

const VOID = new Set(['br', 'img', 'hr', 'input', 'wbr', 'link', 'meta']);
const BLOCKS = new Set(['p', 'div', 'ul', 'ol', 'li', 'table', 'tr', 'td', 'th', 'dl', 'dd', 'dt', 'br']);
const SKIP = /\b(iconLink|mobileView|floatRight|scribunto-error|clr9)\b/; // icons, errors, and quotes (clr9)
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', ndash: '–', mdash: '—' };
const decode = (text) => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : null;
  if (code !== null) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  return ENTITIES[name] ?? all;
});

/**
 * The wiki's HTML as plain paragraphs: [{ level, parts: [{ text, bold }] }].
 * `level` is 0 for a paragraph, 1 for a point in a list, 2 for one below that.
 */
function toBlocks(html) {
  const blocks = [];
  const open = []; // the tags around where we are, each { tag, skip, bold, list }
  let parts = [];
  let level = 0;
  const finish = () => {
    const joined = parts.map((p) => p.text).join('');
    if (/[\p{L}\p{N}]/u.test(joined)) {
      // Spaces at the ends, and double ones where an icon was taken out.
      let before = ' ';
      const tidy = parts.map((p) => {
        let text = '';
        for (const c of p.text) {
          if (c !== ' ' || before !== ' ') text += c;
          before = c;
        }
        return { ...p, text };
      }).filter((p) => p.text);
      const last = tidy[tidy.length - 1];
      last.text = last.text.trimEnd();
      blocks.push({ level, parts: tidy.filter((p) => p.text) });
    }
    parts = [];
  };
  for (const [token] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<[^>]*>|[^<]+/g)) {
    const around = open[open.length - 1];
    if (!token.startsWith('<')) {
      if (around?.skip) continue;
      const text = decode(token).replace(/\s+/g, ' ');
      const bold = Boolean(around?.bold);
      const last = parts[parts.length - 1];
      if (last?.bold === bold) last.text += text;
      else parts.push({ text, bold });
      continue;
    }
    const tag = token.match(/^<\/?\s*([a-z][a-z\d]*)/i)?.[1].toLowerCase();
    if (!tag) continue;
    if (BLOCKS.has(tag) && !around?.skip) finish();
    if (token.startsWith('</')) {
      const at = open.findLastIndex((o) => o.tag === tag);
      if (at >= 0) open.length = at;
    } else if (!VOID.has(tag) && !token.endsWith('/>')) {
      const className = token.match(/\bclass\s*=\s*"([^"]*)"/i)?.[1] || '';
      open.push({
        tag, skip: Boolean(around?.skip) || SKIP.test(className) || tag === 'style' || tag === 'script',
        bold: Boolean(around?.bold) || tag === 'b' || tag === 'strong', list: (around?.list || 0) + (tag === 'ul' || tag === 'ol' ? 1 : 0),
      });
    }
    level = Math.min(2, open[open.length - 1]?.list || 0);
  }
  finish();
  return blocks;
}

/** The first blocks, up to about LONGEST letters. `more` says that something was left out. */
function trim(blocks) {
  let letters = 0;
  const kept = blocks.filter(({ parts }) => {
    const fits = letters < LONGEST;
    letters += parts.reduce((n, p) => n + p.text.length, 0);
    return fits;
  });
  return { blocks: kept, more: kept.length < blocks.length };
}

/** A name as the wiki may write it, or null for one that can't be asked for. */
function askable(kind, name) {
  if (!Object.hasOwn(CALLS, kind) || typeof name !== 'string' || !name.trim() || name.length > 120 || /[{}|<>[\]\n]/.test(name)) return null;
  return name.trim().replace(/[’‘]/g, '\'').replace(/[“”]/g, '"');
}

/** The address that gives the descriptions of `plain`, a name from askable. */
function addressFor(kind, plain) {
  const text = CALLS[kind].map((call) => `<div class="answer">{{#invoke:Loadout|${call}|1=${plain}}}</div>`).join('');
  const query = { action: 'parse', contentmodel: 'wikitext', title: 'Perks', text, prop: 'text', disablelimitreport: '1', disableeditsection: '1', format: 'json', formatversion: '2' };
  return `${API}?${new URLSearchParams(query)}`;
}

/** The address that looks for pages called about the same. */
const searchFor = (plain) => `${API}?${new URLSearchParams({ action: 'opensearch', search: plain, limit: '5', redirects: 'return', format: 'json' })}`;

/** How many letters to add, remove or change to turn `a` into `b`. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

const bare = (t) => t.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * The title that is the same name spelled a little differently, or null. The
 * stats site and the wiki don't agree on "Barbecue & Chili" or "Ranger Med-kit".
 */
function sameName(name, titles) {
  const wanted = bare(name);
  const most = Math.min(2, Math.floor(wanted.length / 5));
  const [best] = titles.filter((t) => t !== name).map((title) => ({ title, off: distance(wanted, bare(title)) })).sort((a, b) => a.off - b.off);
  return best && best.off <= most ? best.title : null;
}

const PERKS = 'Module:Datatable/Loadout';
const ICONS = 'Module:Datatable/Icons';
const IMAGES = 'https://deadbydaylight.wiki.gg/images/';
/** The address of the wiki's tables with every perk and with its pictures. */
const TABLE = `${API}?${new URLSearchParams({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: `${PERKS}|${ICONS}`, format: 'json', formatversion: '2' })}`;
const FEWEST = 50; // perks per role; with fewer, the table must have changed its format

const tableIn = (answer, title) => answer?.query?.pages?.find((p) => p.title === title)?.revisions?.[0]?.slots?.main?.content;
const unescaped = (text) => text.replace(/\\(.)/g, '$1');

/** A function that gives the address of a perk's picture by its name, or null. */
function iconsInTable(answer) {
  const files = new Map(); // a file, or for a perk with the picture of another one that perk's name
  for (const line of (tableIn(answer, ICONS) || '').split('\n')) {
    const [, name, file, other] = line.match(/^\s*\["((?:[^"\\]|\\.)+)"\]\s*=\s*(?:\{\s*iconFile\s*=\s*"([^"]+)"|"((?:[^"\\]|\\.)+)")/) || [];
    if (name) files.set(unescaped(name), file ? { file } : { other: unescaped(other) });
  }
  return (name) => {
    let found = files.get(name);
    for (let i = 0; found?.other && i < 5; i += 1) found = files.get(found.other);
    return found?.file ? IMAGES + encodeURIComponent((found.file[0].toUpperCase() + found.file.slice(1)).replace(/ /g, '_')) : null;
  };
}

/**
 * Every perk in the table: [{ name, role, former, icon }]. A perk that got another
 * name (`former` is the old one) is also there by its old one, which is left out.
 * Unused ones say so.
 */
function perksInTable(answer) {
  const table = tableIn(answer, PERKS);
  if (typeof table !== 'string') throw new Error('the wiki answered in a format this version does not understand');
  const from = table.search(/^p\.perks\s*=\s*\{/m);
  const to = table.indexOf('\np.', from + 1);
  const iconOf = iconsInTable(answer);
  const all = [];
  for (const line of table.slice(from, to < 0 ? undefined : to).split('\n')) {
    const [, name, fields] = line.match(/^\s*\["((?:[^"\\]|\\.)+)"\]\s*=\s*\{(.*)/) || [];
    const role = fields?.match(/\bcharType\s*=\s*['"]([SK])['"]/)?.[1];
    if (!role || !/\bid\s*=\s*\d/.test(fields) || /\b(unused|retired)\s*=\s*true/.test(fields)) continue;
    const former = fields.match(/\bformerName\s*=\s*"((?:[^"\\]|\\.)+)"/)?.[1];
    all.push({ name: unescaped(name), role: role === 'K' ? 'killer' : 'survivor', former: former ? unescaped(former) : null, icon: iconOf(unescaped(name)) });
  }
  const old = new Set(all.map((p) => p.former));
  const perks = all.filter((p) => !old.has(p.name));
  for (const role of ['survivor', 'killer']) {
    if (from < 0 || perks.filter((p) => p.role === role).length < FEWEST) throw new Error('the wiki\'s list of perks changed');
  }
  return perks;
}

/** The description in the wiki's answer, or null when it has none. */
function fromAnswer(answer) {
  const html = answer?.parse?.text;
  if (typeof html !== 'string') throw new Error('the wiki answered in a format this version does not understand');
  const [found] = html.split('<div class="answer">').slice(1).map(toBlocks).filter((b) => b.length);
  return found ? trim(found) : null;
}

/** The other perk, when all that a description says is "Identical to One-Track Mind.", else null. */
const twinOf = (found) => (found?.blocks.length === 1 && found.blocks[0].parts.map((p) => p.text).join('').match(/^Identical to (.+)\.$/)?.[1]) || null;

/**
 * `fetch` gets an address, `cache` is a store with { texts, perks }. The answer
 * of `describe` is { status: 'ok', blocks, more }, { status: 'none' } or { status: 'error' }.
 */
function createWiki({ fetch, cache, now = Date.now }) {
  const asking = new Map();
  const answer = ({ found }) => (found ? { status: 'ok', ...found } : { status: 'none' });

  async function get(address) {
    const response = await fetch(address, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) throw new Error(`error ${response.status}`);
    return response.json();
  }

  async function ask(key, kind, plain) {
    let found = fromAnswer(await get(addressFor(kind, plain)));
    const twin = askable(kind, twinOf(found));
    if (twin) found = fromAnswer(await get(addressFor(kind, twin))) || found;
    if (!found) {
      const titles = (await get(searchFor(plain)))?.[1];
      const title = askable(kind, sameName(plain, Array.isArray(titles) ? titles.filter((t) => typeof t === 'string') : []));
      if (title) found = fromAnswer(await get(addressFor(kind, title)));
    }
    const saved = { time: now(), found };
    cache.update({ texts: { ...cache.get().texts, [key]: saved } });
    return saved;
  }

  /** Every perk in the game as perksInTable gives them, or null when the wiki can't tell. */
  async function perks() {
    const old = cache.get().perks;
    // Until 1.11.0 the list was kept without pictures.
    if (old && now() - old.time < KEEP && old.list[0]?.icon !== undefined) return old.list;
    try {
      const list = perksInTable(await get(TABLE));
      cache.update({ perks: { time: now(), list } });
      return list;
    } catch {
      return old?.list || null;
    }
  }

  async function describe(kind, name) {
    const plain = askable(kind, name);
    if (!plain) return { status: 'none' };
    const key = `${kind}:${plain}`;
    const { texts } = cache.get();
    const old = Object.hasOwn(texts, key) ? texts[key] : null;
    // 1.11.0 kept the name of a twin in place of its text.
    if (old && !twinOf(old.found) && now() - old.time < (old.found ? KEEP : KEEP_NONE)) return answer(old);
    if (!asking.has(key)) asking.set(key, ask(key, kind, plain).finally(() => asking.delete(key)));
    try {
      return answer(await asking.get(key));
    } catch {
      return old ? answer(old) : { status: 'error' }; // An older text beats none.
    }
  }

  return { describe, perks };
}

/**
 * The wiki's perks as the stats site calls them, with its pictures. `known` are
 * the perks the site ever sent: [{ name, role, image }]. One the site never sent
 * gets the wiki's picture, which is also in `spare` for when the site's doesn't
 * load. Without the wiki's list, the known ones are all there is.
 */
function withPictures(list, known) {
  const byBare = new Map(known.map((p) => [bare(p.name), p]));
  if (!list) return [...byBare.values()];
  const names = [...byBare.values()].map((p) => p.name);
  const find = (name) => byBare.get(bare(name)) || byBare.get(bare(sameName(name, names) || ''));
  return list.map(({ name, role, former = null, icon: spare = null }) => {
    const found = [name, former].map((n) => n && find(n)).find((p) => p?.role === role);
    return { name: found?.name || name, role, image: found?.image || spare, spare, former };
  });
}

module.exports = { createWiki, fromAnswer, perksInTable, sameName, toBlocks, withPictures };

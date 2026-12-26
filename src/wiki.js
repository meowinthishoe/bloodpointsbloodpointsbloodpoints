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
const TIMEOUT_TEXT = 8 * 1000; // for a text you are waiting for
const AWAY = 60 * 1000; // how long the spare texts go first after the wiki failed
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
const PEOPLE = 'Module:Datatable';
const IMAGES = 'https://deadbydaylight.wiki.gg/images/';
/** The address of the wiki's tables with every perk, item and add-on, with the characters and with their pictures. */
const TABLE = `${API}?${new URLSearchParams({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: `${PERKS}|${ICONS}|${PEOPLE}`, format: 'json', formatversion: '2' })}`;
const FEWEST = 50; // perks per role; with fewer, the table must have changed its format

const tableIn = (answer, title) => answer?.query?.pages?.find((p) => p.title === title)?.revisions?.[0]?.slots?.main?.content;
const unescaped = (text) => text.replace(/\\(.)/g, '$1');

/** A function that gives the address of a perk's picture by its name, or null. */
function iconsInTable(answer) {
  const files = new Map(); // a file, or for a perk with the picture of another one that perk's name
  for (const line of (tableIn(answer, ICONS) || '').split('\n')) {
    const [, double, single, file, other] = line.match(/^\s*\[(?:"((?:[^"\\]|\\.)+)"|'((?:[^'\\]|\\.)+)')\]\s*=\s*(?:\{\s*iconFile\s*=\s*"([^"]+)"|"((?:[^"\\]|\\.)+)")/) || [];
    const name = double || single;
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

/** The lines of one list in a table, as [name, the rest]. */
function rowsOf(table, list) {
  const from = table.search(new RegExp(`^p\\.${list}\\s*=\\s*\\{`, 'm'));
  const to = table.indexOf('\np.', from + 1);
  if (from < 0) return [];
  return table.slice(from, to < 0 ? undefined : to).split('\n')
    .map((line) => line.match(/^\s*\[(?:"((?:[^"\\]|\\.)+)"|'((?:[^'\\]|\\.)+)')\]\s*=\s*\{(.*)/)).filter(Boolean)
    .map(([, a, b, fields]) => [unescaped(a || b), fields]);
}
const field = (fields, name) => {
  const found = fields.match(new RegExp(`\\b${name}\\s*=\\s*(\\d+)`));
  return found && Number(found[1]);
};
/** From common to ultra rare. Items of events and those found in the match have another rarity. */
const isUsual = (fields) => field(fields, 'rarity') >= 1 && field(fields, 'rarity') <= 5 && !/\b(unused|unusedVisible|retired|decom|deprecated|notAvailable)\s*=\s*true/.test(fields);

/**
 * What a random build can have besides perks: { characters: [{ name, role, id, icon }],
 * items: [{ name, type, icon }], addOns: [{ name, role, of, icon }] }. An add-on is `of`
 * the `type` of an item, or of the `id` of a killer.
 */
function gearInTable(answer) {
  const [loadout, people] = [tableIn(answer, PERKS), tableIn(answer, PEOPLE)];
  if (typeof loadout !== 'string' || typeof people !== 'string') throw new Error('the wiki answered in a format this version does not understand');
  const iconOf = iconsInTable(answer);
  const cast = (list, role) => {
    const from = people.search(new RegExp(`^(local )?${list}\\s*=\\s*\\{`, 'm'));
    const lines = from < 0 ? [] : people.slice(from, people.indexOf('\n}', from)).split('\n');
    // One with a nickname, such as 'William "Bill" Overbeck', has a shorter name too, and that one has the picture.
    return lines.map((line) => line.match(/^\s*\{id\s*=\s*(\d+),\s*name\s*=\s*(?:"((?:[^"\\]|\\.)+)"|'((?:[^'\\]|\\.)+)',\s*shortName\s*=\s*"([^"]+)")/)).filter(Boolean)
      .map(([, id, plainName, , short]) => ({ id, name: unescaped(short || plainName) }))
      .map(({ id, name }) => ({ name: (role === 'killer' ? 'The ' : '') + name, role, id: Number(id), icon: iconOf(name) }));
  };
  const items = rowsOf(loadout, 'items').filter(([, f]) => isUsual(f) && field(f, 'category')).map(([name, f]) => ({ name, type: field(f, 'category'), icon: iconOf(name) }));
  const addOns = rowsOf(loadout, 'addons').filter(([, f]) => isUsual(f) && (field(f, 'killer') || field(f, 'itemsCategory')))
    .map(([name, f]) => ({ name: f.match(/\bdisplayName\s*=\s*"((?:[^"\\]|\\.)+)"/)?.[1] || name, role: field(f, 'killer') ? 'killer' : 'survivor', of: field(f, 'killer') || field(f, 'itemsCategory'), icon: iconOf(name) }));
  const gear = { characters: [...cast('survivors', 'survivor'), ...cast('killers', 'killer')], items, addOns };
  if (Object.values(gear).some((list) => list.length < 10)) throw new Error('the wiki\'s lists changed');
  return gear;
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
 * `spare` gives the text of another site as { blocks, more }, or null, from a kind and
 * the names something goes by. An answer with that has `spare: true`.
 */
function createWiki({ fetch, cache, now = Date.now, spare = async () => null }) {
  const asking = new Map();
  let failed = -Infinity; // when the wiki last did
  const answer = ({ found }) => (found ? { status: 'ok', ...found } : { status: 'none' });

  async function get(address, timeout = TIMEOUT) {
    const response = await fetch(address, { signal: AbortSignal.timeout(timeout) });
    if (!response.ok) throw Object.assign(new Error(`error ${response.status}`), { refused: response.status === 403 });
    return response.json();
  }

  async function ask(key, kind, plain) {
    const textFor = async (name) => fromAnswer(await get(addressFor(kind, name), TIMEOUT_TEXT));
    let found = await textFor(plain);
    if (!found) {
      const titles = (await get(searchFor(plain), TIMEOUT_TEXT))?.[1];
      const title = askable(kind, sameName(plain, Array.isArray(titles) ? titles.filter((t) => typeof t === 'string') : []));
      if (title) found = await textFor(title);
    }
    const twin = askable(kind, twinOf(found));
    if (twin) found = await textFor(twin) || found;
    const saved = { time: now(), found };
    cache.update({ texts: { ...cache.get().texts, [key]: saved } });
    return saved;
  }

  /** Every perk in the game as perksInTable gives them, or null when the wiki can't tell. */
  async function perks() {
    const old = cache.get().perks;
    // Until 1.11.0 the list was kept without pictures.
    // Until 1.12.0 without the characters and add-ons.
    if (old && now() - old.time < KEEP && old.list[0]?.icon !== undefined && cache.get().gear !== null) return old.list;
    try {
      const answer_ = await get(TABLE);
      const list = perksInTable(answer_);
      let things = cache.get().gear || false; // False is not to be asked for again each time.
      try { things = gearInTable(answer_); } catch { /* perks alone are fine too */ }
      cache.update({ perks: { time: now(), list }, gear: things });
      return list;
    } catch {
      return old?.list || null;
    }
  }

  /** Every character, item and add-on as gearInTable gives them, or null when the wiki can't tell. */
  async function gear() {
    asking.has('table') || asking.set('table', perks().finally(() => asking.delete('table')));
    await asking.get('table');
    return cache.get().gear || null;
  }

  async function describe(kind, name) {
    const plain = askable(kind, name);
    if (!plain) return { status: 'none' };
    const key = `${kind}:${plain}`;
    const { texts } = cache.get();
    const old = Object.hasOwn(texts, key) ? texts[key] : null;
    // 1.11.0 kept the name of a twin in place of its text.
    const isFresh = old && !twinOf(old.found) && now() - old.time < (old.found ? KEEP : KEEP_NONE);
    if (isFresh && old.found) return answer(old);
    /** What the wiki says, or null when it can't be reached. */
    const fromWiki = async () => {
      if (!asking.has(key)) asking.set(key, ask(key, kind, plain).finally(() => asking.delete(key)));
      try {
        return answer(await asking.get(key));
      } catch (e) {
        // Its protection against bots turns some names down, always the same ones, such as
        // Self-Preservation. That says nothing about the others, and asking again is no use.
        if (!e.refused) failed = now();
        else if (!old?.found) {
          cache.update({ texts: { ...cache.get().texts, [key]: { time: now(), found: null } } });
          return { status: 'none' };
        }
        return null;
      }
    };
    const isAway = now() - failed < AWAY;
    let said = isFresh ? answer(old) : isAway ? null : await fromWiki();
    if (said?.status === 'ok') return said;
    if (!said && old?.found) return answer(old); // An older text beats none.
    const names = [plain, ...(cache.get().perks?.list || []).filter((p) => kind === 'perk' && (p.name === plain || p.former === plain)).flatMap((p) => [p.name, p.former])];
    const other = await spare(kind, [...new Set(names.filter(Boolean))]).catch(() => null);
    if (other) return { status: 'ok', ...other, spare: true };
    said ||= await fromWiki(); // Often it only failed once.
    return said || { status: 'error' };
  }

  return { describe, perks, gear };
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

/**
 * The wiki's characters as the stats site calls them, with its pictures. `known` is
 * [{ name, role, image, played }].
 */
function withPortraits(characters, known) {
  return characters.map(({ icon: spare, ...c }) => {
    const same = known.filter((k) => k.role === c.role);
    const found = same.find((k) => bare(k.name) === bare(c.name)) || same.find((k) => k.name === sameName(c.name, same.map((o) => o.name)));
    return { ...c, name: found?.name || c.name, image: found?.image || spare, spare, played: Boolean(found?.played) };
  });
}

module.exports = { bare, createWiki, fromAnswer, gearInTable, perksInTable, withPortraits, sameName, toBlocks, trim, withPictures };

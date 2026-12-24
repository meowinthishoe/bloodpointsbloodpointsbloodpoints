'use strict';
// How good each perk is according to the tier list of dbdbuilds.com, for random
// builds that are good, OK or bad on purpose. Asked for once and kept for a while.
const { bare, sameName } = require('./wiki');

// dbdbuilds.com has no tiers for items, so these are picked by hand: the strongest
// med-kits and toolboxes, and the add-ons with the most charges or speed.
const BEST = {
  items: ['Ranger Med-Kit', 'Emergency Med-Kit', 'Commodious Toolbox', 'Engineer\'s Toolbox'],
  addOns: ['Gel Dressings', 'Gauze Roll', 'Abdominal Dressing', 'Medical Scissors', 'Wire Spool', 'Scraps', 'Socket Swivels', 'Clean Rag'],
};

const PAGE = 'https://www.dbdbuilds.com/tiers';
const KEEP = 7 * 24 * 60 * 60 * 1000;
const TIMEOUT = 15 * 1000;
const FEWEST = 50; // perks per role; with fewer, the page must have changed

const ENTITIES = { amp: '&', quot: '"', apos: '\'', lt: '<', gt: '>' };
const decode = (text) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
  const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : null;
  if (code !== null) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  return ENTITIES[name] ?? all;
});

/**
 * The tiers in the page: [{ name, role, tier }], from S down to D. Each role has a
 * heading "Survivor Tiers", then one per tier with the pictures of its perks, whose
 * `alt` is the name. Perks without a tier yet ("TBD") are left out.
 */
function tiersInPage(html) {
  const found = [];
  let role = null;
  let tier = null;
  for (const [, heading, name] of html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>|<img\b[^>]*?\balt="([^"]+)"/g)) {
    if (name !== undefined) {
      if (role && tier) found.push({ name: decode(name), role, tier });
      continue;
    }
    const text = heading.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    const [, whose] = text.match(/^(Survivor|Killer) Tiers$/i) || [];
    if (whose) role = whose.toLowerCase();
    else if (!/^([A-F]|S|TBD)$/.test(text)) role = null; // The list is over.
    tier = /^[A-FS]$/.test(text) ? text : null;
  }
  if (['survivor', 'killer'].some((r) => found.filter((p) => p.role === r).length < FEWEST)) throw new Error('the tier list changed');
  return found;
}

/** `list` as { name: tier }, with the names of `perks`: [{ name, role, former }]. */
function byPerk(list, perks) {
  const tiers = {};
  for (const role of ['survivor', 'killer']) {
    const known = list.filter((p) => p.role === role);
    const names = known.map((p) => p.name);
    const exact = new Map(known.map((p) => [bare(p.name), p.tier]));
    for (const { name, former } of perks.filter((p) => p.role === role)) {
      const tier = exact.get(bare(name)) || (former && exact.get(bare(former))) || exact.get(bare(sameName(name, names) || ''));
      if (tier) tiers[name] = tier;
    }
  }
  return tiers;
}

/** `list` with `best` on each item or survivor add-on that belongs in a good build. `kind` is 'items' or 'addOns'. */
function markBest(list, kind) {
  const names = new Set(BEST[kind].map(bare));
  return list.map((it) => ({ ...it, best: it.role !== 'killer' && names.has(bare(it.name)) }));
}

/** `cache` is a store with { tiers }. The answer is what tiersInPage gives, or null when the site can't tell. */
function createTiers({ fetch, cache, now = Date.now }) {
  return async () => {
    const old = cache.get().tiers;
    if (old && now() - old.time < KEEP) return old.list;
    try {
      const response = await fetch(PAGE, { signal: AbortSignal.timeout(TIMEOUT) });
      if (!response.ok) throw new Error(`error ${response.status}`);
      const list = tiersInPage(await response.text());
      cache.update({ tiers: { time: now(), list } });
      return list;
    } catch {
      return old?.list || null; // An older list beats none.
    }
  };
}

module.exports = { byPerk, createTiers, markBest, tiersInPage };

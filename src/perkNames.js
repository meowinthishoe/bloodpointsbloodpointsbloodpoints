'use strict';
// Some perks got another name in the game: Decisive Strike became Will to Live.
// The stats site has neither for a few, but what the game calls them inside, such
// as "Save_The_Best_For_Last" or "K34P02". This gives each perk one name wherever
// it shows. What is saved stays as the site sent it, so you can switch any time.
const { bare } = require('./wiki');

/** [old name, new name, what the game calls it inside when that isn't the old name]. So it works without the wiki, which adds later ones. */
const RENAMED = [
  ['Batteries Included', 'Gaining Steam', 'K34P03'],
  ['Deadlock', 'No Holds Barred', 'K25P01'],
  ['Decisive Strike', 'Will to Live'],
  ['Dying Light', 'Cull the Weak'],
  ['Friends \'til the End', 'One-Track Mind', 'K34P02'],
  ['Hex: Plaything', 'Hex: Fortune\'s Fool', 'K25P02'],
  ['Hex: Two Can Play', 'Hex: Eye for an Eye', 'K34P01'],
  ['Object of Obsession', 'Bound by Obsession'],
  ['Play with Your Food', 'See How They Run'],
  ['Save the Best for Last', 'Keep Them Waiting'],
  ['Scourge Hook: Gift of Pain', 'Scourge Hook: Weeping Wounds', 'K25P03'],
  ['Sole Survivor', 'Down to the Last'],
];

/**
 * Gives the name to show for any name of a perk. `list` is every perk as perksInTable
 * makes it, or null when the wiki was never asked. A name it doesn't know stays as it is.
 */
function createPerkNames(list, useOld) {
  const names = new Map();
  const others = new Map(); // the name that doesn't show, by the one that does
  const add = (old, now) => {
    const [shown, other] = useOld && old ? [old, now] : [now, old];
    for (const n of [old, now]) if (n) names.set(bare(n), shown);
    if (other) others.set(shown, other);
  };
  for (const p of list || []) add(p.former, p.name);
  for (const [old, now, inside] of RENAMED) {
    if (!names.has(bare(old))) add(old, now); // The wiki knows best.
    if (inside) names.set(bare(inside), names.get(bare(old)));
  }
  const nameOf = (name) => (typeof name === 'string' && names.get(bare(name))) || name;

  // A perk is one object in all games that have it, and stays that. `also` is its other name, to search by.
  const renamed = new Map();
  const perk = (it) => {
    const name = nameOf(it?.name);
    if (!it || (name === it.name && !others.has(name))) return it;
    if (!renamed.has(it)) renamed.set(it, { ...it, name, ...(others.has(name) ? { also: others.get(name) } : {}) });
    return renamed.get(it);
  };
  const perks = (all) => all.map(perk);
  const player = (p) => ({ ...p, perks: perks(p.perks) });
  return {
    nameOf, perk, perks,
    /** The wiki's list with these names. `former` is then the other name, so a perk can be found by both. */
    list: (all) => all && all.map((p) => { const name = nameOf(p.name); return { ...p, name, former: p.former === name ? p.name : p.former }; }),
    /** A whole game, or what `brief` makes of it. */
    game: (m) => ({ ...m, me: player(m.me), ...(m.others ? { others: m.others.map(player) } : {}), ...(m.against ? { against: perks(m.against) } : {}) }),
    build: (b) => ({ ...b, perks: perks(b.perks) }),
    /** A challenge you took on. Only one of your own can be about perks. */
    challenge: (c) => (c.own?.perks ? { ...c, own: { ...c.own, perks: c.own.perks.map(nameOf) } } : c),
    /** What fromStatistics makes. */
    stats(s) {
      const role = (r) => r && { ...r, perks: perks(r.perks) };
      const period = (p) => ({ ...p, survivor: role(p.survivor), killer: role(p.killer) });
      return s && { ...s, modes: s.modes.map((m) => ({ ...m, all: period(m.all), month: period(m.month) })) };
    },
  };
}

module.exports = { createPerkNames };

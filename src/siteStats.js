'use strict';
// Turns the responses behind the stats site's Statistics page into what the
// Stats tab shows. The site counts these itself, over every game since
// September 2020. Field names come from the site's own script. Anything it
// leaves out is null, never 0.
//
// Its page opens with all game modes together, but that response only has games,
// hours and bloodpoints: the rest is 0 there. So the rest is added up here from
// the responses for each mode.

const { spaced } = require('./matches');
const { periodKey } = require('./stats');

// Here: [in the totals, for one character]
const BOTH = {
  games: ['totalMatchesPlayed', 'matches_played'],
  hours: ['totalHoursPlayed', 'hours_played_in_match'],
  bloodpoints: ['bpEarnedThroughMatch', 'bp_earned_through_match'],
  average: ['avgBPEarnedPerMatch', 'avg_bp_earned_per_match'],
};
const ROLES = {
  survivor: {
    ...BOTH,
    rate: ['escapeRate', 'escape_rate'],
    escapes: ['matchesEscaped', 'matches_escaped'],
    heals: ['survivorSuccessfullyHealed', 'survivor_successfully_healed'],
    hooked: ['survivorTimesHooked', 'survivor_times_hooked'],
    hookedAverage: ['avgTimesHooked', 'survivor_avg_times_hooked_per_match'],
    chases: ['survivorChasesWon', 'survivor_chases_won'],
    longestChase: ['survivorLongestChaseTimeInSeconds', 'survivor_longest_chase_time_in_seconds'],
  },
  killer: {
    ...BOTH,
    rate: ['avgKillRate', 'kill_rate'],
    kills: ['totalKills', 'survivors_killed'],
    hooks: ['totalHooks', 'killer_hooks'],
    hooksAverage: ['avgHooks', 'killer_avg_hooks_per_match'],
    hits: ['totalHits', 'killer_hits_any'],
    chases: ['totalChasesWon', 'killer_chases_won'],
    generators: ['totalGenKicked', 'killer_generators_kicked'],
    pallets: ['totalPalletsDestroyed', 'killer_pallets_destroyed'],
    walls: ['totalWallsBroken', 'killer_walls_broken'],
  },
};
const QUALITIES = ['Iridescent', 'Gold', 'Silver', 'Bronze'];
const PERIODS = { all: 'all-time', month: '30-days' };

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v) => (typeof v === 'string' && v ? v : null);
/** A number, or the one for all skill levels when the site splits it by those. */
function num(v) {
  const n = isObject(v) ? v.All : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}
const rows = (v) => (Array.isArray(v) ? v.filter(isObject) : []);

function values(raw, role, column) {
  return Object.fromEntries(Object.entries(ROLES[role]).map(([key, names]) => [key, num(raw[names[column]])]));
}

/** "DBD_Emblem_LightBringer" and the like become "Light Bringer", for a site that sent no name. */
const readable = (id) => {
  const word = id.split('_').pop().replace(/([a-z])([A-Z])/g, '$1 $2');
  return word.charAt(0).toUpperCase() + word.slice(1);
};

/** The emblems of one role: how many of each quality, best first. Only the characters' own lists have names. */
function emblems(raw, characters) {
  if (!isObject(raw)) return [];
  const names = new Map(characters.flatMap((c) => rows(c.emblems)).map((e) => [e.emblem_category, text(e.emblem_name)]));
  return Object.entries(raw).filter(([, counts]) => isObject(counts))
    .map(([id, counts]) => ({ name: names.get(id) || readable(id), counts: QUALITIES.map((q) => num(counts[q]) || 0) }))
    .filter((e) => e.counts.some(Boolean));
}

/** What one role did in a period, or null when it wasn't played. */
function forRole(raw, role) {
  const key = `${role}s`;
  const characters = rows(raw.characters?.[key]);
  const all = isObject(raw.global?.[key]) ? raw.global[key] : {};
  const totals = values(all, role, 0);
  if (!characters.length && !totals.games) return null;
  return {
    totals,
    emblems: emblems(all.emblems, characters),
    characters: characters.filter((c) => text(c.character_name))
      .map((c) => ({ name: c.character_name, image: text(c.image?.path), pick: num(c.pick_rate), ...values(c, role, 1) })),
    // One mode has classes in place of perks.
    perks: rows(raw.perks?.[key]).filter((p) => text(p.loadout_perk_name) || text(p.loadout_class))
      .map((p) => ({ name: spaced(text(p.loadout_perk_name) || p.loadout_class), image: text(p.image?.path), pick: num(p.pick_rate), rate: num(p[ROLES[role].rate[1]]) })),
  };
}

const forPeriod = (raw) => (isObject(raw) ? { survivor: forRole(raw, 'survivor'), killer: forRole(raw, 'killer') } : { survivor: null, killer: null });

function forMode(response) {
  const data = response?.data;
  if (!isObject(data) || !Object.values(PERIODS).some((key) => isObject(data[key]))) {
    throw new Error('they came in a format this version does not understand');
  }
  return Object.fromEntries(Object.entries(PERIODS).map(([key, name]) => [key, forPeriod(data[name])]));
}

/* ---------- all modes together ---------- */
const PER_GAME = ['rate', 'average', 'hookedAverage', 'hooksAverage'];
const add = (list) => list.reduce((a, b) => a + b, 0);

/** Adds up numbers of the same kind. One that any mode left out stays unknown. */
function together(list) {
  const played = list.filter((v) => v.games);
  const games = add(played.map((v) => v.games));
  return Object.fromEntries(Object.keys(list[0]).map((key) => {
    const known = played.map((v) => v[key]);
    if (!known.length || known.includes(null)) return [key, null];
    if (key === 'longestChase') return [key, Math.max(...known)];
    return [key, PER_GAME.includes(key) ? add(played.map((v) => v[key] * v.games)) / games : add(known)];
  }));
}

/** Rows of every mode by name, as [[row, games in its mode]]. */
function byName(modes, list) {
  const found = new Map();
  for (const m of modes) {
    for (const row of m[list]) found.set(row.name, [...(found.get(row.name) || []), [row, m.totals.games || 0]]);
  }
  return [...found];
}

function togetherRole(modes) {
  if (modes.length < 2) return modes[0] || null;
  const games = add(modes.map((m) => m.totals.games || 0));
  return {
    totals: together(modes.map((m) => m.totals)),
    emblems: byName(modes, 'emblems').map(([name, found]) => ({ name, counts: QUALITIES.map((_, i) => add(found.map(([e]) => e.counts[i]))) })),
    characters: byName(modes, 'characters').map(([name, found]) => {
      const numbers = found.map(([{ name: _name, image: _image, pick: _pick, ...rest }]) => rest);
      const known = games && found.every(([c]) => c.pick !== null);
      return {
        name, image: found[0][0].image, pick: known ? add(found.map(([c, n]) => c.pick * n)) / games : null,
        ...(found.length > 1 ? together(numbers) : numbers[0]),
      };
    }),
    perks: byName(modes, 'perks').map(([name, found]) => {
      const used = add(found.map(([p, n]) => (p.pick || 0) * n)); // in how many games
      const known = used && found.every(([p]) => p.rate !== null);
      return { name, image: found[0][0].image, pick: games ? used / games : null, rate: known ? add(found.map(([p, n]) => p.rate * (p.pick || 0) * n)) / used : null };
    }),
  };
}

/**
 * { updated, games, modes: [{ id, name, all, month }] }. `updated` is when the site
 * last counted and `month` its last 30 days. The first mode is all of them together,
 * and `games` is how many the site counts in total, for each period and role.
 */
function fromStatistics({ total, modes }) {
  const whole = forMode(total);
  const each = modes.map(({ id, name, response }) => ({ id, name: name || id, ...forMode(response) }))
    .filter((m) => Object.keys(PERIODS).some((p) => m[p].survivor || m[p].killer));
  const every = { id: 'all', name: 'All modes' };
  const games = {};
  for (const p of Object.keys(PERIODS)) {
    every[p] = {};
    games[p] = {};
    for (const role of Object.keys(ROLES)) {
      every[p][role] = togetherRole(each.map((m) => m[p][role]).filter(Boolean));
      games[p][role] = whole[p][role]?.totals.games || 0;
    }
  }
  return { updated: num(total.updatedAt) || null, games, modes: [every, ...each] };
}

/* ---------- over time ---------- */
const MONTH = 30 * 24 * 60 * 60 * 1000;

/** One role's all-time totals without those of the last 30 days. Null when there were none yet, or when they don't fit together. */
function without(all, month) {
  const games = all.games - month.games;
  if (all.games === null || month.games === null || games <= 0) return null;
  const totals = Object.fromEntries(Object.keys(all).map((key) => {
    if (all[key] === null || key === 'longestChase') return [key, null]; // It doesn't say when the longest was.
    if (!month.games) return [key, all[key]];
    if (month[key] === null) return [key, null];
    if (!PER_GAME.includes(key)) return [key, all[key] - month[key]];
    const value = Math.max(0, (all[key] * all.games - month[key] * month.games) / games); // The site's rounding can take it just below 0.
    return [key, key === 'rate' ? Math.min(1, value) : value];
  }));
  return Object.values(totals).some((v) => v < 0) ? null : totals;
}

/** The all-time totals of 30 days before the site counted, or null when it doesn't tell enough. */
function monthAgo({ modes: [{ all, month }], games }) {
  if (!month.survivor && !month.killer) return null;
  const before = (role) => {
    if (!all[role]) return null;
    if (month[role]) return without(all[role].totals, month[role].totals);
    return games.month[role] ? null : { ...all[role].totals, longestChase: null }; // not played since
  };
  const [survivor, killer] = ['survivor', 'killer'].map(before);
  return survivor || killer ? { survivor, killer } : null;
}

/**
 * Adds the all-time totals to `history`, which has them by day, such as
 * { '2026-12-24': { survivor: {…}, killer: {…} } }. The site only gives its
 * latest numbers, so this is the only place that has the earlier ones. All-time
 * without the last 30 days is what it was 30 days ago, so that day is added too.
 */
function addToHistory(history, stats, now) {
  const { survivor, killer } = stats.modes[0].all;
  const day = periodKey(stats.updated || now, 'day');
  const next = { survivor: survivor?.totals || null, killer: killer?.totals || null };
  if (!survivor && !killer) return history;
  const before = monthAgo(stats);
  const dayBefore = periodKey((stats.updated || now) - MONTH, 'day');
  const isNew = before && !Object.hasOwn(history, dayBefore); // What the site said on the day itself stays.
  if (!isNew && JSON.stringify(history[day]) === JSON.stringify(next)) return history;
  return { ...history, ...(isNew ? { [dayBefore]: before } : {}), [day]: next };
}

const isDay = (key) => /^\d{4}-\d{2}-\d{2}$/.test(key);
const isTotals = (v) => v === null || (isObject(v) && Object.values(v).every((n) => n === null || Number.isFinite(n)));
/** Whether something from a file is such a history. */
const isHistory = (v) => isObject(v) && Object.entries(v).every(([day, e]) => isDay(day) && isObject(e) && isTotals(e.survivor) && isTotals(e.killer));

module.exports = { fromStatistics, addToHistory, isHistory };

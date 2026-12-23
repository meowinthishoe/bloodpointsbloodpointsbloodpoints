'use strict';
// Turns the response behind the stats site's Statistics page into what the
// Stats tab shows. The site counts these itself, over every game since
// September 2020. Field names come from the site's own script. Anything it
// leaves out is null, never 0.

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
    perks: rows(raw.perks?.[key]).filter((p) => text(p.loadout_perk_name))
      .map((p) => ({ name: p.loadout_perk_name, image: text(p.image?.path), pick: num(p.pick_rate), rate: num(p[ROLES[role].rate[1]]) })),
  };
}

function forPeriod(raw) {
  if (!isObject(raw)) return null;
  const result = { survivor: forRole(raw, 'survivor'), killer: forRole(raw, 'killer') };
  if (!result.survivor && !result.killer) return null;
  const { general } = isObject(raw.global) ? raw.global : {};
  return { games: num(general?.totalMatchesPlayed), hours: num(general?.totalHoursPlayed), ...result };
}

/** { updated, all, month }. `updated` is when the site last counted, `month` its last 30 days. */
function fromStatistics(response) {
  const data = response?.data;
  if (!isObject(data) || !Object.values(PERIODS).some((key) => isObject(data[key]))) {
    throw new Error('The stats site sent statistics in a format this version does not understand.');
  }
  return {
    updated: num(response.updatedAt) || null,
    ...Object.fromEntries(Object.entries(PERIODS).map(([key, name]) => [key, forPeriod(data[name])])),
  };
}

module.exports = { fromStatistics };

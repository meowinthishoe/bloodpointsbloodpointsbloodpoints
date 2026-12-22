'use strict';
// Turns the stats site's match-history response into saved matches.
// Field names come from the DBD Detailed Match History userscript (src/vendor).
// Anything the site leaves out is stored as null, never filled in.

const KILLER = 'VE_Slasher';
const CATEGORIES = {
  killer: ['Brutality', 'Deviousness', 'Hunter', 'Sacrifice'],
  survivor: ['Objectives', 'Survival', 'Altruism', 'Boldness'],
};

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v) => (typeof v === 'string' && v ? v : null);

function item(raw) {
  if (!raw || (!raw.name && !raw.image?.path)) return null;
  return { name: text(raw.name), image: text(raw.image?.path) };
}

function player(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const role = raw.playerRole === KILLER ? 'killer' : raw.playerRole ? 'survivor' : null;
  const prefix = role === 'killer' ? 'DBD_SlasherScoreCat_' : 'DBD_CamperScoreCat_';
  const loadout = raw.characterLoadout || {};
  const seconds = num(raw.playerTimeInMatch);
  return {
    role,
    character: item(raw.characterName),
    status: item(raw.playerStatus),
    bloodpoints: num(raw.bloodpointsEarned),
    // The site sometimes reports -1 for "no time".
    seconds: seconds !== null && seconds >= 0 ? seconds : null,
    scores: role
      ? CATEGORIES[role].map((name) => ({ name, value: num(raw.postGameStat?.[prefix + name]) }))
      : [],
    perks: (loadout.perks || []).map(item).filter(Boolean),
    offering: item(loadout.offering),
    power: item(loadout.power),
    addOns: (loadout.addOns || []).map(item).filter(Boolean),
  };
}

/** One saved match, or null when the entry has no usable start time. */
function normalise(raw) {
  const start = num(raw?.matchStat?.matchStartTime);
  const me = player(raw?.playerStat);
  if (start === null || start <= 0 || !me) return null;
  return {
    id: String(start),
    time: start * 1000,
    map: text(raw.matchStat.map?.name),
    custom: raw.matchStat.isCustomMatch === true,
    bloodpoints: me.bloodpoints,
    me,
    others: (Array.isArray(raw.opponentStat) ? raw.opponentStat : []).map(player).filter(Boolean),
  };
}

/** Every game in a response from the stats site. */
function fromResponse(response) {
  if (!Array.isArray(response)) throw new Error('The stats site sent match history in a format this version does not understand.');
  const matches = response.map(normalise).filter(Boolean);
  if (response.length && !matches.length) throw new Error('The stats site sent matches in a format this version does not understand.');
  return matches;
}

const minute = (m) => Math.floor(m.time / 60000);

/**
 * Adds games to the saved ones. The site only returns the most recent matches,
 * so if new ones start after everything saved, some in between may have been
 * missed; that is recorded as a gap. Games pasted as text (`approx`) are only
 * known to the minute, so they are matched to synced games by minute.
 */
function merge(saved, gaps, incoming) {
  const byId = new Map(saved.map((m) => [m.id, m]));
  const byMinute = new Map(saved.map((m) => [minute(m), m]));
  const newestSaved = saved.reduce((a, m) => (!a || m.time > a.time ? m : a), null);
  const oldestIncoming = incoming.reduce((a, m) => (!a || m.time < a.time ? m : a), null);
  const nextGaps = [...gaps];
  if (newestSaved && oldestIncoming && minute(oldestIncoming) > minute(newestSaved)) {
    nextGaps.push({ from: newestSaved.time, to: oldestIncoming.time });
  }

  let added = 0;
  for (const m of incoming) {
    const twin = byMinute.get(minute(m));
    if (m.approx && twin) continue; // Already saved, in at least as much detail.
    const old = byId.get(m.id) || (twin?.approx ? twin : null);
    // Never let a later, emptier response erase a value already saved.
    if (old && m.bloodpoints === null && old.bloodpoints !== null) continue;
    if (old) byId.delete(old.id);
    else added += 1;
    byId.set(m.id, m);
    byMinute.set(minute(m), m);
  }
  return { matches: [...byId.values()].sort((a, b) => b.time - a.time), gaps: nextGaps, added };
}

module.exports = { fromResponse, merge };

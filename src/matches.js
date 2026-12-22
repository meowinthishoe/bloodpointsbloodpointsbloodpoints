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
    mapImage: text(raw.matchStat.map?.image?.path),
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
  const byMinute = new Map(saved.filter((m) => m.source !== 'screen').map((m) => [minute(m), m]));
  // Games read off the screen don't prove that nothing was missed around them.
  const known = saved.filter((m) => m.source !== 'screen');
  const newestSaved = (known.length ? known : saved).reduce((a, m) => (!a || m.time > a.time ? m : a), null);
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
    const next = old?.screen ? { ...m, screen: old.screen } : m;
    byId.set(m.id, next);
    byMinute.set(minute(m), next);
  }
  const { matches, pairs } = pairScreenGames([...byId.values()]);
  // A game that was already read off the screen isn't new.
  return { matches: matches.sort((a, b) => b.time - a.time), gaps: nextGaps, added: Math.max(0, added - pairs) };
}

/** A game read off the screen. `paid` is null when bonuses couldn't be measured. */
function fromScreen({ time, score, killer, paid }) {
  const bloodpoints = paid ?? score;
  return {
    id: `s${time}`,
    time, // when the scoreboard was seen, not when the match started
    source: 'screen',
    bonuses: paid !== null,
    score,
    map: null,
    custom: false,
    bloodpoints,
    me: {
      role: killer === null ? null : killer ? 'killer' : 'survivor',
      character: null, status: null, bloodpoints, seconds: null, scores: [],
      perks: [], offering: null, power: null, addOns: [],
    },
    others: [],
  };
}

/** The scoreboard's score for a game from the stats site, or null when a category is missing. */
function siteScore(m) {
  const values = m.me.scores.map((s) => s.value);
  return values.length && !values.includes(null) ? values.reduce((a, b) => a + b, 0) : null;
}

const endOf = (m) => m.time + (m.me.seconds || 0) * 1000;

/**
 * Pairs games read off the screen with the same games from the stats site. The
 * site's version is kept and remembers the reading in `screen`, so neither can
 * be paired twice. A game the site doesn't have yet stays as it was read.
 */
function pairScreenGames(matches) {
  const fromSite = matches.filter((m) => m.source !== 'screen');
  const newest = Math.max(0, ...fromSite.map((m) => m.time));
  const paired = new Map();
  const drop = new Set();
  for (const s of matches.filter((m) => m.source === 'screen').sort((a, b) => a.time - b.time)) {
    // 1.3.0 didn't save the score apart from the total.
    const score = s.score ?? (s.bonuses ? null : s.bloodpoints);
    const near = fromSite
      .filter((m) => !m.screen && !paired.has(m) && s.time - endOf(m) >= -60000 && s.time - endOf(m) < 45 * 60000)
      .sort((a, b) => endOf(b) - endOf(a));
    const same = near.find((m) => score !== null && siteScore(m) === score)
      || near.find((m) => s.time - endOf(m) < 3 * 60000)
      // The site already lists a later game, so it must list this one too.
      || (newest > s.time ? near[0] : null);
    if (!same) continue;
    drop.add(s);
    paired.set(same, {
      ...same,
      // A total the site left out can come from the screen, if that included the bonuses.
      bloodpoints: same.bloodpoints ?? (s.bonuses ? s.bloodpoints : null),
      screen: { time: s.time, score, bloodpoints: s.bloodpoints, bonuses: s.bonuses },
    });
  }
  return { matches: matches.filter((m) => !drop.has(m)).map((m) => paired.get(m) || m), pairs: drop.size };
}

/** Saves a game read off the screen, replacing an earlier reading of it. */
function addScreenGame(matches, game) {
  const others = matches.filter((m) => m.id !== `s${game.time}`)
    .map((m) => (m.screen?.time === game.time ? { ...m, screen: undefined } : m));
  return pairScreenGames([fromScreen(game), ...others]).matches.sort((a, b) => b.time - a.time);
}

module.exports = { fromResponse, merge, addScreenGame };

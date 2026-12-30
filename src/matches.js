'use strict';
const { isDeepStrictEqual } = require('node:util');
const Stats = require('./stats');
// Turns the stats site's match-history response into saved matches.
// Field names come from the DBD Detailed Match History userscript (src/vendor).
// Anything the site leaves out is stored as null, never filled in.

const KILLER = 'VE_Slasher';
const LONGEST_NOTE = 200; // letters
const CATEGORIES = {
  killer: ['Brutality', 'Deviousness', 'Hunter', 'Sacrifice'],
  survivor: ['Objectives', 'Survival', 'Altruism', 'Boldness'],
};

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v) => (typeof v === 'string' && v ? v : null);

// Every game repeats the same few hundred characters, perks and maps. Keeping
// one copy of each takes a fraction of the memory.
const items = new Map();
const names = new Map();

function sharedItem(it) {
  if (!it) return null;
  const key = JSON.stringify([it.name, it.image]);
  if (!items.has(key)) items.set(key, it);
  return items.get(key);
}

function sharedText(t) {
  if (typeof t !== 'string') return t;
  if (!names.has(t)) names.set(t, t);
  return names.get(t);
}

const SMALL = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
/** The stats site calls some perks "DecisiveStrike" or "Save_The_Best_For_Last". */
function spaced(name) {
  if (/^(?:\p{Lu}\p{Ll}+){2,}$/u.test(name || '')) return name.replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 ');
  if (!/^[^\s_]+(?:_[^\s_]+)+$/.test(name || '')) return name;
  const words = name.split('_');
  return words.map((w, i) => (i && i < words.length - 1 && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}
const spacedItem = (it) => (it && spaced(it.name) !== it.name ? { ...it, name: spaced(it.name) } : it);

function sharePlayer(p) {
  for (const key of ['character', 'status', 'offering', 'power']) if (p[key]) p[key] = sharedItem(p[key]);
  p.perks = (p.perks || []).map((it) => sharedItem(spacedItem(it)));
  p.addOns = (p.addOns || []).map(sharedItem);
  for (const s of p.scores || []) s.name = sharedText(s.name);
}

/** Makes a game read from a file use the shared copies. Changes it in place. */
function share(m) {
  m.map = sharedText(m.map);
  m.mapImage = sharedText(m.mapImage);
  [m.me, ...(m.others || [])].forEach(sharePlayer);
  return m;
}

function item(raw) {
  if (!raw || (!raw.name && !raw.image?.path)) return null;
  return sharedItem({ name: text(raw.name), image: text(raw.image?.path) });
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
    perks: (loadout.perks || []).map(item).filter(Boolean).map((it) => sharedItem(spacedItem(it))),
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
    map: sharedText(text(raw.matchStat.map?.name)),
    mapImage: sharedText(text(raw.matchStat.map?.image?.path)),
    custom: raw.matchStat.isCustomMatch === true,
    bloodpoints: me.bloodpoints,
    me,
    others: (Array.isArray(raw.opponentStat) ? raw.opponentStat : []).map(player).filter(Boolean),
  };
}

// The site has no fixed list of results, so these look for words in the name,
// or else in the icon's file name, which stays English in other languages.
const OUTCOMES = {
  escaped: /escap/i,
  left: /disconnect|abandon|\bleft\b/i,
  died: /sacrific|kill|dead|died|death|bled|bleed|mori\b|execut/i,
};

/** 'escaped', 'died' or 'left' for a survivor. Null when it isn't clear, never a guess. */
function outcome(p) {
  if (p.role !== 'survivor' || !p.status) return null;
  for (const words of [p.status.name, p.status.image?.split('/').pop()]) {
    const found = words && Object.keys(OUTCOMES).find((key) => OUTCOMES[key].test(words));
    if (found) return found;
  }
  return null;
}

/** How many survivors died in a game you played as killer. Null unless it had the usual four, all with a clear result. */
function kills(m) {
  if (m.me.role !== 'killer') return null;
  const ends = m.others.filter((p) => p.role === 'survivor').map(outcome);
  return ends.length === 4 && !ends.includes(null) ? ends.filter((e) => e === 'died').length : null;
}

/** How many of the four survivors escaped, you too if you were one. Null unless all their results are clear. */
function escaped(m) {
  const ends = [m.me, ...m.others].filter((p) => p.role === 'survivor').map(outcome);
  return ends.length === 4 && !ends.includes(null) ? ends.filter((e) => e === 'escaped').length : null;
}

/** The killer you played against, or null. */
function faced(m) {
  const killers = m.me.role === 'survivor' ? m.others.filter((p) => p.role === 'killer') : [];
  return killers.length === 1 ? killers[0].character : null;
}

/** The perks the other side brought: the killer's, or those of all survivors. */
function against(m) {
  if (!m.me.role) return [];
  return [...new Set(m.others.filter((p) => p.role && p.role !== m.me.role).flatMap((p) => p.perks))];
}

/** `m` with the note of an older copy of the same game, unless it has its own. The same for the events it was noted for. */
const keepNote = (m, old) => {
  const kept = ['note', 'events'].filter((key) => old?.[key] && !m[key]);
  return kept.length ? { ...m, ...Object.fromEntries(kept.map((key) => [key, old[key]])) } : m;
};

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
 * Returns the same `saved` list when nothing in it changed.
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
  let changed = false;
  for (const m of incoming) {
    // A game read off the screen has the time it ended, so its minute says nothing.
    const twin = m.source === 'screen' ? null : byMinute.get(minute(m));
    if (m.approx && twin) continue; // Already saved, in at least as much detail.
    const old = byId.get(m.id) || (twin?.approx ? twin : null);
    // Never let a later, emptier response erase a value already saved.
    if (old && m.bloodpoints === null && old.bloodpoints !== null) continue;
    const next = keepNote(old?.screen ? { ...m, screen: old.screen } : m, old);
    if (old && isDeepStrictEqual(old, next)) continue;
    changed = true;
    if (old) byId.delete(old.id);
    else added += 1;
    byId.set(m.id, next);
    if (m.source !== 'screen') byMinute.set(minute(m), next);
  }
  if (!changed) return { matches: saved, gaps: nextGaps, added: 0 };
  const { matches, pairs } = pairScreenGames([...byId.values()]);
  // A game that was already read off the screen isn't new.
  return { matches: matches.sort((a, b) => b.time - a.time), gaps: nextGaps, added: Math.max(0, added - pairs) };
}

/** A game read off the screen. `paid` is null when bonuses couldn't be measured, and `began` when it isn't known. */
function fromScreen({ time, score, killer, paid, began = null }) {
  const bloodpoints = paid ?? score;
  return {
    id: `s${time}`,
    time, // when the scoreboard was seen, not when the match started
    ...(began !== null && { began }), // about when that was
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

/** A player's score on the scoreboard, or null when a category is missing. */
function scoreOf(p) {
  const values = p.scores.map((s) => s.value);
  return values.length && !values.includes(null) ? values.reduce((a, b) => a + b, 0) : null;
}
const siteScore = (m) => scoreOf(m.me);

/**
 * How a game as survivor went next to the other three: your place by score,
 * which leaves bonuses out, and how many of them escaped. Null when unknown.
 */
function lobby(m) {
  const others = m.me.role === 'survivor' ? m.others.filter((p) => p.role === 'survivor') : [];
  if (others.length !== 3) return null;
  const [mine, scores, ends] = [scoreOf(m.me), others.map(scoreOf), others.map(outcome)];
  return {
    place: mine === null || scores.includes(null) ? null : 1 + scores.filter((s) => s > mine).length,
    escaped: ends.includes(null) ? null : ends.filter((e) => e === 'escaped').length,
  };
}

const MAXED = 10000; // the most one score category can give
const NEARLY = 8000;
const MOST_OF = 3; // of the four categories
/**
 * 'farm' for a game that everyone probably spent on bloodpoints: you maxed most
 * categories, and everyone who stayed maxed or nearly maxed most of theirs. Otherwise
 * 'normal', or null when the scores that tell aren't known.
 */
function play(m) {
  const reached = (p, least) => p.scores.filter((s) => s.value >= least).length >= MOST_OF;
  if (!reached(m.me, MAXED)) return scoreOf(m.me) === null ? null : 'normal';
  const others = m.others.filter((p) => outcome(p) !== 'left');
  if (!others.length) return null;
  if (others.every((p) => reached(p, NEARLY))) return 'farm';
  return others.some((p) => !reached(p, NEARLY) && scoreOf(p) !== null) ? 'normal' : null;
}

const endOf = (m) => m.time + (m.me.seconds || 0) * 1000;

/**
 * Pairs games read off the screen with the same games from the stats site. The
 * site's version is kept and remembers the reading in `screen`, so neither can
 * be paired twice. A game the site doesn't have yet stays as it was read. With
 * `exact` only the same score will do.
 */
function pairScreenGames(matches, exact = false) {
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
    if (!same || (exact && (!score || siteScore(same) !== score))) continue;
    drop.add(s);
    paired.set(same, {
      ...keepNote(same, s),
      // A total the site left out can come from the screen, if that included the bonuses.
      bloodpoints: same.bloodpoints ?? (s.bonuses ? s.bloodpoints : null),
      screen: { time: s.time, score, bloodpoints: s.bloodpoints, bonuses: s.bonuses },
    });
  }
  return { matches: matches.filter((m) => !drop.has(m)).map((m) => paired.get(m) || m), pairs: drop.size };
}

/**
 * Finds games of this account among those another account has off the screen: the
 * app can't see which account you play on, so they can end up at the wrong one.
 * Returns both lists as { matches, others }, or null when there are none.
 */
function takeScreenGames(matches, others) {
  const loose = others.filter((m) => m.source === 'screen');
  if (!loose.length) return null;
  const found = new Map(pairScreenGames([...matches.filter((m) => m.source !== 'screen'), ...loose], true).matches.map((m) => [m.id, m]));
  const left = others.filter((m) => m.source !== 'screen' || found.has(m.id));
  return left.length === others.length ? null : { matches: matches.map((m) => found.get(m.id) || m), others: left };
}

/**
 * Whether the stats site listed the games of another account, so one sign-in isn't tracked
 * twice. `other` is what that one saved. Its newest game at its last sync tells: older ones can
 * be from the time when both were played with only one account in the app.
 */
function isSameAccount(saved, other, listed) {
  const { newest } = other.siteList || {};
  const theirs = newest && other.matches.find((m) => m.time === newest && m.source !== 'screen');
  const it = theirs && listed.find((m) => m.id === theirs.id);
  if (!it || saved.some((m) => m.id === it.id)) return false;
  return it.bloodpoints !== null && it.bloodpoints === theirs.bloodpoints && it.me.role === theirs.me.role && it.me.character?.name === theirs.me.character?.name;
}

/** Saves a game read off the screen, replacing an earlier reading of it. */
function addScreenGame(matches, game) {
  const others = matches.filter((m) => m.id !== `s${game.time}`)
    .map((m) => (m.screen?.time === game.time ? { ...m, screen: undefined } : m));
  const read = keepNote(fromScreen(game), matches.find((m) => m.id === `s${game.time}`));
  return pairScreenGames([read, ...others]).matches.sort((a, b) => b.time - a.time);
}

/** The list with the note of one game changed, or removed when `text` is empty. The same list when that game isn't there. */
function setNote(matches, id, text) {
  const note = text.trim();
  if (!matches.some((m) => m.id === id && (m.note || '') !== note)) return matches;
  return matches.map((m) => {
    if (m.id !== id) return m;
    const { note: _old, ...rest } = m;
    return note ? { ...rest, note } : rest;
  });
}

/** Whether a game can be removed. One from the stats site would be back at the next sync. */
const isRemovable = (m) => m.source === 'screen' || m.approx === true;

/** The list without one game, such as a wrong screenshot. The same list when that game isn't there or has to stay. */
function removeGame(matches, id) {
  return matches.some((m) => m.id === id && isRemovable(m)) ? matches.filter((m) => m.id !== id) : matches;
}

/**
 * Puts the parts of a note on every game of the session that game `id` is in,
 * or with `remove` takes them off. What else was noted on them stays.
 */
function noteSession(matches, id, text, remove = false) {
  const index = matches.findIndex((m) => m.id === id);
  const parts = Stats.splitNote(text);
  if (index < 0 || !parts.length) return matches;
  const same = (a) => (b) => a.toLowerCase() === b.toLowerCase();
  let next = matches;
  for (const m of Stats.sessionAt(matches, index)) {
    const old = Stats.splitNote(m.note);
    const now = remove ? old.filter((t) => !parts.some(same(t))) : [...old, ...parts.filter((t) => !old.some(same(t)))];
    const note = now.join(', ');
    if (now.length !== old.length && note.length <= LONGEST_NOTE) next = setNote(next, m.id, note);
  }
  return next;
}

/**
 * Puts a note on the games of the latest session that aren't in `known`, a set
 * of ids. A session that was over before `since` is left alone. This is for the
 * hotkey, which can be pressed before the first game has ended.
 */
function noteLatest(matches, text, since, known = new Set()) {
  const session = Stats.lastSession(matches);
  if (!session || since - session.end >= Stats.sessionBreak()) return matches;
  return session.list.reduce((list, { id }) => (known.has(id) ? list : noteOne(list, id, text)), matches);
}

/** Adds the parts of a note to those a game has. */
function noteOne(matches, id, text) {
  const old = Stats.splitNote(matches.find((m) => m.id === id)?.note);
  const missing = Stats.splitNote(text).filter((t) => !old.some((o) => o.toLowerCase() === t.toLowerCase()));
  const note = [...old, ...missing].join(', ');
  return missing.length && note.length <= LONGEST_NOTE ? setNote(matches, id, note) : matches;
}

/**
 * Notes the events a game was played in: `events` is [{ name, from, until }]. The game
 * remembers them in its own `events`, so a note you take off by hand stays off.
 */
function noteEvents(matches, events) {
  const list = events.map((e) => ({ ...e, name: e.name.replace(/\s*,\s*/g, ' ') })); // A comma would make it two notes.
  let changed = false;
  const next = matches.map((m) => {
    const names = m.custom ? [] : [...new Set(list.filter((e) => m.time >= e.from && m.time < e.until).map((e) => e.name))].filter((name) => !m.events?.includes(name));
    if (!names.length) return m;
    changed = true;
    const old = Stats.splitNote(m.note);
    const note = [...old, ...names.filter((name) => !old.some((t) => t.toLowerCase() === name.toLowerCase()))].join(', ');
    return { ...m, ...(note.length <= LONGEST_NOTE ? { note } : {}), events: [...(m.events || []), ...names] };
  });
  return changed ? next : matches;
}

/** Takes the notes that noteEvents made off again. */
function forgetEvents(matches) {
  if (!matches.some((m) => m.events)) return matches;
  return matches.map(({ events, ...m }) => {
    if (!events) return m;
    const names = events.map((name) => name.toLowerCase());
    const { note, ...rest } = m;
    const left = Stats.splitNote(note).filter((t) => !names.includes(t.toLowerCase())).join(', ');
    return left ? { ...rest, note: left } : rest;
  });
}

/**
 * Adds the games of a backup. Where both have a game, the list that reaches
 * further back is the base, so a hole between the two is noticed as a gap.
 */
function restore(saved, gaps, backup) {
  // Readings already paired with a site game must not come back as their own game.
  const paired = new Set([...saved, ...backup.matches].filter((m) => m.screen).map((m) => m.screen.time));
  const loose = (list) => list.filter((m) => m.source !== 'screen' || !paired.has(m.time));
  const start = (list) => Math.min(...list.map((m) => m.time));
  const allGaps = [...gaps];
  for (const g of backup.gaps) {
    if (!allGaps.some((x) => x.from === g.from && x.to === g.to)) allGaps.push(g);
  }
  const [base, rest] = start(backup.matches) < start(saved) ? [backup.matches, saved] : [saved, backup.matches];
  const { matches, gaps: nextGaps } = merge(loose(base), allGaps, loose(rest));
  // Notes changed since the backup stay as they are now.
  const notes = new Map(saved.filter((m) => m.note).map((m) => [m.id, m.note]));
  const all = matches.map((m) => (notes.has(m.id) && notes.get(m.id) !== m.note ? { ...m, note: notes.get(m.id) } : m));
  return { matches: all.sort((a, b) => b.time - a.time), gaps: nextGaps, added: Math.max(0, matches.length - saved.length) };
}

/** What the window needs to list and count a game. The rest is asked for when a game is opened. */
function brief(m) {
  const { id, time, began, map, mapImage, custom, bloodpoints, source, bonuses, approx, note, me } = m;
  return {
    id, time, began, map, mapImage, custom, bloodpoints, source, bonuses, approx, note, kills: kills(m), escaped: escaped(m), faced: faced(m), against: against(m), lobby: lobby(m), play: play(m),
    me: {
      role: me.role, character: me.character, status: me.status, seconds: me.seconds, scores: me.scores,
      perks: me.perks, offering: me.offering, power: me.power, addOns: me.addOns, outcome: outcome(me),
    },
  };
}

module.exports = { LONGEST_NOTE, fromResponse, isSameAccount, merge, takeScreenGames, restore, addScreenGame, setNote, removeGame, noteSession, noteLatest, noteEvents, forgetEvents, share, spaced, brief };

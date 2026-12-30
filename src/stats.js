'use strict';
// Bloodpoint maths, shared by the window and the tests.
// A match with no bloodpoints value counts as "unknown", never as 0.
// Custom matches are left out of totals: they don't pay out bloodpoints.
(function (root, factory) {
  if (typeof module !== 'undefined') module.exports = factory();
  else root.Stats = factory();
})(this, function () {
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  /** First local-time moment of the period containing `time`. Weeks start on Monday. */
  function periodStart(time, period, offset = 0) {
    const d = new Date(time);
    const [y, m, day] = [d.getFullYear(), d.getMonth(), d.getDate()];
    // Calendar arithmetic, not milliseconds, so clock changes can't shift the day.
    if (period === 'day') return new Date(y, m, day + offset);
    if (period === 'week') return new Date(y, m, day - ((d.getDay() + 6) % 7) + offset * 7);
    if (period === 'month') return new Date(y, m + offset, 1);
    throw new Error(`Unknown period: ${period}`);
  }

  const periodKey = (time, period) => dayKey(periodStart(time, period));

  /** A test for whether a time falls in the period that contains `time`. */
  function inPeriod(time, period) {
    const from = periodStart(time, period).getTime();
    const to = periodStart(time, period, 1).getTime();
    return (t) => t >= from && t < to;
  }

  function summarise(matches) {
    const counted = matches.filter((m) => !m.custom);
    const known = counted.filter((m) => Number.isFinite(m.bloodpoints));
    const total = known.reduce((sum, m) => sum + m.bloodpoints, 0);
    return {
      matches: counted.length,
      unknown: counted.length - known.length,
      total: known.length ? total : null,
      average: known.length ? total / known.length : null,
    };
  }

  /** The same totals for each role played: survivor, killer, then unknown. Roles without games are left out. */
  function split(matches) {
    return ['survivor', 'killer', 'unknown']
      .map((role) => ({ role, ...summarise(matches.filter((m) => (m.me?.role || 'unknown') === role)) }))
      .filter((r) => r.matches);
  }

  function group(matches, period) {
    const groups = new Map();
    // Neighbours are mostly in the same period, which saves working it out again.
    let same = () => false;
    let list;
    for (const m of matches) {
      if (!same(m.time)) {
        const key = periodKey(m.time, period);
        if (!groups.has(key)) groups.set(key, []);
        list = groups.get(key);
        same = inPeriod(m.time, period);
      }
      list.push(m);
    }
    return groups;
  }

  /** Totals per period with its matches in `list`, newest first. Only periods with matches appear. */
  function groupBy(matches, period) {
    return [...group(matches, period)]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([key, list]) => ({ key, start: periodStart(list[0].time, period).getTime(), list, ...summarise(list) }));
  }

  /** The last `count` calendar periods up to `now`, oldest first, empty ones included. */
  function timeline(matches, period, count, now) {
    const groups = group(matches, period);
    return Array.from({ length: count }, (_, i) => {
      const start = periodStart(now, period, i - count + 1);
      const key = dayKey(start);
      const list = groups.get(key) || [];
      return { key, start: start.getTime(), list, ...summarise(list) };
    });
  }

  /** The game before `matches[index]`, or null when the time between the two isn't known. */
  function before(matches, index, gaps) {
    const m = matches[index];
    const prev = matches[index + 1];
    if (!prev || m.custom) return null;
    if (!endKnown(m) || !endKnown(prev)) return null;
    if (m.approx || prev.approx) return null; // Start times only known to the minute.
    return gaps.some((g) => g.from < m.time && g.to > prev.time) ? null : prev;
  }

  /**
   * The hours a game counts for, as the userscript works it out: from the end of
   * the previous match to the end of this one, only when that is under an hour.
   * `matches` must be newest first. Null when it can't be worked out.
   */
  function hoursFor(matches, index, gaps = []) {
    const m = matches[index];
    const prev = before(matches, index, gaps);
    if (!prev || !Number.isFinite(m.bloodpoints)) return null;
    const hours = (endOf(m) - endOf(prev)) / 3600000;
    return hours > 0 && hours < 1 ? hours : null;
  }

  /** Those hours for every game that has them, by id. */
  function allHours(matches, gaps) {
    const hours = new Map();
    matches.forEach((m, i) => {
      const h = hoursFor(matches, i, gaps);
      if (h !== null) hours.set(m.id, h);
    });
    return hours;
  }

  /**
   * Bloodpoints per hour of each game, by id: { perHour, about }. A game without
   * known hours, such as the first after a break, counts for its own length and
   * the usual wait before a game in that role. `about` is true for those. `hours`
   * is from allHours and `waits` from allWaits.
   */
  function allPaces(matches, hours, waits) {
    const usual = new Map(); // role -> { wait, length } in milliseconds
    const usualFor = (role) => {
      if (!usual.has(role)) {
        const same = matches.filter((m) => !m.custom && m.me.role === role);
        const middle = (value) => median(same.map(value).filter(Number.isFinite)) ?? median(matches.filter((m) => !m.custom).map(value).filter(Number.isFinite));
        usual.set(role, { wait: middle((m) => waits.get(m.id)) ?? 0, length: middle(lengthOf) });
      }
      return usual.get(role);
    };
    const paces = new Map();
    for (const m of matches) {
      if (m.custom || !Number.isFinite(m.bloodpoints)) continue;
      const about = !hours.has(m.id);
      const { wait, length } = about ? usualFor(m.me.role) : {};
      const spent = about ? ((lengthOf(m) ?? length) + wait) / 3600000 : hours.get(m.id);
      if (spent > 0) paces.set(m.id, { perHour: Math.round(m.bloodpoints / spent), about });
    }
    return paces;
  }

  /** How long a game took in milliseconds, or null. */
  function lengthOf(m) {
    if (m.me.seconds !== null) return m.me.seconds * 1000;
    return m.source === 'screen' && Number.isFinite(m.began) ? m.time - m.began : null;
  }

  /** The middle one, or null for an empty list. */
  function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const half = sorted.length / 2;
    return sorted.length ? (sorted[Math.ceil(half) - 1] + sorted[Math.floor(half)]) / 2 : null;
  }

  /**
   * How long you waited for each game, by id: the milliseconds from the end of
   * the one before it to its start, so the scoreboard, menus, queue and lobby.
   * An hour or more is a break, not waiting.
   */
  function allWaits(matches, gaps) {
    const waits = new Map();
    matches.forEach((m, i) => {
      const prev = m.me.seconds === null ? null : before(matches, i, gaps); // without it, `time` isn't the start
      const wait = prev && m.time - endOf(prev);
      if (prev && wait >= 0 && wait < BREAK) waits.set(m.id, wait);
    });
    return waits;
  }

  const average = (list, value) => (list.length ? list.reduce((sum, x) => sum + value(x), 0) / list.length : null);

  /** How the games ended. Only games whose result is known count, and `of` says how many that were. */
  function results(matches) {
    const counted = matches.filter((m) => !m.custom);
    const escapes = counted.filter((m) => m.me.outcome);
    const kills = counted.filter((m) => Number.isFinite(m.kills));
    return {
      escapes: { rate: average(escapes, (m) => (m.me.outcome === 'escaped' ? 1 : 0)), of: escapes.length },
      kills: { average: average(kills, (m) => m.kills), of: kills.length },
    };
  }

  /** What a game can be grouped by: each gives a list of { name, image }. */
  const GROUPS = {
    character: (m) => [m.me.character],
    map: (m) => [m.map && { name: m.map, image: m.mapImage }],
    // Games off the screen or pasted as text don't say which offering was used.
    offering: (m) => [m.me.offering || (m.source !== 'screen' && !m.approx ? { name: NO_OFFERING, image: null } : null)],
    perk: (m) => m.me.perks,
    faced: (m) => [m.faced],
    power: (m) => [m.me.power],
    addOn: (m) => m.me.addOns || [],
    against: (m) => m.against || [],
    build: (m) => [m.me.perks.length === 4 ? { name: buildKey(m.me.perks.map((p) => p.name || '')), perks: m.me.perks, image: null } : null],
    pair: (m) => pairs(m.me.perks.filter((p) => p.name)),
    kills: (m) => [Number.isFinite(m.kills) ? { name: `${m.kills}K`, image: null } : null],
    note: (m) => tags(m.note),
    weekday: (m) => [{ name: String(weekday(m.time)), image: null }],
    block: (m) => [{ name: String(block(m.time)), image: null }],
  };
  const NO_OFFERING = 'No offering';
  const NO_NOTE = 'No note';
  const isIn = (by, name) => (m) => GROUPS[by](m).some((it) => it?.name === name);

  /** The same for the same perks, whatever their order. */
  const buildKey = (names) => names.map((n) => plain(n).replace(/[^\p{L}\p{N}]/gu, '')).sort().join('+');

  /** Every two of these perks, the same way round whatever their order. */
  const pairs = (perks) => perks.flatMap((a, i) => perks.slice(i + 1).map((b) => ({
    name: buildKey([a.name, b.name]), perks: a.name < b.name ? [a, b] : [b, a], image: null,
  })));

  /** "2x event, With friends" is two. */
  const splitNote = (note) => (note || '').split(',').map((t) => t.trim()).filter(Boolean);
  /** They compare without capitals, which `label` keeps. */
  function tags(note) {
    const all = splitNote(note);
    return all.length ? all.map((label) => ({ name: label.toLowerCase(), label, image: null })) : [{ name: NO_NOTE, image: null }];
  }

  const BLOCK = 3; // hours of the day that are counted together
  const weekday = (t) => (new Date(t).getDay() + 6) % 7; // 0 is Monday
  const block = (t) => Math.floor(new Date(t).getHours() / BLOCK);

  /** Every weekday from Monday, each with its eight blocks of three hours: { weekday, block, matches, timed, perHour, average }. */
  function week(matches, hours) {
    const cells = Array.from({ length: 7 }, () => Array.from({ length: 24 / BLOCK }, () => []));
    for (const m of matches) if (!m.custom) cells[weekday(m.time)][block(m.time)].push(m);
    return cells.map((row, d) => row.map((list, b) => ({ weekday: d, block: b, ...summarise(list), ...rate(list, hours) })));
  }

  /**
   * The usual wait for these games, and which part of the time between them was
   * waiting. The middle one of all waits, so a snack break doesn't count for much.
   */
  function waiting(list, waits) {
    const known = list.filter((m) => waits.has(m.id));
    const waited = known.reduce((sum, m) => sum + waits.get(m.id), 0);
    const played = known.reduce((sum, m) => sum + m.me.seconds * 1000, 0);
    return {
      usual: median(known.map((m) => waits.get(m.id))),
      share: waited + played ? waited / (waited + played) : null, of: known.length,
    };
  }

  /** Bloodpoints per hour over the games in `hours`, and how many those are. */
  function rate(list, hours) {
    const timed = list.filter((m) => hours.has(m.id));
    const sum = (value) => timed.reduce((total, m) => total + value(m), 0);
    return { perHour: timed.length ? sum((m) => m.bloodpoints) / sum((m) => hours.get(m.id)) : null, timed: timed.length };
  }

  /**
   * Totals for each of the things in GROUPS. `hours` comes from allHours;
   * bloodpoints per hour use only the games that are in it. `waits` is from allWaits.
   */
  function insights(matches, by, hours, waits = new Map()) {
    const groups = new Map();
    for (const m of matches) {
      if (m.custom) continue;
      const seen = new Set(); // Two survivors can bring the same perk. That is still one game.
      for (const it of GROUPS[by](m)) {
        if (!it?.name || seen.has(it.name)) continue;
        seen.add(it.name);
        if (!groups.has(it.name)) groups.set(it.name, { item: it, list: [] });
        groups.get(it.name).list.push(m);
      }
    }
    return [...groups].map(([name, { item, list }]) => {
      const roles = new Set(list.map((m) => m.me.role));
      return {
        name, item,
        role: by === 'faced' ? 'killer' : roles.size === 1 ? [...roles][0] : null,
        ...summarise(list), ...results(list),
        ...rate(list, hours), wait: waiting(list, waits),
      };
    });
  }

  /* ---------- sessions ---------- */
  const BREAK = 60 * 60 * 1000; // a longer pause than this between games isn't waiting for the next one
  const SESSION_BREAKS = [15, 30, 60]; // minutes to choose from
  let pause = BREAK; // a longer one than this starts a new session
  /** Sets after how many minutes without a game a session is over. */
  const setSessionBreak = (minutes) => { if (SESSION_BREAKS.includes(minutes)) pause = minutes * 60 * 1000; };
  /** The same in milliseconds. */
  const sessionBreak = () => pause;
  /** When a game ended. One read off the screen has that as its time already. */
  const endOf = (m) => m.time + (m.source === 'screen' ? 0 : (m.me.seconds || 0) * 1000);
  const endKnown = (m) => m.source === 'screen' || m.me.seconds !== null;

  /** The games of the sitting that `matches[index]` is in. `matches` must be newest first. */
  function sessionAt(matches, index) {
    const joined = (i) => (matches[i - 1].began ?? matches[i - 1].time) - endOf(matches[i]) < pause; // to the one after it
    let from = index;
    let to = index + 1;
    while (from > 0 && joined(from)) from -= 1;
    while (to < matches.length && joined(to)) to += 1;
    return matches.slice(from, to);
  }

  /** The latest sitting, or null. `ms` is null when its start or end isn't known. */
  function lastSession(matches) {
    if (!matches.length) return null;
    return sessionOf(sessionAt(matches, 0));
  }

  /** The same for the games of any sitting. */
  function sessionOf(list) {
    const [newest, first] = [list[0], list[list.length - 1]];
    const start = first.source === 'screen' ? first.began ?? null : first.time;
    const known = start !== null && endKnown(newest);
    return { list, end: endOf(newest), ms: known ? endOf(newest) - start : null, best: bests(list).game, ...summarise(list) };
  }

  /**
   * The session that is going on, or null after a break. `perHour` runs from the
   * end of its first game, because a game off the screen doesn't say when it began.
   */
  function sessionNow(matches, now) {
    const session = lastSession(matches);
    if (!session || now - session.end >= pause) return null;
    return { ...session, perHour: pace(session.list) };
  }

  /** Runs from the end of the first game to the end of the latest. Null when that isn't known. */
  function pace(list) {
    if (list.length < 2) return null;
    const first = list[list.length - 1];
    const sum = summarise(list.slice(0, -1));
    const ms = endOf(list[0]) - endOf(first);
    return endKnown(first) && !sum.unknown && sum.total && ms > 0 ? Math.round(sum.total / (ms / 3600000)) : null;
  }

  /** What the message about the games of a session tells, or null when none of them counts. Needs what `brief` adds. */
  function sessionDetails(games) {
    const list = games.filter((m) => !m.custom);
    if (!list.length) return null;
    const { end, ms } = sessionOf(games);
    return { ...summarise(list), ...results(list), best: bests(list).game, roles: split(list), perHour: pace(list), end, ms };
  }

  /**
   * The sessions that are over and not told yet, oldest first, each as its games.
   * `told` is when the last one that was told ended. `seen` has the times the game
   * was open while the app ran, as { since, until }: without one of its games in there
   * a session doesn't count, such as one played elsewhere. `now` is what breakUntil gives.
   */
  function sessionsOver(matches, { told, seen, now }) {
    const due = [];
    for (let i = 0; i < matches.length;) {
      const list = sessionAt(matches, i);
      const end = endOf(list[0]);
      if (end - told <= SAME_END) break;
      if (now - end >= pause && wasSeen(list, seen)) due.unshift(list);
      i += list.length;
    }
    return due;
  }
  const SAME_END = 2 * 60 * 1000; // the stats site and the scoreboard can differ this much about when a game ended
  const wasSeen = (list, seen) => list.some((m) => seen.some((s) => endOf(m) >= s.since && endOf(m) <= s.until + SAME_END));

  /* ---------- on this day ---------- */
  /** Days you played exactly 1, 3 or 6 months ago or a number of years, latest first: { months, start, best, list, … }. */
  function onThisDay(matches, now) {
    if (!matches.length) return [];
    const first = matches[matches.length - 1].time;
    const today = new Date(now);
    const [y, m, d] = [today.getFullYear(), today.getMonth(), today.getDate()];
    const found = [];
    const look = (months) => {
      const day = new Date(y, m - months, d);
      if (day.getDate() !== d) return; // There is no February 30.
      const inside = inPeriod(day, 'day');
      const list = matches.filter((g) => !g.custom && inside(g.time));
      if (list.length) found.push({ months, start: day.getTime(), list, best: bests(list).game, ...summarise(list) });
    };
    [1, 3, 6].forEach(look);
    for (let year = 1; new Date(y - year, m, d + 1).getTime() > first; year += 1) look(year * 12);
    return found;
  }

  /* ---------- spending ---------- */
  const TOP_LEVEL = 50;
  const TOP_PRESTIGE = 100;
  const PRESTIGE_FEE = 20000;
  /** What one prestige costs, from level 1 through the bloodweb of level 50. Bloodwebs are random; players report 1.2 to 1.5 million. */
  const PRESTIGE_COST = 1350000;

  /** The bloodwebs from level `from` up to but not including `to`, when all fifty cost `whole`. They grow: the last costs about 3.5 times the first. */
  function websCost(from, to, whole) {
    const cost = (level) => 12 + (30 * (level - 1)) / (TOP_LEVEL - 1);
    let [part, all] = [0, 0];
    for (let level = 1; level <= TOP_LEVEL; level += 1) {
      all += cost(level);
      if (level >= from && level < to) part += cost(level);
    }
    return (whole * part) / all;
  }

  /**
   * About what it costs to take a character from { prestige, level } to another.
   * Null when that isn't further, or isn't possible.
   */
  function planCost(from, to, whole = PRESTIGE_COST) {
    const fits = ({ prestige, level }) => Number.isInteger(prestige) && Number.isInteger(level) && prestige >= 0 && prestige <= TOP_PRESTIGE && level >= 1 && level <= TOP_LEVEL;
    if (!fits(from) || !fits(to) || !(whole > 0)) return null;
    const up = to.prestige - from.prestige;
    if (up < 0 || (up === 0 && to.level <= from.level)) return null;
    if (!up) return Math.round(websCost(from.level, to.level, whole));
    // At prestige 100 there are no lower levels to go through.
    const last = to.prestige === TOP_PRESTIGE ? 0 : websCost(1, to.level, whole);
    return Math.round(websCost(from.level, TOP_LEVEL + 1, whole) + (up - 1) * whole + up * PRESTIGE_FEE + last);
  }

  /* ---------- comparing ---------- */
  /** Everything the Compare window shows about a list of games. */
  function overview(matches, hours) {
    const counted = matches.filter((m) => !m.custom);
    const played = counted.filter((m) => m.me.seconds !== null);
    return {
      ...summarise(counted), ...results(counted), ...rate(counted, hours), best: bests(counted).game?.bloodpoints ?? null,
      seconds: played.length ? played.reduce((sum, m) => sum + m.me.seconds, 0) : null,
    };
  }

  /**
   * The current period up to `now`, and as much of the one before it, each as
   * [from, to). So on a Wednesday, last week also stops at Wednesday.
   */
  function soFar(period, now) {
    const [start, before] = [periodStart(now, period).getTime(), periodStart(now, period, -1).getTime()];
    return [[start, now + 1], [before, Math.min(start, before + now - start + 1)]];
  }

  /** How you did next to the other survivors, over the games where that is known. */
  function lobbies(matches) {
    const games = matches.filter((m) => !m.custom && m.lobby);
    const placed = games.filter((m) => m.lobby.place !== null);
    const known = games.filter((m) => m.lobby.escaped !== null);
    return {
      top: average(placed, (m) => (m.lobby.place === 1 ? 1 : 0)), place: average(placed, (m) => m.lobby.place), of: placed.length,
      escaped: average(known, (m) => m.lobby.escaped), escapedOf: known.length,
    };
  }

  /* ---------- one character or killer ---------- */
  const LATELY = 10; // games
  const LEAST = 5; // games before something can be one of your best

  /** The games with exactly these perks. One off the screen or pasted as text doesn't say which you had. */
  const hasBuild = (names) => { const key = buildKey(names); return (m) => m.me.perks.length === names.length && buildKey(m.me.perks.map((p) => p.name || '')) === key; };

  /** What went best in these games: up to three, by how often you escaped or how many you killed. */
  function bestOf(list, by, hours) {
    const known = (r) => (r.role === 'killer' ? r.kills : r.escapes);
    const value = (r) => (r.role === 'killer' ? r.kills.average : r.escapes.rate);
    const role = list[0]?.me.role;
    return insights(list, by, hours).filter((r) => r.name !== NO_OFFERING).map((r) => ({ ...r, role })).filter((r) => known(r).of >= LEAST)
      .sort((a, b) => value(b) - value(a) || known(b).of - known(a).of || (b.average || 0) - (a.average || 0)).slice(0, 3);
  }

  /**
   * Everything about the character `name` in games of `matches`, newest first: those
   * you played with it, or with `against` those where it was the killer you faced.
   * `rest` is how your other games in that role went. `brings` are the killer's
   * perks, with the part of the games they were in. Null without games.
   */
  function profile(matches, hours, name, against = false) {
    const isOne = isIn(against ? 'faced' : 'character', name);
    const counted = matches.filter((m) => !m.custom);
    const list = counted.filter(isOne);
    if (!list.length) return null;
    const { role } = list[0].me;
    const lately = list.slice(0, LATELY);
    const informed = list.filter((m) => m.against?.length);
    return {
      name, against, role, list, item: against ? list[0].faced : list[0].me.character, ...overview(list, hours), game: bests(list).game,
      lately: { ...summarise(lately), ...results(lately) }, rest: results(counted.filter((m) => m.me.role === role && !isOne(m))),
      best: Object.fromEntries((against ? ['perk', 'map', 'character', 'build'] : ['build', 'perk', 'map', role === 'killer' ? 'addOn' : 'power']).map((by) => [by, bestOf(list, by, hours)])),
      brings: !against ? [] : insights(informed, 'against', hours).sort((a, b) => b.matches - a.matches).slice(0, 8).map((r) => ({ ...r.item, share: r.matches / informed.length, matches: r.matches })),
    };
  }

  /* ---------- challenges ---------- */
  const scoreIn = (m, name) => m.me.scores?.find((s) => s.name === name)?.value ?? null;
  const board = (m) => {
    const values = (m.me.scores || []).map((s) => s.value);
    return values.length && !values.includes(null) ? values.reduce((a, b) => a + b, 0) : null;
  };
  /** Things to try in a game. `done` tells from a saved game whether it worked, which needs the details from the stats site. */
  const CHALLENGES = [
    { id: 'escape', role: 'survivor', text: 'Escape', done: (m) => m.me.outcome === 'escaped' },
    { id: 'team', role: 'survivor', text: 'Get all four survivors out', done: (m) => m.me.outcome === 'escaped' && m.lobby?.escaped === 3 },
    { id: 'top', role: 'survivor', text: 'Have the best score of the four survivors', done: (m) => m.lobby?.place === 1 },
    { id: 'boldness', role: 'survivor', text: 'Get 6,000 in Boldness', done: (m) => scoreIn(m, 'Boldness') >= 6000 },
    { id: 'altruism', role: 'survivor', text: 'Get 8,000 in Altruism', done: (m) => scoreIn(m, 'Altruism') >= 8000 },
    { id: 'objectives', role: 'survivor', text: 'Get 10,000 in Objectives', done: (m) => scoreIn(m, 'Objectives') >= 10000 },
    { id: 'board', role: 'survivor', text: 'Escape with 25,000 on the scoreboard', done: (m) => m.me.outcome === 'escaped' && board(m) >= 25000 },
    { id: 'four', role: 'killer', text: 'Kill all four', done: (m) => m.kills === 4 },
    { id: 'three', role: 'killer', text: 'Kill at least three', done: (m) => m.kills >= 3 },
    { id: 'fast', role: 'killer', text: 'Kill all four within 12 minutes', done: (m) => m.kills === 4 && m.me.seconds !== null && m.me.seconds <= 720 },
    { id: 'brutality', role: 'killer', text: 'Get 10,000 in Brutality', done: (m) => scoreIn(m, 'Brutality') >= 10000 },
    { id: 'deviousness', role: 'killer', text: 'Get 9,000 in Deviousness', done: (m) => scoreIn(m, 'Deviousness') >= 9000 },
    { id: 'hunter', role: 'killer', text: 'Get 10,000 in Hunter', done: (m) => scoreIn(m, 'Hunter') >= 10000 },
    { id: 'total', role: 'killer', text: 'Get 32,000 on the scoreboard', done: (m) => board(m) >= 32000 },
  ];

  const thousands = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
  /** What your own challenge can be about. `most` is the highest amount, for those that have one. */
  const AIMS = {
    escape: { role: 'survivor', text: () => 'Escape', done: (m) => m.me.outcome === 'escaped' },
    team: { role: 'survivor', text: () => 'Get all four survivors out', done: (m) => m.me.outcome === 'escaped' && m.lobby?.escaped === 3 },
    top: { role: 'survivor', text: () => 'Have the best score of the four survivors', done: (m) => m.lobby?.place === 1 },
    ...Object.fromEntries([['survivor', ['Objectives', 'Survival', 'Altruism', 'Boldness']], ['killer', ['Brutality', 'Deviousness', 'Hunter', 'Sacrifice']]]
      .flatMap(([role, names]) => names.map((name) => [name.toLowerCase(), {
        role, amount: 'Points', start: 8000, most: 10000, text: (n) => `Get ${thousands(n)} in ${name}`, done: (m, n) => scoreIn(m, name) >= n,
      }]))),
    survivorBoard: { role: 'survivor', amount: 'Points', start: 25000, most: 40000, text: (n) => `Get ${thousands(n)} on the scoreboard`, done: (m, n) => board(m) >= n },
    kills: { role: 'killer', amount: 'Survivors', start: 4, most: 4, text: (n) => (n === 4 ? 'Kill all four' : `Kill at least ${['one', 'two', 'three'][n - 1]}`), done: (m, n) => m.kills >= n },
    fast: { role: 'killer', amount: 'Minutes', start: 10, most: 60, text: (n) => `Kill all four within ${n} ${n === 1 ? 'minute' : 'minutes'}`, done: (m, n) => m.kills === 4 && m.me.seconds !== null && m.me.seconds <= n * 60 },
    killerBoard: { role: 'killer', amount: 'Points', start: 30000, most: 40000, text: (n) => `Get ${thousands(n)} on the scoreboard`, done: (m, n) => board(m) >= n },
  };

  /**
   * Your own challenge from { aim, amount, character, perks }: `character` can be null for
   * any, and `perks` is null for any, empty for none, or up to four you have to bring.
   * Null when something about it isn't right. `own` has only what was asked for.
   * `counts` is whether a game is a try: it has the right character and perks.
   */
  function ownChallenge(wanted) {
    const aim = Object.hasOwn(AIMS, wanted?.aim) ? AIMS[wanted.aim] : null;
    const isName = (t) => typeof t === 'string' && t.length > 0 && t.length < 100;
    const { character = null, perks = null } = wanted || {};
    const amount = aim?.amount ? wanted.amount : null;
    if (!aim || (aim.amount && !(Number.isInteger(amount) && amount >= 1 && amount <= aim.most))) return null;
    if (character !== null && !isName(character)) return null;
    if (perks !== null && !(Array.isArray(perks) && perks.length <= 4 && perks.every(isName))) return null;
    const last = perks?.length > 1 ? `${perks.slice(0, -1).join(', ')} and ${perks[perks.length - 1]}` : perks?.[0];
    const [who, needs] = [character && buildKey([character]), (perks || []).map((p) => buildKey([p]))];
    return {
      id: 'own', role: aim.role, own: { aim: wanted.aim, amount, character, perks },
      text: `${aim.text(amount)}${character ? ` as ${character}` : ''}${!perks ? '' : ` with ${last || 'no perks'}`}`,
      counts: (m) => {
        if (m.source === 'screen' || m.approx) return !who && !perks; // It doesn't say who you played, or with what.
        const had = m.me.perks.map((p) => buildKey([p.name || '']));
        return (!who || (Boolean(m.me.character?.name) && buildKey([m.me.character.name]) === who)) && (!perks || (perks.length ? needs.every((p) => had.includes(p)) : !had.length));
      },
      done: (m) => aim.done(m, amount),
    };
  }

  /**
   * How the challenges you took on are going: `taken` is [{ id, time }], with what it is in `own` when you made it. Adds the
   * `challenge` itself, the game it was done `by` (or null), and the `games` you
   * played for it. A game that was already going when you took it on doesn't count.
   */
  function challengeProgress(matches, taken) {
    return taken.map((t) => {
      const challenge = t.id === 'own' ? ownChallenge(t.own) : CHALLENGES.find((c) => c.id === t.id);
      if (!challenge) return null; // from a newer version
      const since = matches.filter((m) => !m.custom && m.me.role === challenge.role && m.time >= t.time && (!challenge.counts || challenge.counts(m))).sort((a, b) => a.time - b.time);
      const at = since.findIndex((m) => challenge.done(m));
      return { ...t, challenge, by: at < 0 ? null : since[at], games: at < 0 ? since : since.slice(0, at + 1) };
    }).filter(Boolean);
  }

  /* ---------- milestones ---------- */
  /** The last of 100, 250, 500, 1000, 2500 and so on (from `first`) that `value` reached, or 0, and the next one. */
  function steps(value, first) {
    let reached = 0;
    for (let unit = first; ; unit *= 10) {
      for (const n of [unit, unit * 2.5, unit * 5]) {
        if (value < n) return { reached, next: n };
        reached = n;
      }
    }
  }

  /**
   * How far along you are: all games, all bloodpoints, and the games of each
   * character. The stats site goes back further, but the app has your latest
   * games, so whichever has more counts.
   */
  function milestones(matches, siteStats) {
    const saved = summarise(matches);
    const site = siteStats?.modes[0].all;
    const sides = site ? [site.survivor, site.killer].filter(Boolean) : [];
    const sum = (list) => list.reduce((a, b) => a + (b || 0), 0);
    const siteGames = siteStats ? sum(Object.values(siteStats.games.all)) : 0;
    const cast = new Map(byCharacter(matches).map((c) => [c.name, { name: c.name, role: c.role, character: c.character, value: c.matches }]));
    for (const role of ['survivor', 'killer']) {
      for (const c of site?.[role]?.characters || []) {
        const old = cast.get(c.name);
        if (!(old?.value >= c.games)) cast.set(c.name, { name: c.name, role, character: old?.character || { name: c.name, image: c.image }, value: c.games || 0 });
      }
    }
    return [
      { key: 'games', value: Math.max(saved.matches, siteGames), first: 100 },
      { key: 'bloodpoints', value: Math.max(saved.total || 0, sum(sides.map((s) => s.totals.bloodpoints))), first: 1000000 },
      ...[...cast.values()].map((c) => ({ key: `character:${c.name}`, ...c, first: 100 })),
    ].map(({ first, ...m }) => ({ ...m, ...steps(m.value, first) }));
  }

  /** Those of `list` that went past what `told` has, by key, and what to remember. Nothing is news without `told`. */
  function newMilestones(list, told) {
    const next = { ...told };
    for (const m of list) if (m.reached > (next[m.key] || 0)) next[m.key] = m.reached;
    return { told: next, news: told ? list.filter((m) => m.reached > (told[m.key] || 0)) : [] };
  }

  /* ---------- goals ---------- */
  const RECENT = 5; // games. Few, because an event or good offerings can double what a game pays.

  /** What your last few games paid on average, or null. */
  function recentPace(matches) {
    const recent = [];
    for (const m of matches) {
      if (recent.length === RECENT) break;
      if (!m.custom && Number.isFinite(m.bloodpoints)) recent.push(m);
    }
    return summarise(recent).average;
  }

  /** About how many games it takes to earn `amount` if they pay like your last few, or null. */
  function gamesFor(matches, amount) {
    const pace = recentPace(matches);
    return amount > 0 && pace ? Math.ceil(amount / pace) : null;
  }

  /**
   * How a goal with a last day is going. `perDay` is what each day from today on
   * has to bring in, today's games included, so it stays the same during a day.
   * `ahead` compares with earning evenly, from what you had at the start up to the
   * end of the last day. The plan counts until today began, so nobody is behind
   * for not having played yet.
   */
  function deadline({ since, by, had = 0 }, { target, done, left }, today, now) {
    const [y, m, d] = by.split('-').map(Number);
    const end = new Date(y, m - 1, d + 1).getTime();
    if (now >= end) return { by: end - 1, days: 0, perDay: null, today, ahead: null };
    // Rounded, because days with a clock change are an hour off.
    const days = Math.round((end - periodStart(now, 'day').getTime()) / 86400000);
    const planned = had + (target - had) * Math.max(0, (periodStart(now, 'day').getTime() - since) / (end - since));
    return { by: end - 1, days, perDay: left ? Math.ceil((left + today) / days) : 0, today, ahead: done - planned };
  }

  /**
   * Progress on each goal that is set. `games` is about how many are left at your
   * usual average, or null. A goal with a last day has `deadline`.
   */
  function goalProgress(matches, goals, now) {
    const progress = (kind, target, test, had = 0) => {
      const done = had + (summarise(matches.filter(test)).total || 0);
      const left = Math.max(0, target - done);
      return { kind, target, done, left, games: gamesFor(matches, left) };
    };
    const inside = (period) => {
      const test = inPeriod(now, period);
      return (m) => test(m.time);
    };
    const once = goals.once && progress('once', goals.once.amount, (m) => endOf(m) >= goals.once.since, goals.once.had);
    if (once && goals.once.by) {
      const isToday = inside('day');
      const today = summarise(matches.filter((m) => isToday(m) && endOf(m) >= goals.once.since)).total || 0;
      once.deadline = deadline(goals.once, once, today, now);
    }
    return [
      goals.day && progress('day', goals.day, inside('day')),
      goals.week && progress('week', goals.week, inside('week')),
      once,
    ].filter(Boolean);
  }

  const MAIN_PASS = 70; // tiers; the deep pass is what comes after them
  const DEEP_PASS = 100;
  /**
   * How far you are in the Rift Pass while the game shows `tier`, so with every tier
   * before that one done: { main, deep, left }. Of each part it gives how many of
   * its tiers you have, how many there are `of`, how many are `left` to reach its end
   * from here, and how many that is `perDay`. `left` itself is the time until it
   * ends. What needs an `until` that isn't known is null.
   */
  function riftProgress(tier, until, now) {
    const left = until === null ? null : Math.max(0, until - now);
    const have = tier - 1;
    const part = (from, to) => {
      const missing = Math.max(0, to - have);
      return { done: Math.min(to - from, Math.max(0, have - from)), of: to - from, left: missing, perDay: left ? missing / Math.max(1, left / 86400000) : null };
    };
    return { main: part(0, MAIN_PASS), deep: part(MAIN_PASS, DEEP_PASS), left };
  }

  /**
   * The goal to save when `amount` is entered. `have` is how many of them you
   * already have, or null when that was left as it was: then a goal that is still
   * going carries on. A goal that was reached starts over.
   */
  function onceGoal(matches, old, { amount, have, by }, now) {
    if (!amount) return null;
    const going = old && goalProgress(matches, { once: old }, now)[0].left > 0;
    const start = have === null && going ? { since: old.since, had: old.had || 0 } : { since: now, had: have || 0 };
    return { amount, ...start, by };
  }

  /* ---------- search ---------- */
  const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase();

  /**
   * A test for the filters above the game list, or null when none is set. Every word of `text`
   * has to be somewhere in the game. "3K" is the games as killer with exactly three kills.
   */
  function search({ text = '', role = '', play = '', min = null, from = '', to = '' }) {
    const words = plain(text).split(/\s+/).filter(Boolean);
    if (!words.length && !role && !play && min === null && !from && !to) return null;
    return (m) => {
      if (role && m.me.role !== role) return false;
      if (play && m.play !== play) return false;
      if (min !== null && !(m.bloodpoints >= min && m.bloodpoints !== null)) return false;
      if (from || to) {
        const day = dayKey(new Date(m.time));
        if ((from && day < from) || (to && day > to)) return false;
      }
      if (!words.length) return true;
      const all = plain([m.me.character?.name, m.map, m.me.role, m.me.status?.name, m.faced?.name, m.me.offering?.name,
        ...m.me.perks.flatMap((p) => [p.name, p.also]), m.note].filter(Boolean).join('\n'));
      // A game whose kills aren't known can still have them in its note.
      return words.every((w) => (/^[0-4]k$/.test(w) && Number.isFinite(m.kills) ? m.kills === Number(w[0]) : all.includes(w)));
    };
  }

  /* ---------- balance ---------- */
  /** The balance per day with readings, newest first: the last one seen, and how much came in and went out since the day before. */
  function balanceDays(balances) {
    const days = [];
    balances.forEach(({ time, value }, i) => {
      const key = periodKey(time, 'day');
      if (days[0]?.key !== key) days.unshift({ key, start: periodStart(time, 'day').getTime(), value, earned: 0, spent: 0 });
      const change = i ? value - balances[i - 1].value : 0;
      days[0].value = value;
      if (change > 0) days[0].earned += change;
      else days[0].spent -= change;
    });
    return days;
  }

  /* ---------- recap ---------- */
  /** What goes in the recap picture for a list of games, or null without any that count. */
  function recap(matches) {
    const s = summarise(matches);
    if (!s.matches) return null;
    const { game, day } = bests(matches);
    const maps = insights(matches, 'map', new Map()).sort((a, b) => b.matches - a.matches);
    return {
      ...s, ...results(matches), game, day,
      roles: split(matches),
      seconds: matches.reduce((sum, m) => sum + (m.custom ? 0 : m.me.seconds || 0), 0),
      cast: byCharacter(matches).slice(0, 3),
      map: maps[0] || null,
    };
  }

  /** Everything from the first game to `now`, by day, week or month so it stays readable. */
  function fullTimeline(matches, now) {
    const first = Math.min(...matches.map((m) => m.time));
    const count = (period) => {
      let n = 1;
      while (periodStart(now, period, 1 - n).getTime() > first) n += 1;
      return n;
    };
    const period = count('month') > 18 ? 'month' : count('day') > 45 ? 'week' : 'day';
    return { period, points: timeline(matches, period, count(period), now) };
  }

  /** The best single game and best day, or null before any bloodpoints are known. */
  function bests(matches) {
    const known = matches.filter((m) => !m.custom && Number.isFinite(m.bloodpoints));
    const top = (list, value) => list.reduce((a, x) => (!a || value(x) > value(a) ? x : a), null);
    return { game: top(known, (m) => m.bloodpoints), day: top(groupBy(known, 'day'), (d) => d.total) };
  }

  /**
   * Runs of games in a row, as { longest, now }, each a list of games, newest first.
   * `test` gives null for a game that says nothing, such as one without a known
   * result: that neither adds to a run nor ends it.
   */
  function runs(matches, test) {
    let longest = [];
    let now = null;
    let run = [];
    for (const m of matches) {
      const good = m.custom ? null : test(m);
      if (good === null) continue;
      if (good) run.push(m);
      if (run.length > longest.length) longest = run;
      if (!good) {
        now = now || run;
        run = [];
      }
    }
    return { longest, now: now || run };
  }

  /** Days in a row with a game, as { longest, now } of { count, start, end }. Today may still be empty. */
  function dayRuns(matches, now) {
    const days = groupBy(matches.filter((m) => !m.custom), 'day');
    const all = [];
    for (const { key, start } of days) {
      const run = all[all.length - 1];
      if (run && periodKey(periodStart(run.start, 'day', -1), 'day') === key) {
        run.count += 1;
        run.start = start;
      } else all.push({ count: 1, start, end: start });
    }
    const none = { count: 0, start: null, end: null };
    const alive = all[0] && all[0].end >= periodStart(now, 'day', -1).getTime();
    return { longest: all.reduce((a, r) => (r.count > a.count ? r : a), none), now: alive ? all[0] : none };
  }

  /** Your streaks. `matches` must be newest first. */
  function streaks(matches, now) {
    return {
      days: dayRuns(matches, now),
      escapes: runs(matches, (m) => (m.me.outcome ? m.me.outcome === 'escaped' : null)),
      kills: runs(matches, (m) => (Number.isFinite(m.kills) ? m.kills === 4 : null)),
    };
  }

  const KILLER_WIN = 3; // kills
  /** How many games in a row you won until now, as survivor by escaping and as killer by killing at least three. */
  function winStreaks(matches) {
    return {
      survivor: runs(matches, (m) => (m.me.outcome ? m.me.outcome === 'escaped' : null)).now.length,
      killer: runs(matches, (m) => (Number.isFinite(m.kills) ? m.kills >= KILLER_WIN : null)).now.length,
    };
  }

  /** Totals per character played, most games first, with the best game of each. Games without a known character are left out. */
  function byCharacter(matches) {
    const groups = new Map();
    for (const m of matches) {
      const name = m.me.character?.name;
      if (!name || m.custom) continue;
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(m);
    }
    return [...groups].map(([name, list]) => ({ name, role: list[0].me.role, character: list[0].me.character, best: bests(list).game, ...summarise(list) }))
      .sort((a, b) => b.matches - a.matches || (b.total || 0) - (a.total || 0));
  }

  return {
    NO_OFFERING, BREAK, periodStart, periodKey, inPeriod, summarise, split, groupBy, timeline, fullTimeline, bests, byCharacter,
    allHours, allPaces, allWaits, waiting, results, insights, isIn, week, buildKey, hasBuild, profile, splitNote, CHALLENGES, AIMS, ownChallenge, challengeProgress, sessionAt, lastSession, sessionNow, sessionDetails, sessionsOver, wasSeen, SESSION_BREAKS, setSessionBreak, sessionBreak, endOf, onThisDay, PRESTIGE_COST, planCost, overview, soFar, lobbies, milestones, newMilestones, recentPace, gamesFor, goalProgress, riftProgress, MAIN_PASS, DEEP_PASS, onceGoal, streaks, winStreaks, search, balanceDays, recap,
  };
});

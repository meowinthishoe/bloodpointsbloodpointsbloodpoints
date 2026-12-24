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

  /**
   * Bloodpoints per hour as the userscript works it out: from the end of the
   * previous match to the end of this one, only when that is under an hour.
   * `matches` must be newest first. Null when it can't be worked out.
   */
  function perHour(matches, index, gaps = []) {
    const hours = hoursFor(matches, index, gaps);
    return hours === null ? null : Math.round(matches[index].bloodpoints / hours);
  }

  /** The hours `perHour` divides by, or null. */
  function hoursFor(matches, index, gaps = []) {
    const m = matches[index];
    const prev = matches[index + 1];
    if (!prev || m.custom || !Number.isFinite(m.bloodpoints)) return null;
    if (m.me.seconds === null || prev.me.seconds === null) return null;
    if (m.approx || prev.approx) return null; // Start times only known to the minute.
    if (gaps.some((g) => g.from < m.time && g.to > prev.time)) return null;
    const hours = (m.time - prev.time + (m.me.seconds - prev.me.seconds) * 1000) / 3600000;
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
    note: (m) => tags(m.note),
    weekday: (m) => [{ name: String(weekday(m.time)), image: null }],
    block: (m) => [{ name: String(block(m.time)), image: null }],
  };
  const NO_OFFERING = 'No offering';
  const NO_NOTE = 'No note';
  const isIn = (by, name) => (m) => GROUPS[by](m).some((it) => it?.name === name);

  /** The same for the same perks, whatever their order. */
  const buildKey = (names) => names.map((n) => plain(n).replace(/[^\p{L}\p{N}]/gu, '')).sort().join('+');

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

  /** Bloodpoints per hour over the games in `hours`, and how many those are. */
  function rate(list, hours) {
    const timed = list.filter((m) => hours.has(m.id));
    const sum = (value) => timed.reduce((total, m) => total + value(m), 0);
    return { perHour: timed.length ? sum((m) => m.bloodpoints) / sum((m) => hours.get(m.id)) : null, timed: timed.length };
  }

  /**
   * Totals for each of the things in GROUPS. `hours` comes from allHours;
   * bloodpoints per hour use only the games that are in it.
   */
  function insights(matches, by, hours) {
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
        ...rate(list, hours),
      };
    });
  }

  /* ---------- sessions ---------- */
  const BREAK = 60 * 60 * 1000; // a longer pause than this between games starts a new session
  /** When a game ended. One read off the screen has that as its time already. */
  const endOf = (m) => m.time + (m.source === 'screen' ? 0 : (m.me.seconds || 0) * 1000);

  /** The games of the sitting that `matches[index]` is in. `matches` must be newest first. */
  function sessionAt(matches, index) {
    const joined = (i) => matches[i - 1].time - endOf(matches[i]) < BREAK; // to the one after it
    let from = index;
    let to = index + 1;
    while (from > 0 && joined(from)) from -= 1;
    while (to < matches.length && joined(to)) to += 1;
    return matches.slice(from, to);
  }

  /** The latest sitting, or null. `ms` is null when its start or end isn't known. */
  function lastSession(matches) {
    if (!matches.length) return null;
    const list = sessionAt(matches, 0);
    const [newest, first] = [list[0], list[list.length - 1]];
    const known = first.source !== 'screen' && (newest.source === 'screen' || newest.me.seconds !== null);
    return { list, end: endOf(newest), ms: known ? endOf(newest) - first.time : null, best: bests(list).game, ...summarise(list) };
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
   * `ahead` compares with earning evenly up to the end of the last day. The plan
   * counts until today began, so nobody is behind for not having played yet.
   */
  function deadline({ since, by }, { target, done, left }, today, now) {
    const [y, m, d] = by.split('-').map(Number);
    const end = new Date(y, m - 1, d + 1).getTime();
    if (now >= end) return { by: end - 1, days: 0, perDay: null, today, ahead: null };
    // Rounded, because days with a clock change are an hour off.
    const days = Math.round((end - periodStart(now, 'day').getTime()) / 86400000);
    const planned = target * Math.max(0, (periodStart(now, 'day').getTime() - since) / (end - since));
    return { by: end - 1, days, perDay: left ? Math.ceil((left + today) / days) : 0, today, ahead: done - planned };
  }

  /**
   * Progress on each goal that is set. `games` is about how many are left at your
   * usual average, or null. A goal with a last day has `deadline`.
   */
  function goalProgress(matches, goals, now) {
    const progress = (kind, target, test) => {
      const done = summarise(matches.filter(test)).total || 0;
      const left = Math.max(0, target - done);
      return { kind, target, done, left, games: gamesFor(matches, left) };
    };
    const inside = (period) => {
      const test = inPeriod(now, period);
      return (m) => test(m.time);
    };
    const once = goals.once && progress('once', goals.once.amount, (m) => endOf(m) >= goals.once.since);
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

  /* ---------- search ---------- */
  const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase();

  /** A test for the filters above the game list, or null when none is set. Every word of `text` has to be somewhere in the game. */
  function search({ text = '', role = '', min = null, from = '', to = '' }) {
    const words = plain(text).split(/\s+/).filter(Boolean);
    if (!words.length && !role && min === null && !from && !to) return null;
    return (m) => {
      if (role && m.me.role !== role) return false;
      if (min !== null && !(m.bloodpoints >= min && m.bloodpoints !== null)) return false;
      if (from || to) {
        const day = dayKey(new Date(m.time));
        if ((from && day < from) || (to && day > to)) return false;
      }
      if (!words.length) return true;
      const all = plain([m.me.character?.name, m.map, m.me.role, m.me.status?.name, m.faced?.name, m.me.offering?.name,
        ...m.me.perks.map((p) => p.name), m.note].filter(Boolean).join('\n'));
      return words.every((w) => all.includes(w));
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
    NO_OFFERING, periodStart, periodKey, inPeriod, summarise, split, groupBy, timeline, fullTimeline, bests, byCharacter, perHour,
    allHours, results, insights, isIn, week, buildKey, splitNote, sessionAt, lastSession, overview, soFar, lobbies, milestones, newMilestones, recentPace, gamesFor, goalProgress, streaks, search, balanceDays, recap,
  };
});

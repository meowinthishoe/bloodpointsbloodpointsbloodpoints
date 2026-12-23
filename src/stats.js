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
  };
  const NO_OFFERING = 'No offering';
  const isIn = (by, name) => (m) => GROUPS[by](m).some((it) => it?.name === name);

  /**
   * Totals for each character, map, offering, perk or killer faced. `hours` comes
   * from allHours; bloodpoints per hour use only the games that are in it.
   */
  function insights(matches, by, hours) {
    const groups = new Map();
    for (const m of matches) {
      if (m.custom) continue;
      for (const it of GROUPS[by](m)) {
        if (!it?.name) continue;
        if (!groups.has(it.name)) groups.set(it.name, { item: it, list: [] });
        groups.get(it.name).list.push(m);
      }
    }
    return [...groups].map(([name, { item, list }]) => {
      const timed = list.filter((m) => hours.has(m.id));
      const roles = new Set(list.map((m) => m.me.role));
      const sum = (value) => timed.reduce((total, m) => total + value(m), 0);
      return {
        name, item,
        role: by === 'faced' ? 'killer' : roles.size === 1 ? [...roles][0] : null,
        ...summarise(list), ...results(list),
        perHour: timed.length ? sum((m) => m.bloodpoints) / sum((m) => hours.get(m.id)) : null,
        timed: timed.length,
      };
    });
  }

  /* ---------- sessions ---------- */
  const BREAK = 60 * 60 * 1000; // a longer pause than this between games starts a new session
  /** When a game ended. One read off the screen has that as its time already. */
  const endOf = (m) => m.time + (m.source === 'screen' ? 0 : (m.me.seconds || 0) * 1000);

  /** The games of the latest sitting, or null. `matches` must be newest first. `ms` is null when its start or end isn't known. */
  function lastSession(matches) {
    if (!matches.length) return null;
    let n = 1;
    while (n < matches.length && matches[n - 1].time - endOf(matches[n]) < BREAK) n += 1;
    const list = matches.slice(0, n);
    const [newest, first] = [list[0], list[n - 1]];
    const known = first.source !== 'screen' && (newest.source === 'screen' || newest.me.seconds !== null);
    return { list, end: endOf(newest), ms: known ? endOf(newest) - first.time : null, best: bests(list).game, ...summarise(list) };
  }

  /* ---------- goals ---------- */
  const USUAL = 20; // games that make up your usual pace

  /** Progress on each goal that is set. `games` is about how many are left at your usual average, or null. */
  function goalProgress(matches, goals, now) {
    const usual = matches.filter((m) => !m.custom && Number.isFinite(m.bloodpoints)).slice(0, USUAL);
    const pace = summarise(usual).average;
    const progress = (kind, target, test) => {
      const done = summarise(matches.filter(test)).total || 0;
      const left = Math.max(0, target - done);
      return { kind, target, done, left, games: left && pace ? Math.ceil(left / pace) : null };
    };
    const inside = (period) => {
      const test = inPeriod(now, period);
      return (m) => test(m.time);
    };
    return [
      goals.day && progress('day', goals.day, inside('day')),
      goals.week && progress('week', goals.week, inside('week')),
      goals.once && progress('once', goals.once.amount, (m) => endOf(m) >= goals.once.since),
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

  /** Totals per character played, most games first. Games without a known character are left out. */
  function byCharacter(matches) {
    const groups = new Map();
    for (const m of matches) {
      const name = m.me.character?.name;
      if (!name || m.custom) continue;
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(m);
    }
    return [...groups].map(([name, list]) => ({ name, role: list[0].me.role, character: list[0].me.character, ...summarise(list) }))
      .sort((a, b) => b.matches - a.matches || (b.total || 0) - (a.total || 0));
  }

  return {
    periodStart, periodKey, inPeriod, summarise, split, groupBy, timeline, fullTimeline, bests, byCharacter, perHour,
    allHours, results, insights, isIn, lastSession, goalProgress, search, balanceDays, recap,
  };
});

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
    const m = matches[index];
    const prev = matches[index + 1];
    if (!prev || m.custom || !Number.isFinite(m.bloodpoints)) return null;
    if (m.me.seconds === null || prev.me.seconds === null) return null;
    if (m.approx || prev.approx) return null; // Start times only known to the minute.
    if (gaps.some((g) => g.from < m.time && g.to > prev.time)) return null;
    const hours = (m.time - prev.time + (m.me.seconds - prev.me.seconds) * 1000) / 3600000;
    return hours > 0 && hours < 1 ? Math.round(m.bloodpoints / hours) : null;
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

  return { periodStart, periodKey, inPeriod, summarise, split, groupBy, timeline, fullTimeline, bests, byCharacter, perHour };
});

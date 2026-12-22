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

  function group(matches, period) {
    const groups = new Map();
    for (const m of matches) {
      const key = periodKey(m.time, period);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    }
    return groups;
  }

  /** Totals per period, newest first. Only periods with matches appear. */
  function groupBy(matches, period) {
    return [...group(matches, period)]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([key, list]) => ({ key, start: periodStart(list[0].time, period).getTime(), ...summarise(list) }));
  }

  /** The last `count` calendar periods up to `now`, oldest first, empty ones included. */
  function timeline(matches, period, count, now) {
    const groups = group(matches, period);
    return Array.from({ length: count }, (_, i) => {
      const start = periodStart(now, period, i - count + 1);
      const key = dayKey(start);
      return { key, start: start.getTime(), ...summarise(groups.get(key) || []) };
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

  return { periodStart, periodKey, summarise, groupBy, timeline, perHour };
});

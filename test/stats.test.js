'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Stats = require('../src/stats');

const { periodKey, summarise, groupBy, timeline } = Stats;

const at = (...a) => new Date(...a).getTime();

test('weeks start on Monday and cross month and year ends', () => {
  assert.equal(periodKey(at(2026, 11, 21, 0, 0), 'week'), '2026-12-21'); // Monday
  assert.equal(periodKey(at(2026, 11, 27, 23, 59), 'week'), '2026-12-21'); // Sunday
  assert.equal(periodKey(at(2027, 0, 2, 12), 'week'), '2026-12-28');
});

test('days and months use local time', () => {
  assert.equal(periodKey(at(2026, 0, 5, 23, 59), 'day'), '2026-01-05');
  assert.equal(periodKey(at(2026, 0, 31, 23, 59), 'month'), '2026-01-01');
});

test('missing is unknown, a real 0 counts, custom matches do not', () => {
  const s = summarise([{ bloodpoints: 30000 }, { bloodpoints: null }, { bloodpoints: 0 }, { bloodpoints: 9999, custom: true }]);
  assert.deepEqual(s, { matches: 3, unknown: 1, total: 30000, average: 15000 });
  assert.equal(summarise([{ bloodpoints: null }]).total, null);
});

test('a list splits by the role played, without custom games or empty roles', () => {
  const m = (role, bloodpoints, custom) => ({ time: at(2026, 11, 1, 10), bloodpoints, custom, me: { role } });
  const list = [m('killer', 5), m('survivor', 1), m('killer', null), m(null, 9), m('survivor', 99, true)];
  assert.deepEqual(Stats.split(list).map((r) => [r.role, r.matches, r.total]), [['survivor', 1, 1], ['killer', 2, 5], ['unknown', 1, 9]]);
  assert.deepEqual(Stats.split([m('killer', 5)]).map((r) => r.role), ['killer']);
  assert.deepEqual(groupBy(list, 'day')[0].list, list);
});

test('tables skip empty periods, the timeline keeps them without a total', () => {
  const m = [
    { time: at(2026, 11, 1, 10), bloodpoints: 1 },
    { time: at(2026, 11, 3, 10), bloodpoints: 2 },
    { time: at(2026, 11, 3, 11), bloodpoints: 3 },
  ];
  assert.deepEqual(groupBy(m, 'day').map((x) => [x.key, x.total]), [['2026-12-03', 5], ['2026-12-01', 1]]);
  assert.deepEqual(timeline(m, 'day', 3, at(2026, 11, 3, 23)).map((x) => x.total), [1, null, 5]);
  assert.deepEqual(timeline(m, 'month', 2, at(2026, 11, 31)).map((x) => x.key), ['2026-11-01', '2026-12-01']);
});

test('per hour runs from match end to match end, under an hour only', () => {
  const m = (min, seconds, bloodpoints) => ({ time: min * 60000, bloodpoints, me: { seconds } });
  const list = [m(200, 600, 5), m(30, 600, 30000), m(0, 600, 1)];
  list.forEach((x, i) => { x.id = i; });
  assert.deepEqual([...Stats.allHours(list, [])], [[1, 0.5]]);
  assert.deepEqual([...Stats.allHours(list, [{ from: 0, to: 30 * 60000 }])], []);
});

const MIN = 60000;
const pacesOf = (list, gaps = []) => {
  const paces = Stats.allPaces(list, Stats.allHours(list, gaps), Stats.allWaits(list, gaps));
  return list.map((m) => { const p = paces.get(m.id); return p ? [p.perHour, p.about] : null; });
};
const played = (id, min, extra = {}, me = {}) => ({ id, time: min * MIN, bloodpoints: 30000, ...extra, me: { role: 'survivor', seconds: 600, ...me } });

test('a game after a break gets the usual wait for its role in BP per hour', () => {
  const list = [
    played('back', 300), // after a long break: its 10 minutes and the usual 5
    played('killer', 45, {}, { role: 'killer' }), // waited 20 minutes, which says nothing about survivor
    played('b', 15), played('first', 0),
  ];
  assert.deepEqual(pacesOf(list), [[120000, true], [60000, false], [120000, false], [120000, true]]);
  assert.deepEqual(pacesOf(list, [{ from: 0, to: 15 * MIN }])[2][1], true); // games may be missing in between
});

test('every game with bloodpoints has a BP per hour when any length is known', () => {
  const list = [
    played('custom', 700, { custom: true }), played('unknown', 600, { bloodpoints: null }),
    played('no length', 500, {}, { seconds: null }), played('pasted', 400, { approx: true }),
    played('began', 310, { source: 'screen', began: 300 * MIN }, { seconds: null, role: null }),
    played('screen', 200, { source: 'screen' }, { seconds: null, role: null }),
  ];
  assert.deepEqual(pacesOf(list), [null, null, ...Array(4).fill([180000, true])]);
  assert.deepEqual(pacesOf([played('x', 0, {}, { seconds: null })]), [null]);
});

test('a game read off the screen ended when it was read', () => {
  const screen = (id, min) => played(id, min, { source: 'screen' }, { seconds: null });
  const list = [played('site', 65), screen('b', 60), screen('a', 30)];
  assert.deepEqual(pacesOf(list).slice(0, 2), [[120000, false], [60000, false]]);
  assert.deepEqual([...Stats.allWaits(list, [])], [['site', 5 * MIN]]);
});

test('the whole history picks a readable bucket and starts at the first game', () => {
  const { bests, byCharacter, fullTimeline } = require('../src/stats');
  const m = (time, bloodpoints, name, custom) => ({ time, bloodpoints, custom, me: { role: 'survivor', character: name && { name } } });
  const now = at(2026, 11, 22, 12);
  const list = [m(now, 5, 'A'), m(at(2026, 11, 20, 9), 7, 'B'), m(at(2026, 11, 20, 10), 1, 'A'), m(at(2026, 11, 19), 99, 'B', true)];
  assert.deepEqual([fullTimeline(list, now).period, fullTimeline(list, now).points.length], ['day', 4]);
  assert.equal(fullTimeline([m(at(2026, 8, 1), 1)], now).period, 'week');
  assert.equal(fullTimeline([m(at(2024, 0, 31), 1)], now).points[0].key, '2024-01-01');
  assert.deepEqual([bests(list).game.bloodpoints, bests(list).day.total], [7, 8]);
  assert.deepEqual([bests([m(now, null)]).game, bests([]).day], [null, null]);
  assert.deepEqual(byCharacter(list).map((c) => [c.name, c.matches, c.total]), [['A', 2, 6], ['B', 1, 7]]);
});

test('a period holds its first moment and not the next one\'s, also when clocks change', () => {
  for (const [y, m, d] of [[2026, 2, 8], [2026, 2, 29], [2026, 9, 25], [2026, 10, 1], [2026, 5, 10]]) {
    for (const period of ['day', 'week', 'month']) {
      const noon = new Date(y, m, d, 12).getTime();
      const inside = Stats.inPeriod(noon, period);
      const from = Stats.periodStart(noon, period).getTime();
      const to = Stats.periodStart(noon, period, 1).getTime();
      assert.deepEqual([from - 1, from, noon, to - 1, to].map(inside), [false, true, true, true, false]);
    }
  }
});

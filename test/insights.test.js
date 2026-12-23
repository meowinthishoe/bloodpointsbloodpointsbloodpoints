'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Stats = require('../src/stats');

const at = (...a) => new Date(...a).getTime();
const MIN = 60000;
let next = 0;
/** A game as the window has it. */
const game = ({ time = at(2026, 11, 1, 12), bp = 10000, role = 'survivor', seconds = 600, name = 'Meg Thomas', ...rest } = {}) => {
  const { outcome = null, perks = [], offering = null, status = null, ...m } = rest;
  next += 1;
  return {
    id: String(next), time, bloodpoints: bp, custom: false, map: 'Coal Tower', kills: null, faced: null, ...m,
    me: { role, seconds, character: name && { name }, scores: [], perks: perks.map((p) => ({ name: p })), offering: offering && { name: offering }, outcome, status },
  };
};

test('escapes and kills only count games with a known result', () => {
  const r = Stats.results([
    game({ outcome: 'escaped' }), game({ outcome: 'died' }), game({ outcome: 'left' }), game({ outcome: null }), game({ outcome: 'escaped', custom: true }),
    game({ role: 'killer', kills: 4 }), game({ role: 'killer', kills: 1 }), game({ role: 'killer', kills: null }),
  ]);
  assert.equal(r.escapes.of, 3);
  assert.equal(r.escapes.rate.toFixed(3), '0.333');
  assert.deepEqual(r.kills, { average: 2.5, of: 2 });
  assert.deepEqual(Stats.results([]), { escapes: { rate: null, of: 0 }, kills: { average: null, of: 0 } });
});

test('BP per hour of a group is its bloodpoints over its hours, not an average of rates', () => {
  // Newest first: 30 and 10 minutes after the game before, and one with no game before it.
  const list = [game({ time: 40 * MIN, bp: 30000 }), game({ time: 10 * MIN, bp: 20000 }), game({ time: 0, bp: 99999 })];
  const hours = Stats.allHours(list, []);
  assert.deepEqual([...hours.keys()], [list[0].id, list[1].id]);
  const [meg] = Stats.insights(list, 'character', hours);
  assert.equal(Math.round(meg.perHour), 75000); // 50,000 in 40 minutes
  assert.deepEqual([meg.matches, meg.timed], [3, 2]);
  assert.equal(Stats.insights(list, 'character', new Map())[0].perHour, null);
});

test('games group by perk, offering and killer faced', () => {
  const list = [
    game({ perks: ['Dead Hard', 'Adrenaline'], offering: 'Escape! Cake', faced: { name: 'The Nurse' } }),
    game({ perks: ['Dead Hard'] }), game({ source: 'screen' }), game({ approx: true }), game({ perks: ['Dead Hard'], custom: true }),
  ];
  const counts = (by) => Object.fromEntries(Stats.insights(list, by, new Map()).map((r) => [r.name, r.matches]));
  assert.deepEqual(counts('perk'), { 'Dead Hard': 2, Adrenaline: 1 });
  // Games off the screen or pasted don't say, so they aren't "No offering".
  assert.deepEqual(counts('offering'), { 'Escape! Cake': 1, 'No offering': 1 });
  assert.deepEqual(counts('faced'), { 'The Nurse': 1 });
  assert.deepEqual(list.map(Stats.isIn('perk', 'Adrenaline')), [true, false, false, false, false]);
  assert.equal(Stats.insights(list, 'faced', new Map())[0].role, 'killer');
});

test('a session ends at an hour\'s break and lasts from its first start to its last end', () => {
  const list = [game({ time: 90 * MIN, bp: 5 }), game({ time: 60 * MIN, bp: 9 }), game({ time: 0 }), game({ time: -200 * MIN })];
  const s = Stats.lastSession(list);
  assert.deepEqual([s.matches, s.total, s.ms, s.best.bloodpoints], [3, 10014, 100 * MIN, 10000]);
  assert.equal(Stats.lastSession([]), null);
  // The scoreboard only tells when a game ended.
  assert.equal(Stats.lastSession([game({ source: 'screen', seconds: null })]).ms, null);
});

test('goals count what was earned and how many games are left', () => {
  const now = at(2026, 11, 23, 20); // a Wednesday
  const list = [game({ time: at(2026, 11, 23, 12), bp: 60000 }), game({ time: at(2026, 11, 21, 12), bp: 40000 }), game({ time: at(2026, 11, 20, 12), bp: 50000 })];
  const once = { amount: 100000, since: at(2026, 11, 23, 12, 5) }; // set during the last game
  const g = Stats.goalProgress(list, { day: 60000, week: 201000, once }, now);
  assert.deepEqual(g.map((x) => [x.kind, x.done, x.left, x.games]), [['day', 60000, 0, null], ['week', 100000, 101000, 3], ['once', 60000, 40000, 1]]);
  assert.deepEqual(Stats.goalProgress(list, { day: null, week: null, once: null }, now), []);
  assert.equal(Stats.goalProgress([], { day: 5 }, now)[0].games, null);
});

test('search needs every word and respects role, amount and dates', () => {
  const m = game({ role: 'killer', name: 'The Nurse', bp: 50000, time: at(2026, 10, 30, 23, 59), note: 'Fête 2x', perks: ['Hex: Ruin'] });
  const finds = (q) => Stats.search(q)(m);
  assert.ok(finds({ text: 'nurse fete' }) && finds({ text: 'COAL ruin' }) && finds({ min: 50000, role: 'killer' }));
  assert.ok(finds({ from: '2026-11-30', to: '2026-11-30' }));
  assert.ok(!finds({ text: 'nurse meg' }) && !finds({ min: 50001 }) && !finds({ role: 'survivor' }) && !finds({ from: '2026-12-01' }) && !finds({ to: '2026-11-29' }));
  assert.equal(Stats.search({}), null);
  assert.equal(Stats.search({ text: '  ' }), null);
  assert.ok(!Stats.search({ min: 0 })(game({ bp: null })));
});

test('balance days add up what came in and went out', () => {
  const r = (d, h, value) => ({ time: at(2026, 11, d, h), value });
  assert.deepEqual(Stats.balanceDays([r(1, 10, 100), r(1, 11, 300), r(1, 12, 50), r(3, 9, 80)]).map((d) => [d.key, d.value, d.earned, d.spent]),
    [['2026-12-03', 80, 30, 0], ['2026-12-01', 50, 200, 250]]);
  assert.deepEqual(Stats.balanceDays([]), []);
});

test('a recap leaves custom games out and is empty without games', () => {
  const r = Stats.recap([game({ bp: 5 }), game({ bp: 7, name: 'Dwight Fairfield' }), game({ bp: 99, custom: true })]);
  assert.deepEqual([r.matches, r.total, r.seconds, r.game.bloodpoints, r.map.name, r.cast.length], [2, 12, 1200, 7, 'Coal Tower', 2]);
  assert.equal(Stats.recap([game({ custom: true })]), null);
});

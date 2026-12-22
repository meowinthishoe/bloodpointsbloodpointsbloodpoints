'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { addScreenGame, fromResponse, merge: mergeGames } = require('../src/matches');

const merge = (saved, gaps, response) => mergeGames(saved, gaps, fromResponse(response));
const normalise = (raw) => fromResponse([raw])[0];

const raw = (start, bp, extra = {}) => ({
  matchStat: { matchStartTime: start, map: { name: 'Test map' }, ...extra },
  playerStat: { playerRole: 'VE_Camper', bloodpointsEarned: bp, playerTimeInMatch: 600, postGameStat: { DBD_CamperScoreCat_Survival: 7000 } },
  opponentStat: [{ playerRole: 'VE_Slasher', bloodpointsEarned: 1 }],
});

test('reads the fields the userscript reads and leaves absent ones null', () => {
  const m = normalise(raw(1000, 25000));
  assert.equal(m.time, 1000000);
  assert.equal(m.bloodpoints, 25000);
  assert.deepEqual(m.me.scores.map((s) => s.value), [null, 7000, null, null]);
  assert.equal(m.others[0].role, 'killer');
  assert.equal(normalise(raw(1000, undefined)).bloodpoints, null);
});

test('merging twice does not count a match twice', () => {
  const first = merge([], [], [raw(1000, 1), raw(2000, 2)]);
  const second = merge(first.matches, first.gaps, [raw(2000, 2), raw(3000, 3)]);
  assert.equal(second.added, 1);
  assert.deepEqual(second.matches.map((m) => m.bloodpoints), [3, 2, 1]);
  assert.deepEqual(second.gaps, []);
});

test('no overlap with saved matches is recorded as a gap', () => {
  const first = merge([], [], [raw(1000, 1)]);
  assert.deepEqual(first.gaps, []);
  assert.deepEqual(merge(first.matches, [], [raw(5000, 5)]).gaps, [{ from: 1000000, to: 5000000 }]);
});

test('a saved value is not erased by an empty one', () => {
  const first = merge([], [], [raw(1000, 9)]);
  assert.equal(merge(first.matches, [], [raw(1000, undefined)]).matches[0].bloodpoints, 9);
});

test('an unknown format is an error, an empty history is not', () => {
  assert.throws(() => merge([], [], { error: 'x' }));
  assert.throws(() => merge([], [], [{ foo: 1 }]));
  assert.equal(merge([], [], []).added, 0);
});

test('a game read off the screen gives way to the same game from the stats site', () => {
  const end = (1000 + 600) * 1000; // raw() games last 600 seconds
  const screen = addScreenGame([], { time: end + 30000, score: 20000, killer: false, paid: null });
  assert.equal(screen[0].bonuses, false);
  const both = merge(screen, [], [raw(1000, 90000)]);
  assert.deepEqual(both.matches.map((m) => m.bloodpoints), [90000]);
  // A later game the site doesn't have yet stays.
  const later = addScreenGame(both.matches, { time: end + 3600000, score: 5000, killer: true, paid: 15000 });
  assert.deepEqual(later.map((m) => m.bloodpoints), [15000, 90000]);
});

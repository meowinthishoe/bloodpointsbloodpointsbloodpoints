'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createPayout } = require('../src/payout');

/** Plays [seconds, score, balance] screens, each shown twice as the app would see it. */
function play(steps) {
  const seen = [];
  const p = createPayout((g) => seen.push(g));
  for (const [s, score, balance] of steps) {
    for (const extra of [0, 2]) p.see({ time: (s + extra) * 1000, score, killer: score === null ? null : false, balance });
  }
  const byGame = new Map(seen.map((g) => [g.time, [g.score, g.paid]]));
  return [...byGame.values()];
}

test('bonuses come from how much the balance rose over the match', () => {
  assert.deepEqual(play([[0, null, 500000], [60, null, 480000], [600, 39181, 811661]]), [[39181, 331661]]);
});

test('a payout that lands just after the scoreboard still counts', () => {
  assert.deepEqual(play([[0, null, 1000], [600, 20000, 1000], [630, null, 51000]]), [[20000, 50000]]);
});

test('without a balance from before the match the payout stays unknown', () => {
  assert.deepEqual(play([[600, 20000, 90000], [630, null, 200000]]), [[20000, null]]);
  assert.deepEqual(play([[600, 20000, null]]), [[20000, null]]);
});

test('a balance at the cap or a drop is not used', () => {
  assert.deepEqual(play([[0, null, 1950000], [600, 30000, 2000000]]), [[30000, null]]);
  assert.deepEqual(play([[0, null, 90000], [600, 30000, 100000]]), [[30000, null]]);
});

test('seeing the same scoreboard again is one game, the next match is another', () => {
  assert.deepEqual(play([[0, null, 1000], [600, 20000, 41000], [900, 20000, 41000], [1500, 25000, 91000]]), [[20000, 40000], [25000, 50000]]);
});

test('what the match before paid is not taken for this one while the new balance is still unread', () => {
  // The balance shows from the first scoreboard until the second match starts.
  const lobby = Array.from({ length: 5 }, (_, i) => [630 + i * 30, null, 130000]);
  const steps = [[0, null, 100000], [600, 25000, 130000], ...lobby, [1500, 20000, null]];
  assert.deepEqual(play(steps), [[25000, 30000], [20000, null]]);
  assert.deepEqual(play([...steps, [1510, null, 155000]]), [[25000, 30000], [20000, 25000]]);
});

test('a number seen on one screen only is ignored', () => {
  const seen = [];
  const p = createPayout((g) => seen.push(g));
  p.see({ time: 0, score: 27228, killer: false, balance: null });
  p.see({ time: 2000, score: 2228, killer: false, balance: null });
  assert.equal(seen.length, 0);
});

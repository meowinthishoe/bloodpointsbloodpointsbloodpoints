'use strict';
// Telling games that everyone spent on bloodpoints from normal ones.
const test = require('node:test');
const assert = require('node:assert/strict');
const { addScreenGame, brief } = require('../src/matches');
const Stats = require('../src/stats');

const FULL = [10000, 10000, 10000, 10000];
const player = (role, values, status = 'ESCAPED') => ({ role, status: { name: status, image: null }, scores: values.map((value) => ({ name: '', value })), perks: [], addOns: [] });
const play = (mine, ...others) => brief({ id: '1', time: 1, me: player('survivor', mine), others: others.map((o) => (Array.isArray(o) ? player('survivor', o) : o)) }).play;
const team = [FULL, [10000, 9000, 8000, 3000], FULL];

test('a game is farming when you and everyone else max most categories', () => {
  const killer = player('killer', [10000, 10000, 9500, 1000]);
  assert.equal(play(FULL, ...team, killer), 'farm');
  assert.equal(play([10000, 10000, 10000, 9800], ...team, killer), 'farm');
  assert.equal(play([10000, 2000, 10000, 10000], ...team, player('killer', [6000, 5000, 9500, 4000])), 'normal'); // only the survivors did well
  assert.equal(play([10000, 4000, 10000, 9000], ...team, killer), 'normal'); // two maxed
});

test('someone who left does not matter, and missing scores say nothing', () => {
  assert.equal(play(FULL, ...team, player('survivor', [500, 0, 0, 0], 'DISCONNECTED')), 'farm');
  assert.equal(play(FULL, ...team, [null, null, null, null]), null);
  assert.equal(play(FULL, [null, null, null, null], [100, 100, 100, 100]), 'normal');
  assert.equal(play(FULL), null);
  assert.equal(play([null, null, null, null], ...team), null);
  assert.equal(brief(addScreenGame([], { time: 1, score: 40000, killer: false, paid: null })[0]).play, null);
});

test('games can be searched by it', () => {
  const list = ['farm', 'normal', null].map((p) => ({ time: 1, play: p, me: { role: 'survivor', perks: [] } }));
  assert.deepEqual(['farm', 'normal'].map((p) => list.filter(Stats.search({ play: p })).length), [1, 1]);
  assert.equal(Stats.search({ play: '' }), null);
});

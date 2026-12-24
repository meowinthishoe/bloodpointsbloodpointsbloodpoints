'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { addScreenGame, fromResponse, merge: mergeGames, share, spaced } = require('../src/matches');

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

const scored = (start, bp, total) => {
  const r = raw(start, bp);
  r.playerStat.postGameStat = Object.fromEntries(['Objectives', 'Survival', 'Altruism', 'Boldness'].map((c, i) => [`DBD_CamperScoreCat_${c}`, i ? 0 : total]));
  return r;
};
const min = (n) => n * 60000;
const read = (time, score, paid) => ({ time, score, killer: false, paid });

test('a new game on the screen is not mistaken for the last one the site has', () => {
  const end = 1600 * 1000;
  // The site has game A. Game B ends 12 minutes later and is only on the screen so far.
  for (const start of [addScreenGame([], read(end + 5000, 8000, 30000)), []]) {
    const synced = merge(start, [], [scored(1000, 30000, 8000)]);
    const list = addScreenGame(synced.matches, read(end + min(12), 9000, 40000));
    assert.deepEqual(list.map((m) => m.bloodpoints), [40000, 30000]);
    // Syncing again without B changes nothing; once the site has B it takes over.
    assert.equal(merge(list, [], [scored(1000, 30000, 8000)]).matches.length, 2);
    const later = merge(list, [], [scored(1000, 30000, 8000), scored(1000 + 720, 41000, 9000)]);
    assert.deepEqual(later.matches.map((m) => [m.source, m.bloodpoints, m.screen?.bloodpoints]).at(0), [undefined, 41000, 40000]);
    assert.deepEqual([later.matches.length, later.added], [2, 0]);
  }
});

test('the reading is matched by score after a long spectate, and survives later syncs', () => {
  const list = addScreenGame([], read(min(26.7) + min(20), 8000, null));
  const once = merge(list, [], [scored(1000, 30000, 8000)]);
  const twice = merge(once.matches, once.gaps, [scored(1000, 30000, 8000)]);
  assert.deepEqual([twice.matches.length, twice.matches[0].screen.score, twice.added], [1, 8000, 0]);
});

test('a reading whose score differs is matched once the site lists a later game', () => {
  const list = addScreenGame([], read(1600 * 1000 + min(10), 7777, 30000));
  const one = merge(list, [], [scored(1000, 30000, 8000)]);
  assert.equal(one.matches.length, 2);
  assert.equal(merge(one.matches, [], [scored(1000, 30000, 8000), scored(4000, 1, 1)]).matches.length, 2);
});

test('a payout measured after the site already delivered the game updates its check only', () => {
  const t = 1600 * 1000 + 5000;
  const synced = merge(addScreenGame([], read(t, 8000, null)), [], [scored(1000, 30000, 8000)]).matches;
  const list = addScreenGame(synced, read(t, 8000, 30000));
  assert.deepEqual(list.map((m) => [m.bloodpoints, m.screen.bonuses]), [[30000, true]]);
});

test('a total the site leaves out comes from the screen only when bonuses were measured', () => {
  const run = (paid) => merge(addScreenGame([], read(1605000, 8000, paid)), [], [scored(1000, undefined, 8000)]).matches[0].bloodpoints;
  assert.deepEqual([run(25000), run(null)], [25000, null]);
});

test('games read off the screen do not hide a gap in the site history', () => {
  const list = addScreenGame(merge([], [], [raw(1000, 1)]).matches, read(9000 * 1000, 5, 6));
  assert.equal(merge(list, [], [raw(8000, 2)]).gaps.length, 1);
});

test('a perk that the site writes without spaces gets them, also in saved games', () => {
  assert.deepEqual(['DecisiveStrike', 'Lithe', 'Hex: Ruin', 'Déjà Vu', null].map(spaced), ['Decisive Strike', 'Lithe', 'Hex: Ruin', 'Déjà Vu', null]);
  const saved = share({ map: null, me: { perks: [{ name: 'DecisiveStrike', image: 'ds.png' }] }, others: [] });
  assert.deepEqual(saved.me.perks, [{ name: 'Decisive Strike', image: 'ds.png' }]);
});

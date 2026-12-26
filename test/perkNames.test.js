'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { toCsv } = require('../src/export');
const { brief, share, spaced } = require('../src/matches');
const { createPerkNames } = require('../src/perkNames');
const Stats = require('../src/stats');
const { withPictures } = require('../src/wiki');

const LIST = [
  { name: 'Will to Live', role: 'survivor', former: 'Decisive Strike', icon: null },
  { name: 'Newer', role: 'killer', former: 'Older', icon: null },
  { name: 'Hex: Devour Hope', role: 'killer', former: null, icon: null },
];
const [now, old] = [false, true].map((useOld) => createPerkNames(LIST, useOld));

test('a perk that the site writes with lines gets spaces, and small words small letters', () => {
  assert.deepEqual(['Save_The_Best_For_Last', 'save_the_best_for_last', 'Dying_Light', 'K34P02', '_', ''].map(spaced),
    ['Save the Best for Last', 'Save the Best for Last', 'Dying Light', 'K34P02', '_', '']);
});

test('perks have their new or old name by choice, however the site writes them', () => {
  for (const name of ['DecisiveStrike', 'Decisive Strike', 'Will to Live']) assert.deepEqual([now, old].map((n) => n.nameOf(name)), ['Will to Live', 'Decisive Strike']);
  for (const name of ['save_the_best_for_last', 'Keep Them Waiting']) assert.deepEqual([now, old].map((n) => n.nameOf(name)), ['Keep Them Waiting', 'Save the Best for Last']);
  assert.deepEqual([now, old].map((n) => n.nameOf('K34P02')), ['One-Track Mind', 'Friends \'til the End']);
  assert.deepEqual([now, old].map((n) => n.nameOf('Older')), ['Newer', 'Older']); // only the wiki knows this one
  assert.deepEqual(['Hex Devour Hope', 'Something else', null].map(old.nameOf), ['Hex: Devour Hope', 'Something else', null]);
  assert.equal(createPerkNames(null, true).nameOf('Will to Live'), 'Decisive Strike');
});

test('a renamed game keeps one copy of each perk, and what is saved stays', () => {
  const player = (role, ...perks) => ({ role, perks: perks.map((name) => ({ name, image: 'x.png' })), scores: [], addOns: [], status: null, character: null, offering: null, power: null });
  const games = [1, 2].map((time) => share({ id: String(time), time, map: null, me: player('killer', 'Deadlock', 'Lithe'), others: [player('survivor', 'DecisiveStrike')] }));
  const [a, b] = games.map((m) => now.game(brief(m)));
  assert.deepEqual([a.me.perks[0].name, a.me.perks[1].name, a.against[0].name], ['No Holds Barred', 'Lithe', 'Will to Live']);
  assert.equal(a.me.perks[0], b.me.perks[0]);
  assert.equal(games[0].me.perks[0].name, 'Deadlock');
  assert.equal(now.game(games[0]).others[0].perks[0].name, 'Will to Live');
  assert.match(toCsv(games, now), /No Holds Barred, Lithe/);
});

test('builds, challenges and statistics get the names too', () => {
  assert.equal(old.build({ perks: [{ name: 'Will to Live' }] }).perks[0].name, 'Decisive Strike');
  assert.deepEqual(old.challenge({ id: 'own', own: { perks: ['Will to Live'] } }).own.perks, ['Decisive Strike']);
  assert.deepEqual([{ id: 'x' }, { id: 'own', own: { perks: null } }].map(old.challenge), [{ id: 'x' }, { id: 'own', own: { perks: null } }]);
  const period = { survivor: { perks: [{ name: 'Decisive Strike' }] }, killer: null };
  assert.equal(now.stats({ modes: [{ all: period, month: period }] }).modes[0].month.survivor.perks[0].name, 'Will to Live');
  assert.equal(now.stats(null), null);
});

test('games are found by both names of a perk', () => {
  const m = { time: 1, me: { role: 'survivor', perks: old.perks([{ name: 'DecisiveStrike' }]) } };
  assert.deepEqual(['decisive strike', 'will to live', 'kindred'].map((text) => Stats.search({ text })(m)), [true, true, false]);
});

test('the list of perks can be searched by both names', () => {
  const known = [{ name: 'Decisive Strike', role: 'survivor', image: 'ds.png' }];
  for (const [names, name, former] of [[now, 'Will to Live', 'Decisive Strike'], [old, 'Decisive Strike', 'Will to Live']]) {
    const [first] = withPictures(names.list(LIST), names.perks(known));
    assert.deepEqual([first.name, first.former, first.image], [name, former, 'ds.png']);
  }
  assert.equal(now.list(null), null);
});

'use strict';
// Your own builds and challenges, the page of one character, pairs of perks and event notes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { addScreenGame, forgetEvents, merge, noteEvents, setNote } = require('../src/matches');
const { toBackup } = require('../src/export');
const { parseImport } = require('../src/import');
const Stats = require('../src/stats');

const it = (name) => ({ name, image: null });
const HOUR = 3600000;
/** A game as the window has it, `n` hours in. */
const game = (n, { role = 'survivor', character = 'Meg Thomas', perks = [], outcome = null, kills = null, faced = null, against = [], map = null, bloodpoints = 1000, scores = [], ...more } = {}) => ({
  id: String(n), time: n * HOUR, custom: false, map, bloodpoints, kills, faced: faced && it(faced), against: against.map(it), lobby: null,
  me: { role, character: character && it(character), perks: perks.map(it), addOns: [], power: null, offering: null, seconds: 600, outcome, scores }, ...more,
});
const newestFirst = (list) => [...list].sort((a, b) => b.time - a.time);

test('two perks count as the same pair whatever their order', () => {
  const list = [game(1, { perks: ['Lithe', 'Kindred', 'Adrenaline'] }), game(2, { perks: ['Kindred', 'Lithe'] })];
  const rows = Stats.insights(list, 'pair', new Map());
  assert.equal(rows.length, 3);
  const both = rows.find((r) => r.name === Stats.buildKey(['Lithe', 'Kindred']));
  assert.deepEqual([both.matches, both.item.perks.map((p) => p.name)], [2, ['Kindred', 'Lithe']]);
});

test('a build is only the games with exactly its perks', () => {
  const has = Stats.hasBuild(['Déjà Vu', 'Lithe']);
  assert.deepEqual([['Lithe', 'Deja Vu'], ['Lithe'], ['Lithe', 'Deja Vu', 'Kindred'], []].map((perks) => has(game(1, { perks }))), [true, false, false, false]);
});

test('the page of a character compares it with your others', () => {
  const meg = Array.from({ length: 12 }, (_, i) => game(i + 1, { outcome: i < 6 ? 'escaped' : 'died', map: i % 2 ? 'Coal Tower' : 'Lerys', bloodpoints: 1000 + i, perks: ['Lithe'] }));
  const list = newestFirst([...meg, game(20, { character: 'Ada Wong', outcome: 'escaped' }), game(21, { role: 'killer', character: 'The Nurse', kills: 4 }), game(22, { custom: true })]);
  const p = Stats.profile(list, new Map(), 'Meg Thomas');
  assert.deepEqual([p.matches, p.escapes, p.lately.escapes.rate, p.rest.escapes, p.game.id], [12, { rate: 0.5, of: 12 }, 0.4, { rate: 1, of: 1 }, '12']);
  assert.deepEqual(p.best.map.map((r) => [r.name, r.escapes.of]), [['Coal Tower', 6], ['Lerys', 6]]);
  assert.deepEqual([p.best.build, p.brings], [[], []]);
  assert.equal(Stats.profile(list, new Map(), 'Nobody'), null);
  assert.equal(Stats.profile(list, new Map(), 'The Nurse').kills.average, 4);
});

test('the page of a killer you face has its perks and what worked', () => {
  const nurse = Array.from({ length: 6 }, (_, i) => game(i + 1, { faced: 'The Nurse', outcome: i ? 'escaped' : 'died', perks: ['Lithe'], against: i < 3 ? ['Deadlock', 'Agitation'] : ['Deadlock'] }));
  const list = newestFirst([...nurse, game(7, { faced: 'The Nurse', against: [] }), game(8, { faced: 'The Wraith', outcome: 'died', against: ['Agitation'] }), game(9, { role: 'killer', character: 'The Nurse', kills: 1 })]);
  const p = Stats.profile(list, new Map(), 'The Nurse', true);
  assert.deepEqual([p.role, p.matches, p.rest.escapes], ['survivor', 7, { rate: 0, of: 1 }]);
  assert.deepEqual(p.brings.map((b) => [b.name, b.share]), [['Deadlock', 1], ['Agitation', 0.5]]);
  assert.deepEqual(p.best.perk.map((r) => [r.name, r.escapes.of]), [['Lithe', 6]]);
});

test('your own challenge says what it is, and refuses what makes no sense', () => {
  const text = (wanted) => Stats.ownChallenge(wanted)?.text ?? null;
  assert.equal(text({ aim: 'escape', character: 'Dwight Fairfield', perks: [] }), 'Escape as Dwight Fairfield with no perks');
  assert.equal(text({ aim: 'boldness', amount: 6500, perks: ['Lithe', 'Kindred', 'Deja Vu'] }), 'Get 6,500 in Boldness with Lithe, Kindred and Deja Vu');
  assert.equal(text({ aim: 'kills', amount: 3 }), 'Kill at least three');
  assert.equal(text({ aim: 'fast', amount: 1 }), 'Kill all four within 1 minute');
  for (const bad of [null, {}, { aim: 'constructor' }, { aim: 'kills' }, { aim: 'kills', amount: 5 }, { aim: 'kills', amount: 1.5 }, { aim: 'escape', character: '' },
    { aim: 'escape', perks: ['a', 'b', 'c', 'd', 'e'] }, { aim: 'escape', perks: [3] }, { aim: 'escape', perks: 'Lithe' }]) assert.equal(text(bad), null);
  for (const [aim, { amount, start, most }] of Object.entries(Stats.AIMS)) if (amount) assert.ok(text({ aim, amount: start }) && start <= most, aim);
});

test('only games with the right character and perks are tries for your own challenge', () => {
  const taken = [{ id: 'own', time: 2 * HOUR, own: { aim: 'escape', amount: null, character: 'Dwight Fairfield', perks: [] } }, { id: 'own', time: 1, own: { aim: 'nonsense' } }];
  const dwight = { character: 'Dwight Fairfield', outcome: 'escaped' };
  const list = newestFirst([game(1, dwight), game(3, { ...dwight, perks: ['Lithe'] }), game(4, { outcome: 'escaped' }), game(5, { ...dwight, outcome: 'died' }), game(6, dwight), game(7, dwight),
    game(4.5, { character: null, source: 'screen' })]);
  const [progress, ...rest] = Stats.challengeProgress(list, taken);
  assert.deepEqual([progress.by.id, progress.games.map((m) => m.id), rest], ['6', ['5', '6'], []]);
  const [perks] = Stats.challengeProgress(list, [{ id: 'own', time: 0, own: { aim: 'escape', amount: null, character: null, perks: ['Lithe'] } }]);
  assert.deepEqual(perks.games.map((m) => m.id), ['3']);
  // Without a character or perks, a game off the screen is a try like any other.
  const [any] = Stats.challengeProgress([game(4.5, { character: null, source: 'screen' })], [{ id: 'own', time: 0, own: { aim: 'escape', amount: null, character: null, perks: null } }]);
  assert.equal(any.games.length, 1);
});

const events = [{ name: 'BLOODHUNT!', from: 2 * HOUR, until: 5 * HOUR }, { name: 'Bone, Chill', from: 4 * HOUR, until: 9 * HOUR }];

test('games get the events they were in as a note, once', () => {
  const list = [game(9), { ...game(4), note: 'with friends, bloodhunt!' }, game(2), game(1), game(3, { custom: true })];
  const next = noteEvents(list, events);
  assert.deepEqual(next.map((m) => m.note), [undefined, 'with friends, bloodhunt!, Bone Chill', 'BLOODHUNT!', undefined, undefined]);
  assert.equal(noteEvents(next, events), next);
  const without = setNote(next, '2', '');
  assert.equal(noteEvents(without, events), without); // Taken off by hand, so it stays off.
});

test('turning event notes off takes only those off', () => {
  const list = noteEvents([{ ...game(4), note: 'with friends' }, game(2), { ...game(1), note: 'BLOODHUNT!' }], events);
  const next = forgetEvents(list);
  assert.deepEqual(next.map((m) => [m.note, m.events]), [['with friends', undefined], [undefined, undefined], ['BLOODHUNT!', undefined]]);
  assert.equal(forgetEvents(next), next);
});

test('an event note survives when the stats site sends the game that was read off the screen', () => {
  const start = 3 * HOUR;
  const fromSite = { ...game(3, { scores: [{ name: 'Objectives', value: 1000 }] }), others: [] };
  const read = noteEvents(addScreenGame([], { time: start + 600000 + 5000, score: 1000, killer: false, paid: 2000 }), events);
  assert.equal(read[0].note, 'BLOODHUNT!');
  const off = setNote(read, read[0].id, '');
  const { matches } = merge(off, [], [fromSite]);
  assert.deepEqual([matches.length, matches[0].id, matches[0].events], [1, '3', ['BLOODHUNT!']]);
  assert.equal(noteEvents(matches, events), matches);
});

test('a backup remembers which events a game was noted for, and refuses nonsense there', () => {
  const [m] = noteEvents(addScreenGame([], { time: 3 * HOUR, score: 1000, killer: false, paid: 2000 }), events);
  const file = (games) => toBackup({ matches: games, gaps: [], balances: [], history: {} });
  assert.deepEqual(parseImport(file([m])).matches[0].events, ['BLOODHUNT!']);
  assert.throws(() => parseImport(file([{ ...m, events: [3] }])));
});

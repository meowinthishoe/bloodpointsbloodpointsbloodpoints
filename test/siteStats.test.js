'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { addToHistory, fromStatistics } = require('../src/siteStats');

const image = { path: 'x.png', alt: 'x' };
const meg = (games, rate) => ({
  character_id: 1, character_name: 'Meg Thomas', image, matches_played: games, matches_escaped: games * rate, escape_rate: rate, pick_rate: 1, hours_played_in_match: games / 5,
  emblems: [{ emblem_category: 'DBD_LightBringer', emblem_name: 'Lightbringer', emblem_quality: 'Gold', emblems_earned: 3 }],
});
const survivors = (games, rate, more = {}) => ({ totalMatchesPlayed: games, matchesEscaped: games * rate, escapeRate: rate, bpEarnedThroughMatch: games * 100, ...more });
const perk = (name, pick, rate) => ({ loadout_perk_id: name, loadout_perk_name: name, image, pick_rate: pick, escape_rate: rate });
const response = (period, month = {}) => ({ updatedAt: 1766485800000, data: { 'all-time': period, '30-days': month } });
// As the site really answers for all modes: only games, hours and bloodpoints, the rest 0.
const total = response({ global: { general: {}, survivors: survivors(110, 0, { totalHoursPlayed: 22 }), killers: { totalMatchesPlayed: 0 } }, characters: { survivors: [], killers: [] }, perks: {} });
const regular = {
  id: 'Regular', name: 'Regular', response: response({
    global: { survivors: survivors(80, 0.5, { survivorLongestChaseTimeInSeconds: 50, survivorTimesHooked: 100, emblems: { DBD_LightBringer: { Iridescent: 1, Gold: 3, None: 9 }, DBD_NewThing: { Bronze: 2 }, DBD_Empty: { None: 4 } } }) },
    characters: { survivors: [meg(80, 0.5)] }, perks: { survivors: [perk('Dead Hard', 0.5, 0.4), perk('Kindred', 0.1, 0.3)] },
  }),
};
const other = {
  id: 'Calamari', name: '2v8', response: response({
    global: { survivors: survivors(20, 0.25, { survivorLongestChaseTimeInSeconds: 70, emblems: { DBD_LightBringer: { Gold: 1 } } }) },
    characters: { survivors: [meg(20, 0.25)] }, perks: { survivors: [perk('Dead Hard', 0.25, 0.8), { loadout_class: 'Medic', image, pick_rate: 0.5, escape_rate: 0.2 }] },
  }),
};

test('all modes add up what each mode has, not the zeros of the total', () => {
  const { updated, games, modes } = fromStatistics({ total, modes: [regular, other] });
  assert.equal(updated, 1766485800000);
  assert.deepEqual(modes.map((m) => m.name), ['All modes', 'Regular', '2v8']);
  assert.equal(games.all.survivor, 110); // 10 more than the modes have
  const { totals, characters, perks, emblems } = modes[0].all.survivor;
  assert.deepEqual([totals.games, totals.escapes, totals.rate, totals.longestChase, totals.bloodpoints], [100, 45, 0.45, 70, 10000]);
  assert.equal(totals.hooked, null); // one mode left it out
  assert.deepEqual([characters.length, characters[0].games, characters[0].rate, characters[0].image, characters[0].hours, characters[0].pick], [1, 100, 0.45, 'x.png', 20, 1]);
  const [deadHard] = perks; // used in 40 and 5 games
  assert.equal(deadHard.pick, 0.45);
  assert.equal(deadHard.rate.toFixed(4), ((40 * 0.4 + 5 * 0.8) / 45).toFixed(4));
  assert.deepEqual(perks.map((p) => p.name), ['Dead Hard', 'Kindred', 'Medic']);
  assert.deepEqual(emblems, [{ name: 'Lightbringer', counts: [1, 4, 0, 0] }, { name: 'New Thing', counts: [0, 0, 0, 2] }]);
  assert.deepEqual([modes[0].all.killer, modes[0].month.survivor], [null, null]);
});

test('one mode stays as the site gives it, and a mode without games is left out', () => {
  const empty = { id: 'Cake', name: 'Cake', response: response({ global: { survivors: survivors(0, 0) } }) };
  const { modes } = fromStatistics({ total, modes: [regular, empty] });
  assert.deepEqual(modes.map((m) => m.id), ['all', 'Regular']);
  assert.deepEqual(modes[0].all, modes[1].all);
  assert.equal(modes[1].all.survivor.totals.rate, 0.5);
});

test('without any mode there is no escape rate, not 0%', () => {
  const { modes, games } = fromStatistics({ total, modes: [] });
  assert.equal(modes[0].all.survivor, null);
  assert.equal(games.all.survivor, 110);
});

test('killers use their own fields, and a split number counts for all skill levels', () => {
  const killers = { totalMatchesPlayed: 10, avgKillRate: { All: 0.6, High: 0.2 }, totalKills: 24, totalHits: 90 };
  const { modes } = fromStatistics({ total, modes: [{ id: 'Regular', response: response({}, { global: { killers } }) }] });
  const { killer, survivor } = modes[1].month;
  assert.equal(survivor, null);
  assert.deepEqual([killer.totals.rate, killer.totals.kills, killer.totals.hits, killer.characters, killer.perks, killer.emblems], [0.6, 24, 90, [], [], []]);
});

test('an unknown format is refused, so saved statistics are kept', () => {
  for (const bad of [null, {}, [], { data: [] }, { data: {} }, { data: { 'all-time': null } }, 'x']) {
    assert.throws(() => fromStatistics({ total: bad, modes: [] }), /format/);
    assert.throws(() => fromStatistics({ total, modes: [{ id: 'Regular', response: bad }] }), /format/);
  }
});

test('statistics are saved once for the day the site counted them', () => {
  const stats = fromStatistics({ total, modes: [regular, other] });
  const one = addToHistory({}, stats, 0);
  const [day] = Object.keys(one);
  assert.match(day, /^2025-12-2\d$/); // by the computer's time zone
  assert.equal(one[day].survivor.games, 100);
  assert.equal(addToHistory(one, stats, 0), one);
});

test('all-time without the last 30 days is what it was before them', () => {
  const period = (games, rate, more) => ({ global: { survivors: survivors(games, rate, { survivorLongestChaseTimeInSeconds: 60, avgTimesHooked: 2, ...more }), killers: { totalMatchesPlayed: games ? 5 : 0, avgKillRate: 0.5, totalKills: 10 } } });
  const make = (all, month) => fromStatistics({ total: response(all, month), modes: [{ id: 'Regular', response: response(all, month) }] });
  const stats = make(period(100, 0.4), { global: { survivors: survivors(20, 0.8, { survivorLongestChaseTimeInSeconds: 60, avgTimesHooked: 1 }) } });
  const history = addToHistory({}, stats, 0);
  const [before, now] = Object.keys(history).sort();
  assert.equal(Math.round((new Date(now) - new Date(before)) / 86400000), 30);
  const { survivor, killer } = history[before];
  assert.deepEqual([survivor.games, survivor.escapes, survivor.bloodpoints, survivor.longestChase], [80, 24, 8000, null]);
  assert.deepEqual([survivor.rate.toFixed(6), survivor.hookedAverage], ['0.300000', 2.25]);
  assert.deepEqual([killer.games, killer.kills, killer.rate], [5, 10, 0.5]); // not played in those 30 days
  assert.equal(addToHistory(history, stats, 0), history);
  // What was saved on the day itself is better.
  assert.equal(addToHistory({ [before]: history[now] }, stats, 0)[before], history[now]);
  // Everything was played in the last 30 days, or the site gives no such numbers.
  for (const month of [period(100, 0.4), {}]) assert.deepEqual(Object.keys(addToHistory({}, make(period(100, 0.4), month), 0)), [now]);
});

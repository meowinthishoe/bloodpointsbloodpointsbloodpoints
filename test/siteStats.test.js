'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fromStatistics } = require('../src/siteStats');

const image = { path: 'x.png', alt: 'x' };
const meg = {
  character_id: 1, character_name: 'Meg Thomas', image, hours_played_in_match: 20.5, pick_rate: 0.4, escape_rate: 0.45, matches_played: 100, matches_escaped: 45,
  emblems: [{ emblem_category: 'DBD_LightBringer', emblem_name: 'Lightbringer', emblem_quality: 'Gold', emblems_earned: 3 }],
};
const response = () => ({
  updatedAt: 1766485800000,
  data: {
    'all-time': {
      global: {
        general: { totalMatchesPlayed: 150, totalHoursPlayed: 30 },
        survivors: { totalMatchesPlayed: 100, matchesEscaped: 45, escapeRate: 0.45, emblems: { DBD_LightBringer: { Iridescent: 1, Gold: 3, None: 9 }, DBD_NewThing: { Bronze: 2 }, DBD_Empty: { None: 4 } } },
        killers: {},
      },
      characters: { survivors: [meg], killers: [] },
      perks: { survivors: [{ loadout_perk_id: 'p', loadout_perk_name: 'Dead Hard', image, pick_rate: 0.5, escape_rate: 0.41 }] },
    },
    '30-days': { global: { general: {}, survivors: {}, killers: {} }, characters: {}, perks: {} },
    'match-categories': [{ name: 'Regular', stats: true }],
  },
});

test('statistics keep what the site counted, for each role that was played', () => {
  const s = fromStatistics(response());
  assert.equal(s.updated, 1766485800000);
  assert.deepEqual([s.all.games, s.all.hours, s.all.killer, s.month], [150, 30, null, null]);
  const { totals, characters, perks, emblems } = s.all.survivor;
  assert.deepEqual([totals.games, totals.escapes, totals.rate], [100, 45, 0.45]);
  assert.deepEqual([characters[0].name, characters[0].image, characters[0].games, characters[0].rate, characters[0].hours], ['Meg Thomas', 'x.png', 100, 0.45, 20.5]);
  assert.deepEqual(perks, [{ name: 'Dead Hard', image: 'x.png', pick: 0.5, rate: 0.41 }]);
  assert.deepEqual(emblems, [{ name: 'Lightbringer', counts: [1, 3, 0, 0] }, { name: 'New Thing', counts: [0, 0, 0, 2] }]);
});

test('a number the site left out is unknown, not 0', () => {
  const { totals, characters } = fromStatistics(response()).all.survivor;
  assert.equal(totals.hooked, null);
  assert.equal(characters[0].chases, null);
});

test('killers use their own fields, and a split number counts for all skill levels', () => {
  const r = response();
  r.data['30-days'] = { global: { killers: { totalMatchesPlayed: 10, avgKillRate: { All: 0.6, High: 0.2 }, totalKills: 24, totalHits: 90 } } };
  const { killer, survivor } = fromStatistics(r).month;
  assert.equal(survivor, null);
  assert.deepEqual([killer.totals.rate, killer.totals.kills, killer.totals.hits, killer.characters, killer.perks, killer.emblems], [0.6, 24, 90, [], [], []]);
});

test('an unknown format is refused, so saved statistics are kept', () => {
  for (const bad of [null, {}, [], { data: [] }, { data: {} }, { data: { 'all-time': null } }, 'x']) assert.throws(() => fromStatistics(bad), /format/);
});

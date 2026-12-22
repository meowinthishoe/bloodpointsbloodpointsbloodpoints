'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseImport } = require('../src/import');
const { fromResponse, merge } = require('../src/matches');

const HEAD = '\tObj Brut\tSurv Dev\tAlt Hunt\tBold Sac\t\tBP\t\tMatch\n';
// Laid out as Chrome copies a page rendered by the userscript.
const PAGE = `Home Stats\nMatch History\nJan 2, 12:05 AM${HEAD}+\n8,000\t7,000\t9,000\t3,000\t\t27,000\t\t10:07\n`
  + '+\n10,000\t9,000\t8,000\t7,000\t\t34,000\t\t10:07\nMap A\n0.1M\nBP / hour\n14:32\nbetween matches\n'
  + `Dec 31, 7:08\u202fPM - Custom Match${HEAD}+\n1.000\t2.000\t3\u202f000\t0\t\t6.000\t\t-\nUnknown Map\n`
  + `Dec 30, 12:00 PM${HEAD}+\n0\t0\t0\t0\t\t0\t\t0:00\nMap B\nfooter`;
const now = new Date(2027, 0, 2, 9).getTime();
const at = (...a) => new Date(...a).getTime();
const raw = (time, bp) => ({ matchStat: { matchStartTime: time / 1000, map: { name: 'Map A' } }, playerStat: { playerRole: 'VE_Camper', bloodpointsEarned: bp, playerTimeInMatch: 607 } });

test('reads your row, the year and the map from a copied page', () => {
  const [a, b, c] = parseImport(PAGE, now);
  assert.deepEqual([a.time, a.bloodpoints, a.me.seconds, a.map], [at(2027, 0, 2, 0, 5), 27000, 607, 'Map A']);
  assert.deepEqual([b.time, b.bloodpoints, b.custom, b.me.seconds, b.map], [at(2026, 11, 31, 19, 8), 6000, true, null, null]);
  assert.deepEqual(b.me.scores.map((s) => s.value), [1000, 2000, 3000, 0]);
  assert.deepEqual([c.time, c.bloodpoints], [at(2026, 11, 30, 12, 0), null]);
});

test('reads the page when the site shows dates in capitals', () => {
  const page = PAGE.replace(/^(Jan|Dec).*$/gm, (l) => l.toUpperCase());
  assert.deepEqual(parseImport(page, now), parseImport(PAGE, now));
});

test('pasted and synced copies of a game count once, keeping the detailed one', () => {
  const pasted = parseImport(PAGE, now);
  const synced = fromResponse([raw(at(2027, 0, 2, 0, 5, 42), 27000)]);
  const a = merge(merge([], [], pasted).matches, [], synced);
  assert.deepEqual([a.added, a.matches.length, a.matches[0].approx, a.gaps.length], [0, 3, undefined, 0]);
  const b = merge(synced, [], pasted);
  assert.deepEqual([b.added, b.matches.length, b.matches[0].me.role], [2, 3, 'survivor']);
});

test('reads the page cache and the raw response', () => {
  const list = [raw(at(2027, 0, 1), 5)];
  const cache = { clientState: { queries: [{ queryKey: ['user'], state: { data: 1 } }, { queryKey: ['stats.match-history', 'x'], state: { data: list } }] } };
  assert.equal(parseImport(JSON.stringify(cache))[0].bloodpoints, 5);
  assert.equal(parseImport(JSON.stringify(list))[0].bloodpoints, 5);
});

test('refuses what it cannot read instead of guessing', () => {
  assert.throws(() => parseImport('hello'), /No games found/);
  assert.throws(() => parseImport(''), /No games found/);
  assert.throws(() => parseImport('[{"a":'), /cut off/);
  assert.throws(() => parseImport('{"clientState":{"queries":[]}}'), /Open Match History/);
  assert.throws(() => parseImport(`Dec 30, 12:00 PM${HEAD}nothing`, now), /Could not read/);
});

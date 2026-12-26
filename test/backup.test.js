'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { addScreenGame, brief, fromResponse, merge, noteSession, restore } = require('../src/matches');
const { parseImport } = require('../src/import');
const { toBackup, toCsv } = require('../src/export');
const { createStore } = require('../src/store');

const START = 1760000000;
const perk = { name: 'Dead Hard', image: { path: 'images/perks/dead-hard.png' } };
/** A game as the site sends it, `n` hours after START. Its four scores add up to `score`. */
const raw = (n, bloodpoints, score = 0) => ({
  matchStat: { matchStartTime: START + n * 3600, map: { name: 'Coal Tower, "Autohaven"', image: { path: 'maps/coal.png' } } },
  playerStat: {
    playerRole: 'VE_Camper', characterName: { name: 'Meg Thomas' }, bloodpointsEarned: bloodpoints, playerTimeInMatch: 600,
    postGameStat: { DBD_CamperScoreCat_Objectives: score, DBD_CamperScoreCat_Survival: 0, DBD_CamperScoreCat_Altruism: 0, DBD_CamperScoreCat_Boldness: 0 },
    characterLoadout: { perks: [perk] },
  },
  opponentStat: [{ playerRole: 'VE_Slasher', characterLoadout: { perks: [perk] } }],
});
const site = (...games) => fromResponse(games.map((g) => raw(...g))).sort((a, b) => b.time - a.time);
const ids = (matches) => matches.map((m) => m.id);

test('a backup restores everything on an empty computer', () => {
  const matches = addScreenGame(site([1, 100], [2, 200]), { time: (START + 9 * 3600) * 1000, score: 50, killer: true, paid: 75 });
  const gaps = [{ from: 1, to: 2 }];
  const result = restore([], [], parseImport(toBackup({ matches, gaps, historyUrl: 'https://secret' })));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), JSON.parse(JSON.stringify({ matches, gaps, added: 3 })));
  assert.ok(!toBackup({ matches, gaps, historyUrl: 'https://secret' }).includes('secret'));
});

test('restoring twice, or an older backup, changes nothing', () => {
  const now = site([1, 100], [2, 200], [3, 300]);
  for (const backup of [now, now.slice(1), now.slice(0, 1)]) {
    const result = restore(now, [], { matches: backup, gaps: [] });
    assert.deepEqual(ids(result.matches), ids(now));
    assert.deepEqual([result.added, result.gaps], [0, []]);
  }
});

test('a hole between a backup and the games already here is noted', () => {
  const [old, recent] = [site([1, 100], [2, 200]), site([50, 500], [51, 510])];
  for (const [here, backup] of [[recent, old], [old, recent]]) {
    const result = restore(here, [], { matches: backup, gaps: [] });
    assert.deepEqual(ids(result.matches), ids([...recent, ...old]));
    assert.deepEqual([result.added, result.gaps], [2, [{ from: old[0].time, to: recent[1].time }]]);
  }
});

test('a scoreboard reading in one copy never doubles the same game in the other', () => {
  const read = { time: (START + 3600 + 700) * 1000, score: 90, killer: false, paid: 100 };
  const loose = addScreenGame([], read);
  const paired = addScreenGame(site([1, 100, 90], [2, 200, 5]), read);
  assert.equal(paired.length, 2);
  for (const [here, backup] of [[loose, paired], [paired, loose]]) {
    const { matches } = restore(here, [], { matches: backup, gaps: [] });
    assert.deepEqual(ids(matches), ids(paired));
    assert.equal(matches[1].screen.score, 90);
  }
});

test('a damaged backup is refused whole', () => {
  const matches = site([1, 100]);
  for (const bad of [{ ...matches[0], me: null }, { ...matches[0], time: 'x' }, { ...matches[0], others: [{}] }, null]) {
    assert.throws(() => parseImport(JSON.stringify({ matches: [...matches, bad], gaps: [] })), /damaged/);
  }
  assert.throws(() => parseImport('{"matches":[]}'), /no games/);
});

test('the spreadsheet has one line per game and keeps unknown values empty', () => {
  const lines = toCsv(site([1, 100], [2, null])).split('\r\n');
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^\ufeffTime,Role,Character,Map,/);
  assert.match(lines[1], /,survivor,Meg Thomas,"Coal Tower, ""Autohaven""",,,600,0,/);
  assert.match(lines[2], /,100,600,0,0,0,0,no,stats site,,,,Dead Hard,,,$/);
  const nurse = { playerRole: 'VE_Slasher', characterName: { name: 'The Nurse' } };
  const [faced] = fromResponse([{ ...raw(1, 100), opponentStat: [nurse] }]);
  assert.match(toCsv([faced]).split('\r\n')[1], /,stats site,,The Nurse,,Dead Hard,,,$/);
});

test('a sync with nothing new leaves the saved list as it is', () => {
  const now = site([1, 100], [2, 200]);
  assert.equal(merge(now, [], site([1, 100], [2, 200])).matches, now);
  const later = merge(now, [], site([1, 100], [2, 250]));
  assert.notEqual(later.matches, now);
  assert.equal(later.matches[0].bloodpoints, 250);
  assert.equal(later.added, 0);
});

test('games share their perks in memory, and the file stays the same', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bpt-'));
  try {
    const file = path.join(dir, 'matches.json');
    const matches = site([1, 100], [2, 200]);
    createStore(file).update({ matches });
    const text = fs.readFileSync(file, 'utf8');
    const store = createStore(file);
    const [a, b] = store.get().matches;
    assert.deepEqual([a, b], matches);
    assert.equal(a.me.perks[0], b.others[0].perks[0]);
    store.update({});
    assert.equal(fs.readFileSync(file, 'utf8'), text);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test('the window gets what it lists, without other players', () => {
  const [m] = JSON.parse(JSON.stringify(site([1, 100]).map(brief)));
  assert.deepEqual(Object.keys(m), ['id', 'time', 'map', 'mapImage', 'custom', 'bloodpoints', 'kills', 'escaped', 'faced', 'against', 'lobby', 'play', 'me']);
  assert.deepEqual(Object.keys(m.me), ['role', 'character', 'status', 'seconds', 'scores', 'perks', 'offering', 'power', 'addOns', 'outcome']);
});

test('a note goes on a whole session and comes off again, next to what was there', () => {
  const list = site([1, 100], [1.5, 200], [2, 300], [9, 400]).map((m) => (m.bloodpoints === 200 ? { ...m, note: '2x event, With friends' } : m));
  const notes = (l) => l.map((m) => m.note || '');
  const id = list.find((m) => m.bloodpoints === 300).id;
  const on = noteSession(list, id, 'with friends, late');
  assert.deepEqual(notes(on), ['', 'with friends, late', '2x event, With friends, late', 'with friends, late']);
  assert.deepEqual(notes(noteSession(on, id, 'WITH FRIENDS, late', true)), ['', '', '2x event', '']);
  assert.equal(noteSession(list, id, ' , '), list);
  // One that would get too long stays as it is, not cut off.
  const long = list.map((m) => ({ ...m, note: 'x'.repeat(195) }));
  assert.deepEqual(notes(noteSession(long, id, 'friends')), notes(long));
});

test('a game knows your place and how many teammates escaped, or that it is unknown', () => {
  const p = (role, score, status) => ({ role, scores: [{ value: score }], status: status && { name: status }, perks: [], addOns: [], seconds: 1 });
  const lobby = (...others) => brief({ id: '1', time: 1, me: p('survivor', 50, 'ESCAPED'), others }).lobby;
  const killer = p('killer', 9, 'KILLER');
  assert.deepEqual(lobby(killer, p('survivor', 80, 'ESCAPED'), p('survivor', 50, 'SACRIFICED'), p('survivor', 10, 'ESCAPED')), { place: 2, escaped: 2 });
  assert.deepEqual(lobby(killer, p('survivor', null, 'ESCAPED'), p('survivor', 5, null), p('survivor', 1, 'ESCAPED')), { place: null, escaped: null });
  assert.equal(lobby(killer, p('survivor', 80, 'ESCAPED')), null);
});

test('a backup has the statistics over time, and a damaged one is refused', () => {
  const history = { '2026-12-24': { survivor: { games: 5, rate: null }, killer: null } };
  const matches = site([1, 100]);
  assert.deepEqual(parseImport(toBackup({ matches, gaps: [], history })).history, history);
  assert.deepEqual(parseImport(toBackup({ matches, gaps: [] })).history, {});
  for (const bad of [{ x: {} }, { '2026-12-24': { survivor: { games: 'many' }, killer: null } }, []]) {
    assert.throws(() => parseImport(toBackup({ matches, gaps: [], history: bad })), /damaged/);
  }
});

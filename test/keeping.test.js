'use strict';
// Automatic backups, notes, balances and noticing the end of a session.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBackups, latestBackup, outdated, saveBackup } = require('../src/backup');
const { addBalance, mergeBalances } = require('../src/balance');
const { addScreenGame, brief, fromResponse, merge, noteLatest, removeGame, restore, setNote } = require('../src/matches');
const { parseImport } = require('../src/import');
const { toBackup } = require('../src/export');
const { createPayout } = require('../src/payout');
const { createSitting, sessionText } = require('../src/session');
const { createStore, BALANCES } = require('../src/store');

const START = 1760000000;
const ended = (name, path_) => ({ playerRole: 'VE_Camper', playerStatus: { name, image: path_ && { path: path_ } } });
const raw = (n, extra = {}) => ({
  matchStat: { matchStartTime: START + n * 3600 },
  playerStat: { playerRole: 'VE_Camper', bloodpointsEarned: 100 * n, playerTimeInMatch: 600, ...extra.me },
  opponentStat: extra.others || [],
});
const site = (...hours) => fromResponse(hours.map((n) => raw(n))).sort((a, b) => b.time - a.time);

function inFolder(run) {
  return async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bpt-'));
    try { await run(dir); } finally { fs.rmSync(dir, { recursive: true }); }
  };
}
const many = (n) => site(...Array.from({ length: n }, (_, i) => i + 1));

test('backups keep the newest ten and one for each of twelve months', () => {
  const name = (d) => `Bloodpoint Tracker backup ${d}.json`;
  const days = Array.from({ length: 500 }, (_, i) => new Date(Date.UTC(2026, 11, 23 - i)).toISOString().slice(0, 10));
  const gone = new Set(outdated([...days.map(name), 'my own file.json', 'Bloodpoint Tracker backup 2020-01-01 (copy).json']));
  const kept = days.filter((d) => !gone.has(name(d)));
  assert.deepEqual(kept.slice(0, 11), [...days.slice(0, 10), '2026-11-30']);
  assert.equal(kept.length, 21);
  assert.equal(kept.at(-1), '2026-01-31');
  assert.equal(gone.size, 479);
});

test('a backup is one file per day that Import can read', inFolder(async (dir) => {
  const folder = path.join(dir, 'new', 'folder');
  const day = new Date(2026, 11, 23);
  await saveBackup(folder, 'old', day);
  await saveBackup(folder, toBackup({ matches: many(2), gaps: [], balances: [{ time: 1, value: 2 }] }), day);
  assert.deepEqual(fs.readdirSync(folder), ['Bloodpoint Tracker backup 2026-12-23.json']);
  const { file } = await latestBackup(folder);
  const read = parseImport(fs.readFileSync(file, 'utf8'));
  assert.equal(read.matches.length, 2);
  assert.deepEqual(read.balances, [{ time: 1, value: 2 }]);
}));

test('a backup with more games than the app is offered, never replaced', inFolder(async (dir) => {
  await createBackups().run(dir, { matches: many(20), gaps: [], balances: [] });
  const { file } = await latestBackup(dir);
  const before = fs.readFileSync(file, 'utf8');
  const b = createBackups();
  for (const matches of [[], many(3)]) {
    await b.run(dir, { matches, gaps: [], balances: [] });
    assert.equal(b.state().behind.count, 20);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
  }
  await b.run(dir, { matches: many(21), gaps: [], balances: [] });
  assert.equal(b.state().behind, null);
  assert.equal(parseImport(fs.readFileSync(file, 'utf8')).matches.length, 21);
}));

test('backups skip an empty or unchanged history and report a folder that fails', inFolder(async (dir) => {
  const b = createBackups();
  await b.run(dir, { matches: [], gaps: [], balances: [] });
  assert.deepEqual(fs.readdirSync(dir), []);
  const [matches, balances] = [many(2), []];
  await b.run(dir, { matches, gaps: [], balances });
  const { file } = await latestBackup(dir);
  const { mtimeMs } = fs.statSync(file);
  await new Promise((r) => { setTimeout(r, 20); });
  await b.run(dir, { matches, gaps: [], balances });
  assert.equal(fs.statSync(file).mtimeMs, mtimeMs);
  await b.run(path.join(file, 'not a folder'), { matches, gaps: [], balances });
  assert.ok(b.state().error);
  await b.run(dir, { matches, gaps: [], balances });
  assert.equal(b.state().error, null);
}));

test('a note survives a sync, pairing with the site and an older backup', () => {
  const older = site(1, 2);
  const noted = setNote(older, older[0].id, '  2x event ');
  assert.equal(noted[0].note, '2x event');
  assert.equal(setNote(noted, noted[0].id, '2x event'), noted);
  assert.equal(setNote(noted, 'gone', 'x'), noted);
  assert.ok(!('note' in setNote(noted, noted[0].id, ' ')[0]));
  assert.equal(merge(noted, [], site(1, 2)).matches, noted);
  const changed = fromResponse([raw(2, { me: { bloodpointsEarned: 999 } })]);
  assert.deepEqual([merge(noted, [], changed).matches[0]].map((m) => [m.bloodpoints, m.note]), [[999, '2x event']]);

  const read = { time: (START + 3600 + 660) * 1000, score: 90, killer: false, paid: 100 };
  const screen = setNote(addScreenGame([], read), `s${read.time}`, 'with friends');
  assert.equal(addScreenGame(screen, { ...read, paid: 110 })[0].note, 'with friends');
  const [synced] = merge(screen, [], site(1)).matches;
  assert.deepEqual([synced.source, synced.note], [undefined, 'with friends']);

  const other = setNote(older, older[0].id, 'before');
  assert.equal(restore(noted, [], { matches: other, gaps: [] }).matches[0].note, '2x event');
  assert.equal(restore(older, [], { matches: other, gaps: [] }).matches[0].note, 'before');
  assert.throws(() => parseImport(JSON.stringify({ matches: [{ ...older[0], note: {} }] })), /damaged/);
});

test('results are read from the name or icon, and unclear ones stay unknown', () => {
  const mine = (...status) => brief(fromResponse([raw(1, { me: ended(...status) })])[0]).me.outcome;
  assert.deepEqual([mine('ESCAPED'), mine('Sacrificed'), mine('DISCONNECTED'), mine('Entkommen', 'images/status/icon_escaped.png'), mine('???', 'deadbydaylight/x.png')],
    ['escaped', 'died', 'left', 'escaped', null]);
  const asKiller = (...names) => brief(fromResponse([raw(1, { me: { playerRole: 'VE_Slasher' }, others: names.map((n) => ended(n)) })])[0]).kills;
  assert.deepEqual([asKiller('SACRIFICED', 'KILLED', 'ESCAPED', 'DISCONNECTED'), asKiller('SACRIFICED', 'KILLED', 'ESCAPED', '???'), asKiller('KILLED')], [2, null, null]);
  const nurse = { playerRole: 'VE_Slasher', characterName: { name: 'The Nurse' } };
  assert.equal(brief(fromResponse([raw(1, { others: [nurse] })])[0]).faced.name, 'The Nurse');
  assert.equal(brief(fromResponse([raw(1, { others: [nurse, nurse] })])[0]).faced, null);
});

test('balances keep every turn but not each step', () => {
  const at = (h, value, d = 1) => ({ time: new Date(2026, 11, d, h).getTime(), value });
  const values = (list) => list.reduce(addBalance, []).map((b) => b.value);
  assert.deepEqual(values([at(1, 900), at(2, 900), at(3, 800), at(4, 700), at(5, 600), at(6, 650)]), [900, 600, 650]);
  // The last reading of a day stays, so each day adds up on its own.
  assert.deepEqual(values([at(1, 900), at(23, 800), at(1, 700, 2)]), [900, 800, 700]);
  assert.deepEqual(mergeBalances([at(1, 1), at(3, 3)], [at(2, 2), at(3, 3)]).map((b) => b.value), [1, 2, 3]);
  const seen = [];
  const p = createPayout(() => {}, (b) => seen.push(b.value));
  [5, 5, 5, 7, 6, 6].forEach((balance, i) => p.see({ time: i * 3000, score: null, killer: null, balance }));
  assert.deepEqual(seen, [5, 6]);
});

test('a session is over five minutes after the game closed, once', () => {
  const stops = [];
  const s = createSitting((since) => stops.push(since));
  const see = (open, minute) => s.see(open, minute * 60000);
  see(false, 0); see(true, 1); see(true, 50); see(false, 51); see(true, 53); see(false, 57); see(false, 58); see(false, 90);
  assert.deepEqual(stops, [60000]);
  see(true, 100); s.forget(); see(false, 200);
  assert.equal(stops.length, 1);
});

test('the session message leaves out what it does not know', () => {
  assert.equal(sessionText({ matches: 7, total: 412000, ms: 130 * 60000, best: { bloodpoints: 91000 } }).replace(/[^\d\w ]/g, ''), '7 games 412000 BP 2h 10m best game 91000');
  assert.equal(sessionText({ matches: 1, total: null, ms: null, best: null }), '1 game');
});

test('balances have their own file, and damage to it is set aside', inFolder((dir) => {
  const file = path.join(dir, 'balances.json');
  createStore(file, BALANCES).update({ balances: [{ time: 1, value: 2 }] });
  assert.deepEqual(createStore(file, BALANCES).get().balances, [{ time: 1, value: 2 }]);
  fs.writeFileSync(file, '{"balances":5}');
  assert.deepEqual(createStore(file, BALANCES).get().balances, []);
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('unreadable')));
}));

test('the hotkey\'s note goes on the session that is going on, and on games it did not see before', () => {
  const MIN = 60000;
  const read = (list, minute) => addScreenGame(list, { time: minute * MIN, score: 20000 + minute, killer: false, paid: null });
  const notes = (list) => list.map((m) => m.note || '');
  let list = read(read(read([], 1), 200), 220);
  list = setNote(list, `s${220 * MIN}`, 'With Friends, cake');
  let next = noteLatest(list, 'with friends', 230 * MIN);
  assert.deepEqual(notes(next), ['With Friends, cake', 'with friends', '']);
  // One that was taken off by hand stays off, and a new game gets it.
  const known = new Set(next.map((m) => m.id));
  next = noteLatest(read(setNote(next, `s${200 * MIN}`, ''), 240), 'with friends', 230 * MIN, known);
  assert.deepEqual(notes(next), ['with friends', 'With Friends, cake', '', '']);
  // Pressed before the first game of a new session: the old one is left alone.
  assert.equal(noteLatest(list, 'x', 400 * MIN), list);
  assert.deepEqual(notes(noteLatest(read(list, 420), 'x', 400 * MIN)), ['x', 'With Friends, cake', '', '']);
  assert.equal(noteLatest([], 'x', 0).length, 0);
});

test('only a game that the stats site would not bring back can be removed', () => {
  const [read] = addScreenGame([], { time: START * 1000, score: 20000, killer: false, paid: null });
  const pasted = { ...read, id: '~1', source: undefined, approx: true };
  const [synced] = site(5);
  const all = [synced, read, pasted];
  assert.deepEqual(removeGame(all, read.id), [synced, pasted]);
  assert.deepEqual(removeGame(all, pasted.id), [synced, read]);
  assert.equal(removeGame(all, synced.id), all);
  assert.equal(removeGame(all, 'unknown'), all);
});

test('saving waits for a file that another program holds for a moment', inFolder(async (dir) => {
  const file = path.join(dir, 'balances.json');
  const store = createStore(file, BALANCES);
  const { renameSync } = fs;
  const failing = (times, code) => {
    let left = times;
    fs.renameSync = (...args) => {
      if (left > 0) { left -= 1; throw Object.assign(new Error(code), { code }); }
      return renameSync(...args);
    };
  };
  try {
    failing(3, 'EPERM');
    store.update({ balances: [{ time: 1, value: 2 }] });
    assert.deepEqual(createStore(file, BALANCES).get().balances, [{ time: 1, value: 2 }]);
    failing(Infinity, 'EBUSY');
    assert.throws(() => store.update({ balances: [] }), /EBUSY/);
    failing(1, 'ENOSPC');
    assert.throws(() => store.update({ balances: [] }), /ENOSPC/);
  } finally {
    fs.renameSync = renameSync;
  }
  assert.deepEqual(store.get().balances, [{ time: 1, value: 2 }]);
}));

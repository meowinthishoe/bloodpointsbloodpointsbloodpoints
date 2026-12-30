'use strict';
// Tracking more than one account.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MOST, createAccounts } = require('../src/accounts');
const { addScreenGame, fromResponse, isSameAccount, merge, takeScreenGames } = require('../src/matches');
const { createStore, BALANCES, SITE_STATS } = require('../src/store');
const { sessionMessage } = require('../src/webhook');

const START = 1760000000;
const raw = (n, me = {}) => ({
  matchStat: { matchStartTime: START + n * 3600 },
  playerStat: {
    playerRole: 'VE_Camper', characterName: { name: 'Vee Boonyasak' }, bloodpointsEarned: 30000 + n, playerTimeInMatch: 600,
    postGameStat: { DBD_CamperScoreCat_Objectives: 5000, DBD_CamperScoreCat_Survival: 6000, DBD_CamperScoreCat_Altruism: 7000, DBD_CamperScoreCat_Boldness: n }, ...me,
  },
  opponentStat: [],
});
const site = (...hours) => fromResponse(hours.map((n) => raw(n))).sort((a, b) => b.time - a.time);
const endOf = (n) => (START + n * 3600 + 600) * 1000;
/** The game of that hour as the scoreboard has it. */
const read = (n) => ({ time: endOf(n) + 20000, score: 18000 + n, killer: false, paid: null });

function inFolder(run) {
  return () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bpt-'));
    const start = () => createAccounts({
      folder: path.join(dir, 'accounts'),
      main: { games: createStore(path.join(dir, 'matches.json')), balances: createStore(path.join(dir, 'balances.json'), BALANCES), siteStats: createStore(path.join(dir, 'statistics.json'), SITE_STATS) },
    });
    try { run(start, dir); } finally { fs.rmSync(dir, { recursive: true }); }
  };
}

test('only the first account counts until the option is on', inFolder((start, dir) => {
  const accounts = start();
  accounts.games.update({ matches: site(1) });
  assert.equal(accounts.isOn(), false);
  assert.equal(accounts.add(), null);
  assert.deepEqual(accounts.all().map((a) => a.id), [1]);
  assert.equal(accounts.active().partition, 'persist:dbd-stats'); // the sign-in from before
  assert.equal(fs.existsSync(path.join(dir, 'accounts')), false);
}));

test('each account keeps its own games and goals, and they share the settings', inFolder((start) => {
  let accounts = start();
  accounts.games.update({ accountsOn: true, matches: site(1), goals: { day: 5, week: null, once: null } });
  const second = accounts.add();
  assert.equal(accounts.active(), second);
  assert.notEqual(second.partition, accounts.all()[0].partition);
  assert.deepEqual(accounts.games.get().matches, []);
  assert.equal(accounts.games.get().goals.day, null);
  accounts.games.update({ matches: site(2, 3), sessionBreak: 60, lastSync: 7 });
  accounts.balances.update({ balances: [{ time: 1, value: 2 }] });
  accounts.rename(second.id, '  My   alt ');
  accounts.rename(second.id, '   '); // stays as it was

  accounts = start();
  assert.deepEqual(accounts.all().map((a) => a.name), ['Main account', 'My alt']);
  assert.equal(accounts.games.get().matches.length, 2);
  assert.equal(accounts.select(1), true);
  assert.equal(accounts.select(1), false);
  assert.equal(accounts.select(99), false);
  assert.equal(accounts.games.get().matches.length, 1);
  assert.equal(accounts.games.get().goals.day, 5);
  assert.equal(accounts.games.get().sessionBreak, 60);
  assert.equal(accounts.games.get().lastSync, null);
  assert.deepEqual(accounts.balances.get().balances, []);

  // Off and on again, the other one is still there.
  accounts.select(second.id);
  accounts.games.update({ accountsOn: false, account: 1 });
  assert.equal(accounts.games.get().matches.length, 1);
  assert.equal(accounts.all().length, 1);
  accounts.games.update({ accountsOn: true });
  assert.equal(accounts.all()[1].games.get().matches.length, 2);
}));

test('ten accounts is the most, and a number is never used twice', inFolder((start, dir) => {
  const accounts = start();
  accounts.games.update({ accountsOn: true });
  while (accounts.add());
  assert.equal(MOST, 10);
  assert.equal(accounts.all().length, 10);
  assert.equal(accounts.isFull(), true);
  accounts.remove(1); // The first one stays.
  accounts.remove(10);
  assert.equal(accounts.active().id, 1);
  assert.equal(accounts.all().length, 9);
  assert.equal(fs.existsSync(path.join(dir, 'accounts', '10')), false);
  assert.equal(accounts.add().id, 11);
}));

test('a scoreboard game moves to the account it was played on', () => {
  const wrong = [read(5), read(6)].reduce((list, game) => addScreenGame(list, game), site(1));
  const noted = wrong.map((m) => (m.id === `s${read(5).time}` ? { ...m, note: 'with friends' } : m));
  const taken = takeScreenGames(site(4, 5), noted);
  assert.deepEqual(taken.others.map((m) => m.id), [`s${read(6).time}`, site(1)[0].id]);
  assert.equal(taken.matches.length, 2);
  assert.equal(taken.matches[0].note, 'with friends');
  assert.equal(taken.matches[0].screen.score, 18005);
  assert.equal(taken.matches[1].screen, undefined);
  // One with another score stays, however close it is in time.
  assert.equal(takeScreenGames(site(5), addScreenGame([], { ...read(5), score: 12345 })), null);
  assert.equal(takeScreenGames(site(5), site(5)), null);
});

test('one Behaviour account is not tracked twice', () => {
  const listed = site(1, 2, 3);
  const other = { matches: merge([], [], listed).matches, siteList: { count: 3, newest: listed[0].time } };
  assert.equal(isSameAccount([], other, site(2, 3, 4)), true);
  assert.equal(isSameAccount(listed, other, site(2, 3, 4)), false); // It had them already.
  assert.equal(isSameAccount([], other, site(7, 8)), false);
  // A friend in the same match.
  assert.equal(isSameAccount([], other, fromResponse([raw(3, { bloodpointsEarned: 12 })])), false);
  // The other one has old games of this account, from when the app had only one.
  assert.equal(isSameAccount([], { ...other, siteList: { count: 1, newest: listed[0].time } }, site(1, 2)), false);
});

test('the post about a session names the account when there are more', () => {
  const session = { matches: 1, total: 5, average: 5, perHour: null, best: null, escapes: { of: 0 }, kills: { of: 0 }, roles: [], today: { matches: 1 }, end: 1, ms: null };
  assert.equal(sessionMessage({ ...session, account: null }).embeds[0].title, 'Your Dead by Daylight session');
  assert.equal(sessionMessage({ ...session, account: 'My alt' }).embeds[0].title, 'Your Dead by Daylight session on My alt');
});

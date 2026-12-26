'use strict';
// Your Discord profile, and the message after a session.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

// Outside Electron, require('electron') gives the path of its program.
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? {} : load(name, ...rest));
const { DEFAULT_PARTS, LOGOS, PARTS, activityOf, breakUntil, createPhase } = require('../src/presence');
Module._load = load;
const { createDiscord, pack, pipes, unpack } = require('../src/discord');
const { createWebhook, prestigeMessage, prestigeText, sessionMessage, webhookOf } = require('../src/webhook');
const { addScreenGame, brief } = require('../src/matches');
const { createSitting } = require('../src/session');
const Stats = require('../src/stats');
const { createStore, WEBHOOK } = require('../src/store');

const SEC = 1000;
const MIN = 60 * SEC;
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bpt-'));

/** Waits until `test` gives something. */
async function until(check) {
  for (let i = 0; i < 200; i += 1) {
    if (check()) return;
    await new Promise((r) => { setTimeout(r, 10); });
  }
  throw new Error('It took too long');
}

/** A stand-in for the Discord app. `answer(socket, op, data)` hears each message. */
async function fakeDiscord(answer) {
  const dir = folder();
  const address = process.platform === 'win32' ? `\\\\?\\pipe\\bpt-${process.pid}-${Math.random()}` : path.join(dir, 'ipc');
  const got = [];
  const sockets = [];
  const server = net.createServer((s) => {
    sockets.push(s);
    s.on('error', () => {});
    s.on('data', unpack((op, data) => { got.push([op, data]); answer(s, op, data); }));
  });
  await new Promise((r) => { server.listen(address, r); });
  return { address, got, sockets, close() { sockets.forEach((s) => s.destroy()); server.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const nobody = path.join(os.tmpdir(), 'nobody-here');

test('Discord gets each change once, also after it was restarted', async () => {
  const at = await fakeDiscord((s, op) => {
    if (op !== 0) return;
    const ready = pack(1, { cmd: 'DISPATCH', evt: 'READY' });
    s.write(ready.subarray(0, 5)); // in two pieces
    setTimeout(() => s.write(ready.subarray(5)), 10);
  });
  try {
    const discord = createDiscord({ paths: [nobody, at.address], pid: 5, app: '123' });
    assert.equal(await discord.show(null), false);
    assert.equal(at.sockets.length, 0); // Nothing to say, so it is left alone.
    assert.deepEqual(await Promise.all([discord.show({ details: 'a' }), discord.show({ details: 'a' }), discord.show(null)]), [true, true, true]);
    await until(() => at.got.length === 3);
    assert.deepEqual(at.got.map(([op, d]) => [op, d.client_id || d.args]), [[0, '123'], [1, { pid: 5, activity: { details: 'a' } }], [1, { pid: 5, activity: null }]]);
    at.sockets[0].write(pack(3, { hi: 1 }));
    await until(() => at.got.length === 4);
    assert.deepEqual(at.got[3], [4, { hi: 1 }]);
    at.sockets[0].destroy();
    await new Promise((r) => { setTimeout(r, 50); });
    await discord.show({ details: 'a' });
    await until(() => at.got.length === 6);
    assert.deepEqual(at.got[5][1].args.activity, { details: 'a' });
  } finally { at.close(); }
});

test('Discord can be closed, or refuse', async () => {
  assert.equal(await createDiscord({ paths: [nobody] }).show({ details: 'a' }), false);
  const no = await fakeDiscord((s) => s.write(pack(2, { code: 4000, message: 'Invalid Client ID' })));
  const picky = await fakeDiscord((s, op) => s.write(pack(1, op === 0 ? { evt: 'READY' } : { cmd: 'SET_ACTIVITY', evt: 'ERROR', data: { message: 'bad name' } })));
  try {
    await assert.rejects(createDiscord({ paths: [no.address] }).show({ details: 'a' }), /Invalid Client ID/);
    const problems = [];
    await createDiscord({ paths: [picky.address], onProblem: (p) => problems.push(p) }).show({ details: 'a' });
    await until(() => problems.length);
    assert.match(problems[0], /bad name/);
  } finally { no.close(); picky.close(); }
  assert.equal(pipes('win32')[0], '\\\\?\\pipe\\discord-ipc-0');
});

test('where you are follows from the balance and the scoreboard', () => {
  const phase = createPhase();
  const at = (sec) => phase.now(sec * SEC).at;
  const see = (sec, extra) => phase.see({ time: sec * SEC, board: false, balance: null, ...extra });
  see(0);
  assert.equal(at(500), null); // It saw nothing yet, such as when the app starts during a match.
  see(600, { balance: 5 });
  assert.deepEqual([at(603), at(615), at(689), at(690)], ['lobby', 'loading', 'loading', 'match']);
  see(1200, { board: true });
  assert.deepEqual([at(1201), at(1230), phase.now(1201 * SEC).began], ['board', 'board', 600 * SEC]);
  see(1240, { balance: 6 });
  assert.equal(at(1241), 'lobby');
  phase.forget();
  assert.equal(at(1241), null);
});

const shown = (extra, shows = DEFAULT_PARTS, now = 0) => activityOf({ phase: { at: 'match', began: 100 }, since: 5, session: { matches: 4, total: 312000, perHour: 95000.4, end: 50 }, today: { matches: 9, total: 500000 }, last: { bloodpoints: 40000 }, goal: { kind: 'week', done: 2, target: 3 }, character: { name: 'The Nurse', image: 'a/nurse.png' }, event: 'BLOODHUNT!', ...extra }, shows, 'game', now);
/** Each line that takes a turn. */
const turns = (extra, shows) => {
  const list = [];
  for (let now = 0; ; now += 30 * SEC) {
    const { state } = shown(extra, shows, now);
    if (list.includes(state)) return list;
    list.push(state);
  }
};

test('the profile says what you ticked', () => {
  const all = shown({}, PARTS);
  assert.equal(all.details, 'In game 5');
  assert.deepEqual(turns({}, PARTS), ['312,000 BP this session · 95,000 BP per hour', '500,000 BP today · last game 40,000 BP', '66% of the weekly goal · BLOODHUNT!']);
  assert.equal(shown({}, PARTS, 29 * SEC).state, all.state); // not sooner
  assert.deepEqual(all.timestamps, { start: 5 });
  assert.equal(all.assets.large_image, 'https://assets.live.bhvraccount.com/a/nurse.png');
  const usual = shown({});
  assert.equal(usual.state, '312,000 BP this session');
  assert.equal(usual.assets.small_image, undefined);
  assert.equal(usual.assets.large_text, 'Dead by Daylight');
  assert.equal(activityOf({ phase: { at: null } }, [], 'app').assets.large_text, 'Bloodpoint Tracker');
  for (const { image } of Object.values(LOGOS)) assert.ok(fs.existsSync(path.join(__dirname, '..', image.split('/HEAD/')[1]))); // Discord loads it from the repository.
  const none = shown({}, []);
  assert.deepEqual([none.name, 'details' in none, 'state' in none, 'timestamps' in none], ['Dead by Daylight', false, false, false]);
  assert.equal(shown({}, ['phase']).details, 'In a match');
  assert.equal(shown({}, ['game']).details, 'Game 5');
  assert.ok(shown({ event: 'x'.repeat(200) }, PARTS).state.length <= 128);
  assert.equal(shown({ session: null, last: undefined, goal: undefined, character: undefined, event: undefined }, PARTS).state, '0 BP this session · 500,000 BP today');
});

test('without the playing time, the timer has when you got where you are', () => {
  assert.deepEqual(shown({ phase: { at: 'match', since: 7, began: 7 } }, ['phase']).timestamps, { start: 7 });
  assert.deepEqual(shown({ phase: { at: 'match', since: 7, began: 7 } }, ['phase', 'time']).timestamps, { start: 5 });
  const phase = createPhase();
  const see = (sec, extra) => phase.see({ time: sec * SEC, board: false, balance: null, ...extra });
  const since = (sec) => phase.now(sec * SEC).since;
  assert.equal(since(1), null);
  see(10, { balance: 5 }); see(20, { balance: 5 });
  assert.equal(since(21), 10 * SEC);
  assert.equal(since(35), 20 * SEC); // loading, or a menu without the balance
  see(40, { balance: 5 });
  assert.equal(since(41), 10 * SEC); // It was only a menu.
  assert.deepEqual([since(60), since(500)], [40 * SEC, 40 * SEC]); // A match goes on from its loading.
  see(600, { board: true }); see(605, { board: true });
  assert.deepEqual([since(606), since(650)], [600 * SEC, 600 * SEC]);
  see(700, { balance: 6 });
  assert.equal(since(701), 700 * SEC);
});

test("with the group and the map it looks like the game's own status", () => {
  const phase = { at: 'match', since: 7, began: 1, map: 'Coal Tower' };
  const own = shown({ phase, party: 1, mapImage: 'a/coal.png' }, ['phase', 'group', 'map']);
  assert.deepEqual([own.details, own.state, own.party.size, own.timestamps], ['In a match', 'In a Group', [1, 4], { start: 7 }]);
  assert.deepEqual([own.assets.large_image, own.assets.large_text], ['https://assets.live.bhvraccount.com/a/coal.png', 'Coal Tower']);
  assert.equal(shown({ phase, party: 2 }, ['phase', 'group', 'session']).details, 'In a match · 312,000 BP this session');
  // Where you are stays on every line, also with a lot of bloodpoints.
  const long = { party: 1, session: { matches: 11, total: 1441500, end: 0 }, today: { matches: 29, total: 7700000 } };
  for (const [at, says] of [['lobby', 'Lobby, game 12'], ['loading', 'Loading game 12'], ['match', 'In game 12'], ['board', 'Game 12 ended']]) {
    const lines = [0, 30, 60].map((sec) => shown({ ...long, phase: { at, since: 7, began: 1 } }, ['phase', 'game', 'group', 'session', 'today'], sec * SEC).details);
    assert.deepEqual(lines, [`${says} · 1,441,500 BP this session`, `${says.replace('12', '30')} · 7,700,000 BP today`, `${says} · 1,441,500 BP this session`]);
    assert.ok(lines[0].length <= 44);
  }
  assert.equal(shown({ party: 1, event: 'An event with quite a long name of its own' }, ['phase', 'group', 'event']).details, 'An event with quite a long name of its own');
  const unknown = shown({ phase, mapImage: null }, ['map', 'character']).assets;
  assert.deepEqual([unknown.large_image, unknown.large_text], [LOGOS.game.image, 'Coal Tower']);
  const off = shown({ phase, party: 2, mapImage: 'a/coal.png' }, ['phase']);
  assert.deepEqual(['party' in off, 'state' in off, off.assets.large_image], [false, false, LOGOS.game.image]);
});

test('the name of the map says that the match began', () => {
  const phase = createPhase();
  const see = (sec, extra) => phase.see({ time: sec * SEC, board: false, balance: null, map: null, ...extra });
  const now = (sec) => phase.now(sec * SEC);
  assert.equal(phase.awaitsMap(5 * SEC), false);
  see(10, { balance: 5 });
  assert.deepEqual([phase.awaitsMap(12 * SEC), phase.awaitsMap(500 * SEC)], [true, false]);
  see(50, { map: 'Coal Tower' });
  assert.equal(phase.awaitsMap(52 * SEC), false);
  assert.deepEqual(now(51), { at: 'match', since: 50 * SEC, began: 10 * SEC, map: 'Coal Tower' });
  see(600, { board: true });
  assert.deepEqual(now(601), { at: 'board', since: 600 * SEC, began: 10 * SEC, map: 'Coal Tower' });
  see(620, { balance: 6 });
  assert.deepEqual([now(621).at, now(621).map, phase.awaitsMap(630 * SEC)], ['lobby', null, true]);
});

test('streaks and escapes are shown when known', () => {
  const parts = ['escaped', 'escapes', 'killerWins'];
  assert.deepEqual(turns({ escaped: 0, streaks: { survivor: 3, killer: 12 }, party: 2 }, parts), ['0 of 4 escaped last game · escape streak: 3', 'killer win streak: 12']);
  assert.equal(shown({ escaped: null, streaks: { survivor: 0, killer: 0 } }, parts).state, undefined);
  assert.equal(shown({ escaped: 2, streaks: { survivor: 3, killer: 2 } }).state, '312,000 BP this session'); // not ticked
});

const surv = (result) => ({ role: 'survivor', perks: [], addOns: [], scores: [], status: result && { name: result, image: null } });
const killer = { role: 'killer', perks: [], addOns: [], scores: [] };
const asSurvivor = (...results) => { const [me, ...others] = results.map(surv); return brief({ id: '1', time: 1, me, others: [...others, killer] }); };
const asKiller = (...results) => brief({ id: '1', time: 1, me: killer, others: results.map(surv) });
const [E, D, L] = ['ESCAPED', 'SACRIFICED', 'DISCONNECTED'];

test('it counts who escaped, you too, only when every result is clear', () => {
  assert.deepEqual([asSurvivor(E, E, D, E), asSurvivor(D, E, L, D), asKiller(E, D, D, D), asKiller(D, D, D, D)].map((m) => m.escaped), [3, 1, 1, 0]);
  assert.deepEqual([asSurvivor(E, null, D, E), asSurvivor(E, E, E), brief(addScreenGame([], { time: 1, score: 5, killer: false, paid: null })[0])].map((m) => m.escaped), [null, null, null]);
});

test('wins in a row are counted for each role apart', () => {
  const screen = played(5)[0];
  const games = [screen, asKiller(D, D, D, E), asSurvivor(E, D, D, D), asKiller(D, D, D, D), asSurvivor(E, E, E, E), asKiller(D, D, E, E), asKiller(D, D, D, D), asSurvivor(D, E, E, E), asSurvivor(E, E, E, E)];
  assert.deepEqual(Stats.winStreaks(games), { survivor: 2, killer: 2 });
  assert.deepEqual(Stats.winStreaks([asSurvivor(L, E, E, E), ...games]), { survivor: 0, killer: 2 });
  assert.deepEqual(Stats.winStreaks([]), { survivor: 0, killer: 0 });
});

test('it knows which game you are on, also when the one that ended is already saved', () => {
  const details = (at, began, end) => shown({ phase: { at, began }, session: { matches: 4, total: 1, end } }).details;
  assert.equal(details('lobby', null, 50), 'Lobby, game 5');
  assert.equal(details('loading', null, 50), 'Loading game 5');
  assert.equal(details('board', 100, 50), 'Game 5 ended'); // not saved yet
  assert.equal(details('board', 100, 200), 'Game 4 ended'); // saved
  assert.equal(shown({ phase: { at: null, began: null }, session: null }).details, 'Game 1');
});

test('the number of the game goes with the bloodpoints next to it', () => {
  const six = { phase: { at: 'lobby', began: null }, session: { matches: 6, total: 2112935, end: 50 }, today: { matches: 12, total: 4213546 } };
  const line = (shows, now = 0, extra = {}) => { const { details, state } = shown({ ...six, ...extra }, ['phase', 'game', ...shows], now); return [details, state]; };
  assert.deepEqual(line(['group', 'today'], 0, { party: 1 }), ['Lobby, game 13 · 4,213,546 BP today', 'In a Group']);
  assert.deepEqual(line(['group', 'session', 'today'], 0, { party: 1 }), ['Lobby, game 7 · 2,112,935 BP this session', 'In a Group']);
  assert.deepEqual(line(['group', 'session', 'today'], 30 * SEC, { party: 1 }), ['Lobby, game 13 · 4,213,546 BP today', 'In a Group']);
  assert.deepEqual(line(['today']), ['Lobby, game 13', '4,213,546 BP today']);
  assert.deepEqual(line(['session', 'today']), ['Lobby, game 7', '2,112,935 BP this session']);
  assert.deepEqual(line(['session', 'today'], 30 * SEC), ['Lobby, game 13', '4,213,546 BP today']);
  assert.deepEqual(line([]), ['Lobby, game 7', undefined]);
  // After a long break there is no session, but there are games today.
  assert.deepEqual(line(['today'], 0, { session: null }), ['Lobby, game 13', '4,213,546 BP today']);
  assert.equal(line(['today'], 0, { phase: { at: 'board', began: 10 } })[0], 'Game 12 ended'); // saved already
});

test('a match that began within an hour stays in the session, however long it takes', () => {
  const [first] = addScreenGame([], { time: 0, score: 5, killer: false, paid: null });
  const phase = createPhase();
  const session = (min) => Stats.sessionNow([first], breakUntil(phase.now(min * MIN), min * MIN));
  phase.see({ time: 50 * MIN, board: false, balance: 5 });
  assert.equal(session(51).matches, 1); // loading
  assert.equal(session(65).matches, 1); // in the match
  phase.see({ time: 66 * MIN, board: true, balance: null });
  assert.equal(session(66).matches, 1);
  const { began } = phase.now(66 * MIN);
  const read = { time: 66 * MIN, score: 6, killer: false, paid: null };
  assert.equal(Stats.lastSession(addScreenGame([first], { ...read, began })).matches, 2);
  assert.equal(Stats.lastSession(addScreenGame([first], { ...read, began: null })).matches, 1);
  assert.equal(brief(addScreenGame([], { ...read, began })[0]).began, 50 * MIN); // The window counts the same.
  phase.see({ time: 67 * MIN, board: false, balance: 6 });
  assert.equal(session(67).matches, 1); // The game that ended is being saved.
  assert.equal(session(70), null); // Without it, the hour is over.
});

test('a sitting ends once, also when the app was closed first', () => {
  let kept = null;
  const keep = { get: () => kept, set: (s) => { kept = s; } };
  const stops = [];
  const start = () => createSitting((...times) => stops.push(times.map((t) => t / MIN)), keep);
  let s = start();
  s.see(true, 1 * MIN); s.see(true, 1.5 * MIN); s.see(true, 30 * MIN);
  s = start(); // The app was restarted during the game.
  assert.equal(s.since(), 1 * MIN);
  s.see(true, 32 * MIN);
  s = start(); // The computer was off until the next day.
  s.see(false, 900 * MIN);
  assert.deepEqual(stops, [[1, 32]]);
  s = start(); s.see(false, 901 * MIN);
  assert.equal(stops.length, 1);
  s.see(true, 1000 * MIN);
  s = start(); s.see(true, 1100 * MIN); // The app comes back while you play again.
  assert.deepEqual(stops[1], [1000, 1000]);
  assert.equal(s.since(), 1100 * MIN);
});

test('a sitting that ended is handed over to be kept', () => {
  const kept = [];
  const s = createSitting(() => kept.push('stopped'), { get: () => null, set: (...all) => kept.push(all) });
  s.see(true, 10 * MIN); s.see(false, 11 * MIN);
  assert.equal(s.since(), 10 * MIN);
  s.see(false, 15 * MIN);
  assert.equal(s.since(), null);
  // In one go and before anything else, so it can't get lost in between.
  assert.deepEqual(kept.slice(1), [[null, { since: 10 * MIN, until: 10 * MIN }], 'stopped']);
});

const played = (...minutes) => minutes.reduce((list, m) => addScreenGame(list, { time: m * MIN, score: 20000 + m, killer: m % 2 === 0, paid: null }), []).map(brief);
const fields = (message) => Object.fromEntries(message.embeds[0].fields.map((f) => [f.name, f.value]));

test('the message is about the games of one session', () => {
  const games = played(1, 100, 121, 160, 400);
  assert.equal(Stats.sessionDetails([]), null);
  const list = Stats.sessionAt(games, 2);
  const message = (ms) => sessionMessage({ ...Stats.sessionDetails(list), ms, today: { matches: 4, total: 80382 } });
  assert.deepEqual(fields(message(85 * MIN)), {
    'Played for': '1h 25m', Games: '3 (1 survivor, 2 killer)', Bloodpoints: '60,381', 'BP per hour': '40,281', 'Average per game': '20,127', 'Best game': '20,160', Today: '80,382 in 4 games',
  });
  assert.equal(fields(message(null))['Played for'], undefined);
  assert.equal(message(null).embeds[0].timestamp, new Date(160 * MIN).toISOString());
  assert.deepEqual(message(null).allowed_mentions, { parse: [] });
});

test('a session is told once, when it is over', () => {
  Stats.setSessionBreak(30);
  try {
    const games = played(1, 100, 121, 200);
    const over = (now, extra) => Stats.sessionsOver(games, { told: 0, seen: [{ since: 0, until: 300 * MIN }], now: now * MIN, ...extra }).map((list) => list.map((m) => m.time / MIN));
    assert.deepEqual(over(229), [[121, 100]]); // The game at 1 is as old as what was told.
    assert.deepEqual(over(230), [[121, 100], [200]]); // oldest first
    assert.deepEqual(over(230, { told: 121 * MIN }), [[200]]);
    assert.deepEqual(over(230, { told: 199 * MIN }), []); // The site gave the same game another end.
    assert.deepEqual(over(230, { told: 200 * MIN }), []);
    assert.deepEqual(over(230, { seen: [{ since: 190 * MIN, until: 199 * MIN }] }), [[200]]); // The others were played while the app was off.
    assert.deepEqual(over(230, { seen: [] }), []);
  } finally { Stats.setSessionBreak(60); }
});

test('results are in it when the stats site gave them', () => {
  const best = { bloodpoints: 9, me: { character: { name: 'The Nurse' } } };
  const f = fields(sessionMessage({ matches: 5, total: 9, average: 2, perHour: null, best, roles: [], escapes: { rate: 2 / 3, of: 3 }, kills: { average: 2.5, of: 2 }, today: { matches: 5, total: 9 }, end: 1, ms: 1 }));
  assert.deepEqual([f.Escaped, f['Kills per game'], f['Best game'], f['Played for'], f.Today], ['2 of 3', '2.5', '9 as The Nurse', undefined, undefined]);
});

const LINK = `https://discord.com/api/webhooks/123456789012345678/${'a-B_'.repeat(17)}`;
test('only links to Discord webhooks are taken', () => {
  assert.equal(webhookOf(` ${LINK.replace('discord.com/api', 'ptb.discordapp.com/api/v10')}\n`), LINK);
  assert.equal(webhookOf(`${LINK}?thread_id=123456789012345678`), `${LINK}?thread_id=123456789012345678`);
  for (const bad of ['', null, LINK.replace('https', 'http'), LINK.replace('discord.com', 'discord.com.evil.com'), LINK.replace('discord.com', 'evil.com/discord.com'), `${LINK}/../x`]) assert.equal(webhookOf(bad), null, String(bad));
});

test('a message waits while you are offline, and is dropped when the webhook is gone', async () => {
  const dir = folder();
  try {
    const cache = createStore(path.join(dir, 'webhook.json'), WEBHOOK);
    let status = 0;
    const got = [];
    const webhook = createWebhook({ cache, fetch: async (url, { body }) => {
      if (!status) throw new Error('offline');
      if (status === 204) got.push([url, JSON.parse(body)]);
      return { ok: status === 204, status };
    } });
    assert.equal(webhook.set('nonsense'), false);
    assert.equal(webhook.set(LINK), true);
    await Promise.all([webhook.send({ n: 1 }), webhook.send({ n: 2 })]);
    assert.match(webhook.problem(), /could not be reached/);
    assert.equal(createStore(path.join(dir, 'webhook.json'), WEBHOOK).get().unsent.length, 2);
    status = 429;
    await webhook.retry();
    assert.equal(cache.get().unsent.length, 2);
    status = 204;
    await Promise.all([webhook.retry(), webhook.retry()]);
    assert.deepEqual(got, [[LINK, { n: 1 }], [LINK, { n: 2 }]]);
    assert.equal(webhook.problem(), null);
    status = 0;
    await webhook.send({ n: 4 });
    webhook.forget(); // It was turned off.
    status = 204;
    await webhook.retry();
    assert.equal(got.length, 2);
    status = 404;
    await webhook.send({ n: 3 });
    assert.match(webhook.problem(), /does not know this webhook/);
    assert.equal(cache.get().unsent.length, 0);
    webhook.remove();
    assert.equal(cache.get().webhook, null);
  } finally { fs.rmSync(dir, { recursive: true }); }
});

const both = { showName: true, showLevel: true };
test('a new prestige says who and how high, as far as you want and it is known', () => {
  const [vee, unread] = [{ name: 'Vee Boonyasak', number: 63 }, { name: null, number: null }];
  assert.equal(prestigeText(vee, both), 'Vee Boonyasak is now Prestige 63');
  assert.equal(prestigeText({ ...vee, name: null }, both), 'Prestige 63');
  assert.equal(prestigeText({ ...vee, number: null }, both), 'Vee Boonyasak reached a new prestige');
  assert.equal(prestigeText(unread, both), 'New prestige');
  assert.equal(prestigeText(vee, { showName: true, showLevel: false }), 'Vee Boonyasak reached a new prestige');
  assert.equal(prestigeText(vee, { showName: false, showLevel: true }), 'Prestige 63');
  for (const found of [vee, unread]) assert.equal(prestigeText(found, { showName: false, showLevel: false }), '');
  assert.equal(prestigeText(unread, { showName: true, showLevel: false }), '');
});

test('a picture goes with its message, and one that is too large is dropped', async () => {
  let cache = { webhook: LINK, unsent: [] };
  let status = 200;
  const got = [];
  const webhook = createWebhook({ cache: { get: () => cache, update: (c) => { cache = { ...cache, ...c }; } }, fetch: async (url, options) => {
    got.push(await new Request(url, options).formData()); // as it goes over the line
    return { ok: status === 200, status };
  } });
  const file = { name: 'a.png', type: 'image/png', data: Buffer.from([1, 2, 3]) };
  await webhook.send(prestigeMessage({ number: 54, name: null, file }, both));
  assert.deepEqual(JSON.parse(got[0].get('payload_json')), { username: 'Bloodpoint Tracker', allowed_mentions: { parse: [] }, content: 'Prestige 54' });
  const sent = got[0].get('files[0]');
  assert.deepEqual([sent.name, sent.type, [...new Uint8Array(await sent.arrayBuffer())]], ['a.png', 'image/png', [1, 2, 3]]);
  assert.equal('content' in prestigeMessage({ number: 54, name: 'Meg Thomas', file }, { showName: false, showLevel: false }), false); // only the picture
  status = 413;
  await webhook.send(prestigeMessage({ number: 55, name: null, file }, both));
  assert.deepEqual([cache.unsent.length, webhook.problem()], [0, 'Discord answered with error 413.']);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Stats = require('../src/stats');

const at = (...a) => new Date(...a).getTime();
const MIN = 60000;
let next = 0;
/** A game as the window has it. */
const game = ({ time = at(2026, 11, 1, 12), bp = 10000, role = 'survivor', seconds = 600, name = 'Meg Thomas', ...rest } = {}) => {
  const { outcome = null, perks = [], offering = null, status = null, ...m } = rest;
  next += 1;
  return {
    id: String(next), time, bloodpoints: bp, custom: false, map: 'Coal Tower', kills: null, faced: null, ...m,
    me: { role, seconds, character: name && { name }, scores: [], perks: perks.map((p) => ({ name: p })), offering: offering && { name: offering }, outcome, status },
  };
};

test('escapes and kills only count games with a known result', () => {
  const r = Stats.results([
    game({ outcome: 'escaped' }), game({ outcome: 'died' }), game({ outcome: 'left' }), game({ outcome: null }), game({ outcome: 'escaped', custom: true }),
    game({ role: 'killer', kills: 4 }), game({ role: 'killer', kills: 1 }), game({ role: 'killer', kills: null }),
  ]);
  assert.equal(r.escapes.of, 3);
  assert.equal(r.escapes.rate.toFixed(3), '0.333');
  assert.deepEqual(r.kills, { average: 2.5, of: 2 });
  assert.deepEqual(Stats.results([]), { escapes: { rate: null, of: 0 }, kills: { average: null, of: 0 } });
});

test('BP per hour of a group is its bloodpoints over its hours, not an average of rates', () => {
  // Newest first: 30 and 10 minutes after the game before, and one with no game before it.
  const list = [game({ time: 40 * MIN, bp: 30000 }), game({ time: 10 * MIN, bp: 20000 }), game({ time: 0, bp: 99999 })];
  const hours = Stats.allHours(list, []);
  assert.deepEqual([...hours.keys()], [list[0].id, list[1].id]);
  const [meg] = Stats.insights(list, 'character', hours);
  assert.equal(Math.round(meg.perHour), 75000); // 50,000 in 40 minutes
  assert.deepEqual([meg.matches, meg.timed], [3, 2]);
  assert.equal(Stats.insights(list, 'character', new Map())[0].perHour, null);
});

test('games group by perk, offering and killer faced', () => {
  const list = [
    game({ perks: ['Dead Hard', 'Adrenaline'], offering: 'Escape! Cake', faced: { name: 'The Nurse' } }),
    game({ perks: ['Dead Hard'] }), game({ source: 'screen' }), game({ approx: true }), game({ perks: ['Dead Hard'], custom: true }),
  ];
  const counts = (by) => Object.fromEntries(Stats.insights(list, by, new Map()).map((r) => [r.name, r.matches]));
  assert.deepEqual(counts('perk'), { 'Dead Hard': 2, Adrenaline: 1 });
  // Games off the screen or pasted don't say, so they aren't "No offering".
  assert.deepEqual(counts('offering'), { 'Escape! Cake': 1, 'No offering': 1 });
  assert.deepEqual(counts('faced'), { 'The Nurse': 1 });
  assert.deepEqual(list.map(Stats.isIn('perk', 'Adrenaline')), [true, false, false, false, false]);
  assert.equal(Stats.insights(list, 'faced', new Map())[0].role, 'killer');
});

test('a session ends at an hour\'s break and lasts from its first start to its last end', () => {
  const list = [game({ time: 90 * MIN, bp: 5 }), game({ time: 60 * MIN, bp: 9 }), game({ time: 0 }), game({ time: -200 * MIN })];
  const s = Stats.lastSession(list);
  assert.deepEqual([s.matches, s.total, s.ms, s.best.bloodpoints], [3, 10014, 100 * MIN, 10000]);
  assert.equal(Stats.lastSession([]), null);
  // The scoreboard only tells when a game ended.
  assert.equal(Stats.lastSession([game({ source: 'screen', seconds: null })]).ms, null);
  assert.equal(Stats.lastSession([game({ time: 20 * MIN, source: 'screen', seconds: null, began: 5 * MIN })]).ms, 15 * MIN);
});

test('you can choose after how long a session is over', () => {
  const list = [game({ time: 60 * MIN }), game({ time: 30 * MIN }), game({ time: 0 })]; // Each takes 10 minutes, so 20 between them.
  const sizes = (minutes) => { Stats.setSessionBreak(minutes); return Stats.lastSession(list).matches; };
  try {
    assert.deepEqual([15, 30, 60].map(sizes), [1, 3, 3]);
    Stats.setSessionBreak(5); // not one of the choices
    assert.equal(Stats.sessionBreak(), 60 * MIN);
    Stats.setSessionBreak(30);
    assert.equal(Stats.sessionNow(list, 99 * MIN).matches, 3);
    assert.equal(Stats.sessionNow(list, 100 * MIN), null);
  } finally { Stats.setSessionBreak(60); }
});

test('goals count what was earned and how many games are left', () => {
  const now = at(2026, 11, 23, 20); // a Wednesday
  const list = [game({ time: at(2026, 11, 23, 12), bp: 60000 }), game({ time: at(2026, 11, 21, 12), bp: 40000 }), game({ time: at(2026, 11, 20, 12), bp: 50000 })];
  const once = { amount: 100000, since: at(2026, 11, 23, 12, 5) }; // set during the last game
  const g = Stats.goalProgress(list, { day: 60000, week: 201000, once }, now);
  assert.deepEqual(g.map((x) => [x.kind, x.done, x.left, x.games]), [['day', 60000, 0, null], ['week', 100000, 101000, 3], ['once', 60000, 40000, 1]]);
  assert.deepEqual(Stats.goalProgress(list, { day: null, week: null, once: null }, now), []);
  assert.equal(Stats.goalProgress([], { day: 5 }, now)[0].games, null);
});

test('games as killer can be found and grouped by their kills', () => {
  const killer = (kills, rest) => game({ role: 'killer', name: 'The Legion', kills, ...rest });
  const list = [killer(4), killer(3), killer(4, { name: 'The Nurse' }), killer(0), killer(null, { note: '4K' }), killer(2, { note: '4K4' }), game()];
  const found = (text) => list.map(Stats.search({ text })).flatMap((yes, i) => (yes ? [i] : []));
  assert.deepEqual(found('4K'), [0, 2, 4]); // The note only counts where the kills aren't known.
  assert.deepEqual(found('4k legion'), [0, 4]);
  assert.deepEqual([found('3k'), found('0k')], [[1], [3]]);
  assert.deepEqual(found('4k4'), [5]);
  const rows = Stats.insights(list, 'kills', new Map());
  assert.deepEqual(rows.map((r) => [r.name, r.matches]).sort(), [['0K', 1], ['2K', 1], ['3K', 1], ['4K', 2]]);
  assert.deepEqual(list.map(Stats.isIn('kills', '4K')), [true, false, true, false, false, false, false]);
});

test('search needs every word and respects role, amount and dates', () => {
  const m = game({ role: 'killer', name: 'The Nurse', bp: 50000, time: at(2026, 10, 30, 23, 59), note: 'Fête 2x', perks: ['Hex: Ruin'] });
  const finds = (q) => Stats.search(q)(m);
  assert.ok(finds({ text: 'nurse fete' }) && finds({ text: 'COAL ruin' }) && finds({ min: 50000, role: 'killer' }));
  assert.ok(finds({ from: '2026-11-30', to: '2026-11-30' }));
  assert.ok(!finds({ text: 'nurse meg' }) && !finds({ min: 50001 }) && !finds({ role: 'survivor' }) && !finds({ from: '2026-12-01' }) && !finds({ to: '2026-11-29' }));
  assert.equal(Stats.search({}), null);
  assert.equal(Stats.search({ text: '  ' }), null);
  assert.ok(!Stats.search({ min: 0 })(game({ bp: null })));
});

test('balance days add up what came in and went out', () => {
  const r = (d, h, value) => ({ time: at(2026, 11, d, h), value });
  assert.deepEqual(Stats.balanceDays([r(1, 10, 100), r(1, 11, 300), r(1, 12, 50), r(3, 9, 80)]).map((d) => [d.key, d.value, d.earned, d.spent]),
    [['2026-12-03', 80, 30, 0], ['2026-12-01', 50, 200, 250]]);
  assert.deepEqual(Stats.balanceDays([]), []);
});

test('a recap leaves custom games out and is empty without games', () => {
  const r = Stats.recap([game({ bp: 5 }), game({ bp: 7, name: 'Dwight Fairfield' }), game({ bp: 99, custom: true })]);
  assert.deepEqual([r.matches, r.total, r.seconds, r.game.bloodpoints, r.map.name, r.cast.length], [2, 12, 1200, 7, 'Coal Tower', 2]);
  assert.equal(Stats.recap([game({ custom: true })]), null);
});

test('notes group by each part between commas, without looking at capitals', () => {
  const list = [game({ note: '2x event, With friends' }), game({ note: 'with friends' }), game(), game({ note: ' , ' })];
  const rows = Stats.insights(list, 'note', new Map());
  assert.deepEqual(rows.map((r) => [r.item.label || r.name, r.matches]), [['2x event', 1], ['With friends', 2], ['No note', 2]]);
  assert.deepEqual(list.map(Stats.isIn('note', 'with friends')), [true, true, false, false]);
});

test('a perk that several survivors brought against you is one game', () => {
  const lithe = { name: 'Lithe' };
  const list = [game({ role: 'killer', kills: 4, against: [lithe, { name: 'Lithe' }, { name: 'Sprint Burst' }] }), game({ role: 'killer', kills: 2, against: [lithe] })];
  const [first] = Stats.insights(list, 'against', new Map());
  assert.deepEqual([first.name, first.matches, first.kills.average], ['Lithe', 2, 3]);
});

test('the week counts games by weekday and three hours', () => {
  const list = [game({ time: at(2026, 11, 21, 18, 5), bp: 40000 }), game({ time: at(2026, 11, 21, 20, 59), bp: 20000 }), game({ time: at(2026, 11, 27, 0) }), game({ time: at(2026, 11, 27, 1), custom: true })];
  const week = Stats.week(list, new Map([[list[0].id, 0.5], [list[1].id, 0.5]]));
  assert.deepEqual([week.length, week[0].length], [7, 8]);
  const monday = week[0][6];
  assert.deepEqual([monday.matches, monday.timed, monday.perHour], [2, 2, 60000]);
  assert.deepEqual([week[6][0].matches, week[6][0].perHour], [1, null]);
  assert.equal(week.flat().reduce((n, c) => n + c.matches, 0), 3);
});

test('a goal with a last day says what each day has to bring in', () => {
  const now = at(2026, 11, 23, 12);
  const once = { amount: 100000, since: at(2026, 11, 21, 0), by: '2026-12-26' }; // six days
  const list = [game({ time: at(2026, 11, 23, 10), bp: 10000 }), game({ time: at(2026, 11, 22, 10), bp: 30000 })];
  const { left, deadline } = Stats.goalProgress(list, { once }, now)[0];
  // Four days are left, and today's 10,000 count towards today's part.
  assert.deepEqual([left, deadline.days, deadline.perDay, deadline.today], [60000, 4, 17500, 10000]);
  assert.equal(Math.round(deadline.ahead), Math.round(40000 - 100000 * (2 / 6)));
  // Just set, it can't be behind.
  assert.equal(Stats.goalProgress([], { once: { ...once, since: now } }, now)[0].deadline.ahead, 0);
  const late = Stats.goalProgress(list, { once }, at(2026, 11, 27, 0))[0].deadline;
  assert.deepEqual([late.days, late.perDay], [0, null]);
  assert.equal(Stats.goalProgress(list, { once: { ...once, by: null } }, now)[0].deadline, undefined);
});

test('a goal can start with bloodpoints you already have', () => {
  const now = at(2026, 11, 23, 12);
  const list = [game({ time: at(2026, 11, 23, 13), bp: 10000 })];
  const once = Stats.onceGoal([], null, { amount: 100000, have: 40000, by: '2026-12-26' }, now);
  assert.deepEqual(once, { amount: 100000, since: now, had: 40000, by: '2026-12-26' });
  const [fresh] = Stats.goalProgress([], { once }, now);
  assert.deepEqual([fresh.done, fresh.left, fresh.deadline.perDay, fresh.deadline.ahead], [40000, 60000, 15000, 0]);
  const later = at(2026, 11, 23, 14);
  const [played] = Stats.goalProgress(list, { once }, later);
  // What you had is not something you earned today.
  assert.deepEqual([played.done, played.left, played.deadline.today], [50000, 50000, 10000]);

  // Left as it was, it carries on, also with another amount. A goal from before 1.17.0 has no `had`.
  assert.deepEqual(Stats.onceGoal(list, once, { amount: 200000, have: null, by: null }, later), { amount: 200000, since: now, had: 40000, by: null });
  assert.equal(Stats.onceGoal(list, { amount: 100000, since: now }, { amount: 100000, have: null, by: null }, later).had, 0);
  // Changed, it counts from there. Emptied or reached, it starts over.
  assert.deepEqual(Stats.onceGoal(list, once, { amount: 100000, have: 70000, by: null }, later), { amount: 100000, since: later, had: 70000, by: null });
  assert.deepEqual(Stats.onceGoal(list, once, { amount: 100000, have: 0, by: null }, later), { amount: 100000, since: later, had: 0, by: null });
  assert.deepEqual(Stats.onceGoal(list, { ...once, amount: 50000 }, { amount: 50000, have: null, by: null }, later), { amount: 50000, since: later, had: 0, by: null });
  assert.equal(Stats.onceGoal(list, once, { amount: null, have: null, by: null }, later), null);
});

test('games left follow your last few games', () => {
  // An event started: five games at 300k count, the many before it don't.
  const event = [...Array(5)].map(() => game({ bp: 300000 }));
  const normal = [...Array(20)].map(() => game({ bp: 100000 }));
  assert.equal(Stats.recentPace([game({ bp: 5, custom: true }), ...event, ...normal]), 300000);
  assert.equal(Stats.gamesFor([...event, ...normal], 1200000), 4);
  assert.equal(Stats.gamesFor([...normal, ...event], 1200000), 12);
  assert.equal(Stats.gamesFor([game({ bp: 20000 }), game({ bp: null }), game({ bp: 40000 })], 100000), 4);
  assert.equal(Stats.gamesFor([], 100000), null);
  assert.equal(Stats.gamesFor([game()], 0), null);
});

test('streaks skip games without a known result and stop at a break', () => {
  const s = (outcome, extra = {}) => game({ outcome, ...extra });
  const list = [s('escaped'), s(null), s('escaped'), s('died'), s('escaped'), s('escaped'), s('died', { custom: true }), s('escaped'), s('left')];
  const { escapes, kills } = Stats.streaks(list, Date.now());
  assert.deepEqual([escapes.longest.length, escapes.now.length, kills.longest.length], [3, 2, 0]);
  // While the longest one is still going, both are the same.
  const going = Stats.streaks([s('escaped')], Date.now()).escapes;
  assert.deepEqual([going.longest.length, going.now.length], [1, 1]);
});

test('days in a row carry on until a whole day without games', () => {
  const on = (...days) => days.map((d) => game({ time: at(2026, 11, d, 23) }));
  const list = on(22, 21, 21, 18, 17, 16);
  const run = (now) => { const { days } = Stats.streaks(list, now); return [days.longest.count, days.now.count]; };
  assert.deepEqual(run(at(2026, 11, 23, 12)), [3, 2]);
  assert.deepEqual(run(at(2026, 11, 24, 0)), [3, 0]);
  assert.deepEqual(Stats.streaks([], Date.now()).days.longest.count, 0);
});

test('a build is the same four perks in any order', () => {
  const list = [game({ perks: ['Lithe', 'Kindred', 'Hope', 'Déjà Vu'] }), game({ perks: ['Hope', 'Deja Vu', 'Lithe', 'Kindred'] }), game({ perks: ['Lithe', 'Kindred', 'Hope'] })];
  const key = Stats.buildKey(['Kindred', 'Lithe', 'Déjà Vu', 'Hope']);
  assert.deepEqual(list.map(Stats.isIn('build', key)), [true, true, false]);
  assert.equal(Stats.insights(list, 'build', new Map()).find((r) => r.name === key).matches, 2);
});

test('the session of a game ends at breaks of an hour, on both sides', () => {
  const t = at(2026, 11, 1, 12);
  const list = [200, 100, 80, 60, -60].map((m) => game({ time: t + m * MIN })); // 10 minutes each
  const times = (i) => Stats.sessionAt(list, i).map((m) => (m.time - t) / MIN);
  assert.deepEqual([times(0), times(1), times(2), times(3), times(4)], [[200], [100, 80, 60], [100, 80, 60], [100, 80, 60], [-60]]);
});

test('the week before is compared up to the same moment', () => {
  const now = at(2026, 11, 23, 15, 30); // a Wednesday
  const [current, before] = Stats.soFar('week', now);
  assert.deepEqual(current, [at(2026, 11, 21), now + 1]);
  assert.deepEqual(before, [at(2026, 11, 14), at(2026, 11, 16, 15, 30) + 1]);
  // March 31 has no match in February, which then counts whole.
  assert.deepEqual(Stats.soFar('month', at(2026, 2, 31, 12))[1], [at(2026, 1, 1), at(2026, 2, 1)]);
});

test('your place among the survivors leaves out games where it is unknown', () => {
  const lobby = (place, escaped) => game({ lobby: { place, escaped } });
  const r = Stats.lobbies([lobby(1, 3), lobby(4, 0), lobby(null, 3), game({ lobby: null }), { ...lobby(1, 3), custom: true }]);
  assert.deepEqual(r, { top: 0.5, place: 2.5, of: 2, escaped: 2, escapedOf: 3 });
});

test('milestones are told once, and never the first time', () => {
  const list = [...Array(100)].map(() => game({ bp: 30000 }));
  const all = Stats.milestones(list, null);
  assert.deepEqual(all.map((m) => [m.key, m.value, m.reached, m.next]), [
    ['games', 100, 100, 250], ['bloodpoints', 3000000, 2500000, 5000000], ['character:Meg Thomas', 100, 100, 250]]);
  const first = Stats.newMilestones(all, null);
  assert.deepEqual(first.news, []);
  assert.deepEqual(Stats.newMilestones(all, first.told).news, []);
  assert.deepEqual(Stats.newMilestones(all, { ...first.told, games: 0 }).news.map((m) => m.key), ['games']);
});

test('milestones use the stats site where it goes back further', () => {
  const site = { games: { all: { survivor: 900, killer: 200 } }, modes: [{ all: { survivor: { totals: { bloodpoints: 20000000 }, characters: [{ name: 'Meg Thomas', games: 600, image: 'x' }] }, killer: null } }] };
  const by = new Map(Stats.milestones([game()], site).map((m) => [m.key, m.value]));
  assert.deepEqual([by.get('games'), by.get('bloodpoints'), by.get('character:Meg Thomas')], [1100, 20000000, 600]);
});

test('waiting runs from the end of a game to the start of the next, without breaks', () => {
  // Newest first, each 10 minutes long: 5 minutes between, 3 between, then two hours.
  const list = [game({ time: 160 * MIN }), game({ time: 145 * MIN, role: 'killer' }), game({ time: 132 * MIN }), game({ time: 0 })];
  const waits = Stats.allWaits(list, []);
  assert.deepEqual([...waits.values()].map((w) => w / MIN), [5, 3]);
  assert.deepEqual(Stats.waiting(list, waits), { usual: 4 * MIN, share: 8 / 28, of: 2 });
  assert.equal(Stats.insights(list, 'character', new Map(), waits)[0].wait.of, 2);
  assert.deepEqual(Stats.waiting([], waits), { usual: null, share: null, of: 0 });
  // Something may have been missed in between.
  assert.equal(Stats.allWaits(list, [{ from: 145 * MIN, to: 160 * MIN }]).size, 1);
});

test('the session that is going on has BP per hour from the end of its first game', () => {
  const list = [game({ time: 60 * MIN, bp: 30000 }), game({ time: 30 * MIN, bp: 20000 }), game({ time: 0, bp: 99999 })];
  const now = Stats.sessionNow(list, 80 * MIN);
  assert.deepEqual([now.matches, now.total, now.perHour], [3, 149999, 50000]);
  assert.equal(Stats.sessionNow(list, 70 * MIN + 60 * MIN), null);
  assert.equal(Stats.sessionNow(list.slice(2), 20 * MIN).perHour, null);
  assert.equal(Stats.sessionNow([], 0), null);
  // The time of a game off the screen is when it ended.
  const read = [game({ time: 30 * MIN, bp: 10000, seconds: null, source: 'screen' }), game({ time: 0, seconds: null, source: 'screen' })];
  assert.equal(Stats.sessionNow(read, 31 * MIN).perHour, 20000);
});

test('on this day has the same day of earlier months and years', () => {
  const now = at(2026, 11, 24, 3);
  const list = [game({ time: at(2026, 11, 24, 1) }), game({ time: at(2026, 10, 24, 23), bp: 5 }), game({ time: at(2026, 10, 24, 1), bp: 7 }), game({ time: at(2026, 9, 24) }),
    game({ time: at(2025, 11, 24, 12) }), game({ time: at(2023, 11, 24, 12), custom: true }), game({ time: at(2023, 11, 24, 11) })];
  assert.deepEqual(Stats.onThisDay(list, now).map((d) => [d.months, d.matches, d.best.bloodpoints]), [[1, 2, 7], [12, 1, 10000], [36, 1, 10000]]);
  assert.deepEqual(Stats.onThisDay([], now), []);
  // March 31 has no day a month earlier, and February 28 is not it.
  assert.deepEqual(Stats.onThisDay([game({ time: at(2026, 2, 3) }), game({ time: at(2026, 1, 28) })], at(2026, 2, 31, 12)), []);
});

test('a spending plan adds up the bloodwebs and prestiges in between', () => {
  const cost = (a, b, c, d, whole = 1000000) => Stats.planCost({ prestige: a, level: b }, { prestige: c, level: d }, whole);
  assert.equal(cost(0, 1, 1, 1), 1020000);
  assert.equal(cost(0, 1, 3, 1), 3060000);
  assert.equal(cost(2, 1, 2, 50) + cost(2, 50, 3, 1), 1020000);
  assert.ok(cost(0, 1, 0, 25) < 400000); // Low levels are cheap.
  assert.equal(cost(99, 50, 100, 1), cost(99, 50, 100, 50));
  for (const bad of [cost(1, 1, 1, 1), cost(1, 1, 0, 50), cost(0, 0, 1, 1), cost(0, 1, 101, 1), cost(0, 1.5, 1, 1), cost(NaN, 1, 1, 1), cost(0, 1, 1, 1, 0)]) assert.equal(bad, null);
});

test('challenges only count what is known', () => {
  const done = (id, m) => Boolean(Stats.CHALLENGES.find((c) => c.id === id).done(m));
  assert.equal(done('escape', game({ outcome: 'escaped' })), true);
  assert.equal(done('team', game({ outcome: 'escaped', lobby: { escaped: 3, place: null } })), true);
  assert.equal(done('fast', game({ role: 'killer', kills: 4, seconds: 700 })), true);
  // A game off the screen has none of the details.
  for (const c of Stats.CHALLENGES) assert.ok(!c.done(game({ role: c.role, seconds: null, source: 'screen' })), c.id);
});

test('a challenge counts the games from when you took it on until one does it', () => {
  const list = [game({ time: 50, outcome: 'escaped' }), game({ time: 40, outcome: 'escaped' }), game({ time: 35, outcome: 'escaped', custom: true }),
    game({ time: 30, role: 'killer', kills: 4 }), game({ time: 20 }), game({ time: 5, outcome: 'escaped' })];
  const [escape, four, old] = Stats.challengeProgress(list, [{ id: 'escape', time: 10 }, { id: 'four', time: 31 }, { id: 'gone', time: 1 }]);
  assert.deepEqual([escape.by.time, escape.games.map((m) => m.time)], [40, [20, 40]]);
  assert.deepEqual([four.by, four.games.length, old], [null, 0, undefined]);
});

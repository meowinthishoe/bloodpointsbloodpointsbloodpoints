'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRift, fromWiki, isTier, openAt } = require('../src/rift');
const { lasting } = require('../src/session');
const Stats = require('../src/stats');

const DAY = 86400000;
const table = (rows) => ({ query: { pages: [{ revisions: [{ slots: { main: { content: `p.maps = {\n\t{id = 1, name = "Other", rDate = "01.01.2020", eDate = "02.01.2020"},\n}\n\np.rifts = {\n\t--\t{id =  ??, name = "Overgrowth",     rDate = "", eDate = ""},\n${rows}\n}\n-- Rifts\n` } } }] }] } });
const ROWS = '\t{id =  8, name = "Next",       rDate = "26.01.2027", eDate = ""},\n\t{id =  7, name = "Academia",       rDate = "06.10.2026", eDate = "26.01.2027"},\n\t{id =  6, name = "Sunflesh",       rDate = "21.07.2026", eDate = "06.10.2026"},';
const [START, END] = [Date.UTC(2026, 9, 6, 15), Date.UTC(2027, 0, 26, 16)]; // 11 in the morning in New York

test('the wiki tells which Rift Pass is open and until when', () => {
  const passes = fromWiki(table(ROWS));
  assert.deepEqual(passes.map((p) => p.id), [8, 7, 6]);
  assert.deepEqual(passes[1], { id: 7, name: 'Academia', from: START, until: END });
  assert.equal(passes[0].until, null);
  assert.deepEqual(openAt(passes, END - 1), { pass: passes[1], since: START });
  assert.deepEqual(openAt(passes, END), { pass: passes[0], since: END });
  assert.deepEqual(openAt(passes.slice(1), END + DAY), { pass: null, since: END }); // The next one isn't listed yet.
  assert.deepEqual(openAt([], END), { pass: null, since: 0 });
  for (const bad of [null, {}, table('')]) assert.throws(() => fromWiki(bad), /format/);
});

test('the wiki is asked once a day, and an older answer beats none', async () => {
  let saved = {};
  let [time, asked, works] = [END - 10 * DAY, 0, false];
  const rift = createRift({
    now: () => time, cache: { get: () => saved, update: (next) => { saved = { ...saved, ...next }; } },
    fetch: async () => { asked += 1; return { ok: works, status: 503, json: async () => table(ROWS) }; },
  });
  await rift.refresh();
  assert.deepEqual(rift.current(), { pass: null, since: 0, isKnown: false });
  works = true;
  await rift.refresh();
  assert.equal(asked, 1); // not again right away
  time += DAY / 24;
  await Promise.all([rift.refresh(), rift.refresh()]);
  assert.equal(asked, 2);
  assert.equal(rift.current().pass.name, 'Academia');
  time += DAY / 2;
  await rift.refresh();
  assert.equal(asked, 2);
  works = false;
  time += DAY;
  await rift.refresh();
  assert.equal(asked, 3);
  assert.equal(rift.current().pass.name, 'Academia');
});

test('progress counts the main pass to 70 and the deep pass to 100', () => {
  // The game shows the tier you are working on, which is one more than you have.
  const at = (have, days = 10) => Stats.riftProgress(have + 1, END, END - days * DAY);
  assert.deepEqual(at(45), { main: { done: 45, of: 70, left: 25, perDay: 2.5 }, deep: { done: 0, of: 30, left: 55, perDay: 5.5 }, left: 10 * DAY });
  assert.deepEqual(at(85).main, { done: 70, of: 70, left: 0, perDay: 0 });
  assert.deepEqual([at(85).deep.done, at(85).deep.left, at(100).deep.left], [15, 15, 0]);
  assert.equal(at(60, 0.25).main.perDay, 10); // On the last day, all that is left.
  assert.deepEqual([Stats.riftProgress(10, null, 0).left, Stats.riftProgress(10, null, 0).main.perDay], [null, null]);
  assert.deepEqual([1, 101, 102, 0, 4.5, NaN, '7'].map(isTier), [true, true, false, false, false, false, false]);
  assert.deepEqual([lasting(34 * DAY + 20.6 * 3600000), lasting(5.2 * 3600000), lasting(-1)], ['34d 20h', '5h 12m', '0h 0m']);
});

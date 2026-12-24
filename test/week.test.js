'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWeek, fromSite, withKnown } = require('../src/week');

const shrine = { id: 1, start: 100, end: 200, perks: [{ id: 'a', name: 'Boil Over', character: 'Kate Denson' }, { id: 'b', name: 'Hex: Retribution', character: null }] };
const events = [
  { name: 'BLOODHUNT!', multiplier: 2, start: 100, end: 150 }, { name: 'BONE CHILL', multiplier: 0, start: 90, end: 400 }, { name: null, multiplier: 0, start: 90, end: 400 },
  { name: 'Over', multiplier: 0, start: 1, end: 20 }, { name: 'Later', multiplier: 0, start: 180, end: 400 },
];

test('the shrine and events are read, without events that are over or have no name', () => {
  const week = fromSite(shrine, events, 120000);
  assert.deepEqual(week.shrine, { until: 200000, perks: [{ name: 'Boil Over', character: 'Kate Denson' }, { name: 'Hex: Retribution', character: null }] });
  assert.deepEqual(week.events.map((e) => [e.name, e.times]), [['BLOODHUNT!', 2], ['BONE CHILL', null], ['Later', null]]);
  for (const bad of [[{}, events], [{ ...shrine, perks: [] }, events], [shrine, {}], [null, null]]) assert.throws(() => fromSite(...bad, 0), /format/);
});

test('shrine perks get the names and pictures the app knows', () => {
  const known = [{ name: 'Hex: Retribution', image: 'r.png' }, { name: 'New Name', former: 'Old Name', image: 'n.png' }];
  assert.deepEqual(withKnown([{ name: 'Hex Retribution', character: 'x' }, { name: 'Old Name' }, { name: 'Brand New' }], known).map((p) => [p.name, p.image]),
    [['Hex: Retribution', 'r.png'], ['New Name', 'n.png'], ['Brand New', null]]);
});

test('it is asked for again after some hours or when the shrine changes, and never shows what is over', async () => {
  let saved = { week: null };
  let [time, asked, works] = [120000, 0, false];
  const week = createWeek({
    now: () => time, cache: { get: () => saved, update: (next) => { saved = { ...saved, ...next }; } },
    fetch: async (url) => { asked += 1; return { ok: works, status: 500, json: async () => (url.includes('shrine') ? shrine : events) }; },
  });
  const get = week.now;
  assert.equal(await get(), null);
  assert.equal(await week.events(), null);
  works = true;
  asked = 0;
  assert.deepEqual((await get()).events.map((e) => e.name), ['BLOODHUNT!', 'BONE CHILL']);
  await get();
  assert.equal(asked, 2);
  assert.deepEqual((await week.events()).map((e) => [e.name, e.from, e.until]), [['BLOODHUNT!', 100000, 150000], ['BONE CHILL', 90000, 400000], ['Over', 1000, 20000], ['Later', 180000, 400000]]);
  assert.equal(asked, 2);
  [time, works] = [250000, false];
  const later = await get();
  assert.deepEqual([asked, later.shrine, later.events.map((e) => e.name)], [4, null, ['BONE CHILL', 'Later']]);
  time = 500000;
  assert.equal(await get(), null);
});

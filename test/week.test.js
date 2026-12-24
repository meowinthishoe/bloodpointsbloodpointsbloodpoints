'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWeek, fromSite, fromWiki, withKnown } = require('../src/week');

const shrine = { id: 1, start: 100, end: 200, perks: [{ id: 'a', name: 'Boil Over', character: 'Kate Denson' }, { id: 'b', name: 'Hex: Retribution', character: null }] };
const events = [
  { name: 'BLOODHUNT!', multiplier: 2, start: 100, end: 150 }, { name: 'BONE CHILL', multiplier: 0, start: 90, end: 400 }, { name: null, multiplier: 0, start: 90, end: 400 },
  { name: 'Over', multiplier: 0, start: 1, end: 20 }, { name: 'Later', multiplier: 0, start: 180, end: 400 },
];

const HUNT = '{id = 4, rDate = "14.04.2017", eDate = "18.04.2017", name = "Easter Blood Hunt", icon = "x", tags = {"bloodHunt"}},';
const table = (rows) => ({ query: { pages: [{ revisions: [{ slots: { main: { content: `p.events = {\n${HUNT}\n${rows}}` } } }] }] } });
const utc = (...a) => Date.UTC(...a);

test('the wiki gives bloodpoint events, from 11 in the morning in New York', () => {
  const found = fromWiki(table(`{id = 186, rDate = "22.12.2026", eDate = "05.01.2027", name = "Blood Feast", icon = "Blood Feast Event", tags = {"bloodFeast"}},
    {id = 185, rDate = "08.12.2026", eDate = "05.01.2027", name = "Bone Chill 2026", icon = "Bone Chill"},\n{id = 64, rDate = "22.07.2022", eDate = "02.08.2022", name = "Surprise Blood Rush"},`));
  assert.deepEqual(found, [
    { name: 'BLOODHUNT!', times: 2, from: utc(2017, 3, 14, 15), until: utc(2017, 3, 18, 15) },
    { name: 'BLOODFEAST!', times: 3, from: utc(2026, 11, 22, 16), until: utc(2027, 0, 5, 16) },
    { name: 'BLOODRUSH!', times: 1.5, from: utc(2022, 6, 22, 15), until: utc(2022, 7, 2, 15) },
  ]);
  for (const bad of [null, {}, { query: { pages: [{ missing: true }] } }]) assert.throws(() => fromWiki(bad), /format/);
});

test('an event of the wiki counts when the site has no bloodpoint event then', () => {
  const same = { name: 'BLOODHUNT!', times: 2, from: 140000, until: 160000 };
  const missed = { name: 'BLOODFEAST!', times: 3, from: 160000, until: 300000 };
  const week = fromSite(shrine, events, 120000, [same, missed]);
  assert.deepEqual(week.events.map((e) => e.name), ['BLOODHUNT!', 'BONE CHILL', 'Later', 'BLOODFEAST!']);
  assert.deepEqual(week.named.filter((e) => e.name.startsWith('BLOOD')), [{ name: 'BLOODHUNT!', from: 100000, until: 150000 }, { name: 'BLOODFEAST!', from: 160000, until: 300000 }]);
});

test('without the wiki the site still counts, and the wiki is asked again sooner', async () => {
  const HOUR = 3600000;
  const start = utc(2026, 11, 24);
  let saved = { week: { time: start, shrine: { until: start * 2 }, events: [], named: [] } }; // as 1.16.0 kept it
  let [time, wiki] = [start, false];
  const long = { ...shrine, end: start };
  const week = createWeek({
    now: () => time, cache: { get: () => saved, update: (next) => { saved = { ...saved, ...next }; } },
    fetch: async (url) => ({ ok: wiki || !url.includes('wiki.gg'), status: 403, json: async () => (url.includes('wiki.gg') ? table('{rDate = "22.12.2026", eDate = "05.01.2027", name = "Blood Feast"}') : url.includes('shrine') ? long : events) }),
  });
  const names = async () => (await week.events()).map((e) => e.name);
  assert.ok(!(await names()).includes('BLOODFEAST!'));
  wiki = true;
  time += HOUR - 1;
  assert.ok(!(await names()).includes('BLOODFEAST!'));
  time += 1;
  assert.ok((await names()).includes('BLOODFEAST!'));
  // Once known, it stays when the wiki fails later.
  wiki = false;
  time += 6 * HOUR;
  assert.ok((await names()).includes('BLOODFEAST!'));
});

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
    fetch: async (url) => { asked += 1; return { ok: works, status: 500, json: async () => (url.includes('wiki.gg') ? table('') : url.includes('shrine') ? shrine : events) }; },
  });
  const get = week.now;
  assert.equal(await get(), null);
  assert.equal(await week.events(), null);
  works = true;
  asked = 0;
  assert.deepEqual((await get()).events.map((e) => e.name), ['BLOODHUNT!', 'BONE CHILL']);
  await get();
  assert.equal(asked, 3);
  assert.deepEqual((await week.events()).map((e) => [e.name, e.from, e.until]), [['BLOODHUNT!', 100000, 150000], ['BONE CHILL', 90000, 400000], ['Over', 1000, 20000], ['Later', 180000, 400000], ['BLOODHUNT!', utc(2017, 3, 14, 15), utc(2017, 3, 18, 15)]]);
  assert.equal(asked, 3);
  [time, works] = [250000, false];
  const later = await get();
  assert.deepEqual([asked, later.shrine, later.events.map((e) => e.name)], [6, null, ['BONE CHILL', 'Later']]);
  time = 500000;
  assert.equal(await get(), null);
});

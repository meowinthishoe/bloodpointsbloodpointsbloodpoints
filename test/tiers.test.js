'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { byPerk, createTiers, markBest, tiersInPage } = require('../src/tiers');

const perk = (name) => `<div><picture><img src="back.png" alt="" class="bg"/></picture><img src="x.png" alt="${name}" class="fg"/><p>${name}</p></div>`;
/** A page laid out like the real one, with made-up perks. */
const page = (n = 60) => ['Survivor', 'Killer'].map((r) => `<h2 class="a">${r}  <span>Tiers</span></h2>
  <h2>S</h2>${perk(`${r}&#x27;s Best`)}<h2>D</h2>${[...Array(n)].map((_, i) => perk(`${r} ${i}`)).join('')}<h2>TBD</h2>${perk(`${r} New`)}`).join('')
  + `<h2>Perk <span>List</span></h2>${perk('Survivor 1')}`;

test('the tier list is read per role, without perks that have no tier yet', () => {
  const list = tiersInPage(page());
  assert.equal(list.length, 122);
  assert.deepEqual(list[0], { name: 'Survivor\'s Best', role: 'survivor', tier: 'S' });
  assert.deepEqual(list.at(-1), { name: 'Killer 59', role: 'killer', tier: 'D' });
  assert.throws(() => tiersInPage(page(3)), /changed/);
  assert.throws(() => tiersInPage(''), /changed/);
});

test('tiers go with the app\'s names for perks', () => {
  const list = [{ name: 'Barbecue & Chili', role: 'killer', tier: 'A' }, { name: 'Dragon’s Grip', role: 'killer', tier: 'B' }, { name: 'Old Name', role: 'survivor', tier: 'C' }];
  const perks = [{ name: 'Barbecue & Chilli', role: 'killer' }, { name: 'Dragon\'s Grip', role: 'killer' }, { name: 'New Name', former: 'Old Name', role: 'survivor' }, { name: 'Unlisted', role: 'survivor' }];
  assert.deepEqual(byPerk(list, perks), { 'Barbecue & Chilli': 'A', 'Dragon\'s Grip': 'B', 'New Name': 'C' });
});

test('the list is kept for a week, and an old one is used when the site fails', async () => {
  let saved = { tiers: null };
  let [time, asked, works] = [0, 0, true];
  const get = createTiers({
    now: () => time, cache: { get: () => saved, update: (next) => { saved = { ...saved, ...next }; } },
    fetch: async () => { asked += 1; return { ok: works, status: 500, text: async () => page() }; },
  });
  works = false;
  assert.equal(await get(), null);
  works = true;
  assert.equal((await get()).length, 122);
  await get();
  assert.equal(asked, 2);
  [time, works] = [8 * 24 * 60 * 60 * 1000, false];
  assert.equal((await get()).length, 122);
  assert.equal(asked, 3);
});

test('good builds get the best items and add-ons', () => {
  const best = (names, kind, role) => markBest(names.map((name) => ({ name, role })), kind).filter((it) => it.best).map((it) => it.name);
  assert.deepEqual(best(['Ranger Med-Kit', 'Engineer’s Toolbox', 'Worn-Out Tools', 'Vigo\'s Fog Vial'], 'items'), ['Ranger Med-Kit', 'Engineer’s Toolbox']);
  assert.deepEqual(best(['Wire Spool', 'Hacksaw', 'Gel Dressings'], 'addOns', 'survivor'), ['Wire Spool', 'Gel Dressings']);
  assert.deepEqual(best(['Scraps'], 'addOns', 'killer'), []);
});

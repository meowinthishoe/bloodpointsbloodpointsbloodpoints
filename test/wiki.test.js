'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWiki, fromAnswer, gearInTable, perksInTable, sameName, toBlocks, withPictures, withPortraits } = require('../src/wiki');

const answer = (...html) => ({ parse: { text: `<div class="mw-parser-output">${html.map((h) => `<div class="answer">${h}</div>`).join('')}</div>` } });
const plain = (blocks) => blocks.map((b) => [b.level, b.parts.map((p) => p.text).join('')]);
// Laid out the way the wiki does it, with made-up words.
const PERK = `Doing a <i>Test</i> starts it:
<ul><li>Gives <b><span class="luaClr clr2" style="color: #199b1e;">+50&#160;%</span></b> <a href="/wiki/Speed">Speed</a><span class="iconLink"><span><a href="/x">icon text</a></span></span> <b>for</b> 3 seconds.<ul><li>Not &lt;twice&gt;.</li></ul></li></ul>
<p>It can't start<br />again.</p><p><i><span class="luaClr clr9">"A quote" — Someone</span></i></p>`;
const ERROR = '<strong class="error"><span class="scribunto-error mw-scribunto-error-1">Lua error in Module:Loadout.</span></strong>';

test('a description becomes paragraphs and points, without icons and quotes', () => {
  const blocks = toBlocks(PERK);
  assert.deepEqual(plain(blocks), [[0, 'Doing a Test starts it:'], [1, 'Gives +50 % Speed for 3 seconds.'], [2, 'Not <twice>.'], [0, 'It can\'t start'], [0, 'again.']]);
  assert.deepEqual(blocks[1].parts.filter((p) => p.bold).map((p) => p.text), ['+50 %', 'for']);
});

test('an answer without a description is null, and the second kind is used when the first has none', () => {
  assert.equal(fromAnswer(answer(ERROR)), null);
  assert.deepEqual(plain(fromAnswer(answer(ERROR, 'A trap.')).blocks), [[0, 'A trap.']]);
  assert.throws(() => fromAnswer({ error: {} }));
});

test('a long text is cut between paragraphs', () => {
  const long = fromAnswer(answer(Array.from({ length: 20 }, () => `<p>${'word '.repeat(30)}</p>`).join('')));
  assert.deepEqual([long.blocks.length, long.more], [5, true]);
  assert.equal(fromAnswer(answer('<p>Short.</p>')).more, false);
});

test('only another spelling counts as the same name', () => {
  assert.equal(sameName('Barbecue & Chili', ['Chilli', 'Barbecue & Chilli']), 'Barbecue & Chilli');
  assert.equal(sameName('Deja Vu', ['Déjà Vu']), 'Déjà Vu');
  assert.equal(sameName('Lithe', ['Leader', 'Lightweight']), null);
  assert.equal(sameName('Friends \'Til the End', ['One-Track Mind']), null);
});

/** A wiki that knows Lithe and Ranger Med-Kit. */
function setUp(spare) {
  let texts = { texts: {} };
  const state = { asked: [], online: true, time: 0 };
  const cache = { get: () => texts, update: (next) => { texts = { ...texts, ...next }; } };
  const { describe } = createWiki({
    spare, cache, now: () => state.time,
    fetch: async (address) => {
      if (!state.online) throw new Error('offline');
      const q = new URL(address).searchParams;
      state.asked.push(q.get('action'));
      const body = q.get('action') === 'opensearch' ? [q.get('search'), ['Ranger Med-Kit', 'Old Lithe']]
        : /1=Old Lithe\}/.test(q.get('text')) ? answer('Identical to <b>Lithe</b>.') : answer(/1=(Lithe|Ranger Med-Kit)\}/.test(q.get('text')) ? PERK : ERROR);
      return { ok: true, json: async () => body };
    },
  });
  return { describe, state };
}

test('a description is asked for once, and an old one is used when the wiki is away', async () => {
  const { describe, state } = setUp();
  const both = await Promise.all([describe('perk', 'Lithe'), describe('perk', 'Lithe')]);
  assert.deepEqual(both.map((r) => r.status), ['ok', 'ok']);
  await describe('perk', 'Lithe');
  assert.deepEqual(state.asked, ['parse']);
  state.time = 30 * 24 * 3600 * 1000;
  state.online = false;
  assert.equal((await describe('perk', 'Lithe')).status, 'ok');
  assert.equal((await describe('perk', 'Other')).status, 'error');
  state.online = true;
  await describe('perk', 'Lithe');
  assert.equal(state.asked.length, 1); // It was away a moment ago.
  state.time += 61 * 1000;
  await describe('perk', 'Lithe');
  assert.equal(state.asked.length, 2);
});

test('a name the wiki spells differently is found, an unknown one is not', async () => {
  const { describe, state } = setUp();
  assert.equal((await describe('item', 'Ranger Med-kit')).status, 'ok');
  assert.deepEqual(state.asked, ['parse', 'opensearch', 'parse']);
  assert.equal((await describe('perk', 'Something else')).status, 'none');
});

test('a perk that is only called identical to another gets the text of that one', async () => {
  const { describe, state } = setUp();
  assert.deepEqual((await describe('perk', 'Old Lithe')).blocks, (await describe('perk', 'Lithe')).blocks);
  await describe('perk', 'Old Lithe');
  assert.deepEqual(state.asked, ['parse', 'parse', 'parse']);
});

test('a twin that was found by looking for its name gets the text too', async () => {
  const { describe, state } = setUp();
  assert.deepEqual((await describe('perk', 'OldLithe')).blocks, (await describe('perk', 'Lithe')).blocks);
  assert.deepEqual(state.asked, ['parse', 'opensearch', 'parse', 'parse', 'parse']);
});

test('another site helps out when the wiki is away or has no text', async () => {
  const text = { blocks: [{ level: 0, parts: [{ text: 'Spare', bold: false }] }], more: false };
  const { describe, state } = setUp(async (kind, [name]) => (name === 'Unknown' ? null : text));
  assert.deepEqual(await describe('perk', 'Something else'), { status: 'ok', ...text, spare: true });
  assert.equal((await describe('perk', 'Unknown')).status, 'none');
  state.online = false;
  assert.equal((await describe('perk', 'Lithe')).spare, true);
  assert.equal((await describe('perk', 'Unknown thing')).spare, true);
  state.online = true;
  // It isn't kept in place of the wiki's text, which comes back after a minute.
  state.time += 61 * 1000;
  assert.equal((await describe('perk', 'Lithe')).spare, undefined);
});

test('a name the wiki refuses is left alone for a day, and others are still asked for', async () => {
  let [asked, saved] = [0, { texts: {} }];
  const text = { blocks: [{ level: 0, parts: [{ text: 'Spare', bold: false }] }], more: false };
  const { describe } = createWiki({
    now: () => 0, cache: { get: () => saved, update: (next) => { saved = { ...saved, ...next }; } }, spare: async () => text,
    fetch: async (address) => { asked += 1; const ok = !address.includes('Self-Preservation'); return { ok, status: ok ? 200 : 403, json: async () => answer(PERK) }; },
  });
  assert.equal((await describe('perk', 'Self-Preservation')).spare, true);
  assert.equal((await describe('perk', 'Self-Preservation')).spare, true);
  assert.equal(asked, 1);
  assert.equal((await describe('perk', 'Lithe')).spare, undefined);
});

test('a wiki that fails once is asked again when there is no other text', async () => {
  let [asked, saved] = [0, { texts: {} }];
  const { describe } = createWiki({
    now: () => 0, cache: { get: () => saved, update: (next) => { saved = { ...saved, ...next }; } },
    fetch: async () => { asked += 1; return { ok: asked > 1, status: 429, json: async () => answer(PERK) }; },
  });
  assert.equal((await describe('perk', 'Lithe')).status, 'ok');
  assert.equal(asked, 2);
});

test('names that could be read as wiki code are never sent', async () => {
  const { describe, state } = setUp();
  for (const [kind, name] of [['perk', 'Lithe}}{{x'], ['perk', 'a|b'], ['perk', '<b>'], ['perk', ''], ['perk', null], ['constructor', 'Lithe']]) {
    assert.deepEqual(await describe(kind, name), { status: 'none' });
  }
  assert.deepEqual(state.asked, []);
});

const ICONS = ['p.icons = {', '    ["Perk K0"] =    {iconFile = "IconPerks perkZero.png", paddingLeft = "4px"},', '    ["New Name"] =   "Old Name",', '    ["Old Name"] =   {iconFile = "iconPerks old&Name.png"},', '    ["Loop"] = "Loop",', '}'].join('\n');
/** A table as the wiki has it, with `more` lines. */
const table = (more, n = 60) => ({ query: { pages: [{ title: 'Module:Datatable/Icons', revisions: [{ slots: { main: { content: ICONS } } }] }, { title: 'Module:Datatable/Loadout', revisions: [{ slots: { main: { content: [
  'p.addons = {', '    ["Not a Perk"] = {id = 1, charType = \'S\'},', '}', '', 'p.perks = {',
  ...['S', 'K'].flatMap((r) => [...Array(n)].map((_, i) => `    ["Perk ${r}${i}"]   = {id = ${i}, units = {1}, charType = '${r}', level = 30},`)), ...more, '}', 'p.perksCount = #p.perks', 'p.powers = {', '    ["Bear Trap"] = {id = 1, charType = \'K\'},', '}',
].join('\n') } } }] }] } });

test('the list of perks leaves out old names and unused perks', () => {
  const list = perksInTable(table(['    ["Hex: \\"Quoted\\""] = {id = 9, charType = \'K\'},', '    ["Decisive Strike"] = {charType = \'S\', character = 6},', '    ["In the Dark"] = {id = 2, charType = \'K\', unused = true},']));
  assert.equal(list.length, 121);
  assert.deepEqual(list[120], { name: 'Hex: "Quoted"', role: 'killer', former: null, icon: null });
  assert.throws(() => perksInTable(table([], 3)), /changed/);
  assert.throws(() => perksInTable({}), /format/);
});

test('a renamed perk is there once, and perks have the wiki\'s pictures', () => {
  const list = perksInTable(table(['    ["Old Name"] = {id = 260, charType = \'K\', character = 34},', '    ["New Name"] = {id = 349, formerCharacter = 34, charType = \'K\', formerName = "Old Name", tags = {"Auras"}},', '    ["Loop"] = {id = 350, charType = \'K\'},']));
  assert.equal(list.length, 122);
  assert.deepEqual(list[120], { name: 'New Name', role: 'killer', former: 'Old Name', icon: 'https://deadbydaylight.wiki.gg/images/IconPerks_old%26Name.png' });
  assert.equal(list.find((p) => p.name === 'Perk K0').icon, 'https://deadbydaylight.wiki.gg/images/IconPerks_perkZero.png');
  assert.equal(list[121].icon, null);
  const [byOld] = withPictures([list[120]], [{ name: 'Old Name', role: 'killer', image: 'old.png' }]);
  assert.deepEqual([byOld.name, byOld.image, byOld.spare], ['Old Name', 'old.png', list[120].icon]);
  assert.deepEqual(withPictures([list[120]], [])[0], { name: 'New Name', role: 'killer', image: list[120].icon, spare: list[120].icon, former: 'Old Name' });
});

test('a list from before there were pictures is asked for again', async () => {
  let saved = { texts: {}, perks: { time: 0, list: [{ name: 'Lithe', role: 'survivor' }] } };
  let asked = 0;
  const { perks } = createWiki({ now: () => 1, cache: { get: () => saved, update: (next) => { saved = { gear: null, ...saved, ...next }; } }, fetch: async () => { asked += 1; return { ok: true, json: async () => table([]) }; } });
  assert.equal((await perks()).length, 120);
  await perks();
  assert.equal(asked, 1);
});

test('perks get the name and picture of the stats site', () => {
  const known = [{ name: 'Barbecue & Chili', role: 'killer', image: 'bbq.png' }, { name: 'Déjà Vu', role: 'survivor', image: 'dv.png' }];
  const list = [{ name: 'Barbecue & Chilli', role: 'killer' }, { name: 'Deja Vu', role: 'survivor' }, { name: 'Lithe', role: 'survivor' }];
  assert.deepEqual(withPictures(list, known).map(({ name, role, image }) => ({ name, role, image })), [...known, { name: 'Lithe', role: 'survivor', image: null }]);
  assert.deepEqual(withPictures(null, known), known);
});

test('characters, items and add-ons that can be brought into a match', () => {
  const many = (line) => [...Array(12)].map((_, i) => line(i));
  const page = (title, lines) => ({ title, revisions: [{ slots: { main: { content: lines.join('\n') } } }] });
  const answer_ = { query: { pages: [
    page('Module:Datatable/Icons', ['    ["Item 0"] = {iconFile = "iconItems zero.png"},', '    [\'"Seeing" - Mud\'] = {iconFile = "IconAddon mud.png"},']),
    page('Module:Datatable', ['survivors = {', ...many((i) => `\t{id = ${i + 1}, name = "Person ${i}", role = "x"},`), '\t{id = 20, name = \'William "Bill" Overbeck\', shortName = "Bill Overbeck"},', '}', 'p.survivors = survivors', 'killers = {', '\t{id = 1, name = "Trapper", power = "x"},', '}']),
    page('Module:Datatable/Loadout', ['p.items = {', ...many((i) => `    ["Item ${i}"] = {id = ${i}, rarity = 2, category = 7},`), '    ["Party Item"] = {rarity = 8, category = 7},', '}', 'p.itemsCount = 1',
      'p.addons = {', ...many((i) => `    ["Part ${i}"] = {id = ${i}, rarity = 1, itemsCategory = 7},`), '    [\'"Seeing" - Mud\'] = {rarity = 2, killer = 1},',
      '    ["Rope (Trap)"] = {rarity = 3, killer = 1, displayName = "Rope", multiName = true},', '    ["Old Bag"] = {rarity = 4, killer = 1, decom = true},', '}', 'p.addonsCount = 1']),
  ] } };
  const { characters, items, addOns } = gearInTable(answer_);
  assert.deepEqual([characters.length, items.length, addOns.length], [14, 12, 14]);
  assert.deepEqual(characters[12], { name: 'Bill Overbeck', role: 'survivor', id: 20, icon: null });
  assert.deepEqual(characters[13], { name: 'The Trapper', role: 'killer', id: 1, icon: null });
  assert.deepEqual(items[0], { name: 'Item 0', type: 7, icon: 'https://deadbydaylight.wiki.gg/images/IconItems_zero.png' });
  assert.deepEqual(addOns.slice(12), [{ name: '"Seeing" - Mud', role: 'killer', of: 1, icon: 'https://deadbydaylight.wiki.gg/images/IconAddon_mud.png' }, { name: 'Rope', role: 'killer', of: 1, icon: null }]);
  assert.throws(() => gearInTable({}), /format/);
  const [meg, other] = withPortraits([{ name: 'Meg Thomas', role: 'survivor', id: 2, icon: 'w.png' }, { name: 'New One', role: 'survivor', id: 3, icon: 'n.png' }], [{ name: 'MEG THOMAS', role: 'survivor', image: 's.png', played: true }]);
  assert.deepEqual(meg, { name: 'MEG THOMAS', role: 'survivor', id: 2, image: 's.png', spare: 'w.png', played: true });
  assert.deepEqual([other.image, other.played], ['n.png', false]);
});

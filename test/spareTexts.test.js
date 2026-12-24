'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSpareTexts, textOf, textsIn } = require('../src/spareTexts');

const many = Object.fromEntries([...Array(25)].map((_, i) => [`P${i}`, { name: `Perk ${i}`, description: `Does ${i}.` }]));

test('numbers are filled in, with a question mark for one that is missing', () => {
  assert.equal(textOf({ description: 'You gain {Tunable.S1.Haste%}% {Keyword.DeepWound} for {Tunable.S1.Time}s.', tunables: { 'haste%': [50], time: [60, 50, 40] } }), 'You gain 50% <b>Deep Wound</b> for 60/50/40s.');
  assert.equal(textOf({ description: 'Within {Tunable.S1.Range}m.', tunables: {} }), 'Within ?m.');
  assert.equal(textOf({ description: 'Boots of {0}' }), null);
  assert.equal(textOf({ description: null }), null);
  assert.equal(textOf({ description: 'Her craft.Lasts <b>10 seconds</b>Fog expands to <b>8</b>.<b>Increases</b> it.' }), 'Her craft.<br>Lasts <b>10 seconds</b><br>Fog expands to <b>8</b>.<br><b>Increases</b> it.');
});

test('a name with two different texts is left out', () => {
  const names = textsIn({ ...many, a: { name: 'Pocket Watch', description: 'One.' }, b: { name: 'Pocket Watch', description: 'Two.' }, c: { name: 'Rope', description: 'Same.' }, d: { name: 'Rope', description: 'Same.' } }).map(([n]) => n);
  assert.deepEqual([names.length, names.includes('Pocket Watch'), names.includes('Rope')], [26, false, true]);
  assert.throws(() => textsIn([]), /format/);
});

test('one list per kind is asked for and kept, and names may be spelled differently', async () => {
  let saved = { lists: {} };
  let asked = 0;
  const spare = createSpareTexts({ now: () => 0, cache: { get: () => saved, update: (next) => { saved = { ...saved, ...next }; } }, fetch: async () => { asked += 1; return { ok: true, json: async () => ({ ...many, x: { name: 'Barbecue & Chili', description: 'Shows <b>Auras</b>.' } }) }; } });
  const [one, two] = await Promise.all([spare('perk', ['Barbecue & Chilli']), spare('perk', ['New Name', 'Perk 7'])]);
  assert.deepEqual(one.blocks[0].parts.map((p) => p.text), ['Shows ', 'Auras', '.']);
  assert.equal(two.blocks[0].parts[0].text, 'Does 7.');
  assert.equal(await spare('perk', ['Nothing like it']), null);
  assert.equal(await spare('constructor', ['Perk 7']), null);
  assert.equal(asked, 1);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWiki, fromAnswer, sameName, toBlocks } = require('../src/wiki');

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
function setUp() {
  let texts = { texts: {} };
  const state = { asked: [], online: true, time: 0 };
  const cache = { get: () => texts, update: (next) => { texts = { ...texts, ...next }; } };
  const describe = createWiki({
    cache, now: () => state.time,
    fetch: async (address) => {
      if (!state.online) throw new Error('offline');
      const q = new URL(address).searchParams;
      state.asked.push(q.get('action'));
      const body = q.get('action') === 'opensearch' ? [q.get('search'), ['Ranger Med-Kit']]
        : answer(/1=(Lithe|Ranger Med-Kit)\}/.test(q.get('text')) ? PERK : ERROR);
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
  assert.equal(state.asked.length, 2);
});

test('a name the wiki spells differently is found, an unknown one is not', async () => {
  const { describe, state } = setUp();
  assert.equal((await describe('item', 'Ranger Med-kit')).status, 'ok');
  assert.deepEqual(state.asked, ['parse', 'opensearch', 'parse']);
  assert.equal((await describe('perk', 'Something else')).status, 'none');
});

test('names that could be read as wiki code are never sent', async () => {
  const { describe, state } = setUp();
  for (const [kind, name] of [['perk', 'Lithe}}{{x'], ['perk', 'a|b'], ['perk', '<b>'], ['perk', ''], ['perk', null], ['constructor', 'Lithe']]) {
    assert.deepEqual(await describe(kind, name), { status: 'none' });
  }
  assert.deepEqual(state.asked, []);
});

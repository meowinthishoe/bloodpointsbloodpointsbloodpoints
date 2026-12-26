'use strict';
const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createReader } = require('../src/scoreboard');
const { decode, shape } = require('./png');

const screen = decode(path.join(__dirname, 'fixtures', 'scoreboard.png'));
let reader;
before(() => { reader = createReader(); });
after(() => reader.stop());

test('reads the score and balance off a full screen', async () => {
  assert.deepEqual(await reader.read(shape(screen, 1920, 1080)), { board: true, score: 27228, killer: false, balance: 647167 });
});

test('a window of another shape never gives a number with digits missing', async () => {
  const shapes = [[1920, 1024], [1920, 1031], [1920, 1060], [1920, 1152], [1788, 1080], [2030, 1080],
    [1920, 1080, 60], [1920, 1080, 80], [1920, 1080, 0, 31]];
  for (const s of shapes) {
    const { score, balance } = await reader.read(shape(screen, ...s));
    assert.ok([27228, null].includes(score), `score ${score} at ${s}`);
    assert.ok([647167, null].includes(balance), `balance ${balance} at ${s}`);
  }
});

test('the text reader stops when idle, skips pictures it just read, and starts again', async () => {
  const lazy = createReader({ idle: 50 });
  const expected = { board: true, score: 27228, killer: false, balance: 647167 };
  const picture = shape(screen, 1920, 1080);
  const rested = () => new Promise((r) => { setTimeout(r, 200); });
  assert.equal(lazy.isRunning(), false);
  assert.deepEqual(await lazy.read(picture), expected);
  assert.equal(lazy.isRunning(), true);
  await rested();
  assert.equal(lazy.isRunning(), false);
  assert.deepEqual(await lazy.read(picture), expected);
  assert.equal(lazy.isRunning(), false, 'the same picture needs no text reader');
  // Two at once, on a reader that has to start again.
  const wider = shape(screen, 2000, 1125);
  const [a, b] = await Promise.all([lazy.read(wider), lazy.read(picture)]);
  assert.equal(a.score, 27228);
  assert.deepEqual(b, expected);
  await rested();
  assert.equal(lazy.isRunning(), false);
});

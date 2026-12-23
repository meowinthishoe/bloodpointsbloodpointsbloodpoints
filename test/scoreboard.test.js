'use strict';
const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createReader } = require('../src/scoreboard');

/** Just enough PNG for the fixture: 8 bits per channel, RGB or RGBA, not interlaced. */
function decode(file) {
  const png = fs.readFileSync(file);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const n = { 2: 3, 6: 4 }[png[25]];
  assert.ok(png[24] === 8 && n && png[28] === 0, 'unsupported fixture');
  const parts = [];
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + size));
    at += size + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(parts));
  const row = width * n;
  const px = Buffer.alloc(row * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (row + 1)];
    for (let x = 0; x < row; x += 1) {
      const a = x >= n ? px[y * row + x - n] : 0;
      const b = y ? px[(y - 1) * row + x] : 0;
      const c = x >= n && y ? px[(y - 1) * row + x - n] : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      px[y * row + x] = raw[y * (row + 1) + 1 + x] + [0, a, b, (a + b) >> 1, paeth][filter];
    }
  }
  return { width, height, at: (x, y) => { const i = y * row + x * n; return [px[i + 2], px[i + 1], px[i], 255]; } };
}

/** Stretches the picture to a size, then cuts pixels off the left and top. */
function shape(src, width, height, left = 0, top = 0) {
  const [w, h] = [width - left, height - top];
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      data.set(src.at(Math.floor((x + left) * src.width / width), Math.floor((y + top) * src.height / height)), (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data };
}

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

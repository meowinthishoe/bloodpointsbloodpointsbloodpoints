'use strict';
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRiftReader, ringTier } = require('../src/riftScreen');
const { decode, shape } = require('./png');

const picture = (name) => decode(path.join(__dirname, 'fixtures', name));
const endless = picture('rift-endless.png'); // the corner with the ring, of a real screen
const base = shape(endless, 1920, 1080);
const digits = picture('digits.png'); // 0 to 9 in the game's font, each 60 wide
const reader = createRiftReader();
after(() => reader.stop());

/** That screen with a number in its ring, all of it `lower` lines down. */
function withTier(n, lower = 0) {
  const image = lower ? shape({ ...endless, at: (x, y) => endless.at(x, Math.max(0, y - lower)) }, 1920, 1080) : { ...base, data: Buffer.from(base.data) };
  const k = 0.45; // so its digits are 29 lines high
  const wide = 49 * k; // from one digit to the next
  const text = String(n);
  const left = 166 - (text.length * wide) / 2;
  const top = 279 + lower - 40 * k;
  for (let y = 256 + lower; y < 304 + lower; y += 1) image.data.fill(25, (y * 1920 + 118) * 4, (y * 1920 + 214) * 4);
  const FINE = 4; // points to look at in each direction of a pixel
  [...text].forEach((d, i) => {
    for (let y = Math.floor(top); y < top + 80 * k; y += 1) {
      for (let x = Math.floor(left + i * wide - 3); x < left + (i + 1) * wide + 3; x += 1) {
        let sum = 0;
        for (let p = 0; p < FINE * FINE; p += 1) {
          const dx = Math.floor((x + ((p % FINE) + 0.5) / FINE - left - i * wide) / k + 5.5);
          const dy = Math.floor((y + (Math.floor(p / FINE) + 0.5) / FINE - top) / k);
          if (dx >= 0 && dy >= 0 && dx < 60 && dy < 80) sum += digits.at(Number(d) * 60 + dx, dy)[0];
        }
        const at = (y * 1920 + x) * 4;
        image.data.fill(Math.max(image.data[at], Math.round(sum / FINE / FINE)), at, at + 3);
      }
    }
  });
  return image;
}

test('every tier from 1 to 100 is read, also where the ring is lower', () => {
  for (let n = 1; n <= 100; n += 1) assert.equal(ringTier(withTier(n))?.tier, n, `tier ${n}`);
  for (const n of [1, 9, 45, 77, 100]) assert.deepEqual(ringTier(withTier(n, 16)), { tier: n, lower: 16.5 });
});

test('the endless tier of a real screen counts as 101, and a tier has to be read twice', async () => {
  for (const [w, h] of [[1920, 1080], [2560, 1440], [3840, 2160], [1600, 900]]) assert.equal(ringTier(shape(endless, w, h))?.tier, 101, `at ${w}`);
  assert.deepEqual(await reader.read(base, 0), { tier: 101, sure: false });
  assert.deepEqual(await reader.read(base, 3000), { tier: 101, sure: true });
  assert.deepEqual(await reader.read(withTier(45), 4000), { tier: 45, sure: false });
  assert.deepEqual(await reader.read(withTier(45), 60000), { tier: 45, sure: false }); // too long ago
  assert.deepEqual(await reader.read(withTier(46, 16), 61000), { tier: 46, sure: false });
});

test('the tier of a real screen is read at any size', async () => {
  const three = picture('rift-3.png');
  for (const [w, h] of [[2000, 1126], [1920, 1080], [2560, 1440], [3840, 2160], [1600, 900], [1280, 720]]) {
    assert.equal((await reader.read(shape(three, w, h), 0))?.tier, 3, `at ${w}`);
  }
});

test('a number there on any other screen is not a tier', async () => {
  const image = withTier(45);
  for (let y = 345; y < 385; y += 1) image.data.fill(40, (y * 1920 + 90) * 4, (y * 1920 + 260) * 4); // no fragments
  assert.equal(await reader.read(image, 0), null);
  for (const name of ['scoreboard.png', 'map.png', 'bloodweb-lobby.png', 'bloodweb-unlocks.png', 'prestige-54.png', 'spend-bloodpoints.png']) {
    assert.equal(await reader.read(shape(picture(name), 1920, 1080), 0), null, name);
  }
});

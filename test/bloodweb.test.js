'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createMissed, createPrestiges, createPurchase, createVisit, isSpending, readBloodweb, readLevels } = require('../src/bloodweb');
const { decode, shape } = require('./png');

const picture = (name) => decode(path.join(__dirname, 'fixtures', name));
const real = { 63: picture('prestige-63.png'), 60: picture('prestige-60.png'), 54: picture('prestige-54.png'), 48: picture('prestige-48.png') };
const base = shape(real[54], 1920, 1080);
const full = () => ({ ...base, data: Buffer.from(base.data) });
const digits = picture('digits.png'); // 0 to 9 in the game's font, each 60 wide

/** A real screen with another number on its crest, in front of a flat `back`. */
function withNumber(n, back) {
  const image = full();
  const wide = 49; // from one digit to the next
  const text = String(n);
  const left = Math.round(679 - (text.length * wide) / 2 - (60 - wide) / 2);
  for (let y = 0; y < 80; y += 1) for (let x = 585; x < 775; x += 1) image.data.fill(back, ((y + 490) * 1920 + x) * 4, ((y + 490) * 1920 + x) * 4 + 3);
  [...text].forEach((d, i) => {
    const ink = (x, y) => (x < 0 || y < 0 || x >= 60 || y >= 80 ? 0 : digits.at(d * 60 + x, y)[0]);
    for (let y = 0; y < 80; y += 1) {
      for (let x = 0; x < 60; x += 1) {
        const at = ((y + 490) * 1920 + left + i * wide + x) * 4;
        const dark = Math.max(ink(x - 2, y), ink(x + 2, y), ink(x, y - 2), ink(x, y + 2)) > 100; // the edge around it
        const v = ink(x, y);
        if (v > 0) image.data.fill(Math.max(v, dark ? 0 : image.data[at]), at, at + 3);
        else if (dark) image.data.fill(20, at, at + 3);
      }
    }
  });
  return image;
}

/** Hides the "1" in "BLOODWEB LEVEL 1", and puts `strokes` there: [x, width]. */
function withLevel(image, strokes) {
  const paint = (x, w, v) => { for (let y = 76; y < 92; y += 1) image.data.fill(v, (y * 1920 + x) * 4, (y * 1920 + x + w) * 4); };
  paint(546, 60, 0);
  for (const [x, w] of strokes) paint(x, w, 180);
  return image;
}

test('the crest of a new prestige is found on real screens of any size', () => {
  for (const [w, h] of [[1920, 1080], [2560, 1440], [3840, 2160], [1600, 900]]) {
    for (const n of [48, 54, 60, 63]) assert.deepEqual(readBloodweb(shape(real[n], w, h)), { open: true, prestige: { number: n } }, `${n} at ${w}`);
  }
});

test('every prestige from 1 to 100 is read, on dark and nearly white crests', () => {
  for (let n = 1; n <= 100; n += 1) {
    for (const back of [30, 200]) assert.deepEqual(readBloodweb(withNumber(n, back)).prestige, { number: n }, `${n} on ${back}`);
  }
  assert.deepEqual(readBloodweb(withNumber(101, 30)).prestige, { number: null }); // There is no such prestige.
});

test('a level you reach is not a prestige', () => {
  const read = (n, strokes) => readBloodweb(withLevel(withNumber(n, 30), strokes)).prestige;
  assert.deepEqual(read(12, [[553, 6]]), { number: 12 }); // level 1
  assert.equal(read(12, [[553, 6], [564, 9]]), null); // 12
  assert.equal(read(11, [[553, 6], [564, 6]]), null); // 11
  assert.equal(read(7, [[553, 9]]), null); // 7
  assert.deepEqual(read(51, [[553, 9]]), { number: 51 }); // No level is this high.
});

test('other screens have no prestige', () => {
  assert.deepEqual(readBloodweb(shape(picture('scoreboard.png'), 1920, 1080)), { open: false, prestige: null });
  assert.deepEqual(readBloodweb({ width: 1920, height: 1080, data: Buffer.alloc(1920 * 1080 * 4, 255) }), { open: false, prestige: null });
  assert.deepEqual(readBloodweb({ width: 800, height: 600, data: Buffer.alloc(800 * 600 * 4) }), { open: false, prestige: null });
  const empty = full();
  for (let y = 430; y < 670; y += 1) empty.data.fill(40, (y * 1920 + 550) * 4, (y * 1920 + 810) * 4);
  assert.deepEqual(readBloodweb(empty), { open: true, prestige: null }); // the bloodweb without a crest
});

test('each prestige gives one picture, the second one seen', () => {
  const got = [];
  const prestiges = createPrestiges(({ number, picture: p }) => got.push([number, p]));
  let time = 0;
  const see = (...numbers) => numbers.forEach((n) => { time += 500; prestiges.see({ time, prestige: n === undefined ? null : { number: n }, picture: time }); });
  see(undefined, 54, 54, 54, undefined, 54);
  assert.deepEqual(got.splice(0), [[54, 1500]]);
  see(55, 55, undefined); // right after it
  assert.deepEqual(got.splice(0), [[55, 4000]]);
  see(56, undefined); // It was gone at the second look.
  assert.deepEqual(got.splice(0), [[56, 5000]]);
  see(null, 57, null, undefined); // The number was unclear at first.
  assert.deepEqual(got.map(([n]) => n), [57]);
  got.length = 0;
  time += 60000;
  see(null, undefined); // Once and unclear is too little.
  assert.deepEqual(got, []);
  see(null, null, null);
  assert.deepEqual(got.splice(0).map(([n]) => n), [null]);
  time += 60000;
  see(57, 57); // another character
  assert.deepEqual(got.map(([n]) => n), [57]);
});

test('it keeps looking often while a window hides the bloodweb', () => {
  const popup = picture('spend-bloodpoints.png');
  for (const [w, h] of [[1920, 1080], [2560, 1440]]) assert.deepEqual(readBloodweb(shape(popup, w, h)), { open: true, prestige: null });
  const visit = createVisit();
  const see = (sec, open, balance) => visit.see({ time: sec * 1000, open, balance });
  assert.equal(see(0, false), false);
  assert.equal(see(1, true, 5), true);
  assert.equal(see(20, false, null), true); // "Unlocking", without a balance
  assert.equal(see(32, false, null), false); // It takes too long, so it is something else.
  assert.equal(see(40, true), true);
  assert.equal(see(41, false, 5), false); // another page
  assert.equal(see(42, false, null), false);
});

test('the bloodweb is recognised in a lobby, behind the names of others', () => {
  const lobby = picture('bloodweb-lobby.png');
  for (const [w, h] of [[1920, 1080], [2560, 1440], [1600, 900]]) assert.deepEqual(readBloodweb(shape(lobby, w, h)), { open: true, prestige: null }, `at ${w}`);
  const image = shape(lobby, 1920, 1080);
  for (let y = 325; y < 360; y += 1) image.data.fill(60, (y * 1920 + 195) * 4, (y * 1920 + 225) * 4);
  assert.equal(readBloodweb(image).open, false); // without the arrow it is another page
});

test('it hurries from when you bought levels until the crest shows', () => {
  assert.equal(isSpending(shape(picture('spend-bloodpoints.png'), 1920, 1080)), true);
  assert.equal(isSpending(full()), false);
  const purchase = createPurchase();
  const see = (sec, spending, prestige = null) => purchase.see({ time: sec * 1000, spending, prestige });
  assert.deepEqual([see(0, false), see(1, true), see(60, true), see(61, false), see(74, false), see(76, false)], [false, false, false, true, true, false]);
  assert.deepEqual([see(80, true), see(81, false), see(82, false, { number: 58 }), see(83, false)], [false, true, false, false]);
});

test('reads which prestige you have and buy, and that you got it', () => {
  const nothing = { spending: null, unlocked: false, now: null, levelOne: false };
  for (const [w, h] of [[1920, 1080], [2560, 1440], [3840, 2160]]) {
    assert.deepEqual(readLevels(shape(picture('spend-64-to-65.png'), w, h)), { ...nothing, spending: { from: 64, to: 65 } }, `at ${w}`);
    assert.deepEqual(readLevels(shape(picture('bloodweb-unlocks.png'), w, h)), { ...nothing, unlocked: true }, `at ${w}`);
  }
  assert.deepEqual(readLevels(shape(picture('spend-bloodpoints.png'), 1920, 1080)).spending, { from: null, to: null });
  for (const name of ['scoreboard.png', 'bloodweb-lobby.png']) assert.deepEqual(readLevels(shape(picture(name), 1920, 1080)), nothing);
  // The crest beside the name: the one of the window, made smaller, on a page of the bloodweb.
  const page = shape(picture('bloodweb-lobby.png'), 1920, 1080);
  const crest = picture('spend-64-to-65.png');
  for (let y = 0; y < 26; y += 1) for (let x = 0; x < 40; x += 1) page.data.set(crest.at(Math.floor(1064 + (x - 20) * 1.35), Math.floor(655 + (y - 13) * 1.35)), ((y + 58) * 1920 + x + 305) * 4);
  assert.equal(readLevels(page).now, 65);
  // A real one, of which the digit is not as white.
  const header = picture('header-9.png');
  for (let y = 0; y < 60; y += 1) for (let x = 0; x < 320; x += 1) page.data.set(header.at(x, y), ((y + 40) * 1920 + x + 270) * 4);
  assert.deepEqual(readLevels(page), { ...nothing, now: 9, levelOne: true });
});

test('it looks often at what you got, also when it was not at the bloodweb before', () => {
  assert.deepEqual(readBloodweb(shape(picture('bloodweb-unlocks.png'), 1920, 1080)), { open: true, prestige: null });
});

test('a prestige is noticed after its crest was missed', () => {
  const got = [];
  const missed = createMissed(({ number }) => got.push(number));
  const nothing = { spending: null, unlocked: false, now: null };
  const buy = (from, to) => missed.see({ ...nothing, spending: { from, to } });
  const unlock = () => missed.see({ ...nothing, unlocked: true });
  const page = (...numbers) => numbers.forEach((now) => missed.see({ ...nothing, now }));
  const all = () => got.splice(0);
  buy(64, 64); buy(64, 65); buy(64, null); page(null); unlock(); page(null, 65);
  assert.deepEqual(all(), []); // seen once
  page(65, 65, 65);
  assert.deepEqual(all(), [65]);
  buy(64, 65); page(64, 64, 65, 65); // You cancelled, and looked at someone else.
  assert.deepEqual(all(), []);
  buy(64, 64); unlock(); page(64, 64, 65, 65); // only levels
  assert.deepEqual(all(), []);
  buy(64, 65); unlock(); page(70, 70); // someone else
  assert.deepEqual(all(), []);
  buy(64, 65); missed.forget(65); unlock(); page(65, 65); // The crest was seen.
  assert.deepEqual(all(), []);
  buy(64, 65); unlock(); buy(65, 66); unlock(); page(66, 66); // twice in a row
  assert.deepEqual(all(), [65, 66]);
  buy(null, null); unlock(); page(65, 65);
  assert.deepEqual(all(), []);
});

test('a missed prestige is noticed however little of it was seen', () => {
  const got = [];
  const missed = createMissed(({ number, picture: p }) => got.push([number, p]));
  let time = 0;
  const see = (what) => { time += 700; missed.see({ time, open: false, spending: null, unlocked: false, now: null, levelOne: false, picture: time, ...what }); };
  const buy = (from, to) => see({ open: true, spending: { from, to } });
  const unlock = () => see({ open: true, unlocked: true });
  const page = (now, levelOne = true) => see({ open: true, now, levelOne });
  const all = () => got.splice(0).map(([n]) => n);

  buy(7, 8); unlock(); page(8); buy(8, 8); // You bought more before the second look at the page.
  assert.deepEqual(got.splice(0), [[8, 2100]]); // with the picture of that page
  buy(8, 9); missed.forget(9); unlock(); page(9); buy(9, 9); // The next crest was seen.
  assert.deepEqual(all(), []);
  buy(9, null); unlock(); buy(null, null); buy(10, 10); // The page was not seen, nor what you would get.
  assert.deepEqual(all(), [10]);
  buy(10, 10); unlock(); page(10, false); buy(10, 10); // only levels
  assert.deepEqual(all(), []);
  buy(10, 11); unlock(); page(10, false); buy(11, 11); // Not enough bloodpoints, and then someone else.
  assert.deepEqual(all(), []);

  buy(12, 13); page(13); page(13); // What you got was not seen.
  assert.deepEqual(all(), [13]);
  buy(13, 14); see({}); buy(14, 14); // Nor was the page.
  assert.deepEqual(all(), [14]);
  buy(14, 15); page(14, false); page(14, false); page(15); page(15); buy(15, 15); // You cancelled, and then looked at someone else.
  assert.deepEqual(all(), []);
  buy(15, 16); page(16, false); page(16, false); // someone else, who isn't at level 1
  assert.deepEqual(all(), []);
  buy(16, 17); time += 60000; page(17); page(17); // much later
  assert.deepEqual(all(), []);
  buy(17, 18); missed.forget(18); page(18); page(18); buy(18, 18); // The crest was seen.
  assert.deepEqual(all(), []);

  const other = () => { buy(1, 1); unlock(); page(1, false); page(1, false); }; // Nothing is known after this.
  other(); unlock(); page(20); page(20); // "SPEND BLOODPOINTS" was not seen.
  assert.deepEqual(all(), [20]);
  other(); unlock(); page(20); buy(20, 20);
  assert.deepEqual(all(), [20]);
  other(); unlock(); page(20, false); page(20, false); page(21); page(21); // only levels, and then someone else
  assert.deepEqual(all(), []);
  other(); missed.forget(null); unlock(); page(20); page(20); // The crest was seen, but unclear.
  assert.deepEqual(all(), []);
  other(); unlock(); time += 60000; page(30); page(30); // Much later it can be someone else.
  assert.deepEqual(all(), []);
});

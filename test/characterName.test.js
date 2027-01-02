'use strict';
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { readBloodweb } = require('../src/bloodweb');
const { createNameReader, findName, OUTFITS } = require('../src/characterName');
const { decode, shape } = require('./png');

const NAMES = ['Meg Thomas', 'Ada Wong', 'Lee Yun-jin', 'Leon Scott Kennedy', 'Detective David Tapp', 'Ashley J. Williams', 'Élodie Rakoto', 'Thalita Lyra', 'Renato Lyra', 'Rick Grimes', 'Michonne Grimes',
  'Vee Boonyasak', 'Aestri Yazar & Baermar Uraz', 'The Pig', 'The Oni', 'The Hag', 'The Good Guy', 'The Skull Merchant'];
const reader = createNameReader({ names: async () => NAMES });
after(() => reader.stop());

test('finds the character, also when the start of the name is covered', () => {
  const who = (...texts) => findName(texts, NAMES);
  assert.equal(who('MEG THOMAS\n'), 'Meg Thomas');
  assert.equal(who('\\ FE BOONYASAK', "'FE BOONYASAK", '“E BOONYASAK'), 'Vee Boonyasak');
  assert.equal(who('\\ WONG'), 'Ada Wong');
  assert.equal(who('E PIG'), 'The Pig');
  assert.equal(who('NATO LYRA'), 'Renato Lyra');
  assert.equal(who('ALITA LYRA'), 'Thalita Lyra');
  assert.equal(who('ELODIE RAKOTO'), 'Élodie Rakoto');
});

test('finds the character when the game writes the name another way', () => {
  const who = (text, names = NAMES) => findName([text], names);
  assert.equal(who('LEON S. KENNEDY'), 'Leon Scott Kennedy');
  assert.equal(who('LEON S. KENNEDY', ['Leon S. Kennedy', 'Leon Scott Kennedy']), 'Leon S. Kennedy'); // the same person twice
  assert.equal(who('DETECTIVE TAPP'), 'Detective David Tapp');
  assert.equal(who('ASH WILLIAMS'), 'Ashley J. Williams');
  assert.equal(who('YUN-JIN LEE'), 'Lee Yun-jin');
  assert.equal(who('AESTRI YAZAR'), 'Aestri Yazar & Baermar Uraz');
});

test('finds outfits with a name of their own', () => {
  const all = [...NAMES, ...OUTFITS];
  for (const name of all) assert.equal(findName([name.toUpperCase()], all), name);
  assert.equal(findName(['28', '2B', '28'], all), '2B'); // as small letters can read
  assert.equal(findName(['2B', '', 'Z'], all), null);
  assert.equal(findName(['2B OR NOT'], all), null);
  assert.equal(findName(['2B'], NAMES), null);
});

test('says nothing when it can be anyone', () => {
  assert.equal(findName(['LYRA'], NAMES), null);
  assert.equal(findName(['', '\\ |', '..'], NAMES), null);
  assert.equal(findName(['SOMEONE BRAND NEW'], NAMES), null);
  assert.equal(findName(['MEG THOMAS'], []), null);
});

test('reads the name off real screens, one with blood over its first letters', async () => {
  for (const n of [63, 60]) {
    const screen = decode(path.join(__dirname, 'fixtures', `prestige-${n}.png`));
    for (const [w, h] of [[1920, 1080], [2560, 1440], [1280, 720]]) assert.equal(await reader.read(shape(screen, w, h)), 'Vee Boonyasak', `${n} at ${w}`);
  }
  assert.equal(await reader.read(shape(decode(path.join(__dirname, 'fixtures', 'prestige-54.png')), 1920, 1080)), null); // The name isn't in this one.
});

test('reads the name of an outfit off a real screen', async () => {
  const screen = decode(path.join(__dirname, 'fixtures', 'prestige-13-2b.png'));
  for (const [w, h] of [[1920, 1080], [2560, 1440], [1280, 720]]) {
    const image = shape(screen, w, h);
    assert.equal(await reader.read(image), '2B', `at ${w}`);
    assert.deepEqual(readBloodweb(image).prestige, { number: 13 }, `at ${w}`);
  }
});

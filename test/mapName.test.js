'use strict';
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createMapReader, findMap, mapPicture } = require('../src/mapName');
const { decode, shape } = require('./png');

const reader = createMapReader();
after(() => reader.stop());

test('finds the map in lines that are not read perfectly', () => {
  const name = (lines, more) => findMap(lines, more)?.name;
  assert.equal(name(['x', 'COAL T0WER I I']), 'Coal Tower');
  assert.equal(name(['BADHAM PRESCHOOL lV']), 'Badham Preschool');
  assert.equal(name(['RACCOON CITY POLICE STATION', 'EAST WING', 'RACCOON CITY']), 'Raccoon City Police Station East Wing');
  assert.equal(name(['LEAVE THE GAME']), undefined);
  assert.equal(name(['THE GAME']), undefined); // in too many other texts
  assert.deepEqual(findMap(['THE GAME', 'GIDEON MEAT PLANT']), { name: 'The Game', sure: true });
  assert.deepEqual(findMap(['DEAD SANDS']), { name: 'Dead Sands', sure: false });
  assert.equal(name(['BRAND NEW PLACE']), undefined);
  assert.equal(name(['BRAND NEW PLACE'], ['Brand New Place']), 'Brand New Place'); // one you played
});

test('the picture of a map comes from your games', () => {
  const matches = [{ map: 'Coal Tower' }, { map: 'Treatment Theater', mapImage: 'a.png' }, { map: null }, { map: 'Coal Tower II', mapImage: 'b.png' }];
  assert.equal(mapPicture(matches, 'Treatment Theatre'), 'a.png');
  assert.equal(mapPicture(matches, 'Coal Tower'), 'b.png');
  assert.equal(mapPicture(matches, 'The Game'), null);
  const wing = (side) => `Raccoon City Police Station ${side} Wing`;
  assert.equal(mapPicture([{ map: wing('West'), mapImage: 'w.png' }], wing('East')), null);
});

test('reads the map off a screen', async () => {
  const map = decode(path.join(__dirname, 'fixtures', 'map.png'));
  assert.equal(await reader.read(shape(map, 1280, 720), 0), 'Suffocation Pit');
  assert.equal(await reader.read(shape(decode(path.join(__dirname, 'fixtures', 'scoreboard.png')), 1920, 1080), 0), null);
});

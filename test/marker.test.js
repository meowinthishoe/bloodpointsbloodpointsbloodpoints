'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMarker } = require('../src/marker');

/** A computer where another program has `taken`. */
function setUp(taken = []) {
  const keys = new Map();
  const marks = [];
  let key = 'F8';
  const marker = createMarker({
    wanted: () => key, onMark: (on) => marks.push(on),
    shortcut: { register: (k, fn) => { if (taken.includes(k)) return false; keys.set(k, fn); return true; }, unregister: (k) => keys.delete(k) },
  });
  return { marker, keys, marks, use: (k) => { key = k; marker.changed(); } };
}

test('the app only has the key while the game is open', () => {
  const { marker, keys, marks, use } = setUp();
  marker.changed();
  assert.equal(keys.size, 0);
  marker.gameOpen(true);
  keys.get('F8')();
  keys.get('F8')();
  assert.deepEqual(marks, [true, false]);
  use('F9');
  assert.deepEqual([...keys.keys()], ['F9']);
  marker.gameOpen(false);
  assert.equal(keys.size, 0);
  marker.gameOpen(true);
  use(null);
  assert.equal(keys.size, 0);
});

test('a key of another program is noticed before you play', () => {
  const { marker, use } = setUp(['F8']);
  marker.changed();
  assert.equal(marker.failed(), true);
  use('F9');
  assert.equal(marker.failed(), false);
});

test('the next session starts without the note', () => {
  const { marker, keys, marks } = setUp();
  marker.gameOpen(true);
  keys.get('F8')();
  marker.stop();
  keys.get('F8')();
  assert.deepEqual(marks, [true, true]);
});

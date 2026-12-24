'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

// Outside Electron, require('electron') gives the path of its program.
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? {} : load(name, ...rest));
const { CORNERS, SIZE, place } = require('../src/overlay');
Module._load = load;

test('the window over the game stays inside the screen in every corner', () => {
  const screen = { x: 1920, y: -100, width: 1920, height: 1080 };
  for (const corner of CORNERS) {
    const { x, y } = place(corner, screen);
    assert.ok(x > screen.x && x + SIZE.width < screen.x + screen.width, corner);
    assert.ok(y > screen.y && y + SIZE.height < screen.y + screen.height, corner);
  }
  assert.ok(place('top-left', screen).x < place('bottom-right', screen).x);
});

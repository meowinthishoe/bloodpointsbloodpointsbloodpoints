'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { version } = require('../package.json');
const { readChangelog, changesSince } = require('../src/changelog');

test('the current version is at the top of the changelog', () => {
  const [top] = readChangelog();
  assert.equal(top.version, version);
  assert.ok(top.changes.length);
});

test('shows every version missed, and nothing twice', () => {
  const list = ['3', '2', '1'].map((v) => ({ version: v, changes: ['x'] }));
  assert.deepEqual(changesSince(list, '1', '3').map((e) => e.version), ['3', '2']);
  assert.deepEqual(changesSince(list, 'gone', '3').map((e) => e.version), ['3']);
  assert.deepEqual(changesSince(list, '3', '3'), []);
});

test('updating from a version older than the popup shows everything since 1.2.0', () => {
  const list = ['1.4.0', '1.3.0', '1.2.0', '1.1.0'].map((v) => ({ version: v, changes: ['x'] }));
  assert.deepEqual(changesSince(list, null, '1.4.0').map((e) => e.version), ['1.4.0', '1.3.0']);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { TRIES, argsFor, isIncomplete, triesIn } = require('../src/retry');

test('only a missing or held file is worth starting again for', () => {
  let missing;
  try { require('./no-such-file'); } catch (e) { missing = e; }
  assert.ok(isIncomplete(missing));
  assert.ok(isIncomplete(Object.assign(new Error('gone'), { code: 'ENOENT' })));
  assert.ok(!isIncomplete(new TypeError('a mistake in the app')));
  assert.ok(!isIncomplete(null));
});

test('the app keeps its arguments, counts its tries and stops in the end', () => {
  assert.equal(triesIn(['app.exe', '--hidden']), 0);
  let args = ['--hidden'];
  let count = 0;
  for (let next = args; next; next = argsFor(args, triesIn(args) + 1)) { args = next; count += 1; }
  assert.deepEqual(args, ['--hidden', `--start-again=${TRIES}`]);
  assert.equal(count, TRIES + 1);
});

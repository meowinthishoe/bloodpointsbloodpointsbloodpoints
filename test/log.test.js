'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLog } = require('../src/log');

test('the log is kept, with the time, and does not grow forever', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-'));
  try {
    const file = path.join(dir, 'log.txt');
    const log = createLog(file);
    assert.equal(log.text(), '');
    for (let i = 1; i <= 650; i += 1) log.add(`line\n${i}`);
    const lines = log.text().split('\n');
    assert.equal(lines.length, 600);
    assert.match(lines.at(-1), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} {2}line 650$/);
    // It is written after a second, or later on a busy computer.
    for (let left = 100; left && createLog(file).text() !== log.text(); left -= 1) await new Promise((resolve) => { setTimeout(resolve, 100); });
    assert.equal(createLog(file).text(), log.text());
    assert.doesNotThrow(() => createLog(path.join(dir, 'none', 'log.txt')).add('x'));
  } finally { fs.rmSync(dir, { recursive: true }); }
});

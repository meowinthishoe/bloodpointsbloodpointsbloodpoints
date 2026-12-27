'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { anonymous } = require('../src/log');
const { sendReport } = require('../src/report');

const about = { what: ' it missed my prestige ', version: '1.27.0', os: 'Windows 10.0', about: 'prestiges on', log: Array.from({ length: 40 }, (_, i) => `2026-12-27 line ${i}`).join('\n') };

test('a report goes to the site, with the newest lines of the log', async () => {
  const got = [];
  const answer = (status, body) => async (url, options) => { got.push([url, JSON.parse(options.body)]); return new Response(JSON.stringify(body), { status }); };
  assert.equal(await sendReport({ ...about, fetch: answer(200, { sent: true }) }), null);
  const [[url, body]] = got;
  assert.equal(url, 'https://www.ibemeowing.xyz/api/surf?report=app');
  assert.deepEqual([body.app, body.what, body.version, body.os], ['bloodpoint tracker app', 'it missed my prestige', '1.27.0', 'Windows 10.0']);
  assert.deepEqual([body.log.length, body.log[0], body.log.at(-2), body.log.at(-1)], [25, '12-27 line 16', '12-27 line 39', 'prestiges on']);
  await sendReport({ ...about, what: ' ', log: '', fetch: answer(200, { sent: true }) });
  assert.deepEqual([got[1][1].what, got[1][1].log], ['no message', ['prestiges on']]);
  assert.equal(await sendReport({ ...about, fetch: answer(429, { error: 'Too many reports.' }) }), 'Too many reports.');
  assert.equal(await sendReport({ ...about, fetch: answer(500, null) }), 'The site answered with error 500.');
  assert.equal(await sendReport({ ...about, fetch: answer(200, {}) }), 'The site answered with error 200.');
  assert.match(await sendReport({ ...about, fetch: async () => { throw new Error('offline'); } }), /could not be sent/);
});

test('the log does not say who uses this computer', () => {
  assert.equal(anonymous("ENOENT: no such file, open 'C:\\Users\\Some One\\AppData\\x.json'"), "ENOENT: no such file, open 'C:\\Users\\...\\AppData\\x.json'");
  assert.equal(anonymous('at /home/someone/app/main.js'), 'at /home/.../app/main.js');
  assert.equal(anonymous('Bloodweb: crest 65'), 'Bloodweb: crest 65');
});

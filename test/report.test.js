'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { withLog } = require('../src/actions');
const { anonymous } = require('../src/log');
const { sendReport } = require('../src/report');

const now = new Date('2026-12-27T12:00:00').getTime();
const at = (minutes, text) => { const d = new Date(now - minutes * 60000); const p = (n) => String(n).padStart(2, '0'); return `2026-12-27 ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.123  ${text}`; };
const about = { what: ' it missed my prestige ', version: '1.27.0', os: 'Windows 10.0', about: 'prestiges on', log: [at(30, 'old'), at(19, 'a'), at(1, 'b')].join('\n'), now };

test('a report goes to the site, with the last 20 minutes of the log', async () => {
  const got = [];
  const answer = (status, body) => async (url, options) => { got.push([url, JSON.parse(options.body)]); return new Response(JSON.stringify(body), { status }); };
  assert.equal(await sendReport({ ...about, fetch: answer(200, { sent: true }) }), null);
  const [[url, body]] = got;
  assert.equal(url, 'https://www.ibemeowing.xyz/api/surf?report=app');
  assert.deepEqual([body.app, body.what, body.version, body.os], ['bloodpoint tracker app', 'it missed my prestige', '1.27.0', 'Windows 10.0']);
  assert.deepEqual(body.log, ['11:41:00 a', '11:59:00 b', 'last 20 min. prestiges on']);
  await sendReport({ ...about, what: ' ', log: '', fetch: answer(200, { sent: true }) });
  assert.deepEqual([got[1][1].what, got[1][1].log], ['no message', ['nothing in the last 20 min. prestiges on']]);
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

test('a report has less of the log when 20 minutes are too much for one message', async () => {
  const sent = async (lines) => {
    let body;
    await sendReport({ ...about, about: 'x'.repeat(300), log: lines.join('\n'), fetch: async (_url, options) => { body = JSON.parse(options.body); return new Response('{"sent":true}'); } });
    assert.ok(body.log.join('\n').length <= 1400 && body.log.every((l) => l.length <= 160));
    return [body.log.length - 1, body.log.at(-1).split('.')[0], body.log[0]];
  };
  const every = (from, to, n) => Array.from({ length: n }, (_, i) => at(from - ((from - to) * i) / n, `line ${i}`));
  assert.deepEqual((await sent([...every(19, 11, 30), ...every(9, 6, 20), ...every(4, 0, 10)])).slice(0, 2), [30, 'last 10 min']);
  assert.deepEqual((await sent([...every(9, 6, 60), ...every(4, 0, 10)])).slice(0, 2), [10, 'last 5 min']);
  assert.deepEqual((await sent(every(4, 0, 200))).slice(0, 2), [40, 'last 5 min, not all']);
  assert.deepEqual(await sent([at(90, 'crest 65')]), [1, 'nothing in the last 20 min', '12-27 10:30:00 crest 65']);
});

test('what you do goes in the log, without what you typed', async () => {
  const lines = [];
  const handlers = {};
  const handle = withLog((channel, answer) => { handlers[channel] = answer; }, (text) => lines.push(text));
  handle('set-note', (_e, id, text) => text);
  handle('set-setting', () => {});
  handle('status', () => 1);
  handle('sync', () => { throw new Error('offline'); });
  assert.equal(await handlers['set-note']({}, 'x', 'secret'), 'secret');
  await handlers['set-setting']({}, 'overlay', true);
  await handlers.status({});
  await assert.rejects(handlers.sync({}), /offline/);
  assert.deepEqual(lines, ['Noted a game', 'Setting overlay on', 'Pressed sync', 'Failed (sync): offline']);
});

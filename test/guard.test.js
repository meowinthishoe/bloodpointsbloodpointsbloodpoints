'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { guardScript } = require('../src/guard');

const API = 'https://account-backend.bhvr.com';
const HOUR = 3600000;

/** A page with a pretend XMLHttpRequest that records what is really sent. */
function page(wait = 1000) {
  const sent = [];
  let store = null;
  class XMLHttpRequest extends EventTarget {
    open(method, url) { this.url = url; this.headers = {}; }
    setRequestHeader(name, value) { this.headers[name] = value; }
    send() { sent.push({ url: this.url, auth: this.headers.Authorization }); }
    abort() {}
  }
  const context = {
    XMLHttpRequest, URL, setInterval, clearInterval, ProgressEvent: Event,
    location: { href: 'https://stats.deadbydaylight.com/' },
    localStorage: { getItem: () => store },
  };
  vm.runInNewContext(guardScript({ wait }), context);
  return {
    sent,
    signIn(token, left) { store = JSON.stringify({ state: { authToken: token && { token, expirationDate: Date.now() + left } } }); },
    request(url, token) {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url);
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.send();
      return xhr;
    },
  };
}
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('a request waits for the renewal and uses the new sign-in', async () => {
  const p = page();
  p.signIn('old', -HOUR);
  p.request(`${API}/players/me`, 'old');
  await pause(150);
  assert.deepEqual(p.sent, []);
  p.signIn('new', HOUR);
  await pause(250);
  assert.deepEqual(p.sent, [{ url: `${API}/players/me`, auth: 'Bearer new' }]);
});

test('the renewal, valid sign-ins and other servers are not held up', () => {
  const p = page();
  p.signIn('old', -HOUR);
  p.request(`${API}/sso/token`);
  p.request('https://example.com/', 'other');
  p.signIn('good', HOUR);
  p.request(`${API}/campaigns`, 'old');
  assert.deepEqual(p.sent.map((s) => s.auth), [undefined, 'Bearer other', 'Bearer good']);
});

test('without a renewal the request fails and is never sent', async () => {
  const p = page(200);
  p.signIn('old', -HOUR);
  let errors = 0;
  p.request(`${API}/players/me`, 'old').addEventListener('error', () => { errors += 1; });
  await pause(500);
  assert.equal(errors, 1);
  assert.deepEqual(p.sent, []);
});

test('an aborted request is not sent later', async () => {
  const p = page();
  p.signIn('old', -HOUR);
  p.request(`${API}/players/me`, 'old').abort();
  p.signIn('new', HOUR);
  await pause(250);
  assert.deepEqual(p.sent, []);
});

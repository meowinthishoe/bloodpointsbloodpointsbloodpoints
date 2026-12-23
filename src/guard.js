'use strict';
// Runs inside the stats site's page, before the site's own scripts.
//
// The site has a bug that signs you out. When its sign-in has expired it renews
// it, but meanwhile it already asks for your data with the expired one. If the
// refusal of that arrives after the renewal, the site throws away the new
// sign-in. So requests wait here until the renewal is done, and then use it.
// The sign-in is only used in the page, and never reaches the rest of the app.

function guard({ api, wait }) {
  const { open, setRequestHeader, send, abort } = XMLHttpRequest.prototype;
  const requests = new WeakMap(); // request to the site's server -> { auth, timer }
  const signIn = () => {
    try {
      return JSON.parse(localStorage.getItem('auth-store')).state.authToken || null;
    } catch {
      return null;
    }
  };
  // The site renews from 20 seconds before the end.
  const expired = (token) => Date.now() >= token.expirationDate - 20000;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    clearInterval(requests.get(this)?.timer);
    requests.delete(this);
    if (new URL(url, location.href).origin === api) requests.set(this, {});
    return open.call(this, method, url, ...(rest.length ? rest : [true]));
  };
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    const request = requests.get(this);
    if (request && /^authorization$/i.test(name) && /^Bearer /.test(value)) request.auth = value;
    else setRequestHeader.call(this, name, value);
  };
  XMLHttpRequest.prototype.abort = function () {
    clearInterval(requests.get(this)?.timer);
    return abort.call(this);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const request = requests.get(this);
    if (!request?.auth) return send.call(this, body);
    const go = () => {
      const token = signIn();
      if (token && expired(token)) return false;
      setRequestHeader.call(this, 'Authorization', token ? `Bearer ${token.token}` : request.auth);
      send.call(this, body);
      return true;
    };
    if (go()) return undefined;
    const until = Date.now() + wait;
    request.timer = setInterval(() => {
      const sent = go();
      if (!sent && Date.now() < until) return;
      clearInterval(request.timer);
      // Not renewed, such as without internet. Failing like a lost connection keeps the sign-in for next time.
      if (!sent) this.dispatchEvent(new ProgressEvent('error'));
    }, 100);
    return undefined;
  };
}

/** The script to run in the page. `wait` covers the minute between the site's own checks. */
const guardScript = (options = {}) => `(${guard})(${JSON.stringify({ api: 'https://account-backend.bhvr.com', wait: 75000, ...options })});`;

module.exports = { guardScript };

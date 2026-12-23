'use strict';
// The window onto the official stats site. It reads the match-history and
// statistics responses the site itself requests; it never sees or stores your password.
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, session } = require('electron');
const { guardScript } = require('./guard');

const HOME = (!app.isPackaged && process.env.BPT_SITE_URL) || 'https://stats.deadbydaylight.com/';
const HOST = new URL(HOME).host;
// Ends in the account the site reads from: "bhvr" with cross-progression, else a
// platform such as "steam".
const HISTORY = /\/player-stats\/match-history\/games\/dbd\/providers\/[^/?]+/;
// The Statistics page. With a matchCategory it is about one game mode, else about all.
const STATISTICS = /\/player-stats\/games\/dbd\/providers\/[^/?]+/;
const PROFILE = /^https:\/\/account-backend\.bhvr\.com\/players\/me(\?|$)/;
const TOKEN = /\/sso\/token(\?|$)/;
const PARTITION = 'persist:dbd-stats';

const userscript = fs.readFileSync(path.join(__dirname, 'vendor', 'dbd-detailed-match-history.user.js'), 'utf8');
// Runs before the page's own scripts. The userscript needs <html> to exist.
const injected = `if (location.host === ${JSON.stringify(HOST)}) {
  ${guardScript()}
  const run = () => {\n${userscript}\n};
  if (document.documentElement) run();
  else new MutationObserver((_, o) => {
    if (document.documentElement) { o.disconnect(); run(); }
  }).observe(document, { childList: true });
}`;

const webPreferences = { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false };

const PAGES = {
  history: { path: /match-?history/i, text: /^\s*match history\s*$/i },
  statistics: { path: /\/statistics\/?$/i, text: /^\s*statistics\s*$/i },
};

// Runs in the page, apart from its own scripts. Returns the match history the
// site keeps in this tab, if any. Otherwise opens the page in `open`, one of
// PAGES, if that is given. Of the sign-in it only reports that there is none.
const lookInPage = (open) => `(() => {
  if (location.host !== ${JSON.stringify(HOST)}) return null;
  try {
    const { queries } = JSON.parse(sessionStorage.getItem('REACT_QUERY_OFFLINE_CACHE')).clientState;
    const data = queries.find((q) => q.queryKey?.[0] === 'stats.match-history' && q.state?.data)?.state.data;
    if (data && ${open !== 'statistics'}) return { data: JSON.stringify(data) };
  } catch {}
  try {
    if (!JSON.parse(localStorage.getItem('auth-store')).state.authToken) return { signedOut: true };
  } catch {}
  if (${!open}) return null;
  const link = [...document.querySelectorAll('a[href]')].find((a) => a.host === location.host
    && (${PAGES[open]?.path}.test(a.pathname + a.hash) || ${PAGES[open]?.text}.test(a.textContent)));
  if (!link || link.href === location.href) return null;
  link.target = '_self';
  link.click();
  return { opened: true };
})()`;

// Runs in the Statistics page. Picks a game mode there, unless it is picked
// already, and returns what the page calls each mode.
const pickMode = (id) => `(() => {
  const start = 'match-category-selector-';
  const buttons = [...document.querySelectorAll('button[data-cy^="' + start + '"]')];
  const idOf = (b) => b.getAttribute('data-cy').slice(start.length);
  const button = buttons.find((b) => idOf(b) === ${JSON.stringify(id)});
  button?.click();
  return { found: Boolean(button), names: Object.fromEntries(buttons.map((b) => [idOf(b), b.textContent.trim()])) };
})()`;

/**
 * Reports the match history and statistics that load in `wc`. Resolves once it is
 * listening. Statistics are only collected with `wantStatistics`: then it opens
 * that page after the match history, and picks each game mode in turn.
 */
async function watch(wc, onHistory, { opens = 0, wantStatistics = false, onStatistics = () => {}, onLinked = () => {}, onSignedOut = () => {} } = {}) {
  const allowed = opens;
  let linked = true;
  let last = null;
  let nextOpen = 0;
  let statisticsOpens = wantStatistics ? 1 : 0;
  // What arrived of the statistics. Null when they aren't wanted, or done.
  let statistics = wantStatistics ? { total: null, modes: [], names: {}, picked: null } : null;
  let loadStatistics = Infinity; // when to stop waiting for its link to work, and go to the page itself
  let signedOut = 0;
  const renewing = new Set();
  const isRenewing = () => renewing.size > 0;
  const report = (body, page) => {
    if (body === last) return;
    last = body;
    nextOpen = 0;
    if (wantStatistics) loadStatistics = Date.now() + 10000;
    onHistory(JSON.parse(body), page);
  };

  const endStatistics = (...result) => {
    statistics = null;
    statisticsOpens = 0;
    loadStatistics = Infinity;
    onStatistics(...result);
  };
  /** Picks the next mode that hasn't arrived, so the page asks for it. */
  const nextMode = async () => {
    const next = statistics?.modes.find((m) => m.response === undefined);
    if (!next || statistics.picked === next.id || isRenewing()) return;
    const found = await wc.executeJavaScriptInIsolatedWorld(999, [{ code: pickMode(next.id) }]).catch(() => null);
    if (!statistics || !found?.found) return; // Tried again soon.
    statistics.picked = next.id;
    statistics.names = found.names;
  };
  const statisticsArrived = (url, response) => {
    if (!statistics) return;
    const id = new URL(url).searchParams.get('matchCategory');
    if (id === null) {
      if (!response) { endStatistics(null, 'error 404'); return; }
      statisticsOpens = 0;
      loadStatistics = Infinity;
      statistics.total = response;
      const listed = response.data?.['match-categories'];
      statistics.modes = (Array.isArray(listed) ? listed : []).filter((m) => m?.stats && typeof m.name === 'string').map((m) => ({ id: m.name }));
    } else {
      const mode = statistics.modes.find((m) => m.id === id);
      if (mode) mode.response = response;
    }
    if (statistics.modes.some((m) => m.response === undefined)) { nextMode(); return; }
    const { total, modes, names } = statistics;
    endStatistics({ total, modes: modes.filter((m) => m.response).map((m) => ({ ...m, name: names[m.id] })) });
  };

  const pending = new Map();
  wc.debugger.attach('1.3');
  wc.debugger.on('message', async (_e, method, p) => {
    if (method === 'Network.requestWillBeSent' && TOKEN.test(p.request.url)) renewing.add(p.requestId);
    if ((method === 'Network.loadingFinished' || method === 'Network.loadingFailed') && renewing.delete(p.requestId)) {
      // Once the page has stored it. Otherwise a crash or shutdown loses it.
      setTimeout(() => flush().catch(() => {}), 300);
    }
    if (method === 'Network.responseReceived' && p.type !== 'Preflight') {
      const { url, status } = p.response;
      const kind = HISTORY.test(url) ? 'history' : STATISTICS.test(url) ? 'statistics' : PROFILE.test(url) ? 'profile' : null;
      if (kind && status === 200) pending.set(p.requestId, { kind, url });
      // After a 401 the site renews its sign-in and may ask again.
      else if (kind === 'statistics' && status === 404) statisticsArrived(url, null);
      else if (kind === 'statistics' && status >= 400 && status !== 401 && statistics) endStatistics(null, `error ${status}`);
    } else if (method === 'Network.loadingFinished' && pending.has(p.requestId)) {
      const { kind, url } = pending.get(p.requestId);
      pending.delete(p.requestId);
      try {
        const res = await wc.debugger.sendCommand('Network.getResponseBody', { requestId: p.requestId });
        const body = res.base64Encoded ? Buffer.from(res.body, 'base64').toString('utf8') : res.body;
        if (kind === 'profile') {
          // Only whether a game platform is linked; the rest is ignored.
          const { accounts } = JSON.parse(body);
          const now = !Array.isArray(accounts) || accounts.length > 0;
          if (now && !linked) opens = allowed;
          if (now !== linked) onLinked(now);
          linked = now;
          return;
        }
        if (kind === 'statistics') {
          statisticsArrived(url, JSON.parse(body));
          return;
        }
        const page = new URL(wc.getURL());
        report(body, page.host === HOST ? page.href : null);
      } catch (e) {
        if (wc.isDestroyed()) return;
        if (kind === 'history') onHistory(null, null, e);
        else if (statistics) endStatistics(null, e.message);
      }
    }
  });

  const timer = setInterval(async () => {
    nextMode();
    // Changing pages during a renewal makes the site renew twice with the same key.
    if (Date.now() >= loadStatistics && !isRenewing()) {
      loadStatistics = Infinity;
      statisticsOpens = 0;
      // Beside Match History, which keeps the site's language.
      const at = new URL(wc.getURL());
      const beside = at.host === HOST && PAGES.history.path.test(at.pathname) ? new URL('../statistics/', at.href.replace(/\/?([?#].*)?$/, '/')) : new URL('statistics/', HOME);
      wc.loadURL(beside.href).catch(() => {});
      return;
    }
    const page = last === null ? opens > 0 && 'history' : statisticsOpens > 0 && 'statistics';
    const open = !isRenewing() && linked && Date.now() >= nextOpen && !wc.isLoading() && page;
    const found = await wc.executeJavaScriptInIsolatedWorld(999, [{ code: lookInPage(open) }]).catch(() => null);
    // Seen a few times in a row: the site may still be starting up.
    signedOut = found?.signedOut && !wc.isLoading() && !isRenewing() ? signedOut + 1 : 0;
    if (signedOut === 3) onSignedOut();
    if (found?.opened) {
      if (page === 'statistics') statisticsOpens -= 1;
      else opens -= 1;
      nextOpen = Date.now() + 15000;
    } else if (found?.data && last === null) {
      // The page address isn't passed on: this data stays in the tab on every page.
      report(found.data, null);
    }
  }, 1500);
  wc.once('destroyed', () => clearInterval(timer));

  await wc.debugger.sendCommand('Network.enable');
  await wc.debugger.sendCommand('Page.enable');
  await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: injected });

  /** Resolves when the site is done renewing its sign-in and has it saved. */
  const settled = async () => {
    const until = Date.now() + 10000;
    let quiet = 0;
    while (quiet < 4 && Date.now() < until && !wc.isDestroyed()) {
      await new Promise((r) => { setTimeout(r, 250); });
      quiet = isRenewing() ? 0 : quiet + 1;
    }
    await flush();
  };
  return { settled, isRenewing };
}

/** Writes the site's sign-in to disk now, not whenever Chromium gets to it. */
async function flush() {
  const saved = session.fromPartition(PARTITION);
  saved.flushStorageData();
  await saved.cookies.flushStore();
}

// The site renews its sign-in with a key that works once. Closing a window
// before it stored the next key signs you out, and so do two windows that use
// the same key. So windows are closed with close(), and closeAll() comes first
// when opening another one.
const open = new Map(); // window -> what watch() returned
const closing = new Map(); // window -> promise
const creating = new Set(); // promises of windows on their way

/** Hides a window at once, and closes it when its sign-in is saved. */
function close(win) {
  if (win.isDestroyed()) return Promise.resolve();
  if (!closing.has(win)) {
    win.hide();
    closing.set(win, Promise.resolve(open.get(win)?.settled()).catch(() => {}).then(() => {
      closing.delete(win);
      if (!win.isDestroyed()) win.destroy();
    }));
  }
  return closing.get(win);
}

async function closeAll() {
  await Promise.allSettled(creating);
  await Promise.all([...open.keys()].map(close));
}

function keep(win, watched) {
  if (win.isDestroyed()) return;
  open.set(win, watched);
  win.once('closed', () => open.delete(win));
}

/** Sign-in providers and links may open more windows; those are watched too. */
function allowPopups(wc, onHistory) {
  wc.setWindowOpenHandler(({ url }) => (/^(https:|about:blank$)/.test(url) || new URL(url).host === HOST
    ? { action: 'allow', overrideBrowserWindowOptions: { width: 900, height: 800, autoHideMenuBar: true, webPreferences } }
    : { action: 'deny' }));
  wc.on('did-create-window', (child) => {
    allowPopups(child.webContents, onHistory);
    child.on('close', (e) => {
      // The sign-in window closes itself when it is done; only a renewal holds it up.
      if (!open.get(child)?.isRenewing()) return;
      e.preventDefault();
      close(child);
    });
    watch(child.webContents, onHistory).then((watched) => keep(child, watched), () => {}); // It may close straight away.
  });
}

async function create(url, { show, onHistory, onStatistics, wantStatistics, onLinked, onSignedOut }) {
  session.fromPartition(PARTITION).setPermissionRequestHandler((_wc, _permission, done) => done(false));
  const win = new BrowserWindow({
    width: 1280, height: 860, show, autoHideMenuBar: true, backgroundColor: '#191919',
    title: 'Dead by Daylight stats', webPreferences,
  });
  const wc = win.webContents;
  if (!show) wc.setAudioMuted(true);
  allowPopups(wc, onHistory);
  // A new window only starts listening once it has a page. Without the blank
  // one first, the match history can arrive before anything is watching.
  await wc.loadURL('about:blank');
  keep(win, await watch(wc, onHistory, { opens: 3, wantStatistics, onStatistics, onLinked, onSignedOut }));
  win.on('close', (e) => {
    e.preventDefault();
    close(win);
  });
  wc.loadURL(url).catch(() => {}); // Load errors show in the window, or as a timeout.
  return win;
}

function createWindow(...args) {
  const win = create(...args);
  creating.add(win);
  const done = () => creating.delete(win);
  win.then(done, done);
  return win;
}

module.exports = { HOME, createWindow, close, closeAll };

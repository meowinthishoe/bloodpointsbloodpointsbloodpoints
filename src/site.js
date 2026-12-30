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

// Each account has a `partition` of its own, so their sign-ins don't touch each other.
const webPreferences = (partition) => ({ partition, sandbox: true, contextIsolation: true, nodeIntegration: false });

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
// already, and returns what the page calls each mode and which one was picked.
const pickMode = (id) => `(() => {
  const start = 'match-category-selector-';
  const buttons = [...document.querySelectorAll('button[data-cy^="' + start + '"]')];
  const idOf = (b) => b.getAttribute('data-cy').slice(start.length);
  const button = buttons.find((b) => idOf(b) === ${JSON.stringify(id)});
  let was = null;
  try { was = JSON.parse(localStorage.getItem('stats-feature-store')).state.activeMatchCategory.aggregate; } catch {}
  button?.click();
  return { found: Boolean(button), was, names: Object.fromEntries(buttons.map((b) => [idOf(b), b.textContent.trim()])) };
})()`;

// Runs in the page, with its own scripts. Goes to another of its pages the way
// its links do. Loading that address instead can end on a blank page: the site's
// servers may still send an old copy, whose scripts are gone.
const goTo = (path) => `window.next?.router?.push(${JSON.stringify(path)}); undefined`;

// Runs in the page, apart from its own scripts. Shows the button that imports the
// statistics, while you are signed in. Returns true once after it was pressed.
// With `text` the button shows that. Without `busy` it can be pressed again.
const importButton = ({ text = null, busy = false } = {}) => `(() => {
  if (location.host !== ${JSON.stringify(HOST)} || !document.body) return false;
  let signedIn = false;
  try { signedIn = Boolean(JSON.parse(localStorage.getItem('auth-store')).state.authToken); } catch {}
  let button = document.getElementById('bpt-import');
  if (!signedIn) { button?.remove(); return false; }
  if (!button) {
    button = document.createElement('button');
    button.id = 'bpt-import';
    button.type = 'button';
    button.style.cssText = 'position:fixed;left:20px;bottom:20px;z-index:2147483647;max-width:420px;padding:12px 18px;border:0;border-radius:6px;background:#c4262e;color:#fff;font:600 15px/1.3 system-ui,sans-serif;text-align:left;cursor:pointer;box-shadow:0 4px 16px #000a';
    button.textContent = 'Import statistics into Bloodpoint Tracker';
    button.addEventListener('click', (e) => {
      if (!e.isTrusted || button.disabled) return;
      button.disabled = true;
      button.textContent = 'Importing your statistics…';
      globalThis.bptImport = true;
    });
    document.body.append(button);
  }
  const text = ${JSON.stringify(text ?? (busy ? 'Importing your statistics…' : null))};
  if (text !== null) button.textContent = text;
  if (text !== null || ${busy}) button.disabled = ${busy};
  button.style.opacity = button.disabled ? 0.75 : 1;
  const pressed = globalThis.bptImport === true;
  globalThis.bptImport = false;
  return pressed;
})()`;

const QUIET = 10 * 1000; // a page that asks for nothing this long isn't going to
const SLOW = 60 * 1000; // the longest wait for one answer
const STATISTICS_LIMIT = 3 * 60 * 1000; // and for all of them

/**
 * Reports the match history and statistics that load in `wc`. Resolves once it is
 * listening. Statistics are only collected with `wantStatistics`: then it opens
 * that page after the match history, and picks each game mode in turn. With
 * `offerImport` the page gets a button that does so. onStatistics returns what
 * went wrong with them, if anything.
 */
async function watch(wc, partition, onHistory, { opens = 0, wantStatistics = false, offerImport = false, onStatistics = () => {}, onLinked = () => {}, onSignedOut = () => {} } = {}) {
  const allowed = opens;
  let linked = true;
  let last = null;
  let nextOpen = 0;
  let statisticsOpens = wantStatistics ? 1 : 0;
  // What the page loaded of the statistics, for the account it reads from. It asks
  // only once for each part, so everything is kept until it is needed.
  const nothing = (account = null) => ({ account, total: null, problem: null, modes: [], answers: new Map() });
  let loaded = nothing();
  const newTask = () => ({ names: {}, was: null, picked: null, complete: true, pushed: false, start: 0, active: 0 });
  let task = wantStatistics ? newTask() : null; // collecting them, else null
  const asking = new Set(); // requests for statistics on their way
  let signedOut = 0;
  const renewing = new Set();
  const isRenewing = () => renewing.size > 0;
  const report = (body, page) => {
    if (body === last) return;
    last = body;
    nextOpen = 0;
    if (task && !task.start) task.start = task.active = Date.now();
    onHistory(JSON.parse(body), page);
  };

  const inPage = (code) => wc.executeJavaScriptInIsolatedWorld(999, [{ code }]).catch(() => null);
  const endStatistics = (response, problem) => {
    const { was } = task;
    task = null;
    statisticsOpens = 0;
    if (was !== null) inPage(pickMode(was)); // The site remembers it for next time.
    const wrong = onStatistics(response, problem);
    if (!offerImport) return;
    inPage(importButton({ text: wrong ? `Not imported: ${wrong}. Press to try again.`
      : response.complete ? 'Statistics imported' : 'Statistics imported, but a game mode is missing. Press to try again.' }));
  };
  /** Reports what arrived. A mode the site didn't answer for is left out. */
  const finishStatistics = () => {
    const { total, problem, modes, answers } = loaded;
    const answered = modes.filter((id) => answers.get(id)).map((id) => ({ id, name: task.names[id], response: answers.get(id) }));
    if (!total) endStatistics(null, problem || 'its Statistics page did not load them');
    else if (modes.length && !answered.length) endStatistics(null, 'its Statistics page sent no details for any game mode');
    else endStatistics({ total, modes: answered, complete: task.complete && modes.every((id) => answers.has(id)) });
  };
  /** Picks the next mode that hasn't arrived, so the page asks for it. */
  const nextMode = async () => {
    if (!task?.start || !loaded.total || isRenewing()) return;
    const next = loaded.modes.find((id) => !loaded.answers.has(id));
    if (next === undefined && (!loaded.modes.length || Object.keys(task.names).length)) { finishStatistics(); return; }
    if (next !== undefined && task.picked === next) return;
    // With nothing left to pick this only gets the names.
    const found = await inPage(pickMode(next ?? null));
    if (!task || !found || !Object.keys(found.names).length) return; // Tried again soon.
    task.names = found.names;
    task.was ??= found.was;
    task.active = Date.now();
    if (found.found) {
      task.picked = next;
      return;
    }
    // The site lists it, but has no button for it.
    if (next !== undefined && !loaded.answers.has(next)) loaded.answers.set(next, null);
    nextMode();
  };
  /** Keeps a part of the statistics. Without a response, `problem` says why. */
  const statisticsArrived = (url, response, problem = null) => {
    if (!task && !offerImport) return;
    const at = new URL(url);
    const account = at.pathname;
    if (loaded.account !== account) loaded = nothing(account);
    if (task) task.active = Date.now();
    const id = at.searchParams.get('matchCategory');
    if (id === null) {
      const listed = response?.data?.['match-categories'];
      if (response) loaded.modes = (Array.isArray(listed) ? listed : []).filter((m) => m?.stats && typeof m.name === 'string' && m.name !== 'Total').map((m) => m.name);
      loaded.total = response;
      loaded.problem = problem;
      if (response) statisticsOpens = 0;
      else if (task) { finishStatistics(); return; }
    } else if (response || problem === 'error 404') {
      loaded.answers.set(id, response);
    } else if (task) {
      loaded.answers.set(id, null);
      task.complete = false;
    }
    nextMode();
  };
  /** Opens the Statistics page. */
  const openStatistics = () => {
    task.pushed = true;
    task.active = Date.now();
    const at = new URL(wc.getURL());
    const [language = '/'] = at.pathname.match(/^\/[a-z]{2,3}\/(?=.)/) || [];
    if (at.host === HOST) wc.executeJavaScript(goTo(`${language}statistics/`)).catch(() => {});
  };
  /** Stops waiting for statistics that aren't coming. */
  const checkStatistics = () => {
    if (!task?.start) return;
    const now = Date.now();
    if (now - task.start > STATISTICS_LIMIT) { task.complete = false; finishStatistics(); return; }
    if (isRenewing()) { task.active = now; return; }
    const quiet = now - task.active;
    if (asking.size ? quiet < SLOW : quiet < QUIET) return;
    if (!loaded.total && !asking.size && !task.pushed) {
      openStatistics(); // The link didn't work.
    } else if (loaded.total && task.picked !== null && !loaded.answers.has(task.picked)) {
      loaded.answers.set(task.picked, null);
      task.complete = false;
      task.active = now;
    } else {
      task.complete = false;
      finishStatistics();
    }
  };
  /** Collects the statistics after the button in the page was pressed. */
  const startImport = () => {
    // What failed before gets another chance.
    for (const [id, response] of loaded.answers) if (!response) loaded.answers.delete(id);
    task = { ...newTask(), start: Date.now(), active: Date.now() };
    openStatistics();
    nextMode();
  };

  const pending = new Map();
  wc.debugger.attach('1.3');
  wc.debugger.on('message', async (_e, method, p) => {
    if (method === 'Network.requestWillBeSent' && TOKEN.test(p.request.url)) renewing.add(p.requestId);
    if (method === 'Network.requestWillBeSent' && p.type !== 'Preflight' && STATISTICS.test(p.request.url)) {
      asking.add(p.requestId);
      if (task) task.active = Date.now();
    }
    if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') asking.delete(p.requestId);
    if ((method === 'Network.loadingFinished' || method === 'Network.loadingFailed') && renewing.delete(p.requestId)) {
      // Once the page has stored it. Otherwise a crash or shutdown loses it.
      setTimeout(() => flush(partition).catch(() => {}), 300);
    }
    if (method === 'Network.responseReceived' && p.type !== 'Preflight') {
      const { url, status } = p.response;
      const kind = HISTORY.test(url) ? 'history' : STATISTICS.test(url) ? 'statistics' : PROFILE.test(url) ? 'profile' : null;
      if (kind && status === 200) pending.set(p.requestId, { kind, url });
      // After a 401 the site renews its sign-in and may ask again.
      else if (kind === 'statistics' && status >= 400 && status !== 401) statisticsArrived(url, null, `error ${status}`);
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
        else if (kind === 'statistics') statisticsArrived(url, null, e.message);
      }
    }
  });

  const timer = setInterval(async () => {
    if (offerImport && (await inPage(importButton({ busy: Boolean(task) }))) && !task) startImport();
    checkStatistics();
    nextMode();
    const page = last === null ? opens > 0 && 'history' : statisticsOpens > 0 && 'statistics';
    const open = !isRenewing() && linked && Date.now() >= nextOpen && !wc.isLoading() && page;
    const found = await inPage(lookInPage(open));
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
    await flush(partition);
  };
  return { partition, settled, isRenewing };
}

/** Writes the site's sign-in to disk now, not whenever Chromium gets to it. */
async function flush(partition) {
  const saved = session.fromPartition(partition);
  saved.flushStorageData();
  await saved.cookies.flushStore();
}

// The site renews its sign-in with a key that works once. Closing a window
// before it stored the next key signs you out, and so do two windows that use
// the same key. So windows are closed with close(), and closeAll() comes first
// when opening another one for the same account.
const open = new Map(); // window -> what watch() returned
const closing = new Map(); // window -> promise
const creating = new Map(); // promise of a window on its way -> its partition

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

/** Closes the windows of one account, or without a `partition` all of them. */
async function closeAll(partition = null) {
  const isMeant = (its) => partition === null || its === partition;
  await Promise.allSettled([...creating].filter(([, its]) => isMeant(its)).map(([win]) => win));
  await Promise.all([...open].filter(([, watched]) => isMeant(watched.partition)).map(([win]) => close(win)));
}

/** Signs an account out here for good, for when it is removed. */
async function forget(partition) {
  await closeAll(partition);
  const saved = session.fromPartition(partition);
  await saved.clearStorageData();
  await saved.clearCache();
}

function keep(win, watched) {
  if (win.isDestroyed()) return;
  open.set(win, watched);
  win.once('closed', () => open.delete(win));
}

/** Sign-in providers and links may open more windows; those are watched too. */
function allowPopups(wc, partition, onHistory) {
  wc.setWindowOpenHandler(({ url }) => (/^(https:|about:blank$)/.test(url) || new URL(url).host === HOST
    ? { action: 'allow', overrideBrowserWindowOptions: { width: 900, height: 800, autoHideMenuBar: true, webPreferences: webPreferences(partition) } }
    : { action: 'deny' }));
  wc.on('did-create-window', (child) => {
    allowPopups(child.webContents, partition, onHistory);
    child.on('close', (e) => {
      // The sign-in window closes itself when it is done; only a renewal holds it up.
      if (!open.get(child)?.isRenewing()) return;
      e.preventDefault();
      close(child);
    });
    watch(child.webContents, partition, onHistory).then((watched) => keep(child, watched), () => {}); // It may close straight away.
  });
}

/** `name` is that of the account, when the window should say which one it is for. */
async function create(url, { partition, name = null, show, onHistory, onStatistics, wantStatistics, offerImport, onLinked, onSignedOut }) {
  session.fromPartition(partition).setPermissionRequestHandler((_wc, _permission, done) => done(false));
  const win = new BrowserWindow({
    width: 1280, height: 860, show, autoHideMenuBar: true, backgroundColor: '#191919',
    title: `Dead by Daylight stats${name ? ` for ${name}` : ''}`, webPreferences: webPreferences(partition),
  });
  if (name) win.on('page-title-updated', (e) => e.preventDefault());
  const wc = win.webContents;
  if (!show) wc.setAudioMuted(true);
  allowPopups(wc, partition, onHistory);
  // A new window only starts listening once it has a page. Without the blank
  // one first, the match history can arrive before anything is watching.
  await wc.loadURL('about:blank');
  keep(win, await watch(wc, partition, onHistory, { opens: 3, wantStatistics, offerImport, onStatistics, onLinked, onSignedOut }));
  win.on('close', (e) => {
    e.preventDefault();
    close(win);
  });
  wc.loadURL(url).catch(() => {}); // Load errors show in the window, or as a timeout.
  return win;
}

function createWindow(url, options) {
  const win = create(url, options);
  creating.set(win, options.partition);
  const done = () => creating.delete(win);
  win.then(done, done);
  return win;
}

module.exports = { HOME, createWindow, close, closeAll, forget };

'use strict';
const path = require('node:path');
const { app, BrowserWindow, ipcMain, Menu, nativeImage, nativeTheme, Tray } = require('electron');
const { addScreenGame, fromResponse, merge } = require('./matches');
const { changesSince, readChangelog } = require('./changelog');
const { createScreenReader } = require('./screen');
const { parseImport } = require('./import');
const { createStore } = require('./store');
const { createUpdater } = require('./updater');
const site = require('./site');

const SYNC_EVERY = 60 * 60 * 1000;
const SYNC_ON_FOCUS = 10 * 60 * 1000; // coming back to the window syncs when the last try is older
const SYNC_TIMEOUT = 45 * 1000;

let win = null;
let siteWin = null;
let siteReady = false; // it has shown your match history, so you're done signing in
let openingSite = null;
let stopSync = () => {};
let store;
let updater;
let screenReader;
let tray;
let quitting = false;
let reopen = false;
let news = [];
let running = null;
let lastTry = 0;
let toldSignedOut = false;
let sync = { status: 'idle' };

const send = (channel, value) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, value);
};
const state = () => {
  const { matches, gaps, lastSync, historyUrl } = store.get();
  return { matches, gaps, lastSync, linked: Boolean(historyUrl || lastSync), sync, readingScreen: store.get().readScreen };
};
const setSync = (next) => {
  sync = next;
  send('state', state());
};

/** Saves a response from the stats site. Returns true when it was usable. */
function receive(response, pageUrl, error) {
  try {
    if (error) throw error;
    const saved = store.get();
    const listed = fromResponse(response);
    lastTry = Date.now();
    const result = merge(saved.matches, saved.gaps, listed);
    store.update({
      matches: result.matches,
      gaps: result.gaps,
      lastSync: Date.now(),
      siteList: { count: listed.length, newest: listed.length ? Math.max(...listed.map((m) => m.time)) : null },
      historyUrl: pageUrl || saved.historyUrl,
    });
    toldSignedOut = false;
    setSync({ status: 'ok', added: result.added });
    return true;
  } catch (e) {
    setSync({ status: 'error', message: e.message });
    return false;
  }
}

/** Adds games pasted or loaded by hand. Returns what to tell the user. */
function importText(text) {
  try {
    const incoming = parseImport(text);
    const saved = store.get();
    const { matches, gaps, added } = merge(saved.matches, saved.gaps, incoming);
    store.update({ matches, gaps });
    setSync({ status: 'imported', added });
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e.message };
  }
}

/** Reads a screenshot of the scoreboard. The user confirms the number before it is saved. */
async function readScreenshot(bytes) {
  try {
    const { score, killer } = await screenReader.readFile(bytes);
    if (score === null) throw new Error('No scoreboard could be read in that picture. Use a full-screen screenshot of the match scoreboard, uncropped.');
    return { ok: true, score, killer };
  } catch (e) {
    return { ok: false, message: e.message };
  }
}

function addGame({ time, score, killer, bloodpoints }) {
  const whole = (n) => Number.isSafeInteger(n) && n >= 0;
  if (!whole(time) || time > Date.now() + 60000) return { ok: false, message: 'Pick a date that is not in the future.' };
  if (!whole(bloodpoints) || bloodpoints > 10000000) return { ok: false, message: 'Enter the bloodpoints as a whole number.' };
  const saved = store.get().matches;
  const matches = addScreenGame(saved, { time, score, killer, paid: bloodpoints === score ? null : bloodpoints });
  store.update({ matches });
  setSync({ status: 'imported', added: Math.max(0, matches.length - saved.length) });
  return { ok: true };
}

const onLinked = (linked) => setSync({ status: linked ? 'idle' : 'unlinked' });

function onSignedOut() {
  setSync({ status: 'signedout' });
  if (toldSignedOut) return;
  toldSignedOut = true;
  tray.displayBalloon?.({
    title: 'Signed out of the stats site',
    content: `Open Bloodpoint Tracker and press Sign in.${store.get().readScreen ? ' Your games are still read from the scoreboard.' : ''}`,
  });
}

/** What the Status window shows. */
const status = () => ({
  sync, lastSync: store.get().lastSync, siteList: store.get().siteList,
  readScreen: store.get().readScreen, seen: screenReader.seen(), now: Date.now(),
});

const siteIsOpen = () => Boolean(siteWin && !siteWin.isDestroyed());

async function openSite() {
  if (quitting) return undefined;
  if (siteIsOpen()) {
    siteWin.show();
    siteWin.focus();
    return undefined;
  }
  openingSite = openingSite || createSiteWindow().finally(() => { openingSite = null; });
  return openingSite;
}

async function createSiteWindow() {
  stopSync();
  await site.closeAll();
  if (quitting) return;
  let first = !store.get().matches.length;
  siteReady = false;
  const opened = await site.createWindow(store.get().historyUrl || site.HOME, {
    show: true,
    onLinked,
    onHistory: (...args) => {
      if (!receive(...args)) return;
      siteReady = true;
      if (first && store.get().matches.length) {
        first = false;
        win.focus(); // Show the first games as soon as they arrive.
      }
    },
  });
  siteWin = opened;
  opened.on('close', () => { if (siteWin === opened) siteWin = null; });
}

/**
 * Loads the match history page out of sight and waits for its data. Closes the
 * stats window first, because two windows would clash over the sign-in.
 */
function syncNow() {
  const { historyUrl, lastSync } = store.get();
  if (quitting) return undefined;
  if (openingSite || (siteIsOpen() && !siteReady) || (!historyUrl && !lastSync)) return openSite();
  const url = historyUrl || site.HOME;
  if (running) return running;
  lastTry = Date.now();
  siteWin = null;
  setSync({ status: 'syncing' });
  running = new Promise((resolve) => {
    let hidden = null;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (hidden) site.close(hidden);
      running = null;
      stopSync = () => {};
      resolve();
    };
    stopSync = () => {
      setSync({ status: 'idle' });
      finish();
    };
    const timer = setTimeout(() => {
      if (sync.status !== 'unlinked') setSync({ status: 'error', message: 'The stats site sent no match history. Open it and check that you are signed in.' });
      finish();
    }, SYNC_TIMEOUT);
    site.closeAll().then(() => (finished ? null : site.createWindow(url, {
      show: false,
      onLinked,
      onSignedOut: () => {
        if (finished) return;
        onSignedOut();
        finish();
      },
      onHistory: (...args) => {
        if (finished) return;
        receive(...args);
        // Let the debugger callback return before closing its window.
        setImmediate(finish);
      },
    }))).then((w) => {
      hidden = w;
      if (finished && w) site.close(w);
    }, (e) => {
      if (finished) return;
      setSync({ status: 'error', message: e.message });
      finish();
    });
  });
  return running;
}

/** Syncs unasked, unless you're using the stats window or still signing in. */
function autoSync() {
  if (!state().linked || openingSite || (siteIsOpen() && (!siteReady || siteWin.isFocused()))) return;
  syncNow();
}

/** Closes the stats site for good, keeping its sign-in. */
async function leaveSite() {
  quitting = true;
  stopSync();
  await site.closeAll();
}

async function installUpdate() {
  if (updater.get().status !== 'ready') return;
  await leaveSite(); // First, because the installer doesn't wait for the app.
  updater.install();
  if (updater.get().status !== 'ready') quitting = false; // It couldn't, so carry on.
}

function showMain() {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png'));
  tray = new Tray(icon.resize({ width: 32, height: 32 }));
  tray.setToolTip('Bloodpoint Tracker');
  tray.on('click', showMain);
  const startsHidden = { args: ['--hidden'] };
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open', click: showMain },
    { label: 'Sync now', click: () => syncNow() },
    { type: 'separator' },
    {
      label: 'Read the scoreboard after each game',
      type: 'checkbox',
      checked: store.get().readScreen,
      click: (item) => { store.update({ readScreen: item.checked }); send('state', state()); },
    },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: app.getLoginItemSettings(startsHidden).openAtLogin,
      click: (item) => app.setLoginItemSettings({ ...startsHidden, openAtLogin: item.checked }),
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

function createMain() {
  win = new BrowserWindow({
    width: 1180, height: 860, minWidth: 760, minHeight: 560, show: !process.argv.includes('--hidden'),
    backgroundColor: '#0b0b0b', autoHideMenuBar: true, title: 'Bloodpoint Tracker',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  // Closing keeps it running next to the clock, so syncing carries on.
  win.on('focus', () => {
    if (!siteIsOpen() && sync.status !== 'signedout' && Date.now() - lastTry > SYNC_ON_FOCUS) autoSync();
  });
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!store.get().toldAboutTray) {
      store.update({ toldAboutTray: true });
      tray.displayBalloon({ title: 'Still running', content: 'Bloodpoint Tracker keeps syncing down here. Right-click its icon to quit.' });
    }
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (quitting) reopen = true;
    else if (win) showMain();
  });
  let left = false;
  app.on('before-quit', (e) => {
    if (left || !store) return;
    e.preventDefault();
    if (win && !win.isDestroyed()) win.hide();
    leaveSite().catch(() => {}).then(() => {
      left = true;
      if (reopen) app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') });
      app.quit();
    });
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    nativeTheme.themeSource = 'dark';
    store = createStore(path.join(app.getPath('userData'), 'matches.json'));
    const changelog = readChangelog();
    if (!store.isNew) news = changesSince(changelog, store.get().seenVersion, app.getVersion());
    if (store.get().seenVersion !== app.getVersion()) store.update({ seenVersion: app.getVersion() });
    screenReader = createScreenReader({
      isWanted: () => store.get().readScreen,
      onGame: (game) => {
        store.update({ matches: addScreenGame(store.get().matches, game) });
        send('state', state());
      },
    });
    updater = createUpdater((u) => send('update', u));
    ipcMain.handle('state', () => state());
    ipcMain.handle('sync', () => (sync.status === 'signedout' ? openSite() : syncNow()));
    ipcMain.handle('status', () => status());
    ipcMain.handle('open-site', () => openSite());
    ipcMain.handle('import-text', (_e, text) => importText(text));
    ipcMain.handle('read-screenshot', (_e, bytes) => readScreenshot(bytes));
    ipcMain.handle('add-game', (_e, game) => addGame(game));
    ipcMain.handle('news', () => { const unseen = news; news = []; return unseen; });
    ipcMain.handle('changelog', () => changelog);
    ipcMain.handle('update-state', () => updater.get());
    ipcMain.handle('update-check', () => updater.check());
    ipcMain.handle('update-download', () => updater.download());
    ipcMain.handle('update-install', () => installUpdate());
    createTray();
    createMain();
    autoSync();
    setInterval(autoSync, SYNC_EVERY);
    screenReader.start();
    if (app.isPackaged) updater.check();
  });
}

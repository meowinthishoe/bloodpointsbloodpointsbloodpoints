'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, nativeTheme } = require('electron');
const { fromResponse, merge } = require('./matches');
const { parseImport } = require('./import');
const { createStore } = require('./store');
const { createUpdater } = require('./updater');
const site = require('./site');

const SYNC_EVERY = 15 * 60 * 1000;
const SYNC_TIMEOUT = 45 * 1000;

let win = null;
let siteWin = null;
let store;
let updater;
let running = null;
let sync = { status: 'idle' };

const send = (channel, value) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, value);
};
const state = () => {
  const { matches, gaps, lastSync, historyUrl } = store.get();
  return { matches, gaps, lastSync, linked: Boolean(historyUrl || lastSync), sync };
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
    const result = merge(saved.matches, saved.gaps, fromResponse(response));
    store.update({
      matches: result.matches,
      gaps: result.gaps,
      lastSync: Date.now(),
      historyUrl: pageUrl || saved.historyUrl,
    });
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

async function importFile() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Import match history', properties: ['openFile'], filters: [{ name: 'Match history', extensions: ['json', 'txt'] }],
  });
  if (canceled) return { ok: false, message: '' };
  try {
    return importText(fs.readFileSync(filePaths[0], 'utf8'));
  } catch (e) {
    return { ok: false, message: e.message };
  }
}

async function openSite() {
  if (siteWin && !siteWin.isDestroyed()) {
    siteWin.show();
    siteWin.focus();
    return;
  }
  let first = !store.get().matches.length;
  siteWin = await site.createWindow(store.get().historyUrl || site.HOME, {
    show: true,
    onHistory: (...args) => {
      if (receive(...args) && first && store.get().matches.length) {
        first = false;
        win.focus(); // Show the first games as soon as they arrive.
      }
    },
  });
}

/** Loads the match history page out of sight and waits for its data. */
function syncNow() {
  const { historyUrl, lastSync } = store.get();
  if (!historyUrl && !lastSync) return openSite();
  const url = historyUrl || site.HOME;
  if (running) return running;
  setSync({ status: 'syncing' });
  running = new Promise((resolve) => {
    let hidden = null;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (hidden && !hidden.isDestroyed()) hidden.destroy();
      running = null;
      resolve();
    };
    const timer = setTimeout(() => {
      setSync({ status: 'error', message: 'The stats site sent no match history. Open it and check that you are signed in.' });
      finish();
    }, SYNC_TIMEOUT);
    site.createWindow(url, {
      show: false,
      onHistory: (...args) => {
        if (finished) return;
        receive(...args);
        // Let the debugger callback return before closing its window.
        setImmediate(finish);
      },
    }).then((w) => {
      hidden = w;
      if (finished) w.destroy();
    }, (e) => {
      setSync({ status: 'error', message: e.message });
      finish();
    });
  });
  return running;
}

function createMain() {
  win = new BrowserWindow({
    width: 1180, height: 860, minWidth: 760, minHeight: 560,
    backgroundColor: '#0b0b0b', autoHideMenuBar: true, title: 'Bloodpoint Tracker',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  // Closing the tracker closes everything, including the stats window.
  win.on('closed', () => app.quit());
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    nativeTheme.themeSource = 'dark';
    store = createStore(path.join(app.getPath('userData'), 'matches.json'));
    updater = createUpdater((u) => send('update', u));
    ipcMain.handle('state', () => state());
    ipcMain.handle('sync', () => syncNow());
    ipcMain.handle('open-site', () => openSite());
    ipcMain.handle('import-text', (_e, text) => importText(text));
    ipcMain.handle('import-file', () => importFile());
    ipcMain.handle('update-state', () => updater.get());
    ipcMain.handle('update-check', () => updater.check());
    ipcMain.handle('update-download', () => updater.download());
    ipcMain.handle('update-install', () => updater.install());
    createMain();
    const auto = () => { if (state().linked) syncNow(); };
    auto();
    setInterval(auto, SYNC_EVERY);
    if (app.isPackaged) updater.check();
  });
}

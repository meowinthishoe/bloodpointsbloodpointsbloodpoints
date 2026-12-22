'use strict';
// Button-driven updates from this repository's GitHub releases.
const { app } = require('electron');
const { autoUpdater } = require('electron-updater');

function createUpdater(send) {
  let state = { status: 'idle', version: app.getVersion() };
  const set = (next) => {
    state = { version: app.getVersion(), ...next };
    send(state);
  };

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('update-available', (i) => set({ status: 'available', next: i.version }));
  autoUpdater.on('update-not-available', () => set({ status: 'current' }));
  autoUpdater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => set({ status: 'ready', next: i.version }));
  autoUpdater.on('error', (e) => set({ status: 'error', message: String((e && e.message) || e).split('\n')[0] }));

  // Failures also arrive through the 'error' event, which reports them.
  const quiet = (p) => p.catch(() => {});

  return {
    get: () => state,
    async check() {
      if (!app.isPackaged) return set({ status: 'dev' });
      if (['checking', 'downloading', 'ready'].includes(state.status)) return undefined;
      set({ status: 'checking' });
      return quiet(autoUpdater.checkForUpdates());
    },
    async download() {
      if (state.status !== 'available') return undefined;
      set({ status: 'downloading', percent: 0 });
      return quiet(autoUpdater.downloadUpdate());
    },
    install() {
      if (state.status === 'ready') autoUpdater.quitAndInstall(true, true);
    },
  };
}

module.exports = { createUpdater };

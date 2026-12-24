'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (fn) => { ipcRenderer.on(channel, (_e, value) => fn(value)); };

contextBridge.exposeInMainWorld('tracker', {
  state: () => ipcRenderer.invoke('state'),
  onState: on('state'),
  match: (id) => ipcRenderer.invoke('match', id),
  describe: (kind, name) => ipcRenderer.invoke('describe', kind, name),
  setNote: (id, text) => ipcRenderer.invoke('set-note', id, text),
  setGoals: (goals) => ipcRenderer.invoke('set-goals', goals),
  restoreBackup: () => ipcRenderer.invoke('restore-backup'),
  chooseBackupFolder: () => ipcRenderer.invoke('choose-backup-folder'),
  openBackupFolder: () => ipcRenderer.invoke('open-backup-folder'),
  drawRecap: (data) => ipcRenderer.invoke('recap-draw', data),
  copyRecap: () => ipcRenderer.invoke('recap-copy'),
  saveRecap: () => ipcRenderer.invoke('recap-save'),
  exportGames: (kind) => ipcRenderer.invoke('export', kind),
  status: () => ipcRenderer.invoke('status'),
  settings: () => ipcRenderer.invoke('settings'),
  onSettings: on('settings'),
  setSetting: (name, value) => ipcRenderer.invoke('set-setting', name, value),
  setOverlayCorner: (corner) => ipcRenderer.invoke('set-overlay-corner', corner),
  sync: () => ipcRenderer.invoke('sync'),
  openSite: () => ipcRenderer.invoke('open-site'),
  importText: (text) => ipcRenderer.invoke('import-text', text),
  readScreenshot: (bytes) => ipcRenderer.invoke('read-screenshot', bytes),
  addGame: (game) => ipcRenderer.invoke('add-game', game),
  news: () => ipcRenderer.invoke('news'),
  changelog: () => ipcRenderer.invoke('changelog'),
  updateState: () => ipcRenderer.invoke('update-state'),
  onUpdate: on('update'),
  checkUpdate: () => ipcRenderer.invoke('update-check'),
  downloadUpdate: () => ipcRenderer.invoke('update-download'),
  installUpdate: () => ipcRenderer.invoke('update-install'),
});

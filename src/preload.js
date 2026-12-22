'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (fn) => { ipcRenderer.on(channel, (_e, value) => fn(value)); };

contextBridge.exposeInMainWorld('tracker', {
  state: () => ipcRenderer.invoke('state'),
  onState: on('state'),
  sync: () => ipcRenderer.invoke('sync'),
  openSite: () => ipcRenderer.invoke('open-site'),
  importFile: () => ipcRenderer.invoke('import'),
  updateState: () => ipcRenderer.invoke('update-state'),
  onUpdate: on('update'),
  checkUpdate: () => ipcRenderer.invoke('update-check'),
  downloadUpdate: () => ipcRenderer.invoke('update-download'),
  installUpdate: () => ipcRenderer.invoke('update-install'),
});

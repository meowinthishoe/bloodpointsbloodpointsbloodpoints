'use strict';
// A window with the game's title showing a scoreboard, for scripts/test-update.js.
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ x: 0, y: 0, width: 1920, height: 1080, frame: false, title: 'DeadByDaylight  ' });
  win.on('page-title-updated', (e) => e.preventDefault());
  await win.loadFile(path.join(__dirname, 'fake-game.html'));
  setTimeout(() => app.quit(), 75000);
});

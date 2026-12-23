'use strict';
// Draws the recap picture in a window nobody sees, and copies or saves it.
const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow, clipboard, ClipboardItem, dialog } = require('electron');

const SIZE = { width: 1200, height: 675 };
const PICTURES = 8000; // how long portraits and the map may take to load

/** `parent` gives the window the save dialog belongs to. */
function createRecap(parent) {
  let picture = null;
  let name = '';
  let turn = 0;

  async function render(data) {
    const win = new BrowserWindow({
      ...SIZE, useContentSize: true, show: false, frame: false,
      webPreferences: { offscreen: { deviceScaleFactor: 1 }, sandbox: true, contextIsolation: true },
    });
    try {
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      await win.loadFile(path.join(__dirname, 'ui', 'recap.html'));
      await win.webContents.executeJavaScript(`draw(${JSON.stringify(data)}, ${PICTURES})`);
      return await win.webContents.capturePage();
    } finally {
      win.destroy();
    }
  }

  return {
    /** Resolves to { ok, url } with the picture to show, or { ok: false, message }. A newer call replaces an older one. */
    async draw(data) {
      turn += 1;
      const mine = turn;
      try {
        const image = await render(data);
        if (image.isEmpty()) throw new Error('it came out empty');
        if (mine !== turn) return { ok: false };
        picture = image;
        name = String(data.title);
        return { ok: true, url: image.toDataURL() };
      } catch (e) {
        return { ok: false, message: `The picture could not be made: ${e.message}` };
      }
    },
    async copy() {
      if (!picture) return { ok: false };
      try {
        await clipboard.write([new ClipboardItem({ 'image/png': new Blob([picture.toPNG()], { type: 'image/png' }) })]);
        return { ok: true };
      } catch (e) {
        return { ok: false, message: `The picture could not be copied: ${e.message}` };
      }
    },
    async save() {
      if (!picture) return { ok: false };
      const { canceled, filePath } = await dialog.showSaveDialog(parent(), {
        defaultPath: `Bloodpoints ${name.replace(/[\\/:*?"<>|]/g, '')}.png`, filters: [{ name: 'Picture', extensions: ['png'] }],
      });
      if (canceled || !filePath) return { ok: false };
      try {
        await fs.promises.writeFile(filePath, picture.toPNG());
        return { ok: true, file: path.basename(filePath) };
      } catch (e) {
        return { ok: false, message: `The picture could not be saved: ${e.message}` };
      }
    },
  };
}

module.exports = { createRecap };

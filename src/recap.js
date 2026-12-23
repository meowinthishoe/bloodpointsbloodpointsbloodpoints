'use strict';
// Draws the recap picture in a window nobody sees, and copies or saves it.
const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow, clipboard, ClipboardItem, dialog, nativeImage } = require('electron');

const SIZE = { width: 1200, height: 675 };
// Windows can't be larger than the screen, which is only 960x540 for 1920x1080 at 200%. So the window is half the size,
// with two pixels for each of its own, and recap.css shows the page at half size.
const DENSITY = 2;
const STRIP = 8; // rows below the picture, which turn magenta once it is finished (a new window starts out white)
const WINDOW = { width: SIZE.width / DENSITY, height: Math.ceil((SIZE.height + STRIP) / DENSITY) };
const PICTURES = 8000; // how long portraits and the map may take to load
const PAINT = 10000; // how long the finished page may take to be painted

/** The picture in a painted frame, or null while the page isn't finished in it. */
function finished(frame) {
  const { width, height } = frame.getSize();
  if (width < SIZE.width || height < SIZE.height + STRIP / 2) return null;
  const [blue, green, red] = frame.crop({ x: 0, y: SIZE.height + STRIP / 2 - 1, width: 1, height: 1 }).toBitmap();
  if (red < 200 || green > 50 || blue < 200) return null;
  // A copy, because the window reuses the memory of its frames.
  return nativeImage.createFromBitmap(frame.crop({ x: 0, y: 0, ...SIZE }).toBitmap(), SIZE);
}

/** `parent` gives the window the save dialog belongs to. */
function createRecap(parent) {
  let picture = null;
  let name = '';
  let turn = 0;

  async function render(data) {
    const win = new BrowserWindow({
      ...WINDOW, useContentSize: true, show: false, frame: false,
      webPreferences: { offscreen: { deviceScaleFactor: DENSITY }, sandbox: true, contextIsolation: true },
    });
    let timer;
    try {
      // capturePage() can return a frame from before the page was finished, so this takes the frame that shows it is.
      const painted = new Promise((done) => {
        win.webContents.on('paint', (_e, _dirty, frame) => {
          const image = finished(frame);
          if (image) done(image);
        });
      });
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      await win.loadFile(path.join(__dirname, 'ui', 'recap.html'));
      await win.webContents.executeJavaScript(`draw(${JSON.stringify(data)}, ${PICTURES})`);
      const late = new Promise((_, fail) => { timer = setTimeout(() => fail(new Error('it took too long')), PAINT); });
      return await Promise.race([painted, late]);
    } finally {
      clearTimeout(timer);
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

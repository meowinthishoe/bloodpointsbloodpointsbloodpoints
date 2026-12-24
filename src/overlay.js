'use strict';
// A small window over the corner of the game. Clicks and keys go through it to
// the game. The scoreboard reader only looks at the game's own window, so this
// one doesn't get in its way.
const path = require('node:path');
const { BrowserWindow, screen } = require('electron');

const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
const SIZE = { width: 270, height: 215 };
const MARGIN = 20;
const PREVIEW = 6000; // how long it shows after you change it in Settings
const REFRESH = 60 * 1000; // so a new day starts at zero

/** Where the window goes on a screen with these bounds. */
function place(corner, { x, y, width, height }) {
  return {
    x: corner.endsWith('left') ? x + MARGIN : x + width - SIZE.width - MARGIN,
    y: corner.startsWith('top') ? y + MARGIN : y + height - SIZE.height - MARGIN,
    ...SIZE,
  };
}

function createOverlay({ isOn, corner, data }) {
  let win = null;
  let ready = false; // its page has loaded
  let playing = false;
  let preview = null; // a timer while it shows without the game
  let refresh = null;

  function hide() {
    clearInterval(refresh);
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
    ready = false;
  }

  function draw() {
    if (!ready || win.isDestroyed()) return;
    win.webContents.executeJavaScript(`draw(${JSON.stringify({ ...data(), corner: corner() })})`).catch(() => {}); // it was just closed
  }

  function show() {
    if (win) {
      win.setBounds(place(corner(), screen.getPrimaryDisplay().bounds));
      draw();
      return;
    }
    const mine = new BrowserWindow({
      ...place(corner(), screen.getPrimaryDisplay().bounds), show: false, frame: false, transparent: true, resizable: false, movable: false,
      focusable: false, skipTaskbar: true, hasShadow: false, alwaysOnTop: true, title: 'Bloodpoints on top of the game',
      webPreferences: { sandbox: true, contextIsolation: true },
    });
    win = mine;
    mine.setAlwaysOnTop(true, 'screen-saver');
    mine.setIgnoreMouseEvents(true);
    mine.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mine.webContents.on('did-finish-load', () => {
      if (win !== mine) return;
      ready = true;
      draw();
      mine.showInactive(); // The game keeps the keyboard.
    });
    mine.loadFile(path.join(__dirname, 'ui', 'overlay.html')).catch(() => {}); // it was closed while loading
    refresh = setInterval(draw, REFRESH);
  }

  const apply = () => (isOn() && (playing || preview) ? show() : hide());

  return {
    /** The game's window appeared or went. */
    gameOpen(open) {
      playing = open;
      apply();
    },
    /** It was turned on or off, or moved. Shows it for a moment even without the game. */
    changed() {
      clearTimeout(preview);
      preview = setTimeout(() => { preview = null; apply(); }, PREVIEW);
      apply();
    },
    /** There may be new numbers. */
    update: draw,
  };
}

module.exports = { CORNERS, SIZE, place, createOverlay };

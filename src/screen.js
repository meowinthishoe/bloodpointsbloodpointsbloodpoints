'use strict';
// Watches the Dead by Daylight window, and only that window, for the end-game
// scoreboard. Pictures are read in memory and dropped; nothing is saved or sent.
const { desktopCapturer, nativeImage, screen } = require('electron');
const { createReader } = require('./scoreboard');
const { createPayout } = require('./payout');
const { createSitting } = require('./session');

const GAME = /^dead\s*by\s*daylight\s*$/i;
const LOOK_FOR_GAME = 15 * 1000;
const LOOK_AT_GAME = 3000;
const LOOK_AGAIN = 1500; // while the scoreboard is up, to confirm it before it closes

/** A game drawing straight to the display can come through as a black picture. */
function isBlack({ data }) {
  for (let i = 0; i < data.length; i += 4 * 997) {
    if (Math.max(data[i], data[i + 1], data[i + 2]) > 16) return false;
  }
  return true;
}

const toImage = (img) => ({ ...img.getSize(), data: img.toBitmap() });

/**
 * `onStopped` is called with when you began, once the game has been closed for a
 * while. `onOpen` hears straight away that the game's window appeared or went, and
 * `onSeen` what each look at it showed. `keepSitting` is as in createSitting.
 */
function createScreenReader({ onGame, onBalance, onStopped, onOpen, onSeen, keepSitting, isWanted }) {
  const reader = createReader();
  let open = false; // the game's window was there at the last look
  const seen = {}; // For the Status window: when each thing was last seen since the app started.
  const payout = createPayout(onGame, onBalance);
  const sitting = createSitting(onStopped, keepSitting);
  const read = async (image) => {
    try {
      return await reader.read(image);
    } catch (e) {
      throw new Error('The text reader stopped working. Try again.', { cause: e });
    }
  };

  async function capture(size) {
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: size });
    return sources.find((s) => GAME.test(s.name));
  }

  async function look() {
    const wasOpen = open;
    open = false;
    if (!isWanted()) {
      sitting.forget();
      return LOOK_FOR_GAME;
    }
    // Only list the windows while the game isn't open: a picture costs far more.
    if (!wasOpen && !await capture({ width: 0, height: 0 })) return LOOK_FOR_GAME;
    const { size, scaleFactor } = screen.getPrimaryDisplay();
    const source = await capture({ width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor) });
    if (!source) return LOOK_FOR_GAME;
    open = true;
    if (!source.thumbnail.isEmpty()) {
      const image = toImage(source.thumbnail);
      const time = Date.now();
      seen.game = { time, width: image.width, height: image.height };
      if (isBlack(image)) return LOOK_AT_GAME;
      seen.picture = { time };
      const found = await read(image);
      payout.see({ ...found, time });
      onSeen({ ...found, time });
      if (found.balance !== null) seen.balance = { time, value: found.balance };
      if (found.board) seen.board = { time };
      if (found.score !== null) seen.score = { time, value: found.score };
      seen.error = null;
      if (found.board) return LOOK_AGAIN;
    }
    return LOOK_AT_GAME;
  }

  let told = false;
  const loop = async () => {
    let failed = false; // then nothing is known about the window
    const wait = await look().catch((e) => {
      seen.error = e.message;
      failed = true;
      return LOOK_FOR_GAME;
    });
    if (!failed && open !== told) {
      told = open;
      onOpen(open);
    }
    if (isWanted()) sitting.see(open, Date.now());
    setTimeout(loop, wait);
  };

  return {
    start: loop,
    seen: () => seen,
    /** When you began to play, or null. */
    playingSince: () => sitting.since(),
    /** Reads one screenshot handed over by the user. */
    readFile: (bytes) => {
      const img = nativeImage.createFromBuffer(Buffer.from(bytes));
      if (img.isEmpty()) throw new Error('That picture could not be opened. Use a PNG or JPG.');
      return read(toImage(img));
    },
  };
}

module.exports = { createScreenReader };

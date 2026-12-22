'use strict';
// Watches the Dead by Daylight window, and only that window, for the end-game
// scoreboard. Pictures are read in memory and dropped; nothing is saved or sent.
const { desktopCapturer, nativeImage, screen } = require('electron');
const { createReader } = require('./scoreboard');
const { createPayout } = require('./payout');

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

function createScreenReader({ onGame, isWanted }) {
  let reader = null;
  const seen = {}; // For the Status window: when each thing was last seen since the app started.
  const payout = createPayout(onGame);
  const read = async (image) => {
    reader = reader || createReader();
    try {
      return await (await reader).read(image);
    } catch (e) {
      reader = null; // Start afresh next time.
      throw new Error('The text reader stopped working. Try again.', { cause: e });
    }
  };

  async function capture(size) {
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: size });
    return sources.find((s) => GAME.test(s.name));
  }

  async function look() {
    if (!isWanted()) return LOOK_FOR_GAME;
    if (!await capture({ width: 0, height: 0 })) return LOOK_FOR_GAME;
    const { size, scaleFactor } = screen.getPrimaryDisplay();
    const source = await capture({ width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor) });
    if (source && !source.thumbnail.isEmpty()) {
      const image = toImage(source.thumbnail);
      const time = Date.now();
      seen.game = { time, width: image.width, height: image.height };
      if (isBlack(image)) return LOOK_AT_GAME;
      seen.picture = { time };
      const found = await read(image);
      payout.see({ ...found, time });
      if (found.balance !== null) seen.balance = { time, value: found.balance };
      if (found.board) seen.board = { time };
      if (found.score !== null) seen.score = { time, value: found.score };
      seen.error = null;
      if (found.board) return LOOK_AGAIN;
    }
    return LOOK_AT_GAME;
  }

  const loop = async () => {
    const wait = await look().catch((e) => {
      seen.error = e.message;
      return LOOK_FOR_GAME;
    });
    setTimeout(loop, wait);
  };

  return {
    start: loop,
    seen: () => seen,
    /** Reads one screenshot handed over by the user. */
    readFile: (bytes) => {
      const img = nativeImage.createFromBuffer(Buffer.from(bytes));
      if (img.isEmpty()) throw new Error('That picture could not be opened. Use a PNG or JPG.');
      return read(toImage(img));
    },
  };
}

module.exports = { createScreenReader };

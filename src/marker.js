'use strict';
// The key that puts a note on the whole session while you play. It only belongs to
// the app while the game is open, so it works as usual everywhere else.

const KEYS = ['F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'Ctrl+Alt+N', 'Ctrl+Shift+N'];

/**
 * `shortcut` is Electron's globalShortcut, `wanted` gives the key or null when
 * it is turned off. `onMark(on)` hears of each press: whether the session has
 * the note from now on.
 */
function createMarker({ shortcut, wanted, onMark }) {
  let playing = false;
  let held = null; // the key the app has now
  let failed = false; // another program has it
  let marking = false;

  function press() {
    marking = !marking;
    onMark(marking);
  }

  function release() {
    if (held) shortcut.unregister(held);
    held = null;
  }

  return {
    marking: () => marking,
    /** Whether another program had the key the last time it was tried. */
    failed: () => failed,
    gameOpen(open) {
      playing = open;
      this.changed();
    },
    /** The setting or the game changed. Without the game it only tries whether the key is free. */
    changed() {
      release();
      failed = false;
      const key = wanted();
      if (!key) {
        marking = false;
        return;
      }
      failed = !shortcut.register(key, press);
      if (failed) return;
      held = key;
      if (!playing) release();
    },
    /** The session is over. The next one starts without the note. */
    stop() { marking = false; },
  };
}

module.exports = { KEYS, createMarker };

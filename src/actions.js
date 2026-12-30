'use strict';
// What you do in the app, as it goes in the log. Never what you typed or picked, except for switches.
const ACTIONS = {
  'use-build': 'Took a random build', 'save-build': 'Saved a build', 'remove-build': 'Removed a build',
  'take-challenge': 'Took a challenge', 'drop-challenge': 'Dropped a challenge',
  'note-session': 'Noted a session', 'set-note': 'Noted a game', 'remove-game': 'Removed a game', 'set-goals': 'Set goals', 'set-rift-tier': 'Typed a Rift Pass tier',
  'restore-backup': 'Restore a backup', 'choose-backup-folder': 'Choose a backup folder',
  'recap-copy': 'Copied the recap', 'recap-save': 'Saved the recap', export: 'Exported games',
  sync: 'Pressed sync', 'open-site': 'Opened the stats site',
  'set-overlay-corner': 'Moved the small window', 'set-overlay-line': 'Changed the lines of the small window',
  'set-discord-part': 'Changed the Discord profile', 'set-discord-logo': 'Changed the logo on Discord', 'set-party': 'Changed the group size',
  'set-session-break': 'Changed when a session is over', 'set-note-key': 'Changed the note hotkey',
  'set-webhook': 'Changed the link for sessions', 'test-webhook': 'Tested the post of a session',
  'set-prestige-webhook': 'Changed the link for prestiges', 'test-prestige': 'Tested the post of a prestige',
  'add-account': 'Added an account', 'select-account': 'Switched to another account', 'rename-account': 'Renamed an account', 'remove-account': 'Removed an account',
  'import-text': 'Imported text', 'read-screenshot': 'Read a screenshot', 'add-game': 'Added a game',
  'update-check': 'Checked for updates', 'update-download': 'Downloaded an update', 'update-install': 'Installed an update',
};

/** Passes `handle` on, with a line in the log for what you do and for what fails. */
function withLog(handle, note) {
  return (channel, answer) => handle(channel, async (...args) => {
    if (channel === 'set-setting') note(`Setting ${String(args[1]).slice(0, 30)} ${args[2] === true ? 'on' : 'off'}`);
    else if (Object.hasOwn(ACTIONS, channel)) note(ACTIONS[channel]);
    try {
      return await answer(...args);
    } catch (e) {
      note(`Failed (${channel}): ${e.message}`);
      throw e;
    }
  });
}

module.exports = { withLog };

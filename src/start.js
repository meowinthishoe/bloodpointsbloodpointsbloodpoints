'use strict';
// Where the app starts. The installer copies the program before the many small
// files next to it, so opened during an update the app can miss some of those.
// It then waits and starts again, instead of showing an error.
const { app, dialog } = require('electron');
const { WAIT, triesIn, isIncomplete, argsFor } = require('./retry');

try {
  require('./main');
} catch (e) {
  if (!app.isPackaged || !isIncomplete(e)) throw e;
  const tries = triesIn(process.argv);
  const args = argsFor(process.argv.slice(1), tries + 1);
  if (args) {
    setTimeout(() => {
      app.relaunch({ args });
      app.exit(0);
    }, WAIT);
  } else {
    dialog.showErrorBox('Bloodpoint Tracker can\'t start', `Some of its files are missing. Download the installer again from github.com/meowinthishoe/bloodpointsbloodpointsbloodpoints/releases and run it. Your games are kept.\n\n${e.message}`);
    app.exit(1);
  }
}

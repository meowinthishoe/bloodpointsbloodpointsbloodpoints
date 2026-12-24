'use strict';
// Decides whether starting again can help when a file of the app can't be loaded.

const WAIT = 3000; // ms before each new try
const TRIES = 20; // a minute, for a slow disk or a virus scan of the new files
const FLAG = '--start-again=';
const CODES = ['ENOENT', 'MODULE_NOT_FOUND', 'EBUSY', 'EPERM', 'EACCES'];

/** Whether the error says that a file is missing, or held by another program. */
const isIncomplete = (e) => CODES.includes(e?.code);

/** How often the app has started again already. */
function triesIn(argv) {
  const n = Number(argv.find((a) => a.startsWith(FLAG))?.slice(FLAG.length));
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** What to start again with for try number `next`, or null after the last one. */
const argsFor = (args, next) => (next > TRIES ? null : [...args.filter((a) => !a.startsWith(FLAG)), FLAG + next]);

module.exports = { WAIT, TRIES, isIncomplete, triesIn, argsFor };

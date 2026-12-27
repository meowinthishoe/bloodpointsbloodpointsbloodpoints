'use strict';
// Notes of what the app saw at the bloodweb and of what went wrong, to find out why a
// prestige was missed. They stay on this computer until you copy or send them yourself,
// and have no pictures, names, links or games.
const fs = require('node:fs');

const MOST = 600; // lines
const SOON = 1000; // lines are written together, so a look at the game doesn't wait for the disk

const pad = (n, size = 2) => String(n).padStart(size, '0');
/** Without the name of whoever uses this computer, which is in the paths some errors have. */
const anonymous = (text) => text.replace(/([\\/](?:users|home)[\\/])[^\\/:*?"'<>|]+/gi, '$1...');

/** The time as on the clock, down to a thousandth of a second. */
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;

function createLog(file) {
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-MOST); } catch { /* none yet */ }
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = null;
    fs.promises.writeFile(file, `${lines.join('\n')}\n`).catch(() => {}); // The app works without it.
  };
  return {
    add(text) {
      lines = [...lines, `${stamp(new Date())}  ${anonymous(String(text).replace(/\s+/g, ' '))}`].slice(-MOST);
      if (timer) return;
      timer = setTimeout(save, SOON);
      timer.unref();
    },
    text: () => lines.join('\n'),
  };
}

module.exports = { anonymous, createLog };

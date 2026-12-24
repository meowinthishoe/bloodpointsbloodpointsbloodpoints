'use strict';
// Automatic backups: one file per day in a folder of your choice, in the same
// format as Export. Only files with exactly this name are ever removed.
const fs = require('node:fs/promises');
const path = require('node:path');
const { toBackup } = require('./export');

const NAME = /^Bloodpoint Tracker backup (\d{4}-\d{2})-\d{2}\.json$/;
const DAYS = 10;
const MONTHS = 12;

const pad = (n) => String(n).padStart(2, '0');
const nameFor = (d) => `Bloodpoint Tracker backup ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;

/** The backups to remove: all but the newest ten, and the last one of each of the newest twelve months. */
function outdated(names) {
  const ours = names.filter((n) => NAME.test(n)).sort().reverse();
  const keep = new Set(ours.slice(0, DAYS));
  const months = new Set();
  for (const name of ours) {
    const [, month] = name.match(NAME);
    if (!months.has(month) && months.size < MONTHS) keep.add(name);
    months.add(month);
  }
  return ours.filter((n) => !keep.has(n));
}

/** Writes today's backup, replacing an earlier one from today, and tidies up. */
async function saveBackup(folder, text, now = new Date()) {
  await fs.mkdir(folder, { recursive: true });
  const file = path.join(folder, nameFor(now));
  // Write beside, then swap, so a crash or a full disk can't spoil an earlier one.
  await fs.writeFile(`${file}.tmp`, text);
  await fs.rename(`${file}.tmp`, file);
  for (const name of outdated(await fs.readdir(folder))) await fs.rm(path.join(folder, name), { force: true });
  return file;
}

/** The newest backup as { file, time }, or null. */
async function latestBackup(folder) {
  const names = await fs.readdir(folder).catch(() => []);
  const name = names.filter((n) => NAME.test(n)).sort().pop();
  if (!name) return null;
  const file = path.join(folder, name);
  const stat = await fs.stat(file).catch(() => null);
  return stat && { file, time: stat.mtimeMs };
}

const FEWER = 5; // games; pairing a scoreboard reading can take one or two away

/**
 * Decides when to back up. The app only deletes a game when you remove it, one
 * at a time, so a backup with many more games than the app has means some got lost
 * here, or come from another computer.
 * Such a backup is never replaced: `behind` offers it for restoring instead.
 */
function createBackups() {
  let known = null; // the newest backup: { file, time, count }
  let saved = null; // what was saved last
  let running = Promise.resolve();
  const state = { time: null, behind: null, error: null };

  async function run(folder, data) {
    const latest = await latestBackup(folder);
    if (latest?.file !== known?.file || latest?.time !== known?.time) {
      // Not the one this app wrote last, so look inside.
      saved = null;
      known = latest && { ...latest, count: await countGames(latest.file) };
    }
    state.time = known?.time ?? null;
    state.behind = known && known.count > data.matches.length + FEWER ? known : null;
    if (state.behind || !data.matches.length) return;
    if (saved && saved.matches === data.matches && saved.balances === data.balances && saved.history === data.history) return;
    const file = await saveBackup(folder, toBackup(data));
    saved = data;
    known = { file, time: (await fs.stat(file)).mtimeMs, count: data.matches.length };
    state.time = known.time;
  }

  return {
    state: () => state,
    /** Backs up when something changed. Never rejects: what went wrong is in `state().error`. */
    run(folder, data) {
      running = running.then(() => run(folder, data)).then(() => { state.error = null; }, (e) => { state.error = e.message; });
      return running;
    },
  };
}

/** 0 for a backup that can't be read: there is nothing in it to protect. */
async function countGames(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')).matches.length;
  } catch {
    return 0;
  }
}

module.exports = { createBackups, saveBackup, latestBackup, outdated };

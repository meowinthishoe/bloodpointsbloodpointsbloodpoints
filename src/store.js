'use strict';
const fs = require('node:fs');
const { share } = require('./matches');

const EMPTY = { version: 1, historyUrl: null, lastSync: null, siteList: null, gaps: [], matches: [], seenVersion: null, readScreen: true, toldAboutTray: false };

function createStore(file) {
  let data = { ...EMPTY };
  const isNew = !fs.existsSync(file);
  try {
    const read = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(read.matches) || !Array.isArray(read.gaps)) throw new Error('Unexpected contents');
    data = { ...EMPTY, ...read, matches: read.matches.map(share) };
  } catch (e) {
    // Keep an unreadable file for recovery instead of overwriting it.
    if (e.code !== 'ENOENT') fs.renameSync(file, `${file}.unreadable-${Date.now()}`);
  }
  return {
    isNew,
    get: () => data,
    update(changes) {
      const next = { ...data, ...changes };
      // Write beside, then swap, so a crash can't leave a half-written history.
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(next));
      fs.renameSync(`${file}.tmp`, file);
      data = next;
    },
  };
}

module.exports = { createStore };

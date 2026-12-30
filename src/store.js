'use strict';
const fs = require('node:fs');
const { share } = require('./matches');

// A list that is added here later must start as null: a file without one of
// these lists counts as damaged.
const GAMES = { version: 1, historyUrl: null, lastSync: null, siteList: null, gaps: [], matches: [], seenVersion: null, readScreen: true, toldAboutTray: false,
  sessionSummary: false, sessionBreak: 30, capWarning: true, overlay: false, overlayCorner: 'top-left', overlayLines: null, noteKeyOn: false, noteKey: 'F8', noteText: 'with friends', tellMilestones: true, milestones: null, builds: null, challenges: null, showWeek: true, noteEvents: null, discord: false, discordParts: null, discordLogo: 'game', webhookOn: false, prestigeOn: false, prestigeName: true, prestigeLevel: true, sendReports: false, ownBuilds: null, oldPerkNames: false, autoBackup: true, backupFolder: null, goals: { day: null, week: null, once: null },
  showRift: false, readRift: false, rift: null,
  accountsOn: false, accounts: null, account: 1, lastAccount: 1 }; // accounts: [{ id, name }], null while there is only one, and `account` is the one you play on. rift: { tier, time, by }, the tier of the Rift Pass you are working on (101 for ∞), since when, and 'hand' or 'screen'. once: { amount, since, had, by }, `had` is what you had at the start. `sessionBreak` is in minutes. noteEvents is null until you choose: then it goes with showWeek
// What an account beside the first one has of its own, as accounts.js uses it. The rest of GAMES are settings, which
// are shared. `told` is as in WEBHOOK, which has it for the first account.
const ACCOUNT = { version: 1, historyUrl: null, lastSync: null, siteList: null, gaps: [], matches: [], milestones: null, builds: null, challenges: null, goals: GAMES.goals, rift: null, told: null };
// Apart from the games, because it changes every few seconds while you spend.
const BALANCES = { version: 1, balances: [] };

// What the stats site counted, as siteStats.js makes it. `read` is when. It isn't
// `complete` when the site failed to answer for a game mode. `history` has its
// all-time totals by day, as addToHistory makes it.
const SITE_STATS = { version: 2, read: null, complete: true, stats: null, history: {} };

// Descriptions from the wiki, as wiki.js makes them, by "perk:Lithe" and the like.
// `perks` is every perk in the game: { time, list: [{ name, role, former, icon }] }.
// `gear` is every character, item and add-on, as gearInTable makes it. Null before it was asked for, false when it couldn't be read.
// `tiers` is the tier list of dbdbuilds.com, as tiers.js makes it: { time, list: [{ name, role, tier }] }.
// `week` is the shrine and events of dbd.tricky.lol, as week.js makes them: { time, shrine, events, named, extra, keep }.
// `rift` is the wiki's list of Rift Passes, as rift.js makes it: { time, passes: [{ id, name, from, until }] }.
const WIKI = { version: 1, texts: {}, perks: null, gear: null, tiers: null, week: null, rift: null };

// The texts of dbd.tricky.lol by kind, as spareTexts.js makes them: { perk: { time, list: [[name, html]] } }.
const SPARE_TEXTS = { version: 1, lists: {} };

// The webhook that sessions are posted to, apart from the games so it is never part of a
// backup: whoever has the link can post there. `unsent` are messages that couldn't be sent
// yet, and `sitting` is { since, until } while you play. `ended` are those that are over but may have
// sessions without a message yet, or null. `told` is when the last session that got one ended. `prestigeWebhook` is the link for prestiges.
const WEBHOOK = { version: 1, webhook: null, unsent: [], sitting: null, ended: null, told: null, prestigeWebhook: null };

const BUSY = ['EPERM', 'EBUSY', 'EACCES'];
const TRIES = 10;
/** Puts a finished file in place. On Windows a virus scanner or backup program can hold the old one for a moment. */
function swap(from, to) {
  for (let left = TRIES - 1; ; left -= 1) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (e) {
      if (!left || !BUSY.includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); // ms
    }
  }
}

/** Keeps `empty`'s fields in a file. */
function createStore(file, empty = GAMES) {
  let data = { ...empty };
  const isNew = !fs.existsSync(file);
  try {
    const read = JSON.parse(fs.readFileSync(file, 'utf8'));
    const lists = Object.keys(empty).filter((key) => Array.isArray(empty[key]));
    if (!lists.every((key) => Array.isArray(read[key]))) throw new Error('Unexpected contents');
    data = { ...empty, ...read };
    if (data.matches) data.matches = data.matches.map(share);
  } catch (e) {
    // Keep an unreadable file for recovery instead of overwriting it.
    if (e.code !== 'ENOENT') fs.renameSync(file, `${file}.unreadable-${Date.now()}`);
  }
  return {
    isNew,
    get: () => data,
    update(changes) {
      const next = { ...data, ...changes };
      // Write beside, then swap, so a crash can't leave a half-written history. `flush` waits until it is
      // really on the disk: otherwise a power cut just after the swap can leave an empty file.
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(next), { flush: true });
      swap(`${file}.tmp`, file);
      data = next;
    },
  };
}

module.exports = { createStore, ACCOUNT, BALANCES, SITE_STATS, SPARE_TEXTS, WEBHOOK, WIKI };

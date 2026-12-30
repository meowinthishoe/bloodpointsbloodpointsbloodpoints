'use strict';
// The accounts you track. Each has its own games, balances, statistics and sign-in to
// the stats site; the settings are shared. The first one is what the app always had, in
// the files it always used. The others are in accounts/<id>, and only count while
// "Track more than one account" is on.
const fs = require('node:fs');
const path = require('node:path');
const { createStore, ACCOUNT, BALANCES, SITE_STATS } = require('./store');

const MAIN = 1;
const MOST = 10;
const LONGEST_NAME = 30; // letters
const MAIN_NAME = 'Main account';

const partitionOf = (id) => (id === MAIN ? 'persist:dbd-stats' : `persist:dbd-stats-${id}`);

/**
 * `main` has the stores of the first account: { games, balances, siteStats }. Its `games`
 * also has the settings, with the list of accounts. `folder` is where the others go.
 * What an account does now, such as `sync`, is kept on it by main.js.
 */
function createAccounts({ folder, main }) {
  const settings = main.games;
  const loaded = new Map();
  const list = () => settings.get().accounts || [{ id: MAIN, name: MAIN_NAME }];
  const isOn = () => settings.get().accountsOn;
  const folderOf = (id) => path.join(folder, String(id));

  function load(id) {
    if (loaded.has(id)) return loaded.get(id);
    let stores = main;
    if (id !== MAIN) {
      fs.mkdirSync(folderOf(id), { recursive: true });
      const at = (file, empty) => createStore(path.join(folderOf(id), file), empty);
      stores = { games: at('matches.json', ACCOUNT), balances: at('balances.json', BALANCES), siteStats: at('statistics.json', SITE_STATS) };
    }
    const account = {
      id, isMain: id === MAIN, partition: partitionOf(id), ...stores,
      get name() { return list().find((a) => a.id === id)?.name || MAIN_NAME; },
    };
    loaded.set(id, account);
    return account;
  }

  /** Every account that is tracked now, in the order you added them. */
  const all = () => (isOn() ? list().map(({ id }) => load(id)) : [load(MAIN)]);
  /** The one you play on, which the window shows. */
  const active = () => all().find((a) => a.id === settings.get().account) || load(MAIN);

  /** A store of the active account, whichever that is at the time. */
  const own = (key) => ({ get: () => active()[key].get(), update: (changes) => active()[key].update(changes) });
  const games = {
    isNew: settings.isNew,
    get: () => (active().isMain ? settings.get() : { ...settings.get(), ...active().games.get() }),
    /** What belongs to an account goes to the active one, and a setting to the settings. */
    update(changes) {
      if (active().isMain) { settings.update(changes); return; }
      const [mine, shared] = [{}, {}];
      for (const [key, value] of Object.entries(changes)) (Object.hasOwn(ACCOUNT, key) ? mine : shared)[key] = value;
      if (Object.keys(mine).length) active().games.update(mine);
      if (Object.keys(shared).length) settings.update(shared);
    },
  };

  return {
    isOn, all, active, games, balances: own('balances'), siteStats: own('siteStats'),
    isFull: () => list().length >= MOST,
    /** Adds one and makes it the active one. Null when there are enough. */
    add() {
      if (!isOn() || list().length >= MOST) return null;
      // An id is never used twice: the backups of an account that was removed stay in a folder with its number.
      const id = Math.max(settings.get().lastAccount, ...list().map((a) => a.id)) + 1;
      settings.update({ accounts: [...list(), { id, name: `Account ${id}` }], lastAccount: id, account: id });
      const account = load(id);
      account.games.update({ told: Date.now() }); // What was played before isn't news.
      return account;
    },
    /** Whether that is another one than before. */
    select(id) {
      if (id === active().id || !all().some((a) => a.id === id)) return false;
      settings.update({ account: id });
      return true;
    },
    rename(id, text) {
      const name = String(text).trim().replace(/\s+/g, ' ').slice(0, LONGEST_NAME);
      if (name) settings.update({ accounts: list().map((a) => (a.id === id ? { ...a, name } : a)) });
    },
    /** Forgets an account with all its files. The first one always stays. */
    remove(id) {
      if (id === MAIN || !list().some((a) => a.id === id)) return;
      settings.update({ accounts: list().filter((a) => a.id !== id), ...(settings.get().account === id ? { account: MAIN } : {}) });
      loaded.delete(id);
      fs.rmSync(folderOf(id), { recursive: true, force: true });
    },
  };
}

module.exports = { LONGEST_NAME, MAIN, MOST, createAccounts };

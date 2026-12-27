'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, net, screen, shell, Tray } = require('electron');
const { addScreenGame, brief, LONGEST_NOTE, forgetEvents, fromResponse, merge, noteEvents, noteLatest, noteSession, removeGame, restore, setNote } = require('./matches');
const { CAP, addBalance, mergeBalances } = require('./balance');
const { createBackups } = require('./backup');
const { changesSince, readChangelog } = require('./changelog');
const { createDiscord } = require('./discord');
const { createScreenReader } = require('./screen');
const { toBackup, toCsv } = require('./export');
const { parseImport } = require('./import');
const { KEYS, createMarker } = require('./marker');
const { CORNERS, DEFAULT_LINES, LINES, createOverlay } = require('./overlay');
const { createPerkNames } = require('./perkNames');
const pictures = require('./pictures');
const { mapPicture } = require('./mapName');
const { DEFAULT_PARTS, LOGOS, PARTIES, PARTS, RESULT_PARTS, activityOf, breakUntil, createPhase } = require('./presence');
const { createRecap } = require('./recap');
const { milestoneText, sessionText } = require('./session');
const Stats = require('./stats');
const { addToHistory, fromStatistics } = require('./siteStats');
const { createSpareTexts } = require('./spareTexts');
const { createStore, BALANCES, SITE_STATS, SPARE_TEXTS, WEBHOOK, WIKI } = require('./store');
const { byPerk, createTiers, markBest } = require('./tiers');
const { createUpdater } = require('./updater');
const { createWebhook, prestigeMessage, prestigeText, sessionMessage } = require('./webhook');
const { anonymous, createLog } = require('./log');
const { createWeek, withKnown } = require('./week');
const { createWiki, withPictures, withPortraits } = require('./wiki');
const { withLog } = require('./actions');
const { sendReport } = require('./report');
const site = require('./site');

const SYNC_EVERY = 60 * 60 * 1000;
const SYNC_ON_FOCUS = 10 * 60 * 1000; // coming back to the window syncs when the last try is older
const SYNC_TIMEOUT = 45 * 1000;
const STATISTICS_EVERY = 6 * 60 * 60 * 1000; // the site counts them once a day
const STATISTICS_TIMEOUT = 4 * 60 * 1000; // site.js itself stops sooner
const UPDATE_EVERY = 24 * 60 * 60 * 1000;
const RESULTS_AFTER = [60 * 1000, 5 * 60 * 1000]; // when to ask the stats site for the result of a game that just ended
const DISCORD_EVERY = 5 * 1000; // it is only told when something changed
const TELL_EVERY = 10 * 1000; // looks whether a session is over
const HEADER = 55; // height of the page's header without its bottom line, as in ui.css
const TIDY_AFTER = 10 * 1000; // after you leave the window
const UNLOAD_AFTER = 60 * 1000; // a closed window stays loaded this long, so reopening it soon is instant

let win = null; // null while the app only runs next to the clock
let unload = null;
let tidying = null;
let sent = {}; // the saved games and balances the window already has
let siteWin = null;
let siteReady = false; // it has shown your match history, so you're done signing in
let openingSite = null;
let stopSync = () => {};
let store;
let balances; // its own store
let siteStats; // and this one
let statsProblem = null; // why there are no new statistics: 'none' when the site has none, else what went wrong
let readingStats = false; // a sync is waiting for them
let saysNext = ''; // what Settings said last about the next message
let telling = false; // sessions that are over get their message
let updater;
let screenReader;
let overlay;
let week; // what is on in the game
let wikiCache; // what the wiki told, as its own store
let discord;
let discordSays = ''; // for the Settings window
let party = 1; // how many you say you play with, until you stop playing
let asking = null; // a timer, for the result of the last game
let log; // what happened, for a report
let noted = null; // where in the game you were, as it was last put there
let webhook;
let prestigeWebhook; // the one for pictures of a new prestige
let webhookStore; // the links of both, apart from the games
const phase = createPhase(); // where in the game you are
let marker; // the key for a note on the session
let marked = null; // while it is on: { text, since, known }, with the ids of the games it already went over
let tray;
let quitting = false;
let reopen = false;
let installing = false; // the installer runs, and opens the app itself when it is done
let news = [];
let running = null;
let lastTry = 0;
let toldSignedOut = false;
let toldUpdate = null;
let sync = { status: 'idle' };
let gameOpen = false; // as far as the scoreboard reader knows

const send = (channel, value) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, value);
};
const isLinked = () => Boolean(store.get().historyUrl || store.get().lastSync);
const backups = createBackups();
let named = {};
/** What perks are called, by your choice and the wiki's list. The same object until one of those changes. */
function perkNames() {
  const list = wikiCache?.get().perks?.list || null;
  const useOld = store.get().oldPerkNames;
  if (!named.names || named.list !== list || named.useOld !== useOld) named = { list, useOld, names: createPerkNames(list, useOld) };
  return named.names;
}
/** What the window shows. The games and balances are left out when the window has them: there can be thousands. */
const state = () => {
  const { matches, gaps, lastSync, readScreen, goals, capWarning, builds, ownBuilds, challenges, oldPerkNames, sessionBreak } = store.get();
  const { behind } = backups.state();
  const { stats, history } = siteStats.get();
  const names = perkNames();
  const renamed = names !== sent.names;
  const result = {
    gaps, lastSync, linked: isLinked(), sync, readingScreen: readScreen, gameOpen, goals, builds: (builds || []).map(names.build), ownBuilds: (ownBuilds || []).map(names.build), challenges: (challenges || []).map(names.challenge), cap: CAP, capWarning, oldPerkNames, sessionBreak, statsProblem, readingStats, siteOpen: siteIsOpen(),
    behind: behind && { count: behind.count, time: behind.time },
  };
  if (renamed || matches !== sent.matches) result.matches = matches.map((m) => names.game(brief(m)));
  if (balances.get().balances !== sent.balances) result.balances = balances.get().balances;
  if (renamed || stats !== sent.stats) result.siteStats = names.stats(stats);
  if (history !== sent.history) result.statHistory = history;
  sent = { matches, balances: balances.get().balances, stats, history, names };
  return result;
};
const sendState = () => {
  if (win) send('state', state());
  overlay?.update();
};
/** The session that is going on, or null. */
const sessionNow = () => Stats.sessionNow(store.get().matches, pausedUntil());
const overlayLines = () => store.get().overlayLines || DEFAULT_LINES;
/** What the small window on top of the game shows. */
const overlayData = () => {
  const { matches, goals } = store.get();
  const inside = Stats.inPeriod(Date.now(), 'day');
  const [last] = matches;
  const session = sessionNow();
  const read = balances.get().balances.at(-1);
  return {
    lines: overlayLines(),
    session: session && { matches: session.matches, total: session.total, perHour: session.perHour },
    balance: read ? read.value : null,
    note: marked?.text || null,
    today: Stats.summarise(matches.filter((m) => inside(m.time))),
    goals: Stats.goalProgress(matches, goals, Date.now()),
    last: last ? { bloodpoints: last.bloodpoints, name: last.me.character?.name || null, role: last.me.role } : null,
  };
};
const setSync = (next) => {
  if (next.status !== sync.status) log.add(`Sync: ${next.status}${next.message ? `, ${next.message}` : ''}`);
  sync = next;
  sendState();
};

/** Saves a response from the stats site. Returns true when it was usable. */
function receive(response, pageUrl, error) {
  try {
    if (error) throw error;
    const saved = store.get();
    const listed = fromResponse(response);
    lastTry = Date.now();
    const result = merge(saved.matches, saved.gaps, listed);
    store.update({
      matches: result.matches,
      gaps: result.gaps,
      lastSync: Date.now(),
      siteList: { count: listed.length, newest: listed.length ? Math.max(...listed.map((m) => m.time)) : null },
      historyUrl: pageUrl || saved.historyUrl,
    });
    toldSignedOut = false;
    markNew();
    checkMilestones();
    setSync({ status: 'ok', added: result.added });
    markEvents();
    return true;
  } catch (e) {
    setSync({ status: 'error', message: e.message });
    return false;
  }
}

const wantStatistics = () => !siteStats.get().complete || Date.now() - (siteStats.get().read || 0) > STATISTICS_EVERY;

/** Saves the site's statistics. Without a response, `problem` says why. Returns what went wrong, if anything. */
function receiveStatistics(response, problem) {
  try {
    if (!response) throw new Error(problem);
    const stats = fromStatistics(response);
    const { history } = siteStats.get();
    // With a game mode missing the totals are too low.
    siteStats.update({ stats, read: Date.now(), complete: response.complete, history: response.complete ? addToHistory(history, stats, Date.now()) : history });
    statsProblem = null;
    checkMilestones();
  } catch (e) {
    // It answers 404 when it has none, such as in the first day after linking a platform.
    statsProblem = problem === 'error 404' ? 'none' : e.message;
  }
  sendState();
  return statsProblem === 'none' ? 'the site has none for your account yet' : statsProblem;
}

/**
 * Tells about each milestone once. The first time, and the first time with the
 * site's statistics, it only remembers them, as it does with `quiet`.
 */
function checkMilestones(quiet = false) {
  const { matches, milestones, tellMilestones } = store.get();
  const { stats } = siteStats.get();
  const known = quiet || !milestones || (stats && !milestones.site) ? null : milestones.reached;
  const { told, news: reached } = Stats.newMilestones(Stats.milestones(matches, stats), known);
  // What was reached stays reached, also when the numbers go down.
  const all = { ...milestones?.reached };
  for (const [key, n] of Object.entries(told)) all[key] = Math.max(n, all[key] || 0);
  const next = { site: Boolean(stats || milestones?.site), reached: all };
  if (JSON.stringify(next) !== JSON.stringify(milestones)) store.update({ milestones: next });
  if (!reached.length || !tellMilestones) return;
  const [title, content] = milestoneText(reached);
  tray?.displayBalloon?.({ title, content });
}

/** Adds games pasted or loaded by hand. Returns what to tell the user. */
function importText(text) {
  try {
    const incoming = parseImport(text);
    const saved = store.get();
    const { matches, gaps, added } = Array.isArray(incoming)
      ? merge(saved.matches, saved.gaps, incoming)
      : restore(saved.matches, saved.gaps, incoming);
    store.update({ matches, gaps });
    // Days this computer has itself stay as they are.
    if (Object.keys(incoming.history || {}).length) siteStats.update({ history: { ...incoming.history, ...siteStats.get().history } });
    checkMilestones(true);
    if (incoming.balances?.length) balances.update({ balances: mergeBalances(balances.get().balances, incoming.balances) });
    setSync({ status: 'imported', added });
    markEvents();
    backUp(); // Also notices that a backup's games are back.
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e.message };
  }
}

const allData = () => ({ ...store.get(), ...balances.get(), history: siteStats.get().history });
const backupFolder = () => store.get().backupFolder || path.join(app.getPath('documents'), 'Bloodpoint Tracker');

async function backUp() {
  if (!store.get().autoBackup) return;
  const { matches, gaps } = store.get();
  await backups.run(backupFolder(), { matches, gaps, balances: balances.get().balances, history: siteStats.get().history });
  sendState();
  send('settings', settings());
}

/** Brings back the newest automatic backup, when it has more games than the app. */
async function restoreBackup() {
  const { behind } = backups.state();
  if (!behind) return { ok: false, message: 'There is no backup to restore.' };
  try {
    return importText(await fs.promises.readFile(behind.file, 'utf8'));
  } catch (e) {
    return { ok: false, message: `The backup could not be opened: ${e.message}` };
  }
}

async function chooseBackupFolder() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Choose a folder for automatic backups', defaultPath: backupFolder(), properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled || !filePaths.length) return;
  store.update({ backupFolder: filePaths[0] });
  await backUp();
}

/** Whether it is a day such as "2026-12-31". */
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));

/** Saves the goals from the Goals window. Null means no goal. `have` is null when it wasn't changed. */
function setGoals({ day, week, once, have, by }) {
  const amount = (n) => (Number.isSafeInteger(n) && n > 0 && n <= 1e12 ? n : null);
  const { matches, goals } = store.get();
  const next = Stats.onceGoal(matches, goals.once, { amount: amount(once), have: have === 0 ? 0 : amount(have), by: isDay(by) ? by : null }, Date.now());
  store.update({ goals: { day: amount(day), week: amount(week), once: next } });
  sendState();
}

function noteGame(id, text) {
  const { matches } = store.get();
  const next = setNote(matches, id, String(text).slice(0, LONGEST_NOTE));
  if (next === matches) return;
  store.update({ matches: next });
  sendState();
}

/** Removes a game that was read from the screen or pasted. */
function dropGame(id) {
  const { matches } = store.get();
  const next = removeGame(matches, id);
  if (next === matches) return;
  store.update({ matches: next });
  sendState();
  backUp(); // Right away, so the newest backup doesn't end up with more games than the app.
}

/** Puts a note on every game of a session, or takes it off. Game `id` itself gets `text` as its note. */
function noteWholeSession(id, text, remove) {
  const { matches } = store.get();
  const note = String(text).slice(0, LONGEST_NOTE);
  const next = noteSession(remove ? matches : setNote(matches, id, note), id, note, remove === true);
  if (next === matches) return;
  store.update({ matches: next });
  sendState();
}

/** The key was pressed: the games of this session get the note, or lose it again. */
function onMark(on) {
  if (on) {
    marked = { text: store.get().noteText, since: Date.now(), known: new Set() };
    markNew();
  } else if (marked) {
    const { matches } = store.get();
    const session = sessionNow();
    if (session) store.update({ matches: noteSession(matches, session.list[0].id, marked.text, true) });
    marked = null;
  }
  overlay.say(on ? `Note on: ${marked.text}` : 'Note taken off');
  sendState();
}

function stopMarking() {
  marker.stop();
  marked = null;
}

/** While the note is on, puts it on games that came in. One you take it off by hand stays without. */
function markNew() {
  if (!marked) return;
  const next = noteLatest(store.get().matches, marked.text, marked.since, marked.known);
  if (next !== store.get().matches) store.update({ matches: next });
  for (const m of next) marked.known.add(m.id);
}

// It goes with the shrine and events until you choose: whoever turned those off doesn't want the site asked.
const notesEvents = () => store.get().noteEvents ?? store.get().showWeek;
/** Notes the events that games were played in, such as "BLOODHUNT!". */
async function markEvents() {
  if (!notesEvents()) return;
  const events = await week.events();
  if (!events || !notesEvents()) return;
  const { matches } = store.get();
  const next = noteEvents(matches, events);
  if (next === matches) return;
  store.update({ matches: next });
  sendState();
}

/** Turned on, it also goes over the games you already have. Turned off, its notes are taken off. */
function setNoteEvents(on) {
  store.update({ noteEvents: on, ...(on ? {} : { matches: forgetEvents(store.get().matches) }) });
  sendState();
  markEvents();
}

const MOST_BUILDS = 30;
const QUALITIES = ['good', 'ok', 'ass', 'any'];
/** Remembers a random build you're going to play, so the app can show how it went. */
function useBuild({ role, perks, character, item, addOns, quality }) {
  const names = Array.isArray(perks) ? perks.filter((p) => typeof p?.name === 'string' && p.name.length < 100) : [];
  if (names.length !== 4 || !['survivor', 'killer'].includes(role)) return;
  const thing = (it) => (typeof it?.name === 'string' && it.name.length < 100 ? { name: it.name, image: typeof it.image === 'string' ? it.image : null } : null);
  const build = {
    role, time: Date.now(), perks: names.map(thing), character: thing(character), item: thing(item),
    addOns: Array.isArray(addOns) ? addOns.slice(0, 2).map(thing).filter(Boolean) : [],
    quality: QUALITIES.includes(quality) ? quality : null,
  };
  store.update({ builds: [build, ...(store.get().builds || [])].slice(0, MOST_BUILDS) });
  sendState();
}

function forgetBuild(time) {
  store.update({ builds: (store.get().builds || []).filter((b) => b.time !== time) });
  sendState();
}

const MOST_OWN = 100;
/** Saves a build of your own, or changes the one with that `id`. Returns what is wrong with it, or null. */
function saveBuild({ id, name, role, perks }) {
  const old = store.get().ownBuilds || [];
  const text = typeof name === 'string' ? name.trim().slice(0, 60) : '';
  const list = Array.isArray(perks) ? perks.filter((p) => typeof p?.name === 'string' && p.name && p.name.length < 100) : [];
  const { nameOf } = perkNames(); // A build from before can have the other name of a perk.
  const keyOf = (all) => Stats.buildKey(all.map((p) => nameOf(p.name)));
  if (!text) return 'Give the build a name.';
  if (!list.length || list.length > 4 || !['survivor', 'killer'].includes(role)) return 'Pick one to four perks.';
  if (new Set(list.map((p) => keyOf([p]))).size < list.length) return 'The same perk is in it twice.';
  const same = old.find((b) => b.id !== id && b.role === role && keyOf(b.perks) === keyOf(list));
  if (same) return `You already have this build, as "${same.name}".`;
  const isNew = !old.some((b) => b.id === id);
  if (isNew && old.length >= MOST_OWN) return `You can have ${MOST_OWN} builds. Remove one first.`;
  const build = { id: isNew ? Date.now() : id, name: text, role, perks: list.map((p) => ({ name: p.name, image: typeof p.image === 'string' ? p.image : null })) };
  store.update({ ownBuilds: isNew ? [build, ...old] : old.map((b) => (b.id === id ? build : b)) });
  sendState();
  return null;
}

function removeBuild(id) {
  store.update({ ownBuilds: (store.get().ownBuilds || []).filter((b) => b.id !== id) });
  sendState();
}

const MOST_CHALLENGES = 100;
/** Takes on a challenge: the id of one in the list, or what your own is about. There is one at a time for each role. The details `brief` adds tell whether the last one is done. */
function takeChallenge(wanted) {
  const names = perkNames();
  const taken = store.get().challenges || [];
  const challenge = typeof wanted === 'string' ? Stats.CHALLENGES.find((c) => c.id === wanted) : Stats.ownChallenge(wanted);
  if (!challenge || Stats.challengeProgress(store.get().matches.map((m) => names.game(brief(m))), taken.map(names.challenge)).some((t) => !t.by && t.challenge.role === challenge.role)) return;
  store.update({ challenges: [{ id: challenge.id, time: Date.now(), ...(challenge.own ? { own: challenge.own } : {}) }, ...taken].slice(0, MOST_CHALLENGES) });
  sendState();
}

function dropChallenge(time) {
  store.update({ challenges: (store.get().challenges || []).filter((c) => c.time !== time) });
  sendState();
}

/** Every perk that is known from the stats site, with its role and picture. */
function knownPerks() {
  const names = perkNames();
  const known = new Map();
  const add = (role, list) => { for (const { name, image } of names.perks(list)) if (name && (image || !known.has(name))) known.set(name, { name, role, image }); };
  for (const m of store.get().matches) for (const p of [m.me, ...m.others]) if (p.role) add(p.role, p.perks);
  // Other modes have classes in place of perks.
  const mode = siteStats.get().stats?.modes.find((m) => m.id === 'Regular');
  for (const role of ['survivor', 'killer']) add(role, mode?.all[role]?.perks || []);
  return [...known.values()];
}

/** Every character that is known from the stats site, and whether you played them yourself. */
function knownCharacters() {
  const known = new Map();
  const add = (c, role, played) => {
    if (!c?.name || !role) return;
    const old = known.get(c.name);
    known.set(c.name, { name: c.name, role, image: old?.image || c.image, played: Boolean(old?.played || played) });
  };
  for (const m of store.get().matches) for (const p of [m.me, ...m.others]) add(p.character, p.role, p === m.me);
  const all = siteStats.get().stats?.modes[0].all;
  for (const role of ['survivor', 'killer']) for (const c of all?.[role]?.characters || []) add(c, role, c.games > 0);
  return [...known.values()];
}

/** What else a random build can have, or null when the wiki can't tell. */
async function allGear(wiki) {
  const gear = await wiki.gear();
  const picture = ({ icon, ...it }) => ({ ...it, image: icon });
  return gear && { characters: withPortraits(gear.characters, knownCharacters()), items: markBest(gear.items.map(picture), 'items'), addOns: markBest(gear.addOns.map(picture), 'addOns') };
}

/** The name of every character, as the stats site writes it where that is known. The wiki has those you never met. */
async function characterNames(wiki) {
  const known = knownCharacters();
  const gear = await wiki.gear();
  return [...withPortraits(gear?.characters || [], known), ...known].map((c) => c.name);
}

function onBalance(reading) {
  const { balances: list } = balances.get();
  const next = addBalance(list, reading);
  if (next !== list) balances.update({ balances: next });
  sendState();
}

const discordParts = () => store.get().discordParts || DEFAULT_PARTS;
const showsResults = () => store.get().discord && discordParts().some((p) => RESULT_PARTS.includes(p));
let known = {};
/** What the results of your games say. Worked out again only when the games changed. */
function resultsNow() {
  const { matches } = store.get();
  if (known.matches !== matches) {
    const games = matches.map(brief);
    known = { matches, streaks: Stats.winStreaks(games), escaped: games[0]?.escaped };
  }
  return known;
}

/** The scoreboard doesn't say who escaped. The site can take a while to list a game, so this tries more than once. */
function askResult(after = RESULTS_AFTER) {
  clearTimeout(asking);
  if (!after.length || !showsResults()) return;
  asking = setTimeout(async () => {
    await autoSync();
    if (store.get().matches[0]?.source === 'screen') askResult(after.slice(1));
  }, after[0]);
}

/** What your Discord profile says now, or null when you aren't playing. */
async function presence() {
  if (!store.get().discord || !store.get().readScreen || !gameOpen) return null;
  const shows = discordParts();
  const events = shows.includes('event') ? (await week.now())?.events : null;
  const { matches, goals } = store.get();
  const now = Date.now();
  const inside = Stats.inPeriod(now, 'day');
  const where = phase.now(now);
  return activityOf({
    phase: where,
    since: screenReader.playingSince(),
    session: sessionNow(),
    today: Stats.summarise(matches.filter((m) => inside(m.time))),
    last: matches[0],
    goal: Stats.goalProgress(matches, goals, now).find((g) => g.left > 0),
    character: matches.find((m) => m.me.character?.name)?.me.character,
    event: events?.[0]?.name,
    party,
    mapImage: where.map && mapPicture(matches, where.map),
    ...(showsResults() ? { streaks: resultsNow().streaks, escaped: resultsNow().escaped } : {}),
  }, shows, store.get().discordLogo, now);
}

const sayDiscord = (text) => {
  if (text === discordSays) return;
  discordSays = text;
  send('settings', settings());
};
/** Shows it on your profile, or takes it off. Runs every few seconds, so it also notices that Discord was opened. */
async function tellDiscord() {
  try {
    const activity = await presence();
    const isOpen = await discord.show(activity);
    if (!store.get().discord) sayDiscord('');
    else if (!store.get().readScreen) sayDiscord('Turn on "Read the scoreboard after each game" first.');
    else if (!activity) sayDiscord('Shows on your profile when you open Dead by Daylight.');
    else if (!isOpen) sayDiscord('Discord is not open on this computer.');
    else if (!discordSays.startsWith('Discord refused')) sayDiscord(`On your profile now: ${[activity.details, activity.party ? `In a Group (${activity.party.size[0]} of 4)` : activity.state].filter(Boolean).join(' · ') || activity.name}`);
  } catch (e) {
    sayDiscord(e.message);
  }
}

function setDiscordPart(part, on) {
  if (!PARTS.includes(part)) return;
  store.update({ discordParts: PARTS.filter((p) => (p === part ? on === true : discordParts().includes(p))) });
  tellDiscord();
  send('settings', settings());
}

function setParty(size) {
  party = PARTIES.includes(size) ? size : 1;
  setTrayMenu();
  tellDiscord();
  send('settings', settings());
}

function setDiscordLogo(logo) {
  if (!Object.hasOwn(LOGOS, logo)) return;
  store.update({ discordLogo: logo });
  tellDiscord();
  send('settings', settings());
}

/** The message about the games of a session, or null when none of them counts. */
function messageFor(list) {
  const details = Stats.sessionDetails(list.map(brief));
  if (!details) return null;
  const inside = Stats.inPeriod(details.end, 'day');
  return sessionMessage({ ...details, today: Stats.summarise(store.get().matches.filter((m) => inside(m.time))) });
}

/** Posts your latest session, to see that the link works. Resolves to what went wrong, or null. */
async function testWebhook() {
  const session = Stats.lastSession(store.get().matches);
  const message = session && messageFor(session.list);
  return message ? webhook.test(message) : 'There are no games to post yet.';
}

/** Keeps the link of the other webhook. Pictures that wait are only in memory, because they are large. */
function prestigeCache() {
  let unsent = [];
  return {
    get: () => ({ webhook: webhookStore.get().prestigeWebhook, unsent }),
    update(changes) {
      if ('webhook' in changes) webhookStore.update({ prestigeWebhook: changes.webhook });
      if (changes.unsent) unsent = changes.unsent;
    },
  };
}

/** What the post about a prestige says besides the picture. */
const prestigeShows = () => ({ showName: store.get().prestigeName, showLevel: store.get().prestigeLevel });

/** Posts the game as it looks now, or only a line of text when it isn't open. Resolves to { problem, picture }. */
async function testPrestige() {
  const file = await screenReader.takePicture().catch(() => null);
  if (!file && gameOpen) return { problem: 'The app gets no picture of the game. Set the game to borderless or windowed fullscreen.', picture: false };
  const example = prestigeText({ name: 'Vee Boonyasak', number: 63 }, prestigeShows());
  const message = { ...prestigeMessage({ file }, prestigeShows()), content: `A test: your new prestiges will show up here${example ? `, such as "${example}"` : ''}.` };
  return { problem: await prestigeWebhook.test(message), picture: Boolean(file) };
}

const ended = () => webhookStore.get().ended || [];
/** When the game was open while the app ran, as far as that still matters. */
const seenOpen = () => {
  const since = screenReader.playingSince();
  return since === null ? ended() : [...ended(), { since, until: Date.now() }];
};
const pausedUntil = () => breakUntil(phase.now(Date.now()), Date.now());
const sessionsOver = () => Stats.sessionsOver(store.get().matches, { told: webhookStore.get().told ?? 0, seen: seenOpen(), now: pausedUntil() });

/** What Settings says about the next message: { state, at }. */
function nextPost() {
  if (telling) return { state: 'posting' };
  if (!store.get().readScreen) return { state: 'unread' };
  const session = Stats.lastSession(store.get().matches);
  const at = session && session.end + Stats.sessionBreak();
  const isNext = session && session.end > (webhookStore.get().told ?? 0) && Stats.wasSeen(session.list, seenOpen());
  return isNext && at > Date.now() && phase.now(Date.now()).at !== 'match' ? { state: 'over', at } : { state: 'waiting' };
}

/** After you closed the game. */
async function onStopped() {
  setParty(1);
  await autoSync();
  stopMarking();
  backUp();
}

/** The first time, sessions from before are not told anymore, unless they were still waiting for their message. */
function startTelling() {
  const { told, sitting } = webhookStore.get();
  if (told !== null) return;
  const waiting = ended()[0] || sitting;
  webhookStore.update({ told: waiting ? waiting.since : Stats.lastSession(store.get().matches)?.end ?? 0 });
}

/** Tells what a session was worth once it is over. Runs every few seconds. */
async function tellSessions() {
  if (telling) return;
  if (!sessionsOver().length) {
    const next = JSON.stringify(nextPost());
    if (next !== saysNext) send('settings', settings()); // So Settings has the right time while it is open.
    saysNext = next;
    return;
  }
  telling = true;
  send('settings', settings());
  try {
    await autoSync(); // For the results, and a game the scoreboard missed. With that the session can turn out to go on.
    sessionsOver().forEach(tellSession);
  } finally {
    telling = false;
    send('settings', settings());
  }
}

/** Says what a session was worth, where you want that. */
function tellSession(list) {
  const session = Stats.sessionDetails(list.map(brief));
  const message = session && store.get().webhookOn && messageFor(list);
  if (message) webhook.send(message).then(() => log.add(webhook.problem() ? `Session not posted: ${webhook.problem()}` : 'Posted a session'));
  webhookStore.update({ told: Math.max(...list.map(Stats.endOf)) });
  if (session && store.get().sessionSummary) tray.displayBalloon?.({ title: 'Your session', content: sessionText(session) });
}

/** Forgets when the game was open once every session of then was told. Only after a sync, which can still bring its games. */
function forgetEnded() {
  const { told } = webhookStore.get();
  const left = ended().filter((s) => s.until > told && Date.now() - s.until < Stats.sessionBreak() + SYNC_EVERY);
  if (left.length !== ended().length) webhookStore.update({ ended: left });
}

function setSessionBreak(minutes) {
  if (!Stats.SESSION_BREAKS.includes(minutes)) return;
  store.update({ sessionBreak: minutes });
  Stats.setSessionBreak(minutes);
  sendState();
  tellDiscord();
  send('settings', settings());
}

/** Saves every game to a file the user picks. `kind` is 'backup' or 'csv'. */
async function exportGames(kind) {
  const [ext, name] = kind === 'csv' ? ['csv', 'Spreadsheet'] : ['json', 'Backup'];
  const today = new Date();
  const stamp = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: `Bloodpoint Tracker ${stamp}.${ext}`,
    filters: [{ name, extensions: [ext] }],
  });
  if (canceled || !filePath) return { ok: false };
  try {
    await fs.promises.writeFile(filePath, kind === 'csv' ? toCsv(store.get().matches, perkNames()) : toBackup(allData()));
    return { ok: true, count: store.get().matches.length, file: path.basename(filePath) };
  } catch (e) {
    return { ok: false, message: `The file could not be saved: ${e.message}` };
  }
}

/** Reads a screenshot of the scoreboard. The user confirms the number before it is saved. */
async function readScreenshot(bytes) {
  try {
    const { score, killer } = await screenReader.readFile(bytes);
    if (score === null) throw new Error('No scoreboard could be read in that picture. Use a full-screen screenshot of the match scoreboard, uncropped.');
    return { ok: true, score, killer };
  } catch (e) {
    return { ok: false, message: e.message };
  }
}

function addGame({ time, score, killer, bloodpoints }) {
  const whole = (n) => Number.isSafeInteger(n) && n >= 0;
  if (!whole(time) || time > Date.now() + 60000) return { ok: false, message: 'Pick a date that is not in the future.' };
  if (!whole(bloodpoints) || bloodpoints > 10000000) return { ok: false, message: 'Enter the bloodpoints as a whole number.' };
  const saved = store.get().matches;
  const matches = addScreenGame(saved, { time, score, killer, paid: bloodpoints === score ? null : bloodpoints });
  store.update({ matches });
  setSync({ status: 'imported', added: Math.max(0, matches.length - saved.length) });
  markEvents();
  return { ok: true };
}

const onLinked = (linked) => setSync({ status: linked ? 'idle' : 'unlinked' });

function onSignedOut() {
  setSync({ status: 'signedout' });
  if (toldSignedOut) return;
  toldSignedOut = true;
  tray.displayBalloon?.({
    title: 'Signed out of the stats site',
    content: `Open Bloodpoint Tracker and press Sign in.${store.get().readScreen ? ' Your games are still read from the scoreboard.' : ''}`,
  });
}

/** What the Status window shows. */
const status = () => ({
  sync, lastSync: store.get().lastSync, siteList: store.get().siteList, statsRead: siteStats.get().read, statsProblem,
  readScreen: store.get().readScreen, sendsReports: store.get().sendReports, seen: screenReader.seen(), now: Date.now(),
});

/** What to copy for whoever looks into a problem. It has no links, names or games. */
function report(what) {
  const { game, bloodweb, prestige, error } = screenReader.seen();
  const time = (it) => (it ? new Date(it.time).toLocaleString('en-US') : 'never');
  const { size, scaleFactor } = screen.getPrimaryDisplay();
  const s = store.get();
  const shows = prestigeShows();
  return [
    ...(what ? [what, ''] : []),
    `Bloodpoint Tracker ${app.getVersion()}, ${process.platform} ${process.getSystemVersion()}, ${new Date().toLocaleString('en-US')}`,
    `Screen ${size.width} x ${size.height} at ${scaleFactor * 100}%. ${screen.getAllDisplays().length} in all.`,
    `Scoreboard reading ${s.readScreen ? 'on' : 'off'}, prestiges ${s.prestigeOn ? 'on' : 'off'}, link ${webhookStore.get().prestigeWebhook ? 'saved' : 'missing'}, name ${shows.showName ? 'on' : 'off'}, level ${shows.showLevel ? 'on' : 'off'}`,
    `Game last seen ${time(game)}${game ? `, ${game.width} x ${game.height}` : ''}`,
    `Bloodweb last seen ${time(bloodweb)}${bloodweb?.looks > 1 ? `, ${bloodweb.looks} looks, ${Math.round(bloodweb.total / (bloodweb.looks - 1))} ms apart, at most ${bloodweb.longest}` : ''}`,
    `Prestige last seen ${time(prestige)}`,
    `Problems: ${[error && anonymous(error), prestigeWebhook.problem()].filter(Boolean).join(' / ') || 'none'}`,
    '', log.text() || 'Nothing in the log yet.',
  ].join('\n');
}

/** Sends the report, only when that is turned on. Resolves to what went wrong, or null. */
async function postReport(what) {
  const s = store.get();
  if (!s.sendReports) return 'Turn on "Send bug reports" in Settings first.';
  const { game, bloodweb, error } = screenReader.seen();
  const about = [
    `reading ${s.readScreen ? 'on' : 'off'}`, `prestiges ${s.prestigeOn ? 'on' : 'off'}${webhookStore.get().prestigeWebhook ? '' : ' without a link'}`,
    game ? `game ${game.width}x${game.height}` : 'game not seen',
    bloodweb?.looks > 1 && `looks ${Math.round(bloodweb.total / (bloodweb.looks - 1))} ms apart, at most ${bloodweb.longest}`,
    error && anonymous(error),
  ].filter(Boolean).join(', ');
  const os = `${process.platform === 'win32' ? 'Windows' : process.platform} ${process.getSystemVersion()}`;
  return sendReport({ fetch: (url, options) => net.fetch(url, options), what: String(what), version: app.getVersion(), os, about, log: log.text() });
}

const siteIsOpen = () => Boolean(siteWin && !siteWin.isDestroyed());

async function openSite() {
  if (quitting) return undefined;
  if (siteIsOpen()) {
    siteWin.show();
    siteWin.focus();
    return undefined;
  }
  openingSite = openingSite || createSiteWindow().finally(() => { openingSite = null; });
  return openingSite;
}

async function createSiteWindow() {
  stopSync();
  await site.closeAll();
  if (quitting) return;
  let first = !store.get().matches.length;
  siteReady = false;
  const opened = await site.createWindow(store.get().historyUrl || site.HOME, {
    show: true,
    onLinked,
    offerImport: true,
    onStatistics: receiveStatistics,
    onHistory: (...args) => {
      if (!receive(...args)) return;
      siteReady = true;
      if (first && store.get().matches.length) {
        first = false;
        win?.focus(); // Show the first games as soon as they arrive.
      }
    },
  });
  siteWin = opened;
  sendState();
  opened.on('close', () => {
    if (siteWin === opened) siteWin = null;
    sendState();
    // The window you use yourself is left alone, so the statistics come afterwards.
    if (sync.status !== 'signedout' && wantStatistics()) autoSync();
  });
}

/**
 * Loads the match history page out of sight and waits for its data. Closes the
 * stats window first, because two windows would clash over the sign-in.
 */
function syncNow() {
  const { historyUrl, lastSync } = store.get();
  if (quitting) return undefined;
  if (openingSite || (siteIsOpen() && !siteReady) || (!historyUrl && !lastSync)) return openSite();
  const url = historyUrl || site.HOME;
  if (running) return running;
  lastTry = Date.now();
  siteWin = null;
  setSync({ status: 'syncing' });
  running = new Promise((resolve) => {
    let hidden = null;
    let finished = false;
    let synced = false; // only the statistics are still to come
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (hidden) site.close(hidden);
      running = null;
      if (readingStats) {
        readingStats = false;
        sendState();
      }
      stopSync = () => {};
      resolve();
    };
    stopSync = () => {
      if (!synced) setSync({ status: 'idle' });
      finish();
    };
    let timer = setTimeout(() => {
      if (sync.status !== 'unlinked') setSync({ status: 'error', message: 'The stats site sent no match history. Open it and check that you are signed in.' });
      finish();
    }, SYNC_TIMEOUT);
    site.closeAll().then(() => (finished ? null : site.createWindow(url, {
      show: false,
      onLinked,
      onSignedOut: () => {
        if (finished) return;
        onSignedOut();
        finish();
      },
      wantStatistics: wantStatistics(),
      onHistory: (...args) => {
        if (finished || synced) return;
        readingStats = wantStatistics();
        synced = receive(...args);
        if (synced && readingStats) {
          clearTimeout(timer);
          timer = setTimeout(() => {
            receiveStatistics(null, 'the page sent no statistics');
            finish();
          }, STATISTICS_TIMEOUT);
          return;
        }
        // Let the debugger callback return before closing its window.
        setImmediate(finish);
      },
      onStatistics: (...args) => {
        if (finished) return;
        receiveStatistics(...args);
        if (synced) setImmediate(finish);
      },
    }))).then((w) => {
      hidden = w;
      if (finished && w) site.close(w);
    }, (e) => {
      if (finished) return;
      setSync({ status: 'error', message: e.message });
      finish();
    });
  });
  return running;
}

/** Syncs unasked, unless you're using the stats window or still signing in. */
function autoSync() {
  if (!isLinked() || openingSite || (siteIsOpen() && (!siteReady || siteWin.isFocused()))) return undefined;
  return syncNow();
}

/** Closes the stats site for good, keeping its sign-in. */
async function leaveSite() {
  quitting = true;
  stopSync();
  await site.closeAll();
}

async function installUpdate() {
  if (updater.get().status !== 'ready') return;
  await leaveSite(); // First, because the installer doesn't wait for the app.
  installing = true;
  updater.install();
  if (updater.get().status !== 'ready') { quitting = false; installing = false; } // It couldn't, so carry on.
}

/** Mentions a new version once, when it is found while the window is closed. */
function onUpdate(u) {
  if (u.status === 'error') log.add('Updating failed');
  send('update', u);
  if (u.status !== 'available' || u.next === toldUpdate) return;
  toldUpdate = u.next;
  if (win?.isVisible()) return;
  tray.displayBalloon?.({ title: `Version ${u.next} is available`, content: 'Open Bloodpoint Tracker and press Download update.' });
}

/** Looks for a new version unasked. One that was already found stays on offer. */
function autoCheck() {
  if (app.isPackaged && updater.get().status !== 'available') updater.check();
}

function showMain() {
  clearTimeout(unload);
  autoCheck(); // The app itself may have started days ago.
  if (!win) {
    createMain();
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

const startsHidden = { args: ['--hidden'] };
const stored = (name) => ({ get: () => store.get()[name], set: (on) => store.update({ [name]: on }) });
/** The switches in the Settings window. Those with a label are also in the icon's menu. */
const SETTINGS = {
  readScreen: {
    label: 'Read the scoreboard after each game',
    get: () => store.get().readScreen,
    set: (on) => { store.update({ readScreen: on }); if (!on) stopMarking(); sendState(); }, // Without it nothing notices that you stop playing.
  },
  startWithWindows: {
    label: 'Start with Windows',
    get: () => app.getLoginItemSettings(startsHidden).openAtLogin,
    set: (on) => app.setLoginItemSettings({ ...startsHidden, openAtLogin: on }),
  },
  sessionSummary: stored('sessionSummary'),
  capWarning: { ...stored('capWarning'), set: (on) => { store.update({ capWarning: on }); sendState(); } },
  tellMilestones: stored('tellMilestones'),
  showWeek: { ...stored('showWeek'), set: (on) => { store.update({ showWeek: on }); if (on) markEvents(); } },
  noteEvents: { get: () => notesEvents(), set: setNoteEvents },
  discord: {
    label: 'Show what I play on my Discord profile',
    get: () => store.get().discord,
    set: (on) => { store.update({ discord: on }); tellDiscord(); },
  },
  webhookOn: { ...stored('webhookOn'), set: (on) => { store.update({ webhookOn: on }); if (!on) webhook.forget(); } },
  prestigeOn: { ...stored('prestigeOn'), set: (on) => { store.update({ prestigeOn: on }); if (!on) prestigeWebhook.forget(); } },
  prestigeName: stored('prestigeName'),
  prestigeLevel: stored('prestigeLevel'),
  sendReports: stored('sendReports'),
  oldPerkNames: { ...stored('oldPerkNames'), set: (on) => { store.update({ oldPerkNames: on }); sendState(); } },
  overlay: {
    label: 'Show a small window on top of the game',
    get: () => store.get().overlay,
    set: (on) => { store.update({ overlay: on }); overlay.changed(); },
  },
  noteKeyOn: { ...stored('noteKeyOn'), set: (on) => { store.update({ noteKeyOn: on }); if (!on) stopMarking(); marker.changed(); sendState(); } },
  autoBackup: { ...stored('autoBackup'), set: (on) => { store.update({ autoBackup: on }); backUp(); } },
};
const settings = () => ({
  ...Object.fromEntries(Object.entries(SETTINGS).map(([name, s]) => [name, s.get()])),
  overlayCorner: store.get().overlayCorner, sessionBreak: store.get().sessionBreak,
  overlayLines: overlayLines(),
  discordParts: discordParts(), discordLogo: store.get().discordLogo, discordSays, party,
  webhook: { saved: Boolean(webhookStore.get().webhook), problem: webhook.problem(), next: nextPost() }, // The link itself stays here.
  prestigeWebhook: { saved: Boolean(webhookStore.get().prestigeWebhook), problem: prestigeWebhook.problem() },
  noteKey: store.get().noteKey, noteText: store.get().noteText, noteKeyFailed: marker.failed(),
  backup: { folder: backupFolder(), ...backups.state() },
});

/** Changes a setting, and shows what it now really is in both places. */
function setSetting(name, on) {
  if (!Object.hasOwn(SETTINGS, name)) return;
  SETTINGS[name].set(on === true);
  setTrayMenu();
  send('settings', settings());
}

function setOverlayCorner(corner) {
  if (!CORNERS.includes(corner)) return;
  store.update({ overlayCorner: corner });
  overlay.changed();
}

function setOverlayLine(line, on) {
  if (!LINES.includes(line)) return;
  store.update({ overlayLines: LINES.filter((l) => (l === line ? on === true : overlayLines().includes(l))) });
  overlay.changed();
  send('settings', settings());
}

/** Which key puts which note on the session. A note that is on now is not changed on the games that have it. */
function setNoteKey(key, text) {
  if (!KEYS.includes(key)) return;
  const note = String(text).trim().slice(0, LONGEST_NOTE);
  store.update({ noteKey: key, ...(note ? { noteText: note } : {}) });
  marker.changed();
  overlay.update();
  send('settings', settings());
}

function setTrayMenu() {
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open', click: showMain },
    { label: 'Sync now', click: () => syncNow() },
    { type: 'separator' },
    ...Object.entries(SETTINGS).filter(([, { label }]) => label).map(([name, { label, get }]) => ({
      label, type: 'checkbox', checked: get(), click: (item) => setSetting(name, item.checked),
    })),
    { label: 'Group size on my Discord profile', submenu: PARTIES.map((size) => ({
      label: size === 1 ? 'Just me' : `${size} of 4`, type: 'radio', checked: party === size, click: () => { setDiscordPart('group', true); setParty(size); },
    })) },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png'));
  tray = new Tray(icon.resize({ width: 32, height: 32 }));
  tray.setToolTip('Bloodpoint Tracker');
  tray.on('click', showMain);
  tray.on('balloon-click', showMain);
  setTrayMenu();
}

/**
 * Makes the page drop what it can load again, such as pictures from tabs you
 * looked at before. By itself Chromium keeps that until the whole computer runs
 * short of memory. What the window shows stays as it is.
 */
async function tidy() {
  if (!win || win.isFocused() || win.webContents.isDevToolsOpened()) return;
  const { debugger: page } = win.webContents;
  try {
    page.attach('1.3');
    await page.sendCommand('Memory.simulatePressureNotification', { level: 'critical' });
  } catch { /* it only saves memory */ }
  try { page.detach(); } catch { /* the window closed */ }
}

function tidySoon() {
  clearTimeout(tidying);
  tidying = setTimeout(tidy, TIDY_AFTER);
}

function createMain() {
  win = new BrowserWindow({
    width: 1180, height: 860, minWidth: 760, minHeight: 560,
    name: 'main', windowStatePersistence: true, // Opens where it was left.
    backgroundColor: '#0b0f12', autoHideMenuBar: true, title: 'Bloodpoint Tracker',
    // The page's own header is the title bar, with the window buttons drawn over its right end.
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#0d1216', symbolColor: '#9babb5', height: HEADER },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, spellcheck: false },
  });
  win.on('closed', () => {
    win = null;
    sent = {};
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  // Closing keeps the app running next to the clock, so syncing carries on. The
  // window itself is thrown away after a while, which frees most of the memory.
  win.on('focus', () => {
    if (!siteIsOpen() && sync.status !== 'signedout' && Date.now() - lastTry > SYNC_ON_FOCUS) autoSync();
  });
  win.on('blur', tidySoon);
  win.webContents.on('did-finish-load', tidySoon); // It may open behind another window.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    clearTimeout(unload);
    unload = setTimeout(() => { if (win && !win.isVisible()) win.destroy(); }, UNLOAD_AFTER);
    if (!store.get().toldAboutTray) {
      store.update({ toldAboutTray: true });
      tray.displayBalloon?.({ title: 'Still running', content: 'Bloodpoint Tracker keeps syncing down here. Right-click its icon to quit.' });
    }
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (quitting) reopen = true;
    else if (tray) showMain();
  });
  let left = false;
  app.on('before-quit', (e) => {
    if (left || !store) return;
    e.preventDefault();
    if (win && !win.isDestroyed()) win.hide();
    leaveSite().catch(() => {}).then(() => {
      left = true;
      if (reopen && !installing) app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') });
      app.quit();
    });
  });
  app.on('window-all-closed', () => {}); // Only Quit ends the app. Without this, Electron would.
  pictures.register();
  app.whenReady().then(() => {
    pictures.serve();
    nativeTheme.themeSource = 'dark';
    store = createStore(path.join(app.getPath('userData'), 'matches.json'));
    Stats.setSessionBreak(store.get().sessionBreak);
    balances = createStore(path.join(app.getPath('userData'), 'balances.json'), BALANCES);
    siteStats = createStore(path.join(app.getPath('userData'), 'statistics.json'), SITE_STATS);
    // Until 1.9.3 these were without the game modes, and mostly 0.
    if (siteStats.get().stats && !siteStats.get().stats.modes) siteStats.update(SITE_STATS);
    const { stats, complete, history } = siteStats.get();
    // Versions before 1.11.0 kept only the latest numbers.
    if (stats && complete) {
      const next = addToHistory(history, stats, siteStats.get().read || Date.now());
      if (next !== history) siteStats.update({ history: next });
    }
    const changelog = readChangelog();
    if (!store.isNew) news = changesSince(changelog, store.get().seenVersion, app.getVersion());
    if (store.get().seenVersion !== app.getVersion()) store.update({ seenVersion: app.getVersion() });
    log = createLog(path.join(app.getPath('userData'), 'log.txt'));
    log.add(`Started version ${app.getVersion()}`);
    webhookStore = createStore(path.join(app.getPath('userData'), 'webhook.json'), WEBHOOK);
    webhook = createWebhook({ fetch: (url, options) => net.fetch(url, options), cache: webhookStore, onChange: () => send('settings', settings()) });
    prestigeWebhook = createWebhook({ fetch: (url, options) => net.fetch(url, options), cache: prestigeCache(), onChange: () => send('settings', settings()) });
    discord = createDiscord({ onProblem: (problem) => { if (problem || discordSays.startsWith('Discord refused')) sayDiscord(problem || ''); } });
    screenReader = createScreenReader({
      isWanted: () => store.get().readScreen,
      wantsPrestiges: () => store.get().prestigeOn && Boolean(webhookStore.get().prestigeWebhook),
      onPrestige: async (found) => {
        await prestigeWebhook.send(prestigeMessage(found, prestigeShows()));
        log.add(prestigeWebhook.problem() ? `Not posted: ${prestigeWebhook.problem()}` : 'Posted');
      },
      note: (text) => log.add(text),
      wantsName: () => store.get().prestigeName,
      characterNames: () => characterNames(wiki),
      onGame: (game) => {
        log.add('Saved a game from the scoreboard');
        const { began } = phase.now(game.time);
        store.update({ matches: addScreenGame(store.get().matches, { ...game, began: began < game.time ? began : null }) });
        markNew();
        checkMilestones();
        sendState();
        markEvents();
        askResult();
        tellDiscord();
      },
      wantsMap: (time) => store.get().discord && discordParts().includes('map') && phase.awaitsMap(time),
      mapNames: () => [...new Set(store.get().matches.map((m) => m.map).filter(Boolean))],
      onBalance,
      onStopped,
      onSeen: (look) => {
        const before = phase.now(look.time).at;
        phase.see(look);
        const { at } = phase.now(look.time);
        if (at !== before) tellDiscord();
        if (at !== noted) log.add(`In the game: ${{ lobby: 'lobby or menus', loading: 'loading', match: 'match', board: 'scoreboard' }[at] || 'unknown'}`);
        noted = at;
      },
      keepSitting: { get: () => webhookStore.get().sitting, set: (sitting, over) => webhookStore.update({ sitting, ...(over && { ended: [...ended(), over] }) }) },
      onOpen: (open) => {
        log.add(open ? 'The game opened' : 'The game closed');
        gameOpen = open;
        if (!open) phase.forget();
        tellDiscord();
        overlay.gameOpen(open);
        marker.gameOpen(open);
        sendState();
        send('settings', settings());
      },
    });
    overlay = createOverlay({ isOn: () => store.get().overlay, corner: () => store.get().overlayCorner, data: overlayData });
    marker = createMarker({ shortcut: globalShortcut, wanted: () => (store.get().noteKeyOn ? store.get().noteKey : null), onMark });
    const recap = createRecap(() => win);
    wikiCache = createStore(path.join(app.getPath('userData'), 'wiki.json'), WIKI);
    const online = { fetch: (url, options) => net.fetch(url, options), cache: wikiCache };
    const spare = createSpareTexts({ ...online, cache: createStore(path.join(app.getPath('userData'), 'spare-texts.json'), SPARE_TEXTS) });
    const wiki = createWiki({ ...online, spare });
    const tierList = createTiers(online);
    week = createWeek(online);
    updater = createUpdater(onUpdate);
    const handle = withLog((channel, answer) => ipcMain.handle(channel, answer), (text) => log.add(text));
    handle('state', () => { sent = {}; return state(); });
    handle('match', (_e, id) => { const m = store.get().matches.find((g) => g.id === id); return m ? perkNames().game(m) : null; });
    handle('describe', (_e, kind, name) => wiki.describe(kind, name));
    const allPerks = async () => {
      const list = await wiki.perks();
      const names = perkNames();
      if (sent.names && sent.names !== names) sendState(); // The wiki's list is new, so names may be too.
      return withPictures(names.list(list), knownPerks());
    };
    handle('perks', allPerks);
    handle('tiers', async () => { const list = await tierList(); return list && byPerk(list, await allPerks()); });
    handle('this-week', async () => {
      if (!store.get().showWeek) return { on: false };
      const found = await week.now();
      if (!found) return { on: true, failed: true };
      (async () => { for (const p of found.shrine?.perks || []) await wiki.describe('perk', p.name); })(); // So the texts are there when you point at them.
      const [all, names] = [await allPerks(), perkNames()];
      return { on: true, events: found.events, shrine: found.shrine && { ...found.shrine, perks: names.perks(withKnown(found.shrine.perks, all)) } };
    });
    handle('gear', () => allGear(wiki));
    handle('use-build', (_e, build) => useBuild(build));
    handle('forget-build', (_e, time) => forgetBuild(time));
    handle('save-build', (_e, build) => saveBuild(build));
    handle('remove-build', (_e, id) => removeBuild(id));
    handle('take-challenge', (_e, wanted) => takeChallenge(wanted));
    handle('drop-challenge', (_e, time) => dropChallenge(time));
    handle('note-session', (_e, id, text, remove) => noteWholeSession(id, text, remove));
    handle('set-note', (_e, id, text) => noteGame(id, text));
    handle('remove-game', (_e, id) => dropGame(id));
    handle('set-goals', (_e, goals) => setGoals(goals));
    handle('restore-backup', () => restoreBackup());
    handle('choose-backup-folder', () => chooseBackupFolder());
    handle('open-backup-folder', () => shell.openPath(backupFolder()));
    handle('recap-draw', (_e, data) => recap.draw(data));
    handle('recap-copy', () => recap.copy());
    handle('recap-save', () => recap.save());
    handle('export', (_e, kind) => exportGames(kind));
    handle('sync', () => (sync.status === 'signedout' ? openSite() : syncNow()));
    handle('status', () => status());
    handle('copy-report', (_e, what) => clipboard.writeText(report(String(what).trim())));
    handle('send-report', (_e, what) => postReport(what));
    handle('settings', () => settings());
    handle('set-setting', (_e, name, on) => setSetting(name, on));
    handle('set-overlay-corner', (_e, corner) => setOverlayCorner(corner));
    handle('set-overlay-line', (_e, line, on) => setOverlayLine(line, on));
    handle('set-discord-part', (_e, part, on) => setDiscordPart(part, on));
    handle('set-discord-logo', (_e, logo) => setDiscordLogo(logo));
    handle('set-session-break', (_e, minutes) => setSessionBreak(minutes));
    handle('set-party', (_e, size) => setParty(size));
    handle('set-webhook', (_e, link) => (link === null ? webhook.remove() : webhook.set(link)));
    handle('test-webhook', () => testWebhook());
    handle('set-prestige-webhook', (_e, link) => (link === null ? prestigeWebhook.remove() : prestigeWebhook.set(link)));
    handle('test-prestige', () => testPrestige());
    handle('set-note-key', (_e, key, text) => setNoteKey(key, text));
    handle('open-site', () => openSite());
    handle('import-text', (_e, text) => importText(text));
    handle('read-screenshot', (_e, bytes) => readScreenshot(bytes));
    handle('add-game', (_e, game) => addGame(game));
    handle('news', () => { const unseen = news; news = []; return unseen; });
    handle('changelog', () => changelog);
    handle('update-state', () => updater.get());
    handle('update-check', () => updater.check());
    handle('update-download', () => updater.download());
    handle('update-install', () => installUpdate());
    createTray();
    checkMilestones();
    if (!process.argv.includes('--hidden')) createMain();
    markEvents();
    const hourly = async () => {
      await autoSync();
      if (!sessionsOver().length) forgetEnded();
      markEvents();
      backUp();
      webhook.retry();
      prestigeWebhook.retry();
    };
    startTelling();
    // First as it is, to notice lost games. A session that was over before the app started is told after the sync.
    backUp().then(hourly).finally(() => {
      tellSessions();
      setInterval(tellSessions, TELL_EVERY);
    });
    setInterval(hourly, SYNC_EVERY);
    screenReader.start();
    setInterval(tellDiscord, DISCORD_EVERY);
    autoCheck();
    // The app can run for weeks without a restart.
    setInterval(autoCheck, UPDATE_EVERY);
  });
}

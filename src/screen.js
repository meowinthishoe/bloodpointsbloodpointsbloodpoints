'use strict';
// Watches the Dead by Daylight window, and only that window, for the end-game
// scoreboard. Pictures are read in memory and dropped; nothing is saved or sent.
// The one exception is the picture of a new prestige, when that is turned on.
const { desktopCapturer, nativeImage, screen } = require('electron');
const { createMissed, createPrestiges, createPurchase, createVisit, readBloodweb, readLevels } = require('./bloodweb');
const { createNameReader } = require('./characterName');
const { createMapReader } = require('./mapName');
const { createRiftReader } = require('./riftScreen');
const { createReader } = require('./scoreboard');
const { createPayout } = require('./payout');
const { createSitting } = require('./session');

const GAME = /^dead\s*by\s*daylight\s*$/i;
const LOOK_FOR_GAME = 15 * 1000;
const LOOK_AT_GAME = 3000;
const LOOK_IN_MENUS = 1000; // while new prestiges are wanted: you can open the bloodweb and buy one within seconds
const LOOK_AGAIN = 1500; // while the scoreboard is up, to confirm it before it closes
const LOOK_FOR_MAP = 1500; // while a match may begin: the name of the map shows for a few seconds
const MAP_AFTER = 10 * 1000; // no match shows its map this soon after the bloodweb, but the crest of a new prestige may come
const LOOK_AT_BLOODWEB = 300; // the crest of a new prestige shows for little more than a second
const LOOK_AFTER_BUYING = 30; // until that crest shows, for a few seconds at most
const LOOK_AFTER_FAILURE = 100; // when a look at the bloodweb gave no picture: the crest may be showing
const MOST_TRIES = 20; // such looks in a row
const SLOW = 1000; // ms between two looks at the bloodweb that are worth a note: the crest can be missed then. Many take 700.
const SAME_VISIT = 10 * 1000; // looks at the bloodweb closer together than this belong together
const MOST_BYTES = 8 * 1024 * 1024; // Discord takes 10 MB

/** A game drawing straight to the display can come through as a black picture. */
function isBlack({ data }) {
  for (let i = 0; i < data.length; i += 4 * 997) {
    if (Math.max(data[i], data[i + 1], data[i + 2]) > 16) return false;
  }
  return true;
}

/** A picture as a file to send: { name, type, data }. */
function toFile(img) {
  const png = img.toPNG();
  return png.length <= MOST_BYTES ? { name: 'dead-by-daylight.png', type: 'image/png', data: png }
    : { name: 'dead-by-daylight.jpg', type: 'image/jpeg', data: img.toJPEG(92) };
}

const toImage = (img) => ({ ...img.getSize(), data: img.toBitmap() });

/**
 * `onStopped` is called with when you began, once the game has been closed for a
 * while. `onOpen` hears straight away that the game's window appeared or went, and
 * `onSeen` what each look at it showed. `keepSitting` is as in createSitting.
 * While `wantsMap(time)` a look also has the `map` when its name shows, where
 * `mapNames` gives those you played. While `wantsPrestiges()`, `onPrestige` gets { number, name, file } of each new prestige.
 * Its picture is of what came after it when the crest itself was missed. `note` gets lines for the log.
 * While `wantsRift()`, `onRift` gets the tier you are on each time the Rift Pass screen shows it.
 * The `name` of the character is only read while `wantsName()`, and is one of those `characterNames` resolves to, or null.
 */
function createScreenReader({ onGame, onBalance, onStopped, onOpen, onSeen, onPrestige, keepSitting, isWanted, wantsPrestiges, wantsName, characterNames, wantsMap, mapNames, wantsRift, onRift, note = () => {} }) {
  const reader = createReader();
  const maps = createMapReader({ more: mapNames });
  const riftPass = createRiftReader();
  let open = false; // the game's window was there at the last look
  const seen = {}; // For the Status window: when each thing was last seen since the app started.
  const payout = createPayout(onGame, onBalance);
  const sitting = createSitting(onStopped, keepSitting);
  const characters = createNameReader({ names: characterNames });
  // Nothing waits for the name, so the next crest isn't missed. Without it there is still the picture.
  const passOn = async ({ number, picture }) => {
    const name = wantsName() ? await characters.read(toImage(picture)).catch((e) => { note(`The name could not be read: ${e.message}`); return null; }) : null;
    note(`Posting prestige ${number ?? 'unclear'}, name ${!wantsName() ? 'turned off' : name ? 'read' : 'unclear'}`);
    onPrestige({ number, name, file: toFile(picture) });
  };
  const missed = createMissed((found) => {
    note(`The crest of prestige ${found.number} was missed, but the game showed it after`);
    seen.prestige = { time: Date.now(), value: found.number };
    passOn(found);
  });
  const prestiges = createPrestiges((found) => {
    missed.forget(found.number);
    passOn(found);
  });
  const visit = createVisit();
  const purchase = createPurchase();
  let lastRead = 0; // when the numbers on the screen were last read
  let reading = null; // promise, while the numbers are read between looks at the bloodweb
  let mapFrom = 0; // when to look for the name of a map again
  let inMenus = false; // your balance showed when the numbers were last read, so you aren't in a match
  const mayBegin = (time) => time >= mapFrom && wantsMap(time);
  /** Whether it is time to read the numbers again. Between that, a look only goes by what is at the bloodweb. */
  const mustRead = (time) => time - lastRead >= (mayBegin(time) ? LOOK_FOR_MAP : LOOK_AT_GAME);
  const read = async (image) => {
    try {
      return await reader.read(image);
    } catch (e) {
      throw new Error('The text reader stopped working. Try again.', { cause: e });
    }
  };

  async function capture(size) {
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: size });
    return sources.find((s) => GAME.test(s.name));
  }

  const captureWhole = () => {
    const { size, scaleFactor } = screen.getPrimaryDisplay();
    return capture({ width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor) });
  };

  /** Reads what a look at the game showed, and passes it on. Resolves to when to look again. */
  async function readNumbers(image, time, bloodweb) {
    lastRead = time;
    const found = await read(image);
    payout.see({ ...found, time });
    const beginning = !found.board && found.balance === null && mayBegin(time);
    const map = beginning ? await maps.read(image, time).catch(() => null) : null;
    onSeen({ ...found, map, time });
    if (found.balance !== null) seen.balance = { time, value: found.balance };
    if (found.board) seen.board = { time };
    if (found.score !== null) seen.score = { time, value: found.score };
    seen.error = null;
    inMenus = found.balance !== null && !found.board;
    if (found.board) return LOOK_AGAIN;
    const pass = wantsRift() ? await riftPass.read(image, time).catch(() => null) : null;
    if (pass?.sure) onRift(pass.tier);
    else if (pass) return LOOK_AGAIN; // You may not stay there long.
    if (bloodweb && visit.see({ time, open: bloodweb.open, balance: found.balance })) return LOOK_AT_BLOODWEB;
    if (beginning && !map) return LOOK_FOR_MAP;
    return inMenus && wantsPrestiges() ? LOOK_IN_MENUS : LOOK_AT_GAME;
  }

  let shown = ''; // what the last look at the bloodweb had, as in the log
  /** Notes what is at the bloodweb, when that is something else than at the last look. */
  function describe({ prestige }, { spending, unlocked, now }) {
    const text = prestige ? `crest ${prestige.number ?? 'unclear'}` : spending ? `buying levels, ${spending.from ?? '?'} to ${spending.to ?? '?'}`
      : unlocked ? 'unlocks' : now !== null ? `page of prestige ${now}` : 'nothing known';
    if (text !== shown) note(`Bloodweb: ${text}`);
    shown = text;
  }

  let tries = 0; // looks without a usable picture, in a row
  /** When to look again after one. `otherwise` is for when you aren't at the bloodweb. */
  function lookSoon(why, otherwise) {
    tries += 1;
    if (!wantsPrestiges() || tries > MOST_TRIES || !visit.see({ time: Date.now(), open: false })) return otherwise;
    if (tries === 1) note(`No picture at the bloodweb: ${why}`);
    return LOOK_AFTER_FAILURE;
  }

  /** Keeps how far apart the looks at the bloodweb are, for the Status window. `took` is how long the last picture took. */
  function measure(time, took) {
    const last = seen.bloodweb;
    if (!last || time - last.time > SAME_VISIT) {
      seen.bloodweb = { time, looks: 1, total: 0, longest: 0 };
      note('Bloodweb: opened');
      shown = '';
      return;
    }
    const gap = time - last.time;
    if (gap > SLOW) note(`${gap} ms between two looks, ${took} of them for the picture`);
    seen.bloodweb = { time, looks: last.looks + 1, total: last.total + gap, longest: Math.max(last.longest, gap) };
  }

  async function look() {
    const wasOpen = open;
    open = false;
    if (!isWanted()) {
      sitting.forget();
      return LOOK_FOR_GAME;
    }
    // Only list the windows while the game isn't open: a picture costs far more.
    if (!wasOpen && !await capture({ width: 0, height: 0 })) return LOOK_FOR_GAME;
    const asked = Date.now();
    const source = await captureWhole();
    if (!source) {
      const wait = lookSoon('the window was not found', LOOK_FOR_GAME);
      open = wasOpen && wait !== LOOK_FOR_GAME;
      return wait;
    }
    open = true;
    if (!source.thumbnail.isEmpty()) {
      const image = toImage(source.thumbnail);
      const time = Date.now();
      seen.game = { time, width: image.width, height: image.height };
      if (isBlack(image)) return lookSoon('it was black', LOOK_AT_GAME);
      if (tries > 1) note(`A picture again after ${tries} tries without`);
      tries = 0;
      seen.picture = { time };
      let bloodweb = null;
      if (wantsPrestiges()) {
        bloodweb = readBloodweb(image);
        const levels = readLevels(image);
        prestiges.see({ time, prestige: bloodweb.prestige, picture: source.thumbnail });
        if (!bloodweb.prestige) missed.see({ ...levels, time, open: bloodweb.open, picture: source.thumbnail });
        if (bloodweb.open) mapFrom = time + MAP_AFTER;
        const { prestige } = bloodweb;
        if (prestige) seen.prestige = { time, value: prestige.number };
        if (visit.see({ time, open: bloodweb.open })) {
          measure(time, time - asked);
          describe(bloodweb, levels);
          if (purchase.see({ time, spending: !prestige && levels.spending !== null, prestige })) return LOOK_AFTER_BUYING;
          // Reading text takes long enough to miss the crest, so that goes at its usual pace, and nothing waits for it.
          if (!reading && !prestige && mustRead(time)) {
            reading = readNumbers(image, time, bloodweb).catch((e) => { if (seen.error !== e.message) note(`Reading failed: ${e.message}`); seen.error = e.message; }).finally(() => { reading = null; });
          }
          return LOOK_AT_BLOODWEB;
        }
        if (inMenus && !mustRead(time)) return LOOK_IN_MENUS;
      }
      await reading; // so an older picture never comes after this one
      return readNumbers(image, time, bloodweb);
    }
    return lookSoon('it was empty', LOOK_AT_GAME);
  }

  let told = false;
  const loop = async () => {
    let failed = false; // then nothing is known about the window
    const wait = await look().catch((e) => {
      if (seen.error !== e.message) note(`A look failed: ${e.message}`);
      seen.error = e.message;
      failed = true;
      const wait = lookSoon('it failed', LOOK_FOR_GAME);
      open = told && wait !== LOOK_FOR_GAME;
      return wait;
    });
    if (!failed && open !== told) {
      told = open;
      onOpen(open);
    }
    if (isWanted()) sitting.see(open, Date.now());
    setTimeout(loop, wait);
  };

  return {
    start: loop,
    seen: () => seen,
    /** When you began to play, or null. */
    playingSince: () => sitting.since(),
    /** The game as it looks now, as a file to send. Null when it isn't open, or can't be seen. */
    takePicture: async () => {
      const source = await captureWhole();
      if (!source || source.thumbnail.isEmpty() || isBlack(toImage(source.thumbnail))) return null;
      return toFile(source.thumbnail);
    },
    /** Reads one screenshot handed over by the user. */
    readFile: (bytes) => {
      const img = nativeImage.createFromBuffer(Buffer.from(bytes));
      if (img.isEmpty()) throw new Error('That picture could not be opened. Use a PNG or JPG.');
      return read(toImage(img));
    },
  };
}

module.exports = { createScreenReader };

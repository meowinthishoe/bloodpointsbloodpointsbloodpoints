'use strict';
// Reads whose bloodweb is open: the name in white at the top left, above "BLOODWEB
// LEVEL 1". While the crest of a new prestige shows, a red splash can cover its first
// letters. So this takes the character whose name comes closest to what is left.
const { likeness, plain } = require('./mapName');
const { createTextReader, region, toPgm } = require('./scoreboard');

const NAME = { x: 374, y: 47, w: 420, h: 27 }; // as in scoreboard.js, off the left edge
const CONTRASTS = [200, 170, 225];
const LETTERS = 54; // the height to read it at, in pixels
const COVERED = 3; // the most letters that can be gone at the start
const LEAST = 3; // letters that have to be left
const LIKE = 0.62; // how much of what is left has to be right, on average over the contrasts
const CLEARLY = 0.04; // and how much more than for anyone else
const LOST = 0.02; // what each letter that is left out takes off

// Legendary outfits that are someone else: the game shows these names instead of the
// character's own. The stats site and the wiki's list of characters don't have them.
const OUTFITS = [
  'Robin Buckley', 'Jonathan Byers', 'Eddie Munson', 'Henry Creel', // Stranger Things
  'Lisa Garland', 'Cybil Bennett', 'James Sunderland', 'Maria', 'Hinako Shimizu', // Silent Hill
  'Claire Redfield', 'Chris Redfield', 'Sheva Alomar', 'Carlos Oliveira', 'Hunk', 'William Birkin', // Resident Evil
  'Daryl Dixon', 'Glenn Rhee', 'Maggie Rhee', // The Walking Dead
  'Alucard', 'Soma Cruz', 'Richter Belmont', // Castlevania
  'Rain Carradine', 'William Hudson', 'Xenomorph Queen', // Alien
  'Saga Anderson', 'Rose Marigold', // Alan Wake
  'Geralt of Rivia', 'The Leshen', // The Witcher
  'Tomie', 'Miss Fuchi', // Junji Ito
  'Facemelter Eddie', 'Pharaoh Eddie', 'Samurai Eddie', 'Stranger Eddie', // Iron Maiden
  '2B', 'A2', // NieR
  'Tubarão', 'Chatterer', 'Frumious Jabberwock', 'Rize Kamishiro', 'Glitchtrap', 'Yellow Rabbit', 'The Good Gal',
  'Attack Titan', 'Baba Yaga', 'The Minotaur', 'The Krampus', 'Nightmare Serpent', 'Forest Guide',
];

const wordsOf = (name) => name.split(/[\s"“”&]+/).map(plain).filter(Boolean);

/** How the game may write a name: Leon Scott Kennedy is "Leon S. Kennedy" there, Detective David Tapp "Detective Tapp". */
function waysToWrite(name) {
  const words = wordsOf(name);
  const all = [words];
  if (words.length === 2) all.push([words[1], words[0]]); // Lee Yun-jin
  if (words.length > 2) for (let i = 0; i < words.length - 1; i += 1) all.push(words.filter((_, n) => n !== i));
  if (name.includes('&')) all.push(wordsOf(name.split('&')[0]));
  return all.map((w) => w.join(''));
}

/** How well a text fits a name of which the start may be covered, up to 1. */
function fit(read, name) {
  let best = 0;
  // Every killer starts with "The", so that says nothing, and it is all that gets covered.
  if (/^the /i.test(name)) {
    const rest = plain(name.slice(4));
    for (let odd = 0; odd <= COVERED && read.length - odd >= LEAST; odd += 1) best = Math.max(best, likeness(read.slice(odd), rest));
    return best;
  }
  for (const written of waysToWrite(name)) {
    for (let gone = 0; gone <= COVERED && written.length - gone >= LEAST; gone += 1) {
      // What is left of a covered letter can read as one or two others.
      for (let odd = 0; odd <= gone && read.length - odd >= LEAST; odd += 1) best = Math.max(best, likeness(read.slice(odd), written.slice(gone)) - LOST * gone);
    }
  }
  return best;
}

/** Whether two names are the same person, written another way. */
function isSame(a, b) {
  const [one, two] = [wordsOf(a), wordsOf(b)];
  return one.at(-1) === two.at(-1) && one[0] !== 'THE' && one.slice(0, -1).some((w) => two.slice(0, -1).some((v) => v.slice(0, 3) === w.slice(0, 3)));
}

/** A name of one or two letters, such as 2B. Its B can read as an 8. */
const shortKey = (text) => plain(text).replace(/8/g, 'B');

/** The one of `names` that is too short to guess at, when most of the texts are just that. Else null. */
function findShort(texts, names) {
  return names.find((name) => plain(name).length < LEAST && texts.filter((t) => shortKey(t) === shortKey(name)).length > texts.length / 2) ?? null;
}

/** The one of `names` that fits these texts best, each a try to read the same name. Null when none does, or two do equally. */
function findName(texts, names) {
  const short = findShort(texts, names);
  if (short) return short;
  const reads = texts.map(plain).filter((t) => t.length >= LEAST);
  if (!reads.length) return null;
  const all = names.map((name) => ({ name, fits: reads.reduce((sum, read) => sum + fit(read, name), 0) / reads.length })).sort((a, b) => b.fits - a.fits);
  const [best] = all;
  if (!best || best.fits < LIKE) return null;
  const next = all.find((o) => o !== best && !isSame(o.name, best.name));
  return next && best.fits - next.fits < CLEARLY ? null : best.name;
}

/** `names` resolves to the name of every character. Those of outfits can be there too. */
function createNameReader({ names }) {
  const text = createTextReader({ tessedit_pageseg_mode: '7', user_defined_dpi: '300' });
  return {
    /** Resolves to the name of the character, or null when it can't be told. */
    async read(image) {
      const texts = [];
      for (const contrast of CONTRASTS) texts.push(await text.recognize(toPgm(image, region(image, NAME), contrast, LETTERS)));
      return findName(texts, [...new Set([...await names(), ...OUTFITS])]);
    },
    stop: text.stop,
  };
}

module.exports = { createNameReader, findName, OUTFITS };

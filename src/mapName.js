'use strict';
// Reads the name of the map, which the game shows at the bottom left when a match
// starts, with its realm on a line of its own. The game must be in English.
const { createTextReader } = require('./scoreboard');

const AREA = { x: 0, y: 0.6, w: 0.5, h: 0.38 }; // as shares of the picture
const TALL = 1080; // the picture is read as if it were this high, so letters are always about as tall
const LIKE = 0.82; // how much of a name has to be right
const REALM_LIKE = 0.75;
const SHORT = 7; // names this short, like "The Game", are in other texts too
const AGREE = 10 * 1000; // a name without its realm has to be read twice within this time

const REALMS = {
  'The MacMillan Estate': ['Coal Tower', 'Groaning Storehouse', 'Ironworks of Misery', 'Shelter Woods', 'Suffocation Pit'],
  'Autohaven Wreckers': ["Azarov's Resting Place", 'Blood Lodge', 'Gas Heaven', "Wreckers' Yard", 'Wretched Shop'],
  'Coldwind Farm': ['Fractured Cowshed', 'Rancid Abattoir', 'Rotten Fields', 'The Thompson House', 'Torment Creek'],
  'Crotus Prenn Asylum': ['Disturbed Ward', "Father Campbell's Chapel"],
  Haddonfield: ['Lampkin Lane'],
  'Backwater Swamp': ['The Pale Rose', 'Grim Pantry'],
  "Léry's Memorial Institute": ['Treatment Theatre'],
  'Red Forest': ["Mother's Dwelling", 'The Temple of Purgation'],
  Springwood: ['Badham Preschool'],
  'Gideon Meat Plant': ['The Game'],
  'Yamaoka Estate': ['Family Residence', 'Sanctum of Wrath'],
  Ormond: ['Mount Ormond Resort', 'Ormond Lake Mine'],
  'Hawkins National Laboratory': ['The Underground Complex'],
  'Grave of Glenvale': ['Dead Dawg Saloon'],
  'Silent Hill': ['Midwich Elementary School'],
  'Raccoon City': ['Raccoon City Police Station East Wing', 'Raccoon City Police Station West Wing'],
  'Forsaken Boneyard': ['Eyrie of Crows', 'Dead Sands'],
  'Withered Isle': ['Garden of Joy', 'Greenville Square', "Freddy Fazbear's Pizza", 'Fallen Refuge'],
  'The Decimated Borgo': ['The Shattered Square', 'Forgotten Ruins'],
  'Dvarka Deepwood': ['Toba Landing', 'Nostromo Wreckage'],
  'Sleepless District': ["Trickster's Delusion"],
  'The Subdivisions': ['Hartshorne Mall'],
};

const plain = (text) => text.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
/** Without the number of a layout, as in "Coal Tower II". Its thin strokes can read as other letters. */
const keyOf = (text) => plain(text.trim().replace(/(\s+([IVivl|!1]{1,3}|[1-5]))+$/, ''));

/** 1 when two texts are the same, 0 when nothing is. */
function likeness(a, b) {
  let before = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) row[j] = Math.min(row[j - 1] + 1, before[j] + 1, before[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    before = row;
  }
  return 1 - before[b.length] / Math.max(a.length, b.length, 1);
}

const BUILT_IN = Object.entries(REALMS).flatMap(([realm, names]) => names.map((name) => ({ name, key: keyOf(name), realm: plain(realm) })));

/** The map that lines of text name: { name, sure }, where `sure` says its realm was there too. Or null. `more` are names of maps that came later. */
function findMap(lines, more = []) {
  const maps = [...BUILT_IN];
  for (const name of more) if (!maps.some((m) => m.key === keyOf(name))) maps.push({ name, key: keyOf(name), realm: null });
  const keys = lines.map(plain);
  let best = null;
  const see = (text, first, last) => {
    const key = keyOf(text);
    if (key.length < 5) return;
    for (const map of maps) {
      const like = likeness(key, map.key);
      if (like < LIKE) continue;
      const sure = map.realm !== null && keys.some((k, i) => (i < first || i > last) && likeness(k, map.realm) >= REALM_LIKE);
      if (map.key.length <= SHORT && !sure) continue;
      const score = like + (sure ? 0.1 : 0);
      if (!best || score > best.score) best = { name: map.name, sure, score };
    }
  };
  lines.forEach((text, i) => {
    see(text, i, i);
    if (i + 1 < lines.length) see(`${text} ${lines[i + 1]}`, i, i + 1); // Long names can wrap.
  });
  return best && { name: best.name, sure: best.sure };
}

/** One spelling for each map: the game has a Treatment Theatre, other places a Treatment Theater. */
function sameKey(name) {
  const key = keyOf(name);
  const [best] = BUILT_IN.map((m) => ({ key: m.key, like: likeness(key, m.key) })).sort((a, b) => b.like - a.like);
  return best.like >= LIKE ? best.key : key;
}

/** The picture of a map, from the latest of your games on it. */
function mapPicture(matches, name) {
  const key = sameKey(name);
  return matches.find((m) => m.mapImage && m.map && sameKey(m.map) === key)?.mapImage || null;
}

/** The corner with the name as dark letters on white, as a PGM file. Only what is brighter than its surroundings stays. */
function letters(image) {
  const k = TALL / image.height;
  const [left, top] = [Math.round(AREA.x * image.width), Math.round(AREA.y * image.height)];
  const w = Math.floor(AREA.w * image.width * k);
  const h = Math.floor(AREA.h * image.height * k);
  const gray = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const sy = Math.min(image.height - 1, top + Math.floor((y + 0.5) / k));
    for (let x = 0; x < w; x += 1) {
      const i = (sy * image.width + Math.min(image.width - 1, left + Math.floor((x + 0.5) / k))) * 4;
      gray[y * w + x] = Math.min(image.data[i], image.data[i + 1], image.data[i + 2]); // White stays bright, colours go dark.
    }
  }
  const sums = new Float64Array((w + 1) * (h + 1)); // of all pixels above and to the left
  for (let y = 0; y < h; y += 1) {
    let row = 0;
    for (let x = 0; x < w; x += 1) {
      row += gray[y * w + x];
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row;
    }
  }
  const out = Buffer.alloc(w * h);
  const around = 15;
  for (let y = 0; y < h; y += 1) {
    const [y0, y1] = [Math.max(0, y - around), Math.min(h, y + around + 1)];
    for (let x = 0; x < w; x += 1) {
      const [x0, x1] = [Math.max(0, x - around), Math.min(w, x + around + 1)];
      const sum = sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0];
      const over = gray[y * w + x] - sum / ((y1 - y0) * (x1 - x0));
      out[y * w + x] = 255 - Math.max(0, Math.min(255, (over - 40) * 4));
    }
  }
  return Buffer.concat([Buffer.from(`P5\n${w} ${h}\n255\n`), out]);
}

/** Reads the name off pictures of the game. `more` gives the names of maps you played. */
function createMapReader({ more = () => [] } = {}) {
  // 11: text anywhere, in no order.
  const text = createTextReader({ tessedit_pageseg_mode: '11', user_defined_dpi: '300' });
  let last = null; // { name, time }
  return {
    /** Resolves to the name of the map, or null. */
    async read(image, time) {
      if (image.height < 700) return null;
      const lines = (await text.recognize(letters(image))).split('\n').map((l) => l.trim()).filter(Boolean);
      const found = findMap(lines, more());
      if (!found) return null;
      const agrees = found.sure || (last?.name === found.name && time - last.time <= AGREE);
      last = { name: found.name, time };
      return agrees ? found.name : null;
    },
    stop: text.stop,
  };
}

module.exports = { createMapReader, findMap, likeness, mapPicture, plain };

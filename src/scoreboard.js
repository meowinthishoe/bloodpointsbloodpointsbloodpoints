'use strict';
// Reads two numbers off a Dead by Daylight screen: your score on the end-game
// scoreboard, and your bloodpoint balance at the top right. Anything unclear
// comes back as null, never as a best guess.
//
// Positions are for a 1920x1080 screen at the game's default UI scale, and are
// scaled by height. The scoreboard hangs off the left edge, the balance off the right.
const path = require('node:path');

const TITLE = { x: 96, y: 137, w: 134, h: 29 }; // the red word "SCOREBOARD"
const ROWS = [0, 1, 2, 3, 4].map((i) => ({ x: 785, y: Math.round(285 + i * 120.4), w: 130, h: 58 }));
const BALANCE = { x: 1360, y: 52, w: 362, h: 34 };

/** `image` is { width, height, data } with 4 bytes per pixel, blue first (Electron's bitmap order). */
function region(image, box, fromRight = false) {
  const k = image.height / 1080;
  const left = fromRight ? image.width - (1920 - box.x) * k : box.x * k;
  return { x: Math.round(left), y: Math.round(box.y * k), w: Math.round(box.w * k), h: Math.round(box.h * k) };
}

const isRed = (r, g, b) => r > 130 && g < 70 && b < 80 && r - Math.max(g, b) > 90;

function share(image, r, test) {
  let hits = 0;
  for (let y = r.y; y < r.y + r.h; y += 1) {
    for (let x = r.x; x < r.x + r.w; x += 1) {
      const i = (y * image.width + x) * 4;
      if (test(image.data[i + 2], image.data[i + 1], image.data[i])) hits += 1;
    }
  }
  return hits / (r.w * r.h);
}

const bright = (r, g, b) => Math.min(r, g, b) > 200;

/** Where the balance's digits are: right of its red icon. */
function balanceDigits(image) {
  const r = region(image, BALANCE, true);
  if (r.x < 0) return null;
  const redIn = (x) => share(image, { x, y: r.y, w: 1, h: r.h }, isRed);
  for (let x = r.x + r.w - 1; x > r.x; x -= 1) {
    if (redIn(x) > 0.2) {
      const w = r.x + r.w - x - 2;
      return w > r.h ? { x: x + 2, y: r.y, w, h: r.h } : null;
    }
  }
  return null;
}

/** Black text on white with a margin, as a PGM file, sized for the text reader. */
function toPgm(image, r, threshold, textHeight) {
  const scale = textHeight / r.h;
  const margin = 20;
  const w = Math.round(r.w * scale);
  const h = Math.round(r.h * scale);
  const out = Buffer.alloc((w + margin * 2) * (h + margin * 2), 255);
  const level = (x, y) => {
    const px = Math.min(Math.max(x, r.x), r.x + r.w - 1);
    const py = Math.min(Math.max(y, r.y), r.y + r.h - 1);
    const i = (py * image.width + px) * 4;
    return Math.min(image.data[i], image.data[i + 1], image.data[i + 2]);
  };
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const sx = r.x + (x + 0.5) / scale - 0.5;
      const sy = r.y + (y + 0.5) / scale - 0.5;
      const [x0, y0] = [Math.floor(sx), Math.floor(sy)];
      const [fx, fy] = [sx - x0, sy - y0];
      const v = (level(x0, y0) * (1 - fx) + level(x0 + 1, y0) * fx) * (1 - fy)
        + (level(x0, y0 + 1) * (1 - fx) + level(x0 + 1, y0 + 1) * fx) * fy;
      const ink = Math.min(1, Math.max(0, (v - threshold + 50) / 50));
      out[(y + margin) * (w + margin * 2) + x + margin] = Math.round(255 * (1 - ink));
    }
  }
  return Buffer.concat([Buffer.from(`P5\n${w + margin * 2} ${h + margin * 2}\n255\n`), out]);
}

const inked = (r, g, b) => Math.min(r, g, b) > 150;

/** Bright text runs into the region's border, so digits may be cut off. */
function touchesBorder(image, r) {
  const t = Math.max(1, Math.round(r.h / 30));
  return [
    { ...r, w: t }, { ...r, x: r.x + r.w - t, w: t },
    { ...r, h: t }, { ...r, y: r.y + r.h - t, h: t },
  ].some((edge) => share(image, edge, inked) > 0);
}

/** Scores are centred in their column. Off centre, the layout is another one and digits may be missing. */
function isCentred(image, r) {
  let [first, last] = [-1, -1];
  for (let x = 0; x < r.w; x += 1) {
    if (share(image, { ...r, x: r.x + x, w: 1 }, inked) > 0) {
      if (first < 0) first = x;
      last = x;
    }
  }
  return first >= 0 && Math.abs(first - (r.w - 1 - last)) <= Math.max(2, 6 * (image.height / 1080));
}

/** The number in a region, only when it reads the same at every contrast tried. */
async function readNumber(image, r, textHeight, recognize) {
  if (touchesBorder(image, r)) return null;
  let result = null;
  for (const threshold of [180, 200, 215]) {
    const text = (await recognize(toPgm(image, r, threshold, textHeight))).replace(/\s/g, '');
    if (!/^\d{1,7}$/.test(text) || (result !== null && text !== result)) return null;
    result = text;
  }
  return Number(result);
}

/** Resolves to { board, score, killer, balance }: `board` is whether the scoreboard is up; the numbers are null when not shown or unclear. */
async function readScreen(image, recognize) {
  const none = { board: false, score: null, killer: null, balance: null };
  if (image.height < 700 || image.width < image.height * 1.5) return none;

  const digits = balanceDigits(image);
  // Nothing may follow the balance, or its last digits lie outside the region.
  const after = digits && { ...digits, x: digits.x + digits.w, w: Math.round(9 * (image.height / 1080)) };
  const balance = digits && share(image, digits, bright) > 0.05 && share(image, after, inked) === 0
    ? await readNumber(image, digits, 66, recognize) : null;

  const title = share(image, region(image, TITLE), isRed);
  if (title < 0.15 || title > 0.75) return { ...none, balance };
  // Your row is the bright one; everyone else's is dimmed.
  const lit = ROWS.map((row, i) => ({ i, r: region(image, row) })).filter(({ r }) => share(image, r, bright) > 0.04);
  if (lit.length !== 1 || !isCentred(image, lit[0].r)) return { ...none, board: true, balance };
  const score = await readNumber(image, lit[0].r, 87, recognize);
  // The killer is always listed last.
  return { board: true, score, killer: score === null ? null : lit[0].i === 4, balance };
}

/** Starts the text reader. It works offline from files shipped with the app. */
async function startWorker(parameters) {
  const { createWorker } = require('tesseract.js');
  const unpacked = (p) => p.replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
  const worker = await createWorker('eng', 1, {
    workerPath: unpacked(require.resolve('tesseract.js/src/worker-script/node/index.js')),
    langPath: unpacked(path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int')),
    cacheMethod: 'none',
    errorHandler: () => {}, // Without one it throws outside the promise, which also rejects.
  });
  await worker.setParameters(parameters);
  return worker;
}

const REMEMBER = 6; // pictures: a balance and a score, at three contrasts each
const STUCK = 30 * 1000;

/** Rejects when `promise` takes longer than STUCK. */
function inTime(promise) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('No answer from the text reader')), STUCK); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * Reads the text in PGM pictures. It starts when there is something to read and
 * stops after `idle` ms without any, so it takes no memory during a match.
 */
function createTextReader(parameters, idle = 60 * 1000) {
  let worker = null; // promise
  let timer = null;
  let queue = Promise.resolve(); // One at a time, so a restart can't strand another reading.
  let recent = []; // [{ pgm, text }], latest first

  const stop = async () => {
    clearTimeout(timer);
    const old = worker;
    worker = null;
    await old?.then((w) => w.terminate()).catch(() => {});
  };

  async function readText(pgm) {
    // The balance stays the same for minutes in the menus. Don't read it again each time.
    let known = recent.find((r) => r.pgm.equals(pgm));
    if (!known) {
      clearTimeout(timer);
      worker = worker || startWorker(parameters);
      try {
        known = { pgm, text: await inTime(worker.then(async (w) => (await w.recognize(pgm)).data.text)) };
      } catch (e) {
        stop(); // Start afresh next time.
        throw e;
      }
      timer = setTimeout(stop, idle);
      timer.unref();
    }
    recent = [known, ...recent.filter((r) => r !== known)].slice(0, REMEMBER);
    return known.text;
  }

  const recognize = (pgm) => {
    const text = queue.then(() => readText(pgm));
    queue = text.catch(() => {});
    return text;
  };

  return { recognize, stop, isRunning: () => worker !== null };
}

/** Reads the numbers off screens. */
function createReader({ idle } = {}) {
  const { recognize, stop, isRunning } = createTextReader({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '7' }, idle);
  return { read: (image) => readScreen(image, recognize), stop, isRunning };
}

module.exports = { createReader, createTextReader, region, share, toPgm };

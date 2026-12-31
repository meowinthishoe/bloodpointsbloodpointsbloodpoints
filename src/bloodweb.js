'use strict';
// Finds the crest with your new prestige that the game shows in the middle of
// the bloodweb. Positions are as in scoreboard.js, and hang off the left edge.
const { region, share } = require('./scoreboard');

const CREST = { x: 565, y: 465, w: 230, h: 130 }; // where the number on the crest is
const MIDDLE = { x: 679, y: 529 }; // of that number
const HEADER = { x: 379, y: 74, w: 420, h: 19 }; // "BLOODWEB LEVEL 1", under the character's name
const ARROW = { x: 200, y: 330, w: 18, h: 26 }; // the white arrow beside the bloodweb's button on the left, while that is the open page
const BY_ARROW = [{ x: 186, y: 320, w: 13, h: 46 }, { x: 220, y: 320, w: 30, h: 46 }]; // nothing, on both sides of it
const LABEL = { x: 932, y: 138, w: 164, h: 19 }; // "SPEND BLOODPOINTS"
const BESIDE = { x: 932, y: 160, w: 78, h: 82 }; // nothing, left of the button under it
// The window "SPEND BLOODPOINTS", which hides all that: its white title, and black below that on both sides.
const POPUP = { title: { x: 760, y: 228, w: 400, h: 38 }, black: [{ x: 100, y: 560, w: 500, h: 220 }, { x: 1500, y: 480, w: 400, h: 300 }] };
const UNLOCKS_OK = { x: 1466, y: 826, w: 38, h: 24 }; // "OK" in the window "BLOODWEB UNLOCKS", which has its title in the same place
const BY_OK = [{ x: 1300, y: 872, w: 220, h: 60 }, { x: 1530, y: 800, w: 100, h: 130 }]; // nothing, below and beside it
// The smaller crests with a number: the middle of it, and how high its digits are about.
const SMALL = {
  header: { x: 325, y: 71, h: 20 }, // beside the character's name
  from: { x: 854, y: 655, h: 27 }, // in "SPEND BLOODPOINTS": what you have
  to: { x: 1064, y: 655, h: 27 }, // and what you get
};
const HIGHEST = 100;
const HIGHEST_LEVEL = 50;


// The digits of the game's font, Roboto Bold: 14 rows from top to bottom, 12 columns
// around the middle, and how much of each cell is ink from 0 to f.
const [ROWS, COLUMNS] = [14, 12];
const DIGITS = [
  '0005ceec5000 006ffffff600 01efc33cfe10 05ff5005ff50 08ff2002ff80 09ff1001ff90 09ff1001ff90 09ff1001ff90 09ff1001ff90 08ff2002ff80 05ff5005ff50 01efd33cfe10 006ffffff600 0005ceec5000',
  '00000038e100 00027dfff100 001ffffff100 001fb6cff100 000100bff100 000000bff100 000000bff100 000000bff100 000000bff100 000000bff100 000000bff100 000000bff100 000000bff100 000000bff100',
  '0006cfec7000 00bffffffa00 06ffb34dff30 0bff1006ff60 07870006ff50 0000000bff10 0000006ff900 000004ffc100 00003efd2000 0003efe20000 002dfe300000 01dff6222220 09ffffffffd0 09ffffffffd0',
  '0007cfec7000 00bffffffb00 05ffb33bff40 06bb2003ff80 00000004ff70 0000234cfe10 0000afffd200 00009deff900 00000007ff60 00000000ffb0 0aed1001ffb0 07ffa33aff70 01cffffffc10 0017cfec7000',
  '0000009ff800 000003fff800 00000cfff800 00007feff800 0002ff7ff800 000bfa4ff800 005fe14ff800 01ef604ff800 09fd436ff930 1ffffffffff2 0eeeeeefffe2 0000004ff800 0000004ff800 0000004ff800',
  '009fffffff30 00bfffffff30 00dfb3333310 00ef80000000 01ff72420000 03ffefffc200 04ffebdffd10 00361009ff60 00000002ff90 00110001ffa0 0aff2004ff80 05ffb33cff30 00affffff900 0006ceec6000',
  '000018cea000 0004efffa000 003ffe842000 00dfe2000000 04ff62441000 09ffafffe400 0bfffddffe10 0cff6009ff70 0cfe0001ffa0 0bff0000ffb0 08ff3003ff90 02ffc43cff40 006ffffff900 0004beec6000',
  '0fffffffffe0 0fffffffffd0 02333335ff70 00000009ff10 0000001ff900 0000008ff300 000001efb000 000006ff5000 00000dfd0000 00005ff70000 0000cfe10000 0004ff900000 000bff300000 003ffb000000',
  '0006ceec6000 008ffffff900 02ffd33dff20 04ff6006ff50 03ff7007ff40 00cfe55dfc00 002cffffd200 007ffeeff700 04ff9009ff40 08ff2002ff90 09ff3003ff90 05ffb33bff60 00bffffffc00 0007cefc7100',
  '0005beeb3000 007ffffff500 02ffd44dfe10 08ff4005ff50 0aff1002ff80 0aff2001ffa0 07ff7005ffa0 01effaafff90 004efffbff70 00015636ff30 0000001dfc00 000247eff300 0009fffe4000 0009ec810000',
];
const INK = DIGITS.map((d) => [...d.replace(/ /g, '')].map((c) => parseInt(c, 16) / 15));
const LIKE = 0.13; // how much a shape may differ from its digit on average
const CLEARLY = 0.03; // and how much more from every other digit

const white = (r, g, b) => Math.min(r, g, b) > 215;
const black = (r, g, b) => Math.max(r, g, b) < 16;
const grey = (r, g, b) => Math.min(r, g, b) > 105;
const soft = (r, g, b) => Math.min(r, g, b) > 170; // white with the edges of small digits, which are blurred

/** The shapes in a region, white ones unless `isInk` says otherwise: [{ x, y, w, h, pixels }], with x and y inside it. */
function shapes(image, r, isInk = white) {
  const todo = new Uint8Array(r.w * r.h);
  for (let y = 0; y < r.h; y += 1) {
    for (let x = 0; x < r.w; x += 1) {
      const i = ((r.y + y) * image.width + r.x + x) * 4;
      if (isInk(image.data[i + 2], image.data[i + 1], image.data[i])) todo[y * r.w + x] = 1;
    }
  }
  const found = [];
  for (let start = 0; start < todo.length; start += 1) {
    if (!todo[start]) continue;
    todo[start] = 0;
    const pixels = [start];
    let [left, right, top, bottom] = [r.w, 0, r.h, 0];
    for (let n = 0; n < pixels.length; n += 1) {
      const x = pixels[n] % r.w;
      const y = (pixels[n] - x) / r.w;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const next = ny * r.w + nx;
        if (nx < 0 || ny < 0 || nx >= r.w || ny >= r.h || !todo[next]) continue;
        todo[next] = 0;
        pixels.push(next);
      }
    }
    found.push({ x: left, y: top, w: right - left + 1, h: bottom - top + 1, pixels });
  }
  return found;
}

/** Which digit a shape is, or null when that isn't clear. */
function digitOf({ x, y, w, h, pixels }, width) {
  const cell = h / ROWS;
  const left = x + w / 2 - (COLUMNS / 2) * cell;
  const ink = new Set(pixels);
  const FINE = 4; // points to look at in each direction of a cell
  const cells = [];
  for (let i = 0; i < ROWS * COLUMNS; i += 1) {
    let hits = 0;
    for (let n = 0; n < FINE * FINE; n += 1) {
      const px = Math.floor(left + ((i % COLUMNS) + ((n % FINE) + 0.5) / FINE) * cell);
      const py = Math.floor(y + (Math.floor(i / COLUMNS) + (Math.floor(n / FINE) + 0.5) / FINE) * cell);
      if (px >= 0 && px < width && ink.has(py * width + px)) hits += 1;
    }
    cells.push(hits / (FINE * FINE));
  }
  const [best, next] = INK.map((d, digit) => ({ digit, off: d.reduce((sum, v, i) => sum + Math.abs(v - cells[i]), 0) / d.length }))
    .sort((a, b) => a.off - b.off);
  return best.off <= LIKE && next.off - best.off >= CLEARLY ? best.digit : null;
}

/**
 * The number on the crest, null when it is unclear, or undefined when there is none.
 * Crests come in every colour, also nearly white. So this goes by the shapes of the
 * digits, which have a dark edge: equally high, side by side, in the middle.
 */
function crestNumber(image) {
  const k = image.height / 1080;
  return numberAt(image, region(image, CREST), { x: MIDDLE.x * k, y: MIDDLE.y * k }, k);
}

/** The same for a number around `middle` in the region `r`. `k` is how large everything is, where 1 is the big crest at 1080 lines. */
function numberAt(image, r, middle, k, isInk) {
  const near = (a, b, most) => Math.abs(a - b) <= most * k;
  const digits = shapes(image, r, isInk).filter((s) => s.h >= 48 * k && s.h <= 100 * k && s.w <= s.h * 1.1 && s.w >= s.h * 0.25
    && near(r.y + s.y + s.h / 2, middle.y, 14)).sort((a, b) => a.x - b.x);
  if (!digits.length || digits.length > 3) return undefined;
  const [first, last] = [digits[0], digits.at(-1)];
  if (!near((first.x + last.x + last.w) / 2 + r.x, middle.x, 16)) return undefined;
  if (digits.some((d, i) => !near(d.y, first.y, 4) || !near(d.h, first.h, 5) || (i && d.x - digits[i - 1].x - digits[i - 1].w > 0.45 * d.h))) return undefined;
  const read = digits.map((d) => digitOf(d, r.w));
  const number = read.includes(null) || read[0] === 0 ? null : Number(read.join(''));
  return number <= HIGHEST ? number : null;
}

const BIG = 64; // how high the digits on the big crest are
/** The number on a small crest, or null. On a wider screen a window is in the middle. `isInk` is as in shapes. */
function smallNumber(image, { x, y, h }, { inWindow = false, isInk } = {}) {
  const lines = image.height / 1080;
  const aside = inWindow ? (image.width - image.height * (16 / 9)) / 2 : 0;
  const k = h / BIG;
  const box = region(image, { x: x - (CREST.w / 2) * k, y: y - (CREST.h / 2) * k, w: CREST.w * k, h: CREST.h * k });
  return numberAt(image, { ...box, x: box.x + Math.round(aside) }, { x: x * lines + aside, y: y * lines }, k * lines, isInk) ?? null;
}

/** Whether the line under the character's name ends in a 1 on its own, in any language. */
function isLevelOne(image) {
  const k = image.height / 1080;
  const r = region(image, HEADER);
  const lines = []; // the letters, as [first column, last column]
  for (let x = 0; x < r.w; x += 1) {
    if (share(image, { ...r, x: r.x + x, w: 1 }, grey) === 0) continue;
    const last = lines.at(-1);
    if (last && last[1] === x - 1) last[1] = x;
    else lines.push([x, x]);
  }
  // Behind the text can be something bright too, but not this close to it.
  const texts = [];
  for (const line of lines) {
    const text = texts.at(-1);
    if (text && line[0] - text.at(-1)[1] <= 14 * k) text.push(line);
    else texts.push([line]);
  }
  const widest = texts.sort((a, b) => (b.at(-1)[1] - b[0][0]) - (a.at(-1)[1] - a[0][0]))[0];
  if (!widest || widest.length < 4) return false;
  const [before, last] = widest.slice(-2);
  const width = last[1] - last[0] + 1;
  return width >= 3 * k && width <= 7.5 * k && last[0] - before[1] - 1 >= 6.5 * k;
}

/** A part of a window. On a wider screen that is in the middle. */
function inWindow(image, box) {
  const r = region(image, box);
  return { ...r, x: r.x + Math.round((image.width - image.height * (16 / 9)) / 2) };
}

function hasTitle(image) {
  const title = share(image, inWindow(image, POPUP.title), white);
  return title > 0.05 && title < 0.6;
}

/** Whether the window is open in which you pick how many levels to buy. */
const isSpending = (image) => hasTitle(image) && POPUP.black.every((box) => share(image, inWindow(image, box), black) > 0.9);

/** Whether the window is open with what the levels you bought gave you. */
function isUnlocked(image) {
  const ok = share(image, inWindow(image, UNLOCKS_OK), grey);
  return ok > 0.1 && ok < 0.7 && hasTitle(image) && !isSpending(image) && BY_OK.every((box) => share(image, inWindow(image, box), grey) < 0.03);
}

/** Whether the page with the bloodweb is open, or a window of it. Only decides how often to look. */
function isOpen(image) {
  if (isSpending(image) || isUnlocked(image)) return true;
  const arrow = share(image, region(image, ARROW), white);
  if (arrow > 0.07 && arrow < 0.25 && BY_ARROW.every((box) => share(image, region(image, box), grey) < 0.03)) return true;
  // In a lobby the names of others can be in front of this.
  const text = share(image, region(image, LABEL), grey);
  return text > 0.1 && text < 0.5 && share(image, region(image, BESIDE), grey) < 0.05;
}

/**
 * Returns { open, prestige }: whether the bloodweb is open, and the crest of a new
 * prestige as { number } while it shows, else null. The number is null when it is unclear.
 */
function readBloodweb(image) {
  if (image.height < 700 || image.width < image.height * 1.5) return { open: false, prestige: null };
  const number = crestNumber(image);
  // A lower number could also be the level you just reached. After a prestige that is 1 again.
  const prestige = number !== undefined && (number > HIGHEST_LEVEL || isLevelOne(image)) ? { number } : null;
  return { open: prestige !== null || isOpen(image), prestige };
}

/** The prestige beside the character's name, or null. */
const headerNumber = (image) => smallNumber(image, SMALL.header, { isInk: soft }) ?? smallNumber(image, SMALL.header);

/**
 * What tells a prestige apart from its big crest: { spending, unlocked, now, levelOne }.
 * `spending` is { from, to } while you pick how many levels to buy, else null. `now` is the
 * prestige beside the character's name, and `levelOne` whether the bloodweb under it is of
 * level 1. Numbers that don't show or are unclear are null.
 */
function readLevels(image) {
  const nothing = { spending: null, unlocked: false, now: null, levelOne: false };
  if (isSpending(image)) return { ...nothing, spending: { from: smallNumber(image, SMALL.from, { inWindow: true }), to: smallNumber(image, SMALL.to, { inWindow: true }) } };
  if (isUnlocked(image)) return { ...nothing, unlocked: true };
  const now = isOpen(image) ? headerNumber(image) : null;
  return { ...nothing, now, levelOne: now !== null && isLevelOne(image) };
}

const STAYS = 30 * 1000;

/**
 * Tells whether you are still at the bloodweb. Windows on top of it, such as the one
 * while the game unlocks what you bought, hide it just before the crest shows.
 */
function createVisit() {
  let last = null; // when it was last open
  return {
    /** `balance` is the one on the screen, if it was read. It shows on every other page, but not under a window. */
    see({ time, open, balance = null }) {
      if (open) last = time;
      else if (balance !== null) last = null;
      return last !== null && time - last < STAYS;
    },
  };
}

const UNLOCKS = 15 * 1000; // the crest shows within this after the window "SPEND BLOODPOINTS" closed

/** Tells whether you just bought levels, so the crest of a new prestige can show any moment. */
function createPurchase() {
  let closed = null; // when the window was last there
  return {
    see({ time, spending, prestige }) {
      if (prestige) closed = null;
      if (spending) closed = time;
      return !spending && closed !== null && time - closed < UNLOCKS;
    },
  };
}

const SAME = 10 * 1000; // a crest that is back within this is still the same one

/**
 * Calls `onPrestige` once for each crest with { number, picture }. It takes the
 * second look at a crest, because at the first it can still be fading in.
 */
function createPrestiges(onPrestige) {
  let held = null; // seen once
  let last = null; // the latest one that was passed on, and when it was last there
  const same = (a, b) => a.number === null || b.number === null || a.number === b.number;
  const pass = (found) => {
    held = null;
    last = found;
    onPrestige({ number: found.number, picture: found.picture });
  };
  return {
    see({ time, prestige, picture }) {
      if (!prestige) {
        if (held && held.number !== null) pass(held);
        held = null;
        return;
      }
      const found = { time, number: prestige.number, picture };
      if (last && time - last.time < SAME && same(last, found)) {
        last = { time, number: last.number ?? found.number };
      } else if (held && same(held, found)) {
        pass({ ...found, number: found.number ?? held.number });
      } else {
        held = found;
      }
    },
  };
}

const RIGHT_AFTER = 10 * 1000; // the page after "BLOODWEB UNLOCKS" is of the same character this soon
const STILL_BUYING = 30 * 1000; // and what comes after "SPEND BLOODPOINTS" this soon, unless you cancelled

/**
 * Notices a prestige of which the big crest was missed, by what comes after it: the window
 * "BLOODWEB UNLOCKS", and then the page with the new number beside the name, or "SPEND
 * BLOODPOINTS" again, which says what you have. It is a new prestige when that window
 * said so before you bought, or when you are at level 1 after buying levels. When "BLOODWEB
 * UNLOCKS" was not seen either, it goes by what "SPEND BLOODPOINTS" said, if you didn't cancel.
 * Calls `onMissed` with { number, picture }. `forget` is for when the crest was seen after
 * all, with its number.
 */
function createMissed(onMissed) {
  let plan = null; // { from, to, time, cancelled }: what "SPEND BLOODPOINTS" said last, and when it was last there
  let unlockedAt = null; // when you got your things, until it is clear which prestige you have since
  let held = null; // { now, levelOne } beside the name, seen once: the page can still be fading in
  let page = null; // the latest picture of the page since you got your things
  let seen; // the number on the crest that was seen since the last "SPEND BLOODPOINTS", null when it was unclear

  const isPlanned = (number) => plan !== null && number > plan.from && number <= plan.to;
  // What you would get can be hidden, or change just before you buy.
  const isNext = (number) => plan !== null && number === plan.from + 1;
  /** Whether you may have bought it without the window with your things being seen. */
  const mayHave = (time) => plan !== null && !plan.cancelled && time - plan.time < STILL_BUYING;
  /** You have prestige `number` after getting your things. */
  function settle(number, isNew, picture) {
    const missed = isNew && seen === undefined;
    plan = null; unlockedAt = null; held = null; page = null; seen = undefined;
    if (missed) onMissed({ number, picture });
  }

  return {
    forget(number) { plan = null; unlockedAt = null; held = null; page = null; seen = number; },
    see({ time, open, spending, unlocked, now, levelOne, picture }) {
      if (unlocked) {
        unlockedAt = time;
        held = null;
        page = null;
        return;
      }
      if (spending) {
        const { from, to } = spending;
        if (from !== null) {
          const isSame = !held || held.now === from; // as on the page before it, else it is someone else
          const reached = held?.levelOne && !plan && time - unlockedAt < RIGHT_AFTER;
          const isNew = isSame && (isPlanned(from) || isNext(from) || reached);
          if (unlockedAt !== null || (isSame && isPlanned(from) && mayHave(time))) settle(from, isNew, page ?? picture);
          if (plan?.from !== from) plan = { from, to: from };
          plan.cancelled = false;
          held = null;
          seen = undefined;
        }
        if (plan && unlockedAt === null) {
          plan.time = time;
          if (to !== null) plan.to = Math.max(plan.to, to);
        }
        return;
      }
      if (unlockedAt === null && !mayHave(time)) return;
      if (open) page = picture;
      if (now === null) return;
      if (held?.now !== now) {
        held = { now, levelOne };
        return;
      }
      if (unlockedAt === null) {
        if (levelOne && (isPlanned(now) || isNext(now))) settle(now, true, picture);
        else plan.cancelled = true; // or bought only levels
        return;
      }
      settle(now, isPlanned(now) || (levelOne && (plan ? isNext(now) : time - unlockedAt < RIGHT_AFTER)), picture);
    },
  };
}

module.exports = { createMissed, createPrestiges, createPurchase, createVisit, isSpending, readBloodweb, readLevels, shapes, smallNumber };

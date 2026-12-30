'use strict';
// Reads the tier off the Rift Pass screen, in any language: it is in the ring at the
// top left, with "75/100" fragments under it. Positions are as in scoreboard.js, and
// hang off the left edge.
const { shapes, smallNumber } = require('./bloodweb');
const { ENDLESS_TIER } = require('./rift');
const { createTextReader, region, toPgm } = require('./scoreboard');

const RING = { x: 166, y: 279, h: 29 }; // the middle of the number in it, and how high its digits are
const ENDLESS = { x: 126, y: 260, w: 80, h: 42 }; // the same place, for the ∞ after tier 100
const LOWER = [0, 16.5]; // in some languages a second line of text pushes it all down by this much
const FRAGMENTS = { x: 122, y: 349, w: 110, h: 31 };
const THRESHOLDS = [120, 150]; // the text has to be the same with both
const TEXT_HEIGHT = 60;
const isInk = (r, g, b) => Math.min(r, g, b) > 140; // The ring is always dark inside.
const AGREE = 10 * 1000; // the same tier has to be read twice within this time

/** Whether the ring has an ∞: one wide shape, with ink in its middle and a hole on both sides of that. */
function isEndless(image, lower) {
  const k = image.height / 1080;
  const r = region(image, { ...ENDLESS, y: ENDLESS.y + lower });
  const found = shapes(image, r, isInk).filter((s) => s.pixels.length > 12 * k * k);
  if (found.length !== 1) return false;
  const [{ x, y, w, h, pixels }] = found;
  if (w < 30 * k || w > 50 * k || w < 1.4 * h || w > 2.4 * h || Math.abs(x + w / 2 - r.w / 2) > 6 * k) return false;
  const ink = new Set(pixels);
  const at = (share) => ink.has(Math.round(y + h / 2) * r.w + Math.round(x + share * w));
  return at(0.5) && !at(0.25) && !at(0.75);
}

/** The tier in the ring, as { tier, lower }, or null. Other screens can have a number there too. */
function ringTier(image) {
  for (const lower of LOWER) {
    const tier = smallNumber(image, { ...RING, y: RING.y + lower }, { isInk }) ?? (isEndless(image, lower) ? ENDLESS_TIER : null);
    if (tier !== null) return { tier, lower };
  }
  return null;
}

/** Reads the tier off pictures of the game. */
function createRiftReader({ idle } = {}) {
  const text = createTextReader({ tessedit_char_whitelist: '0123456789/', tessedit_pageseg_mode: '7' }, idle);
  let last = null; // { tier, time }

  async function hasFragments(image, lower) {
    for (const threshold of THRESHOLDS) {
      const line = (await text.recognize(toPgm(image, region(image, { ...FRAGMENTS, y: FRAGMENTS.y + lower }), threshold, TEXT_HEIGHT))).replace(/\s/g, '');
      if (!/^\d{1,2}\/100$/.test(line)) return false;
    }
    return true;
  }

  return {
    /** Resolves to { tier, sure }, where `sure` says it was read twice, or null on any other screen. */
    async read(image, time) {
      if (image.height < 700 || image.width < image.height * 1.5) return null;
      const ring = ringTier(image);
      if (!ring || !await hasFragments(image, ring.lower)) return null;
      const { tier } = ring;
      const sure = last?.tier === tier && time - last.time <= AGREE;
      last = { tier, time };
      return { tier, sure };
    },
    stop: text.stop,
  };
}

module.exports = { createRiftReader, ringTier };

'use strict';
// What perks, items, add-ons and offerings do according to dbd.tricky.lol, a fan
// site, for when the wiki can't be reached or has no text. It sends all of one
// kind at once, which is kept for a while.
const { bare, sameName, toBlocks, trim } = require('./wiki');

const API = 'https://dbd.tricky.lol/api/';
const LISTS = { perk: 'perks', item: 'items', 'add-on': 'addons', offering: 'offerings' };
const KEEP = 7 * 24 * 60 * 60 * 1000;
const TIMEOUT = 15 * 1000;
const FEWEST = 20; // with fewer, the answer must have changed its format

const words = (t) => t.replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 ');

/**
 * The site's text of one thing as HTML, or null. The numbers are apart from the
 * text: "{Tunable.S13P02.Cooldown}" is `cooldown` in `tunables`, one per tier. A
 * few are missing there, and become a question mark.
 */
function textOf({ description, tunables }) {
  if (typeof description !== 'string' || !description.trim()) return null;
  const filled = description.replace(/\{(\w+)\.([^{}]+)\}/g, (_, kind, rest) => {
    const name = rest.split('.').pop();
    if (kind === 'Keyword') return `<b>${words(name)}</b>`;
    if (kind === 'Input') return 'the ability button';
    const values = tunables?.[name.toLowerCase()];
    return Array.isArray(values) && values.length ? [...new Set(values)].join('/') : '?';
  });
  if (/[{}]/.test(filled)) return null;
  // Lists lost their line breaks: "<b>10 seconds</b>Fog Cloud expands", "her craft.Releases".
  return filled.replace(/([.!?:])((?:<\/[bi]>)*)(?=(?:<[bi]>)*\p{Lu})/gu, '$1$2<br>').replace(/(<\/b>)(?=\p{Lu}\p{Ll})/gu, '$1<br>');
}

/** The site's answer as [[name, html]]. Things that share a name but not a text are left out: there is no telling which is meant. */
function textsIn(answer) {
  const found = new Map();
  for (const it of Object.values(answer || {})) {
    const html = typeof it?.name === 'string' && textOf(it);
    if (!html) continue;
    const key = bare(it.name);
    found.set(key, !found.has(key) || found.get(key)?.[1] === html ? [it.name, html] : null);
  }
  const list = [...found.values()].filter(Boolean);
  if (list.length < FEWEST) throw new Error('dbd.tricky.lol answered in a format this version does not understand');
  return list;
}

/** `cache` is a store with { lists }. The answer takes a kind and the names something goes by, and gives { blocks, more } or null. */
function createSpareTexts({ fetch, cache, now = Date.now }) {
  const asking = new Map();
  async function ask(kind) {
    const response = await fetch(API + LISTS[kind], { signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) throw new Error(`error ${response.status}`);
    const list = textsIn(await response.json());
    cache.update({ lists: { ...cache.get().lists, [kind]: { time: now(), list } } });
  }
  return async (kind, names) => {
    if (!Object.hasOwn(LISTS, kind)) return null;
    const old = cache.get().lists[kind];
    if (!old || now() - old.time >= KEEP) {
      if (!asking.has(kind)) asking.set(kind, ask(kind).finally(() => asking.delete(kind)));
      try { await asking.get(kind); } catch { /* An older list beats none. */ }
    }
    const list = cache.get().lists[kind]?.list || [];
    const find = (name) => list.find(([n]) => bare(n) === bare(name));
    const close = (name) => { const same = sameName(name, list.map(([n]) => n)); return same && find(same); };
    const found = names.map(find).find(Boolean) || names.map(close).find(Boolean);
    const blocks = found ? toBlocks(found[1]) : [];
    return blocks.length ? trim(blocks) : null;
  };
}

module.exports = { createSpareTexts, textOf, textsIn };

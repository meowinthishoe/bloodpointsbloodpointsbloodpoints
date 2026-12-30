'use strict';
// Which Rift Pass is open, and until when. That comes from the wiki's table of them and
// is kept for a day. How far you are is up to you, or to the reader in riftScreen.js.
const { WIKI, eventTime } = require('./week');

const KEEP = 24 * 60 * 60 * 1000;
const KEEP_NONE = 60 * 60 * 1000; // while no pass is open, or the wiki didn't answer: the next one can be listed any moment
const TIMEOUT = 15 * 1000;
const ENDLESS_TIER = 101; // what the game shows as ∞, after tier 100: it repeats until the pass ends

/** The passes in the wiki's table: [{ id, name, from, until }]. `until` is null while it isn't known. */
function fromWiki(answer) {
  const text = String(answer?.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content);
  const [, table] = text.match(/\bp\.rifts\s*=\s*\{([\s\S]*?)\n\}/) || [];
  const found = [...String(table).matchAll(/\{\s*id\s*=\s*(\d+)\s*,\s*name\s*=\s*"([^"\n]{1,60})"\s*,[^\n}]*?\brDate\s*=\s*"(\d\d\.\d\d\.\d{4})"(?:[^\n}]*?\beDate\s*=\s*"(\d\d\.\d\d\.\d{4})")?/g)];
  if (!found.length) throw new Error('The wiki answered in a format this version does not understand');
  return found.map(([, id, name, from, until]) => ({ id: Number(id), name, from: eventTime(from), until: until ? eventTime(until) : null }));
}

/** The pass that is open, or null, and since when a tier counts for it: one from an earlier pass says nothing. */
function openAt(passes, now) {
  const begun = passes.filter((p) => p.from <= now).sort((a, b) => b.from - a.from);
  const [latest] = begun;
  if (!latest) return { pass: null, since: 0 };
  const isOver = latest.until !== null && latest.until <= now;
  return isOver ? { pass: null, since: latest.until } : { pass: latest, since: latest.from };
}

/** `cache` is a store with { rift }. */
function createRift({ fetch, cache, now = Date.now }) {
  let asking = null;
  let tried = 0; // when the wiki last didn't answer
  const passes = () => cache.get().rift?.passes || [];
  async function ask() {
    const response = await fetch(WIKI, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) throw new Error(`error ${response.status}`);
    cache.update({ rift: { time: now(), passes: fromWiki(await response.json()) } });
  }
  return {
    /** { pass, since, isKnown }, from what the wiki said last. */
    current: () => ({ ...openAt(passes(), now()), isKnown: passes().length > 0 }),
    /** Asks the wiki when that is due. Never rejects: an older answer beats none. */
    async refresh() {
      const keep = openAt(passes(), now()).pass ? KEEP : KEEP_NONE;
      if (now() - (cache.get().rift?.time || 0) < keep || now() - tried < KEEP_NONE / 2) return;
      asking ||= ask().then(() => { tried = 0; }, () => { tried = now(); }).finally(() => { asking = null; });
      await asking;
    },
  };
}

/** Whether it is a tier as the game shows it: the one you are working on. */
const isTier = (n) => Number.isInteger(n) && n >= 1 && n <= ENDLESS_TIER;

module.exports = { ENDLESS_TIER, createRift, fromWiki, isTier, openAt };

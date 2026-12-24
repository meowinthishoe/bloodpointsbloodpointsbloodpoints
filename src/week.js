'use strict';
// What is on in the game: the perks in the Shrine of Secrets and the events. It
// comes from dbd.tricky.lol, a fan site, and is kept for a few hours.
const { bare, sameName } = require('./wiki');

const API = 'https://dbd.tricky.lol/api/';
const KEEP = 6 * 60 * 60 * 1000;
const TIMEOUT = 15 * 1000;

const isText = (t) => typeof t === 'string' && t.trim().length > 0 && t.length < 100;
const isTime = (t) => Number.isFinite(t) && t > 0;

/**
 * The site's answers as { shrine: { until, perks: [{ name, character }] }, events:
 * [{ name, from, until, times }] }. `times` is what bloodpoints are multiplied by, or
 * null. Events that are over, or that the site has no name for, are left out.
 * `named` is every event with a name, also those from years ago: [{ name, from, until }].
 */
function fromSite(shrine, events, now) {
  const perks = Array.isArray(shrine?.perks) ? shrine.perks.filter((p) => isText(p?.name)) : [];
  if (!perks.length || !isTime(shrine.end) || !Array.isArray(events)) throw new Error('dbd.tricky.lol answered in a format this version does not understand');
  const known = events.filter((e) => isText(e?.name) && isTime(e.start) && isTime(e.end)).map((e) => ({ name: e.name.trim(), from: e.start * 1000, until: e.end * 1000, times: e.multiplier > 1 ? e.multiplier : null }));
  return {
    shrine: { until: shrine.end * 1000, perks: perks.map((p) => ({ name: p.name, character: isText(p.character) ? p.character : null })) },
    events: known.filter((e) => e.until > now),
    named: known.map(({ times, ...e }) => e),
  };
}

/** What is on at this moment. `shrine` is null when it has changed since. */
const onNow = ({ shrine, events }, now) => ({
  shrine: shrine.until > now ? shrine : null,
  events: events.filter((e) => e.from <= now && e.until > now).sort((a, b) => a.until - b.until),
});

/** The shrine's perks with the app's names and pictures. `known` is [{ name, role, image, former }]. */
function withKnown(perks, known) {
  const names = known.map((p) => p.name);
  const find = (name) => known.find((p) => bare(p.name) === bare(name) || (p.former && bare(p.former) === bare(name))) || known.find((p) => p.name === sameName(name, names));
  return perks.map(({ name, character }) => {
    const found = find(name);
    return { name: found?.name || name, image: found?.image || null, character };
  });
}

/**
 * `cache` is a store with { week }. `now` gives what onNow does, or null when the site
 * can't tell. `events` gives every event with a name, or null when it was never told.
 */
function createWeek({ fetch, cache, now = Date.now }) {
  let asking = null;
  async function get(address) {
    const response = await fetch(API + address, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) throw new Error(`error ${response.status}`);
    return response.json();
  }
  async function ask() {
    const week = { time: now(), ...fromSite(...await Promise.all([get('shrine?includeperkinfo=1'), get('events')]), now()) };
    cache.update({ week });
  }
  async function refresh() {
    const old = cache.get().week;
    if (!old?.named || now() - old.time >= KEEP || old.shrine.until <= now()) {
      asking ||= ask().finally(() => { asking = null; });
      try { await asking; } catch { /* An older answer beats none. */ }
    }
    return cache.get().week;
  }
  return {
    async now() {
      const week = await refresh();
      const on = week && onNow(week, now());
      return on && (on.shrine || on.events.length) ? on : null;
    },
    events: async () => (await refresh())?.named || null,
  };
}

module.exports = { createWeek, fromSite, onNow, withKnown };

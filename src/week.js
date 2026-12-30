'use strict';
// What is on in the game: the perks in the Shrine of Secrets and the events. It
// comes from dbd.tricky.lol, a fan site, and is kept for a few hours. That site can
// miss a bloodpoint event, such as a Blood Feast, so the wiki's list of those is added.
const { bare, sameName } = require('./wiki');

const API = 'https://dbd.tricky.lol/api/';
const WIKI = `https://deadbydaylight.wiki.gg/api.php?${new URLSearchParams({ action: 'query', prop: 'revisions', titles: 'Module:Datatable', rvprop: 'content', rvslots: 'main', format: 'json', formatversion: '2' })}`;
const KEEP = 6 * 60 * 60 * 1000;
const KEEP_PART = 60 * 60 * 1000; // when the wiki didn't answer
const TIMEOUT = 15 * 1000;

const isText = (t) => typeof t === 'string' && t.trim().length > 0 && t.length < 100;
const isTime = (t) => Number.isFinite(t) && t > 0;

/** A day of the wiki, "22.12.2026", at 11 in the morning in New York: when these events start and end. */
function eventTime(text) {
  const [day, month, year] = text.split('.').map(Number);
  const hourThere = (time) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(time));
  const early = Date.UTC(year, month - 1, day, 15);
  return hourThere(early) === 11 ? early : early + 60 * 60 * 1000; // summer or winter time
}

const KINDS = { rush: { name: 'BLOODRUSH!', times: 1.5 }, hunt: { name: 'BLOODHUNT!', times: 2 }, feast: { name: 'BLOODFEAST!', times: 3 } };
/** The bloodpoint events in the wiki's table, named like dbd.tricky.lol does: [{ name, from, until, times }]. */
function fromWiki(answer) {
  const text = answer?.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content;
  const found = [...String(text).matchAll(/rDate\s*=\s*"(\d\d\.\d\d\.\d{4})"\s*,\s*eDate\s*=\s*"(\d\d\.\d\d\.\d{4})"\s*,\s*name\s*=\s*"[^"\n]*\bblood ?(rush|hunt|feast)\b[^"\n]*"/gi)];
  if (!found.length) throw new Error('The wiki answered in a format this version does not understand');
  return found.map(([, from, until, kind]) => ({ ...KINDS[kind.toLowerCase()], from: eventTime(from), until: eventTime(until) })).filter((e) => e.until > e.from);
}

/**
 * The site's answers as { shrine: { until, perks: [{ name, character }] }, events:
 * [{ name, from, until, times }] }. `times` is what bloodpoints are multiplied by, or
 * null. Events that are over, or that the site has no name for, are left out.
 * `named` is every event with a name, also those from years ago: [{ name, from, until }].
 * `extra` are the wiki's bloodpoint events. One that overlaps with one of the site is the same.
 */
function fromSite(shrine, events, now, extra = []) {
  const perks = Array.isArray(shrine?.perks) ? shrine.perks.filter((p) => isText(p?.name)) : [];
  if (!perks.length || !isTime(shrine.end) || !Array.isArray(events)) throw new Error('dbd.tricky.lol answered in a format this version does not understand');
  const listed = events.filter((e) => isText(e?.name) && isTime(e.start) && isTime(e.end)).map((e) => ({ name: e.name.trim(), from: e.start * 1000, until: e.end * 1000, times: e.multiplier > 1 ? e.multiplier : null }));
  const paying = listed.filter((e) => e.times);
  const known = [...listed, ...extra.filter((e) => !paying.some((p) => p.from < e.until && e.from < p.until))];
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
    const response = await fetch(address, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) throw new Error(`error ${response.status}`);
    return response.json();
  }
  async function ask() {
    // Without the wiki the rest still counts, with what it said before.
    const wiki = get(WIKI).then(fromWiki).catch(() => null);
    const [shrine, events] = await Promise.all([get(`${API}shrine?includeperkinfo=1`), get(`${API}events`)]);
    const extra = await wiki;
    const known = extra || cache.get().week?.extra || [];
    const week = { time: now(), ...fromSite(shrine, events, now(), known), extra: known, keep: extra ? KEEP : KEEP_PART };
    cache.update({ week });
  }
  async function refresh() {
    const old = cache.get().week;
    if (!old?.extra || now() - old.time >= old.keep || old.shrine.until <= now()) {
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

module.exports = { WIKI, createWeek, eventTime, fromSite, fromWiki, onNow, withKnown };

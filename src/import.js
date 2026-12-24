'use strict';
// Reads match history brought in by hand, as one of:
//  - a backup saved by this app
//  - the stats site's own response (JSON list)
//  - the stats site's page cache (sessionStorage REACT_QUERY_OFFLINE_CACHE)
//  - the Match History page copied as text while the DBD Detailed Match History
//    userscript is running in the browser
const { fromResponse, share } = require('./matches');
const { isHistory } = require('./siteStats');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "Dec 19, 8:53 PM - Custom Match<tab>Obj Brut": the first line of each game.
// The site's styling can turn it into capitals.
const HEADER = new RegExp(`(${MONTHS.join('|')})\\s(\\d{1,2}),\\s(\\d{1,2}):(\\d{2})\\s(AM|PM)(\\s-\\sCustom Match)?\\s*Obj Brut`, 'gi');
// Four category scores, bloodpoints, match length. Thousands separators vary by language.
const N = "(\\d[\\d.,'’\\u00a0\\u202f]*)";
const ROW = new RegExp(`${N}\\t\\s*${N}\\t\\s*${N}\\t\\s*${N}\\t\\s*${N}\\t\\s*(\\d+:\\d{2}|-)`, 'g');

const digits = (s) => Number(s.replace(/\D/g, ''));

/** The page leaves the year out; its games are recent, so it is the latest one not in the future. */
function startTime([, month, day, hour, minute, half], now) {
  const h = (Number(hour) % 12) + (half.toUpperCase() === 'PM' ? 12 : 0);
  const index = MONTHS.findIndex((m) => m.toLowerCase() === month.toLowerCase());
  const at = (year) => new Date(year, index, Number(day), h, Number(minute)).getTime();
  const year = new Date(now).getFullYear();
  return at(year) <= now + 86400000 ? at(year) : at(year - 1);
}

function fromText(text, now) {
  const headers = [...text.matchAll(HEADER)];
  if (!headers.length) throw new Error('No games found in what you pasted.');
  return headers.map((header, i) => {
    const block = text.slice(header.index + header[0].length, headers[i + 1]?.index);
    const rows = [...block.matchAll(ROW)];
    if (!rows.length) throw new Error(`Could not read the game from ${header[0].split(/\s*Obj/i)[0]}. Copy the whole page and try again.`);
    // The script always lists you first, then the other players if the game is expanded.
    const [, a, b, c, d, points, length] = rows[0];
    const last = rows[rows.length - 1];
    const map = block.slice(last.index + last[0].length).split('\n').map((l) => l.trim()).find(Boolean);
    const [min, sec] = length === '-' ? [0, 0] : length.split(':').map(Number);
    const time = startTime(header, now);
    // The script prints 0 both for a real 0 and for a missing value.
    const bloodpoints = digits(points) || null;
    return {
      id: `~${time}`,
      time,
      approx: true, // to the minute; replaced when the same game is synced
      map: map && map !== 'Unknown Map' ? map : null,
      custom: Boolean(header[6]),
      bloodpoints,
      me: {
        role: null, character: null, status: null, bloodpoints,
        seconds: min * 60 + sec || null,
        scores: [a, b, c, d].map((s) => ({ name: null, value: digits(s) })),
        perks: [], offering: null, power: null, addOns: [],
      },
      others: [],
    };
  });
}

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isText = (v) => v === null || v === undefined || typeof v === 'string';
const isItem = (it) => it === null || it === undefined || (typeof it === 'object' && isText(it.name) && isText(it.image));
const isPlayer = (p) => Boolean(p) && ['scores', 'perks', 'addOns'].every((k) => Array.isArray(p[k]))
  && p.scores.every(Boolean) && [...p.perks, ...p.addOns, p.character, p.status, p.offering, p.power].every(isItem)
  && (p.seconds === null || isNumber(p.seconds));
const isGame = (m) => Boolean(m) && typeof m.id === 'string' && isNumber(m.time) && Math.abs(m.time) < 8e15
  && isText(m.map) && isText(m.mapImage) && isText(m.note)
  && (m.events === undefined || (Array.isArray(m.events) && m.events.every((name) => typeof name === 'string')))
  && (m.bloodpoints === null || isNumber(m.bloodpoints))
  && isPlayer(m.me) && Array.isArray(m.others) && m.others.every(isPlayer);

/** The games, gaps, balances and statistics over time of a backup, or null when `data` isn't one. All or nothing, so a damaged file can't do harm. */
function fromBackup(data) {
  if (!Array.isArray(data?.matches)) return null;
  const gaps = data.gaps || [];
  const balances = data.balances || []; // older backups have none
  const history = data.history || {}; // nor this
  if (!data.matches.every(isGame) || !Array.isArray(gaps) || !gaps.every((g) => isNumber(g?.from) && isNumber(g?.to))
    || !Array.isArray(balances) || !balances.every((b) => isNumber(b?.time) && isNumber(b?.value)) || !isHistory(history)) {
    throw new Error('This backup is damaged, so nothing was imported.');
  }
  if (!data.matches.length) throw new Error('This backup has no games in it.');
  return { matches: data.matches.map(share), gaps, balances, history };
}

/** Returns a list of games, or { matches, gaps, balances, history } for a backup. */
function parseImport(text, now = Date.now()) {
  const trimmed = String(text).trim();
  if (!/^[[{]/.test(trimmed)) return fromText(trimmed, now);
  let data;
  try {
    data = JSON.parse(trimmed);
  } catch {
    throw new Error('That looks cut off. Copy all of it and try again.');
  }
  const backup = fromBackup(data);
  if (backup) return backup;
  const queries = data?.clientState?.queries;
  if (Array.isArray(queries)) {
    // The rest of this cache, which includes a sign-in token, is dropped here.
    data = queries.filter((q) => q?.queryKey?.[0] === 'stats.match-history').flatMap((q) => q.state?.data || []);
    if (!data.length) throw new Error('No match history in there yet. Open Match History on the stats site first, then copy again.');
  }
  return fromResponse(data);
}

module.exports = { parseImport };

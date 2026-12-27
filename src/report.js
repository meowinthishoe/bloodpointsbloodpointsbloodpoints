'use strict';
// Sends a report about a problem to the maker of the app, only for who turned that on.
// It goes through a site of theirs: the link of the Discord channel it ends up in is
// only there, because whoever has that link can post in the channel.
const ADDRESS = 'https://www.ibemeowing.xyz/api/surf?report=app';
const TIMEOUT = 20 * 1000;
const APP = 'bloodpoint tracker app'; // what the report starts with
const MOST_TEXT = 300; // the site cuts off what is longer
const LONGEST = 160;
const PERIODS = [20, 10, 5]; // minutes of the log, as long as they fit
const MOST_LINES = 40; // what fits in one message on Discord, with the letters below
const MOST_LETTERS = 1400;
const OLDER = 10; // lines when nothing happened for longer than that

/** The latest of the log that fits: { lines, says }, where `says` is what part it is. The day is only there when that isn't clear. */
function latest(log, now, room) {
  const all = log.split('\n').map((l) => l.match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)\.\d+ +(.*)$/)).filter(Boolean)
    .map(([, day, time, text]) => ({ time: new Date(`${day}T${time}`).getTime(), day, line: `${time} ${text}`.slice(0, LONGEST) }));
  const fits = (lines) => lines.length <= MOST_LINES && lines.join('\n').length <= room;
  const within = (minutes) => all.filter((l) => now - l.time <= minutes * 60 * 1000).map((l) => l.line);
  if (!within(PERIODS[0]).length) return { lines: all.slice(-OLDER).map((l) => `${l.day.slice(5)} ${l.line}`), says: `nothing in the last ${PERIODS[0]} min` };
  for (const minutes of PERIODS) if (fits(within(minutes))) return { lines: within(minutes), says: `last ${minutes} min` };
  const lines = within(PERIODS.at(-1));
  while (!fits(lines)) lines.shift();
  return { lines, says: `last ${PERIODS.at(-1)} min, not all` };
}

/** `about` is a line on the settings and the screen, `log` the text of the log. Resolves to what went wrong, or null. */
async function sendReport({ fetch, what, version, os, about, log, now = Date.now() }) {
  const { lines, says } = latest(log, now, MOST_LETTERS - LONGEST - 1);
  const body = {
    app: APP, what: what.trim().slice(0, MOST_TEXT) || 'no message', version, os,
    log: [...lines, `${says}. ${about}`.slice(0, LONGEST)],
  };
  try {
    const response = await fetch(ADDRESS, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT) });
    const answer = await response.json().catch(() => null);
    if (response.ok && answer?.sent === true) return null;
    return typeof answer?.error === 'string' ? answer.error.slice(0, 200) : `The site answered with error ${response.status}.`;
  } catch {
    return 'The report could not be sent. Are you online?';
  }
}

module.exports = { sendReport, MOST_TEXT };

'use strict';
// Sends a report about a problem to the maker of the app, only for who turned that on.
// It goes through a site of theirs: the link of the Discord channel it ends up in is
// only there, because whoever has that link can post in the channel.
const ADDRESS = 'https://www.ibemeowing.xyz/api/surf?report=app';
const TIMEOUT = 20 * 1000;
const APP = 'bloodpoint tracker app'; // what the report starts with
const MOST_TEXT = 300; // the site cuts off what is longer
const MOST_LINES = 24;
const LONGEST = 160;

/** `about` is a line on the settings and the screen, `log` the text of the log. Resolves to what went wrong, or null. */
async function sendReport({ fetch, what, version, os, about, log }) {
  const lines = log.split('\n').filter(Boolean).slice(-MOST_LINES).map((l) => l.replace(/^\d{4}-/, '')); // The year says nothing.
  const body = {
    app: APP, what: what.trim().slice(0, MOST_TEXT) || 'no message', version, os,
    log: [...lines, about].map((l) => l.slice(0, LONGEST)), // The oldest lines go when it is too long, so this one is last.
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

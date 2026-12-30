'use strict';
// Posts what a session was worth, or a picture of a new prestige, to a Discord webhook of your own.
const { lasted } = require('./session');

const TIMEOUT = 15 * 1000;
const PICTURE_TIMEOUT = 2 * 60 * 1000; // a few MB, over a slow line
const MOST_WAITING = 10; // messages kept while you're offline

/** The address of a webhook as Discord gives it, or null when it is something else. */
function webhookOf(text) {
  const found = String(text).trim().match(/^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/(\d{15,22})\/([\w-]{30,120})(?:\?thread_id=(\d{15,22}))?$/);
  return found && `https://discord.com/api/webhooks/${found[1]}/${found[2]}${found[3] ? `?thread_id=${found[3]}` : ''}`;
}

const whole = new Intl.NumberFormat('en-US');
const one = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

/** The message about a session, as Stats.sessionDetails gives it, and what you did that day. What isn't known is left out. `account` is its nickname when you track more than one. */
function sessionMessage({ matches, total, average, perHour, best, escapes, kills, roles, today, end, ms, account }) {
  const field = (name, value) => value && { name, value, inline: true };
  const number = (n) => (Number.isFinite(n) ? whole.format(Math.round(n)) : null);
  const bestWho = best?.me.character?.name;
  return {
    username: 'Bloodpoint Tracker',
    allowed_mentions: { parse: [] },
    embeds: [{
      title: `Your Dead by Daylight session${account ? ` on ${account}` : ''}`,
      color: 0xb3122b,
      fields: [
        field('Played for', ms >= 60 * 1000 && lasted(ms)),
        field('Games', whole.format(matches) + (roles.length > 1 ? ` (${roles.map((r) => `${r.matches} ${r.role}`).join(', ')})` : '')),
        field('Bloodpoints', number(total)),
        field('BP per hour', number(perHour)),
        field('Average per game', matches > 1 && number(average)),
        field('Best game', matches > 1 && best && number(best.bloodpoints) + (bestWho ? ` as ${bestWho}` : '')),
        field('Escaped', escapes.of > 0 && `${Math.round(escapes.rate * escapes.of)} of ${escapes.of}`),
        field('Kills per game', kills.of > 0 && one.format(kills.average)),
        field('Today', today.matches > matches && `${number(today.total) || '?'} in ${whole.format(today.matches)} games`),
      ].filter(Boolean),
      timestamp: new Date(end).toISOString(),
    }],
  };
}

/** What to say about a new prestige, or '' for nothing. `number` and `name` are null when they couldn't be read. */
function prestigeText({ number = null, name = null }, { showName, showLevel }) {
  if (showName && name) return showLevel && number !== null ? `${name} is now Prestige ${number}` : `${name} reached a new prestige`;
  if (!showLevel) return '';
  return number === null ? 'New prestige' : `Prestige ${number}`;
}

/** The message with the picture of a new prestige. */
function prestigeMessage({ file, ...found }, shows) {
  const content = prestigeText(found, shows);
  return { username: 'Bloodpoint Tracker', allowed_mentions: { parse: [] }, ...(content && { content }), file };
}

/** What to give `fetch` for a message. One with a `file`, as { name, type, data }, goes as a form. */
function requestOf({ file, ...message }) {
  if (!file) return { headers: { 'content-type': 'application/json' }, body: JSON.stringify(message), signal: AbortSignal.timeout(TIMEOUT) };
  const body = new FormData();
  body.append('payload_json', JSON.stringify(message));
  body.append('files[0]', new Blob([file.data], { type: file.type }), file.name);
  return { body, signal: AbortSignal.timeout(PICTURE_TIMEOUT) };
}

/**
 * `cache` is a store with { webhook, unsent }. A message that can't be sent now is
 * kept and tried again. `onChange` hears that `problem()` may be different.
 */
function createWebhook({ fetch, cache, onChange = () => {} }) {
  let problem = null;
  let queue = Promise.resolve();

  /** Resolves to null when it arrived, else { message, final }: `final` when trying again is no use. */
  async function post(body) {
    const { webhook } = cache.get();
    if (!webhook) return { message: 'Paste a webhook link first.', final: true };
    try {
      const response = await fetch(webhook, { method: 'POST', ...requestOf(body) });
      if (response.ok) return null;
      if ([401, 403, 404].includes(response.status)) return { message: 'Discord does not know this webhook any more. Make a new one and paste its link.', final: true };
      return { message: `Discord answered with error ${response.status}.`, final: [400, 413].includes(response.status) };
    } catch {
      return { message: 'Discord could not be reached.', final: false };
    }
  }

  async function empty() {
    while (cache.get().unsent.length) {
      const [first] = cache.get().unsent;
      const failed = await post(first);
      problem = failed?.message || null;
      if (failed && !failed.final) break;
      cache.update({ unsent: cache.get().unsent.filter((m) => m !== first) });
    }
    onChange();
  }
  const retry = () => {
    queue = queue.then(empty).catch(() => {});
    return queue;
  };

  return {
    problem: () => problem,
    retry,
    send(body) {
      cache.update({ unsent: [...cache.get().unsent, body].slice(-MOST_WAITING) });
      return retry();
    },
    /** Sends right away or not at all. Resolves to what went wrong, or null. */
    async test(body) {
      problem = (await post(body))?.message || null;
      onChange();
      return problem;
    },
    /** Saves a new link. Returns whether it is one. */
    set(text) {
      const webhook = webhookOf(text);
      if (!webhook) return false;
      cache.update({ webhook, unsent: [] });
      problem = null;
      onChange();
      return true;
    },
    /** Drops what is still waiting to be sent. */
    forget() { cache.update({ unsent: [] }); },
    remove() {
      cache.update({ webhook: null, unsent: [] });
      problem = null;
      onChange();
    },
  };
}

module.exports = { createWebhook, prestigeMessage, prestigeText, sessionMessage, webhookOf };

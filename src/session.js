'use strict';
// Notices when you stop playing, and puts what you did into words.

const CLOSED = 5 * 60 * 1000; // the game has to be gone this long, so a restart or a crash doesn't count

const SAVE_EVERY = 60 * 1000;

/**
 * Follows whether the game is open. Calls `onStopped` with when you began and when
 * the game was last open, once per sitting. `keep` remembers a sitting that is going
 * on as { since, until }, so it also ends when the app or the computer went off first.
 * When one ends it gets null, and what ended beside it.
 */
function createSitting(onStopped, keep = { get: () => null, set: () => {} }) {
  const left = keep.get();
  let began = left?.since ?? null;
  let last = left?.until ?? 0;
  let saved = last;
  let restored = began !== null; // nothing was seen yet since the app started
  const save = (sitting, ended) => {
    saved = last;
    keep.set(sitting, ended);
  };
  const end = () => {
    const since = began;
    began = null;
    save(null, { since, until: last });
    onStopped(since, last);
  };
  return {
    since: () => began,
    see(open, time) {
      // When the app was off for longer, the game that is open now is another sitting.
      if (began !== null && (!open || restored) && time - last >= CLOSED) end();
      restored = false;
      if (!open) return;
      const isNew = began === null;
      began = began ?? time;
      last = time;
      if (isNew || time - saved >= SAVE_EVERY) save({ since: began, until: last });
    },
    forget() {
      if (began === null) return;
      began = null;
      save(null);
    },
  };
}

const whole = new Intl.NumberFormat();

function lasted(ms) {
  const minutes = Math.round(ms / 60000);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** How long something still goes on, like the game says it: "26d 20h", and in its last day "5h 12m". */
function lasting(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  const hours = Math.floor(minutes / 60);
  return hours >= 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : `${hours}h ${minutes % 60}m`;
}

/** "7 games, 412,000 BP, 2h 10m, best game 91,000" for what Stats.lastSession gives. */
function sessionText({ matches, total, ms, best }) {
  return [
    `${whole.format(matches)} ${matches === 1 ? 'game' : 'games'}`,
    total === null ? null : `${whole.format(total)} BP`,
    ms === null ? null : lasted(ms),
    matches > 1 && best ? `best game ${whole.format(best.bloodpoints)}` : null,
  ].filter(Boolean).join(', ');
}

/** The title and text of a message about milestones, as Stats.milestones gives them. */
function milestoneText(list) {
  const count = (m) => `${whole.format(m.reached)} ${m.key === 'bloodpoints' ? 'bloodpoints' : 'games'}`;
  const [first] = list;
  const line = (m) => (m.key === 'bloodpoints' ? `You have earned ${count(m)}.` : m.name ? `You have played ${count(m)} as ${m.name}.` : `You have played ${count(m)}.`);
  return [`Milestone: ${count(first)}${first.name ? ` as ${first.name}` : ''}`, list.slice(0, 3).map(line).join('\n')];
}

module.exports = { createSitting, lasted, lasting, milestoneText, sessionText };

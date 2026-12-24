'use strict';
// Notices when you stop playing, and puts what you did into words.

const CLOSED = 5 * 60 * 1000; // the game has to be gone this long, so a restart or a crash doesn't count

/** Follows whether the game is open. Calls `onStopped` with the time you began, once per sitting. */
function createSitting(onStopped) {
  let began = null;
  let last = 0;
  return {
    see(open, time) {
      if (open) {
        began = began ?? time;
        last = time;
      } else if (began !== null && time - last >= CLOSED) {
        const since = began;
        began = null;
        onStopped(since);
      }
    },
    forget() { began = null; },
  };
}

const whole = new Intl.NumberFormat();

function lasted(ms) {
  const minutes = Math.round(ms / 60000);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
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

module.exports = { createSitting, milestoneText, sessionText };

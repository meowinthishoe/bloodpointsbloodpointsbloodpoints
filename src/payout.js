'use strict';
// Turns a stream of screen readings into games.
//
// The scoreboard score leaves out offerings and event bonuses. What the game
// really paid is how much the balance rose: the last balance seen before the
// match (it is hidden during play) against the balance once the match is over.

const MATCH_GAP = 90 * 1000; // balance hidden at least this long: a match was played
const LATE_PAYOUT = 2 * 60 * 1000; // how long after the scoreboard a payout may still land
const SAME_GAME = 60 * 60 * 1000; // the same score seen again within this is the same game
const MAX_PAYOUT = 1000000;

/** `onBalance` hears of each balance that differs from the one before. */
function createPayout(onGame, onBalance = () => {}) {
  let lastRead = {};
  let balance = null; // latest confirmed { value, time }
  let before = null; // balance before the latest match
  let game = null;

  /** A value counts once two screens in a row show it. */
  const confirm = (key, value) => {
    const same = value !== null && lastRead[key] === value;
    lastRead[key] = value;
    return same ? value : null;
  };

  const measure = () => {
    if (before === null || balance === null) return;
    // Still the balance from before the match, so its rise is what the match before that paid.
    if (game.seen - balance.time >= MATCH_GAP) return;
    // A round million means the balance hit the game's cap, so the rise falls short.
    if (balance.value % 1000000 === 0) return;
    const paid = balance.value - before;
    if (paid >= game.score && paid > 0 && paid <= MAX_PAYOUT && paid !== game.paid) {
      game.paid = paid;
      onGame({ ...game });
    }
  };

  return {
    see({ time, score, killer, balance: shown }) {
      const value = confirm('balance', shown);
      if (value !== null) {
        if (balance === null) before = null;
        else if (time - balance.time >= MATCH_GAP) before = balance.value;
        if (balance?.value !== value) onBalance({ time, value });
        balance = { value, time };
      }
      const points = confirm('score', score);
      if (points !== null) {
        if (game && game.score === points && time - game.seen < SAME_GAME) {
          game.seen = time;
        } else {
          game = { time, seen: time, score: points, killer, paid: null };
          onGame({ ...game });
        }
        measure();
      } else if (game && game.paid === null && value !== null && time - game.seen < LATE_PAYOUT) {
        measure();
      }
    },
  };
}

module.exports = { createPayout };

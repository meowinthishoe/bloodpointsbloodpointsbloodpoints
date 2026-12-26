'use strict';
// What your Discord profile says while you play: works out where in the game you
// are, and puts that and your numbers into words.
const { SITES } = require('./pictures');

// What it can show, in this order. The last ones are off until you turn them on.
const PARTS = ['phase', 'game', 'session', 'time', 'perHour', 'today', 'last', 'escaped', 'escapes', 'killerWins', 'goal', 'character', 'event'];
// These need the results of the stats site.
const RESULT_PARTS = ['escaped', 'escapes', 'killerWins'];
const PARTIES = [1, 2, 3, 4];
const DEFAULT_PARTS = ['phase', 'game', 'session', 'time'];
const GAME = 'Dead by Daylight';
// The logos to choose from. Discord loads them from the repository, so they have to stay there.
const FILES = 'https://raw.githubusercontent.com/meowinthishoe/bloodpointsbloodpointsbloodpoints/HEAD/build/';
const LOGOS = {
  game: { image: `${FILES}discord.png`, text: GAME },
  app: { image: `${FILES}icon.png`, text: 'Bloodpoint Tracker' },
};
const LONGEST = 128; // letters Discord takes in a line

const GLANCE = 10 * 1000; // the balance can be unreadable for a look or two, such as under a pop-up
const LOADING = 90 * 1000; // as long as payout.js needs to call it a match

/**
 * Follows where you are. The balance is on screen in the menus and the lobby, and
 * gone from the moment a match loads until its scoreboard. So without either it is
 * loading at first, and a match after a while. Says nothing until it saw one of them.
 */
function createPhase() {
  let last = null; // { at, time } of the last look that showed the balance or the scoreboard
  let began = null; // when the latest match began to load
  return {
    see({ time, board, balance }) {
      if (!board && balance === null) return;
      if (last && time - last.time >= LOADING) began = last.time;
      last = { at: board ? 'board' : 'lobby', time };
    },
    forget() {
      last = null;
      began = null;
    },
    /** { at, began }: `at` is 'lobby', 'loading', 'match', 'board' or null. */
    now(time) {
      if (!last) return { at: null, began };
      const gone = time - last.time;
      if (gone < GLANCE) return { at: last.at, began };
      return gone < LOADING ? { at: last.at === 'board' ? 'board' : 'loading', began } : { at: 'match', began: last.time };
    },
  };
}

const whole = new Intl.NumberFormat('en-US');
const bp = (n) => `${whole.format(Math.round(n))} BP`;
const line = (text) => (text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text);

const WHERE = {
  lobby: ['In the lobby', (n) => `In the lobby, game ${n} is next`],
  loading: ['Loading in', (n) => `Loading into game ${n}`],
  match: ['In a match', (n) => `In game ${n}`],
  board: ['On the scoreboard', (n) => `Game ${n} just ended`],
};
const GOALS = { day: "today's goal", week: 'the weekly goal', once: 'my goal' };

/** Which game of the session you are on. On the scoreboard that game can be saved already. */
function gameNumber({ at, began }, session) {
  if (!session) return 1;
  const counted = at === 'board' && (began === null || session.end >= began);
  return Math.max(1, session.matches + (counted ? 0 : 1));
}

/**
 * What Discord is told, for the parts in `shows`. `phase` is as createPhase gives
 * it, `since` when you began to play, `session` and `today` as in stats.js, `last`
 * the last game, `goal` the first unfinished one, `character` the last you are known
 * to have played, and `event` the name of what is on. `escaped` is how many survivors
 * did in the last game, `streaks` as Stats.winStreaks gives them, and `party` how many
 * you said you are. Those can be null.
 * `logo` is one of LOGOS.
 */
function activityOf({ phase, since, session, today, last, goal, character, event, escaped, streaks, party }, shows, logo = 'game') {
  const on = (part) => shows.includes(part);
  const where = on('phase') && WHERE[phase.at];
  const number = on('game') ? gameNumber(phase, session) : null;
  const details = where ? (number ? where[1](number) : where[0]) : number && `Game ${number}`;
  const state = [
    party && (party === 1 ? 'Solo' : `Party of ${party}`),
    on('session') && `${bp(session?.total || 0)} this session`,
    on('perHour') && session?.perHour && `${bp(session.perHour)} per hour`,
    on('today') && `${bp(today?.total || 0)} today`,
    on('last') && Number.isFinite(last?.bloodpoints) && `last game ${bp(last.bloodpoints)}`,
    on('escaped') && Number.isFinite(escaped) && `${escaped} of 4 escaped last game`,
    on('escapes') && streaks?.survivor > 0 && `escape streak: ${streaks.survivor}`,
    on('killerWins') && streaks?.killer > 0 && `killer win streak: ${streaks.killer}`,
    on('goal') && goal && `${Math.floor((goal.done / goal.target) * 100)}% of ${GOALS[goal.kind]}`,
    on('event') && event,
  ].filter(Boolean).join(' · ');
  const picture = on('character') && character?.image && new URL(character.image, `${SITES.site}/`).href;
  return {
    name: GAME,
    type: 0, // "Playing"
    ...(details && { details: line(details) }),
    ...(state && { state: line(state) }),
    ...(on('time') && since && { timestamps: { start: since } }),
    assets: picture
      ? { large_image: picture, large_text: line(`Last played: ${character.name}`), small_image: LOGOS[logo].image, small_text: LOGOS[logo].text }
      : { large_image: LOGOS[logo].image, large_text: LOGOS[logo].text },
  };
}

module.exports = { DEFAULT_PARTS, LOGOS, PARTIES, PARTS, RESULT_PARTS, activityOf, createPhase };

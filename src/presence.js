'use strict';
// What your Discord profile says while you play: works out where in the game you
// are, and puts that and your numbers into words.
const { randomUUID } = require('node:crypto');
const { SITES } = require('./pictures');

// What it can show, in this order. The last ones are off until you turn them on.
const PARTS = ['phase', 'game', 'group', 'map', 'session', 'time', 'perHour', 'today', 'last', 'escaped', 'escapes', 'killerWins', 'goal', 'character', 'event'];
// These need the results of the stats site.
const RESULT_PARTS = ['escaped', 'escapes', 'killerWins'];
const PARTIES = [1, 2, 3, 4];
const GROUP = randomUUID(); // Discord wants a name for it. Nobody else has this one, so it never puts you together with others.
const DEFAULT_PARTS = ['phase', 'game', 'session', 'time'];
const GAME = 'Dead by Daylight';
// The logos to choose from. Discord loads them from the repository, so they have to stay there.
const FILES = 'https://raw.githubusercontent.com/meowinthishoe/bloodpointsbloodpointsbloodpoints/HEAD/build/';
const LOGOS = {
  game: { image: `${FILES}discord.png`, text: GAME },
  app: { image: `${FILES}icon.png`, text: 'Bloodpoint Tracker' },
};
const LONGEST = 128; // letters Discord takes in a line
const FITS = 44; // letters of it that show on a profile
const TURN = 30 * 1000; // how long each part of a longer line shows

const GLANCE = 8 * 1000; // the balance can be unreadable for a look or two, such as under a pop-up
const MAP_WITHIN = 3 * 60 * 1000; // the name of the map shows by then, counted from the lobby
const SAVING = 2 * 60 * 1000; // a game that ended is saved by then
const LOADING = 90 * 1000; // as long as payout.js needs to call it a match

/**
 * Follows where you are. The balance is on screen in the menus and the lobby, and
 * gone from the moment a match loads until its scoreboard. So without either it is
 * loading at first, and a match after a while, or as soon as the name of its map
 * shows. Says nothing until it saw one of them.
 */
function createPhase() {
  let last = null; // { at, time } of the last look that showed the balance or the scoreboard
  let began = null; // when the latest match began to load
  let start = null; // since when it shows what it did at the last look
  let match = null; // { map, time } once the name of the map showed, until you are back in the lobby
  const inMatch = () => match !== null && (!last || match.time > last.time);
  return {
    see({ time, board, balance, map = null }) {
      if (!board && balance === null) {
        if (map && !inMatch()) match = { map, time };
        return;
      }
      if (inMatch()) began = last ? last.time : match.time;
      else if (last && time - last.time >= LOADING) began = last.time;
      const at = board ? 'board' : 'lobby';
      if (last?.at !== at || time - last.time >= LOADING || inMatch()) start = time;
      last = { at, time };
      if (!board) match = null;
    },
    forget() {
      last = null;
      began = null;
      match = null;
    },
    /** Whether a match may begin now, so the name of its map can show. */
    awaitsMap: (time) => last?.at === 'lobby' && !inMatch() && time - last.time < MAP_WITHIN,
    /** { at, since, began, map }: `at` is 'lobby', 'loading', 'match', 'board' or null, and `since` when that began. */
    now(time) {
      const map = match?.map || null;
      if (inMatch()) return { at: 'match', since: match.time, began: last ? last.time : match.time, map };
      if (!last) return { at: null, since: null, began, map };
      const gone = time - last.time;
      if (gone < GLANCE || (last.at === 'board' && gone < LOADING)) return { at: last.at, since: start, began, map };
      return gone < LOADING ? { at: 'loading', since: last.time, began, map } : { at: 'match', since: last.time, began: last.time, map };
    },
  };
}

/**
 * The time to measure a break by: when the match you are in began, or else now. So a
 * long match doesn't end the session it belongs to. That goes on for a bit in the lobby,
 * because the game is only saved there. `phase` is as createPhase gives it.
 */
function breakUntil(phase, now) {
  if (phase.at === 'loading') return phase.since;
  if (phase.at === 'lobby' && now - phase.since < SAVING) return phase.began ?? now;
  return (phase.at === 'match' || phase.at === 'board') ? phase.began ?? now : now;
}

const whole = new Intl.NumberFormat('en-US');
const bp = (n) => `${whole.format(Math.round(n))} BP`;
const line = (text) => (text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text);

const WHERE = {
  lobby: ['In the lobby', (n) => `Lobby, game ${n}`],
  loading: ['Loading in', (n) => `Loading game ${n}`],
  match: ['In a match', (n) => `In game ${n}`],
  board: ['Match ended', (n) => `Game ${n} ended`],
};
const GOALS = { day: "today's goal", week: 'the weekly goal', once: 'my goal' };

/** The texts as lines that fit, each with as many as go in it. */
function pages(texts, fits = FITS) {
  const list = [];
  for (const text of texts) {
    const longer = list.length ? `${list.at(-1)} · ${text}` : text;
    if (list.length && longer.length <= fits) list[list.length - 1] = longer;
    else list.push(text);
  }
  return list;
}

/** `status` and a text on one line, or only the text when that is too long. */
function after(status, text) {
  const both = `${status} · ${text}`;
  return both.length <= FITS ? both : text;
}

/** Which game you are on, of the session or of today, by how many are saved. On the scoreboard that game can be saved already. */
function gameNumber({ at, began }, session, saved) {
  const counted = at === 'board' && session && (began === null || session.end >= began);
  return Math.max(1, (saved || 0) + (counted ? 0 : 1));
}

/**
 * What Discord is told, for the parts in `shows`. `phase` is as createPhase gives
 * it, `since` when you began to play, `session` and `today` as in stats.js, `last`
 * the last game, `goal` the first unfinished one, `character` the last you are known
 * to have played, and `event` the name of what is on. `escaped` is how many survivors
 * did in the last game, `streaks` as Stats.winStreaks gives them, `party` how many
 * you said you are, and `mapImage` the picture of the map in `phase`. Those can be null.
 * `logo` is one of LOGOS. What doesn't fit in one line takes turns, by `now`.
 * With the group it looks as the game's own status does: "In a Group (1 of 4)" has
 * the second line, and the rest goes on the first.
 * The number of the game goes with the bloodpoints next to it: it counts today's games
 * beside those of today, and the session's beside those of the session.
 */
function activityOf({ phase, since, session, today, last, goal, character, event, escaped, streaks, party, mapImage }, shows, logo = 'game', now = 0) {
  const on = (part) => shows.includes(part);
  const where = on('phase') && WHERE[phase.at];
  const statusOf = (total) => {
    const number = on('game') ? gameNumber(phase, session, total?.matches) : null;
    return where ? (number ? where[1](number) : where[0]) : number && `Game ${number}`;
  };
  const ofSession = on('session') && `${bp(session?.total || 0)} this session`;
  const ofToday = on('today') && `${bp(today?.total || 0)} today`;
  const usual = ofToday && !ofSession ? today : session;
  const statusBeside = (text) => statusOf(ofToday && text?.includes(ofToday) && !(ofSession && text.includes(ofSession)) ? today : usual);
  const group = on('group') && party;
  const texts = [
    ofSession,
    on('perHour') && session?.perHour && `${bp(session.perHour)} per hour`,
    ofToday,
    on('last') && Number.isFinite(last?.bloodpoints) && `last game ${bp(last.bloodpoints)}`,
    on('escaped') && Number.isFinite(escaped) && `${escaped} of 4 escaped last game`,
    on('escapes') && streaks?.survivor > 0 && `escape streak: ${streaks.survivor}`,
    on('killerWins') && streaks?.killer > 0 && `killer win streak: ${streaks.killer}`,
    on('goal') && goal && `${Math.floor((goal.done / goal.target) * 100)}% of ${GOALS[goal.kind]}`,
    on('event') && event,
  ].filter(Boolean);
  // Room for the longest status, so each line fits whichever number it gets.
  const room = group ? Math.max(...[session, today].map((total) => (statusOf(total) || '').length)) : 0;
  const lines = pages(texts, room ? FITS - room - ' · '.length : FITS);
  const turn = lines[Math.floor(now / TURN) % lines.length];
  const status = statusBeside(turn);
  const [details, state] = group ? [status && turn ? after(status, turn) : status || turn, 'In a Group'] : [status, turn];
  // Without a time Discord counts from the latest change, so it would start over each time.
  const start = on('time') && since ? since : phase.since;
  const map = on('map') && phase.map;
  const [image, about] = map ? [mapImage, map] : on('character') && character ? [character.image, `Last played: ${character.name}`] : [];
  const { image: ours, text } = LOGOS[logo];
  return {
    name: GAME,
    type: 0, // "Playing"
    ...(details && { details: line(details) }),
    ...(state && { state: line(state) }),
    ...(start && { timestamps: { start } }),
    ...(group && { party: { id: GROUP, size: [group, 4] } }),
    assets: image
      ? { large_image: new URL(image, `${SITES.site}/`).href, large_text: line(about), small_image: ours, small_text: text }
      : { large_image: ours, large_text: map || text },
  };
}

module.exports = { DEFAULT_PARTS, LOGOS, PARTIES, PARTS, RESULT_PARTS, activityOf, breakUntil, createPhase };

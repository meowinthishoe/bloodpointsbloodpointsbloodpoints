'use strict';
// The saved games as a file: a backup this app can import again, or a table
// for a spreadsheet.

const { brief } = require('./matches');

const toBackup = ({ matches, gaps, balances, history }) => JSON.stringify({ app: 'bloodpoint-tracker', version: 1, gaps, balances, history, matches });

const pad = (n) => String(n).padStart(2, '0');
function localTime(time) {
  const d = new Date(time);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function cell(value) {
  if (value === null || value === undefined) return '';
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const listed = (items) => items.map((it) => it.name).filter(Boolean).join(', ');

/** Each reads a game, and what `brief` works out about it. */
const COLUMNS = {
  Time: (m) => localTime(m.time),
  Role: (m) => m.me.role,
  Character: (m) => m.me.character?.name,
  Map: (m) => m.map,
  Result: (m) => m.me.status?.name,
  Bloodpoints: (m) => m.bloodpoints,
  Seconds: (m) => m.me.seconds,
  'Objectives / Brutality': (m) => m.me.scores[0]?.value,
  'Survival / Deviousness': (m) => m.me.scores[1]?.value,
  'Altruism / Hunter': (m) => m.me.scores[2]?.value,
  'Boldness / Sacrifice': (m) => m.me.scores[3]?.value,
  Custom: (m) => (m.custom ? 'yes' : 'no'),
  Source: (m) => (m.source === 'screen' ? `scoreboard${m.bonuses ? '' : ', without bonuses'}` : m.approx ? 'pasted' : 'stats site'),
  Note: (m) => m.note,
  // At the end, so the columns above stay where they were in older files.
  'Killer faced': (m, b) => b.faced?.name,
  Kills: (m, b) => b.kills,
  Perks: (m) => listed(m.me.perks),
  Offering: (m) => m.me.offering?.name,
  'Item or power': (m) => m.me.power?.name,
  'Add-ons': (m) => listed(m.me.addOns || []),
};

/** Newest first, like the app, with perks called as `names` from createPerkNames does. Starts with a byte order mark, or Excel garbles accents. */
function toCsv(matches, names = { game: (m) => m }) {
  const lines = [Object.keys(COLUMNS), ...matches.map(names.game).map((m) => { const b = brief(m); return Object.values(COLUMNS).map((read) => read(m, b)); })];
  return `\ufeff${lines.map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`;
}

module.exports = { toBackup, toCsv };

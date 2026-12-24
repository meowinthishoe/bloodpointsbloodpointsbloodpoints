'use strict';
// The saved games as a file: a backup this app can import again, or a table
// for a spreadsheet.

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
};

/** Newest first, like the app. Starts with a byte order mark, or Excel garbles accents. */
function toCsv(matches) {
  const lines = [Object.keys(COLUMNS), ...matches.map((m) => Object.values(COLUMNS).map((read) => read(m)))];
  return `\ufeff${lines.map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`;
}

module.exports = { toBackup, toCsv };

'use strict';
const fs = require('node:fs');
const path = require('node:path');

/** Newest first: [{ version, changes: [text] }] */
function readChangelog() {
  const text = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
  return text.split(/^## /m).slice(1).map((part) => {
    const [version, ...lines] = part.split(/\r?\n/);
    return { version: version.trim(), changes: lines.filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim()) };
  });
}

/** What changed since `seen`. Without it, only the current version's entry. */
function changesSince(entries, seen, current) {
  if (seen === current) return [];
  const until = entries.findIndex((e) => e.version === seen);
  return until > 0 ? entries.slice(0, until) : entries.filter((e) => e.version === current);
}

module.exports = { readChangelog, changesSince };

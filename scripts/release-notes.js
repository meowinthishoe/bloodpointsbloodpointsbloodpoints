'use strict';
// Prints the release page text for the current version.
const { version } = require('../package.json');
const { readChangelog } = require('../src/changelog');

const entry = readChangelog().find((e) => e.version === version);
if (!entry || !entry.changes.length) throw new Error(`CHANGELOG.md has no entry for ${version}`);
console.log(`${entry.changes.map((c) => `- ${c}`).join('\n')}

To install, download **Bloodpoint-Tracker-Setup-${version}.exe** below and run it. If the app is already installed, use the update button at the bottom of its window instead.`);

'use strict';
// A pretend version 0.0.1 that updates from scripts/test-update.js's local server.
const { build } = require('../package.json');

module.exports = {
  ...build,
  extraMetadata: { version: '0.0.1' },
  directories: { output: 'dist-old' },
  publish: { provider: 'generic', url: 'http://localhost:8099' },
};

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { source } = require('../src/pictures');

test('a small picture comes from the same path on the site', () => {
  assert.deepEqual(source('picture://site-small-1x/images/Perks/x.png'), { url: 'https://assets.live.bhvraccount.com/images/Perks/x.png', width: 64 });
  assert.equal(source('picture://site-medium-2x/maps/coal.png').width, 400);
  assert.deepEqual(source('picture://wiki-medium-1x/IconPerks_hubris.png'), { url: 'https://deadbydaylight.wiki.gg/images/IconPerks_hubris.png', width: 200 });
});

test('an address can only lead to the picture server', () => {
  assert.equal(source('picture://example.com/x.png'), null);
  for (const bad of ['small-1x', 'site-huge', 'other-small-1x', 'constructor-small-1x']) assert.equal(source(`picture://${bad}/x.png`), null);
  assert.equal(new URL(source('picture://site-small-1x//example.com/x.png').url).host, 'assets.live.bhvraccount.com');
  assert.equal(new URL(source('picture://site-small-1x/@example.com/x.png').url).host, 'assets.live.bhvraccount.com');
});

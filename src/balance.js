'use strict';
// Your bloodpoint balance over time: [{ time, value }], oldest first.
const { periodKey } = require('./stats');

const CAP = 2000000; // Matches stop paying out here. Rewards can go over it.
const NEARLY = 0.9 * CAP;

/**
 * Adds a reading. While it keeps rising or falling within a day, only the ends
 * are kept: spending a million one node at a time is one step down, not hundreds.
 */
function addBalance(list, reading) {
  const [prev, last] = [list[list.length - 2], list[list.length - 1]];
  if (last && (last.value === reading.value || reading.time <= last.time)) return list;
  const goesOn = prev && (last.value - prev.value) * (reading.value - last.value) > 0
    && periodKey(last.time, 'day') === periodKey(reading.time, 'day');
  return [...(goesOn ? list.slice(0, -1) : list), reading];
}

/** Both lists as one, for a backup. */
function mergeBalances(a, b) {
  const byTime = new Map([...b, ...a].map((r) => [r.time, r]));
  return [...byTime.values()].sort((x, y) => x.time - y.time);
}

/** Calls `warn` when the balance gets close to the cap, and not again until it has been lower. */
function createCapWatch(warn) {
  let told = false;
  return (value) => {
    const near = value >= NEARLY;
    if (near && !told) warn(value);
    told = near;
  };
}

module.exports = { CAP, addBalance, mergeBalances, createCapWatch };

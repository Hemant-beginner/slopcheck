'use strict';
// 25.9.0: the evidence budget for time. One freshness rule for every registry is either too slow
// for the ones that publish continuously or too stale for the ones that do not, so each
// ecosystem states its own cap and the reason for it.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { capFor, ageOf, DEFAULT_HOURS } = require('../src/freshness.js');

const ROOT = path.join(__dirname, '..');
const table = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'freshness.json'), 'utf8')).caps;
const endpoints = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'endpoints.json'), 'utf8')).endpoints;
const ecosystems = [...new Set(Object.values(endpoints).map((e) => e.ecosystem))];

// Every ecosystem the tool reads has a cap, and every cap has a reason.
for (const ecosystem of ecosystems) {
  const entry = table[ecosystem];
  assert.ok(entry, ecosystem + ' states a freshness cap');
  assert.ok(Number.isInteger(entry.hours) && entry.hours > 0, ecosystem + ' has a whole number of hours');
  assert.ok(String(entry.why || '').length > 20, ecosystem + ' says why its cap is what it is');
}
assert.ok(Object.keys(table).length >= ecosystems.length, 'the table covers every ecosystem and states no orphan');

// The caps differ for a stated reason: an immutable registry may keep an answer for a week, a
// rate-limited one for hours.
assert.ok(capFor('maven').hours >= 168, 'Maven Central is immutable and keeps a week');
assert.ok(capFor('swift').hours <= 6, 'the GitHub API is rate limited and keeps hours');
assert.notStrictEqual(capFor('cargo').hours, capFor('npm').hours, 'crates.io and npm do not share a cap');

// On either side of a cap.
const hoursAgo = (hours) => new Date(Date.now() - hours * 3600000).toISOString();
const npmCap = capFor('npm').hours;
assert.strictEqual(ageOf('npm', hoursAgo(npmCap - 1)).stale, false, 'inside npm\'s cap is fresh');
assert.strictEqual(ageOf('npm', hoursAgo(npmCap + 1)).stale, true, 'past npm\'s cap is stale');
const cargoCap = capFor('cargo').hours;
assert.strictEqual(ageOf('cargo', hoursAgo(npmCap + 1)).stale, false, 'the same age is fresh for crates.io');
assert.strictEqual(ageOf('cargo', hoursAgo(cargoCap + 1)).stale, true, 'and stale past its own cap');

// An undated answer is unknown, not fresh, and an ecosystem with no stated cap gets the default
// with the reason said out loud.
assert.strictEqual(ageOf('npm', null).stale, true, 'an undated answer is unknown, not fresh');
const unstated = capFor('not-a-registry');
assert.strictEqual(unstated.hours, DEFAULT_HOURS);
assert.strictEqual(unstated.stated, false, 'an unstated cap says it is unstated');

console.log('freshness suite passed');

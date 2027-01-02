'use strict';
// 22.7.0: a range satisfiable only by a prerelease says so. A prerelease installed by
// accident is a support case that takes a day to find, and "no published version satisfies
// this" hides the interesting half of the answer.
const assert = require('assert');
const semver = require('../src/semver.js');
const { applyRange } = require('../src/rules.js');

const clean = (name) => ({ name, verdict: 'ok', rule: 'clean', reason: 'real package' });

// 1. Only a prerelease satisfies the range: that is its own status, and its own rule.
{
  const range = semver.pick(['2.0.0-beta.1', '2.0.0-beta.2'], '^1.0.0');
  assert.strictEqual(range.status, 'prerelease-only', JSON.stringify(range));
  assert.strictEqual(range.prerelease, '2.0.0-beta.2');
  const result = applyRange(clean('beta-only'), range);
  assert.strictEqual(result.verdict, 'warn', JSON.stringify(result));
  assert.strictEqual(result.rule, 'prerelease-only');
  assert.match(result.reason, /only 2\.0\.0-beta\.2 does, and that is a prerelease/, result.reason);
  console.log('  ok   a range only a prerelease satisfies is its own finding, not a bare block');
}

// 2. A prerelease of the version asked for is not a candidate at all: ^1.0.0 does not reach
//    1.0.0-beta.1, which is npm's rule and the reason a beta cannot sneak in.
{
  const range = semver.pick(['1.0.0-beta.1'], '^1.0.0');
  assert.strictEqual(range.status, 'unsatisfied', JSON.stringify(range));
  assert.strictEqual(applyRange(clean('same-version-beta'), range).rule, 'unsatisfiable-range');
  console.log('  ok   a prerelease of the version asked for is still unsatisfied');
}

// 3. A range that names the prerelease satisfies normally, and a stable version is untouched.
{
  assert.strictEqual(semver.pick(['1.0.0-beta.1'], '^1.0.0-beta.1').status, 'satisfied');
  const stable = semver.pick(['1.0.0', '1.1.0'], '^1.0.0');
  assert.strictEqual(stable.status, 'satisfied');
  assert.strictEqual(applyRange(clean('stable'), stable).verdict, 'ok');
  const mixed = semver.pick(['1.1.0', '2.0.0-beta.1'], '^1.0.0');
  assert.strictEqual(mixed.status, 'satisfied', 'a stable hit wins over a prerelease');
  assert.strictEqual(mixed.satisfiedBy, '1.1.0');
  console.log('  ok   a named prerelease and a stable version are judged as before');
}

// 4. A name that is already blocked keeps the bigger finding.
{
  const blocked = { ...clean('bad'), verdict: 'block', rule: 'not-on-registry', reason: 'not on npm' };
  const result = applyRange(blocked, semver.pick(['2.0.0-beta.1'], '^1.0.0'));
  assert.strictEqual(result.rule, 'not-on-registry');
  console.log('  ok   a blocked name keeps the bigger finding');
}

console.log('prerelease suite passed');

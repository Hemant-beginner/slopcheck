'use strict';
// 18.4.0: the decisions a run stands on. A waiver, a downgrade or an off-switch is
// somebody's choice, and review prints it with the file and line it is written on.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const decisions = require('../src/decisions.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function tree(name, config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-decisions-' + name + '-'));
  fs.cpSync(path.join(ROOT, 'fixtures', 'before'), dir, { recursive: true });
  if (config) fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), config);
  return dir;
}

// 1. A waiver is recorded with the file and the line it is written on, and its reason.
{
  const dir = tree('waiver', JSON.stringify({ ignore: [{ name: 'lodahs', reason: 'internal fork, reviewed',
    until: '2027-06-01', owner: 'hemant' }] }, null, 2) + '\n');
  const found = decisions.collect({ root: dir, flags: {} });
  const waiver = found.find((d) => d.kind === 'waiver');
  assert.ok(waiver, 'the waiver is recorded');
  assert.strictEqual(waiver.subject, 'lodahs');
  assert.strictEqual(waiver.place.file, '.slopwrightrc.json');
  assert.strictEqual(waiver.place.line, 4, 'the line is where the name is written');
  assert.strictEqual(waiver.reason, 'internal fork, reviewed');
  assert.strictEqual(waiver.until, '2027-06-01');
  assert.match(decisions.describe(waiver), /WAIVER {2}lodahs {2}at \.slopwrightrc\.json:4/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a waiver is recorded with its file, its line and its reason');
}

// 2. An expired waiver says so: a silence whose date has passed is not a decision any
// more, and the record must not present it as one.
{
  const dir = tree('expired', JSON.stringify({ ignore: [{ name: 'lodahs', reason: 'stale',
    until: '2020-01-01' }] }, null, 2) + '\n');
  const found = decisions.collect({ root: dir, flags: {} });
  assert.strictEqual(found[0].kind, 'expired waiver');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an expired waiver is not presented as a live one');
}

// 3. A downgrade and an off-switch, and where each came from.
{
  const dir = tree('downgrade', JSON.stringify({ dev: 'off' }, null, 2) + '\n');
  const found = decisions.collect({ root: dir, flags: { failOn: 'warn' } });
  const downgrade = found.find((d) => d.kind === 'downgrade');
  assert.ok(downgrade);
  assert.strictEqual(downgrade.place.file, 'the command line', 'a flag is a decision from the command line');
  const off = found.find((d) => d.kind === 'off-switch');
  assert.ok(off, 'dev findings off is an off-switch');
  assert.strictEqual(off.place.file, '.slopwrightrc.json');
  assert.strictEqual(off.place.line, 2);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a downgrade and an off-switch each name where they came from');
}

// 4. A baseline is a decision in a file of its own.
{
  const dir = tree('baseline', null);
  const baseline = path.join(dir, 'accepted.json');
  fs.writeFileSync(baseline, JSON.stringify({ accepted: [{ name: 'lodahs', reason: 'known since the fork',
    until: '2027-01-01' }] }, null, 2) + '\n');
  const found = decisions.collect({ root: dir, flags: {}, baselinePath: baseline });
  const entry = found.find((d) => d.kind === 'baseline');
  assert.ok(entry, 'a baseline entry is a decision');
  assert.strictEqual(entry.subject, 'lodahs');
  assert.strictEqual(entry.place.file, 'accepted.json');
  assert.strictEqual(entry.reason, 'known since the fork');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a baseline entry is recorded as a decision in its own file');
}

// 5. review prints them: a run with a waiver and a --fail-on warn change shows both,
// with the file and line each came from, and the verdict does not change.
{
  const dir = tree('review', JSON.stringify({ ignore: [{ name: 'lodahs', reason: 'internal fork',
    until: '2027-06-01', owner: 'hemant' }] }, null, 2) + '\n');
  const review = run(['review', dir, '--offline', '--cache', CACHE, '--fail-on', 'warn']);
  assert.strictEqual(review.status, 1, 'the fixture still has a blocked package');
  assert.match(review.stdout, /decisions +2 decision\(s\) in force/, review.stdout);
  assert.match(review.stdout, /WAIVER {2}lodahs {2}at \.slopwrightrc\.json:4/, review.stdout);
  assert.match(review.stdout, /DOWNGRADE {2}fail-on warn {2}at the command line/, review.stdout);

  const asJson = JSON.parse(run(['review', dir, '--offline', '--cache', CACHE, '--fail-on', 'warn', '--json']).stdout);
  assert.strictEqual(asJson.decisions.length, 2);
  assert.deepStrictEqual(asJson.decisions.map((d) => d.kind).sort(), ['downgrade', 'waiver']);
  assert.strictEqual(asJson.exitCode, 1, 'a decision is printed, not counted as a failure');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   review prints the waiver and the downgrade, with the file and line each came from');
}

console.log('decisions suite passed');

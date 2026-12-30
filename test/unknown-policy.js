'use strict';
// 4.2.0: what a name nobody could verify means is the CI's call, and the default
// stays the honest one: an incomplete scan is not a clean scan.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project(rc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-unknown-'));
  fs.writeFileSync(path.join(dir, 'package.json'),
    JSON.stringify({ name: 'x', dependencies: { 'totally-unseen-pkg': '^1.0.0' } }));
  if (rc) fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify(rc));
  return dir;
}

function run(dir, extra) {
  return spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--ci'].concat(extra || []),
    { cwd: ROOT, encoding: 'utf8' });
}

const dir = project(null);

// 1. The default: an unchecked name means the scan is incomplete.
{
  const res = run(dir);
  assert.strictEqual(res.status, 2, 'the default is exit 2: ' + res.stdout);
  const doc = JSON.parse(run(dir, ['--json']).stdout);
  assert.strictEqual(doc.summary.failOnUnknown, 'error');
  assert.strictEqual(doc.summary.unknown, 1);
  console.log('  ok   the default keeps an unchecked name at exit 2');
}

// 2. --fail-on-unknown turns it into a failure; --no-fail-on-unknown reports it.
{
  const fail = run(dir, ['--fail-on-unknown']);
  assert.strictEqual(fail.status, 1, 'the CI asked for a failure');
  assert.strictEqual(JSON.parse(run(dir, ['--fail-on-unknown', '--json']).stdout).summary.failOnUnknown, 'fail');

  const report = run(dir, ['--no-fail-on-unknown']);
  assert.strictEqual(report.status, 0, 'the CI asked for a note');
  assert.match(report.stdout, /unchecked names are reported, not failed: --no-fail-on-unknown/);
  assert.match(report.stdout, /1 name\(s\) could not be checked/, 'the name is still reported, not hidden');
  console.log('  ok   the two flags mean failure and note, and both still report the name');
}

// 3. The config can carry the choice, and a bad value is refused.
{
  const fail = project({ failOnUnknown: true });
  assert.strictEqual(run(fail).status, 1);
  fs.rmSync(fail, { recursive: true, force: true });
  const report = project({ failOnUnknown: false });
  assert.strictEqual(run(report).status, 0);
  fs.rmSync(report, { recursive: true, force: true });
  const bad = project({ failOnUnknown: 'yes' });
  const res = run(bad);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /failOnUnknown" must be true or false/);
  fs.rmSync(bad, { recursive: true, force: true });
  console.log('  ok   the config carries the choice and a bad value is refused');
}

// 4. The flag beats the config, as every other flag does.
{
  const cfg = project({ failOnUnknown: true });
  assert.strictEqual(run(cfg, ['--no-fail-on-unknown']).status, 0, 'the flag wins');
  fs.rmSync(cfg, { recursive: true, force: true });
  console.log('  ok   the flag beats the config');
}

// 5. A blocked name still fails whatever the unknown policy says.
{
  const blocked = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-unknown-block-'));
  fs.writeFileSync(path.join(blocked, 'package.json'),
    JSON.stringify({ name: 'x', dependencies: { lodahs: '^1.0.0', 'totally-unseen-pkg': '^1.0.0' } }));
  assert.strictEqual(run(blocked, ['--no-fail-on-unknown']).status, 1, 'a block is a block');
  fs.rmSync(blocked, { recursive: true, force: true });
  console.log('  ok   a blocked name still fails under --no-fail-on-unknown');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('unknown-policy suite passed');

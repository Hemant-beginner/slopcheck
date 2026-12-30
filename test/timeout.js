'use strict';
// 5.9.0: a scan that never hangs. The budget is for the whole run, and what it did
// not reach is reported as unchecked - never as clean.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function dir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-timeout-')); }

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: cwd || ROOT, encoding: 'utf8' });
}

// 1. A spent budget makes every name unchecked, in one sentence, and exits 2.
{
  const cold = path.join(dir(), 'cold.json');
  const started = Date.now();
  const res = run(['check', 'fixtures/before', '--cache', cold, '--ci', '--timeout', '0']);
  const ms = Date.now() - started;
  assert.strictEqual(res.status, 2, 'nothing checked is not a pass: ' + res.stdout);
  assert.match(res.stdout, /not reached within the --timeout budget, so nothing was checked/);
  assert.ok(ms < 5000, 'a zero budget does not wait for the network: ' + ms + 'ms');
  assert.doesNotMatch(res.stdout, /BLOCK/, 'nothing is claimed about a name nobody asked about');
  console.log('  ok   a spent budget reports every name unchecked and exits 2');
}

// 2. The budget is for the run, not the request: a generous one changes nothing.
{
  const cache = path.join(dir(), 'warm.json');
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--timeout', '60']);
  assert.strictEqual(res.status, 1, 'the fixture still blocks');
  assert.match(res.stdout, /2 blocked/);
  fs.rmSync(path.dirname(cache), { recursive: true, force: true });
  console.log('  ok   a generous budget leaves the answer exactly as it was');
}

// 3. A cached answer still counts after the budget is spent: the cache costs
//    nothing, and a run should use what it already has.
{
  const d = dir();
  const cache = path.join(d, 'cache.json');
  const first = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--record', path.join(d, 'run.json')]);
  assert.strictEqual(first.status, 1);
  const replay = run(['check', 'fixtures/before', '--replay', path.join(d, 'run.json'), '--cache', cache, '--ci', '--timeout', '0']);
  assert.strictEqual(replay.status, 1, 'the recorded answers are still usable: ' + replay.stdout);
  assert.match(replay.stdout, /2 blocked/);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   answers already in hand are still used after the budget is spent');
}

// 4. A budget that is not a number of seconds is refused.
{
  for (const bad of ['-1', '2.5', 'soon']) {
    const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--timeout', bad]);
    assert.strictEqual(res.status, 2, '--timeout ' + bad + ' is refused');
    assert.match(res.stderr, /--timeout must be a whole number of seconds/);
  }
  console.log('  ok   an impossible budget is refused');
}

console.log('timeout suite passed');

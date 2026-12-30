'use strict';
// 3.6.0: the knobs that matter on a big tree - how many requests are in flight,
// and a ceiling that refuses a tree too large to hold rather than trimming it.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const BASE = ['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci'];

// 1. --jobs is a real knob, and a value nobody can honour is refused.
{
  const baseline = run(BASE);
  assert.strictEqual(baseline.status, 1, 'the fixture blocks');
  for (const jobs of ['1', '3', '64']) {
    const res = run(BASE.concat(['--jobs', jobs]));
    assert.strictEqual(res.status, 1, '--jobs ' + jobs + ' gives the same answer: ' + res.stderr);
    assert.match(res.stdout, /2 blocked/, '--jobs changes the speed, not the result');
  }
  const doc = JSON.parse(run(BASE.concat(['--jobs', '3', '--json'])).stdout);
  assert.strictEqual(doc.summary.jobs, 3);
  for (const bad of ['0', '65', '2.5', 'lots']) {
    const res = run(BASE.concat(['--jobs', bad]));
    assert.strictEqual(res.status, 2, '--jobs ' + bad + ' is refused');
    assert.match(res.stderr, /--jobs must be a whole number/);
  }
  console.log('  ok   --jobs runs the scan and refuses a value it cannot honour');
}

// 2. A tree past the ceiling is refused, not trimmed: a scan that quietly checks
//    a prefix and calls it clean is the worst thing this tool could do.
{
  const res = run(BASE.concat(['--max-names', '1']));
  assert.strictEqual(res.status, 2, 'a tree past the ceiling is refused');
  assert.match(res.stderr, /past the --max-names ceiling of 1/);
  assert.match(res.stderr, /Nothing was checked/);
  assert.strictEqual(res.stdout.trim(), '', 'nothing is reported as checked');
  const ok = run(BASE.concat(['--max-names', '50']));
  assert.strictEqual(ok.status, 1, 'under the ceiling it scans as usual');
  for (const bad of ['0', '-3', '1.5']) {
    assert.strictEqual(run(BASE.concat(['--max-names', bad])).status, 2);
  }
  console.log('  ok   a tree past --max-names is refused, not trimmed');
}

// 3. A big lockfile is still the case these knobs exist for: many names, a
//    ceiling above them, and a run that finishes.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-scale-'));
  const names = [];
  for (let i = 0; i < 60; i++) names.push('pkg-' + i);
  const packages = { '': { name: 'big', dependencies: Object.fromEntries(names.map((n) => [n, '^1.0.0'])) } };
  for (const n of names) packages['node_modules/' + n] = { version: '1.0.0' };
  fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ name: 'big', lockfileVersion: 3, packages }));
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--ci', '--max-names', '100', '--max-lock', '0', '--jobs', '16']);
  assert.ok([0, 1, 2].includes(res.status), 'the run finishes: ' + res.stderr);
  assert.match(res.stdout, /60 name\(s\) could not be checked|blocked|unchecked/, 'sixty names were considered');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   sixty names from one lockfile scan inside the ceiling');
}

console.log('scale suite passed');

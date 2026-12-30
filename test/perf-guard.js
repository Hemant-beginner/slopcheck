'use strict';
// 8.7.0: the performance envelope. The numbers live in docs/PERFORMANCE.md; this guard
// exists to catch a real regression - an accidental quadratic loop, a file read per name -
// and nothing smaller. The ceiling is set well above the measured time on purpose: a test
// that fails on a slow machine teaches people to ignore it.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const NAMES = 2000;
// Measured on this machine at 8.7.0: 100 ms for 2,000 names through the CLI. The ceiling is
// 6 seconds, about sixty times the measurement, so only a change in the shape of the work
// fails it.
const CEILING_MS = 6000;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-perf-'));
const names = [];
for (let i = 0; i < NAMES; i++) names.push('perf-pkg-' + i);
const packages = { '': { name: 'perf', dependencies: Object.fromEntries(names.map((n) => [n, '^1.0.0'])) } };
for (const name of names) packages['node_modules/' + name] = { version: '1.0.0' };
fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ name: 'perf', lockfileVersion: 3, packages }));

const started = Date.now();
// --max-lock 0 lifts the default cap of 400 lock names, so this really is 2,000 names.
const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--ci', '--json', '--max-lock', '0'],
  // 2,000 packages is a large JSON report; the default 1 MB buffer kills the child.
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const elapsed = Date.now() - started;

assert.strictEqual(res.status, 2, 'names nobody could check are exit 2');
const doc = JSON.parse(res.stdout);
assert.strictEqual(doc.packages.length, NAMES, 'every name was actually scanned, not skipped');
assert.ok(elapsed < CEILING_MS, NAMES + ' names took ' + elapsed + ' ms, past the ' + CEILING_MS + ' ms ceiling');
fs.rmSync(dir, { recursive: true, force: true });
console.log('  ok   ' + NAMES + ' names scanned in ' + elapsed + ' ms (ceiling ' + CEILING_MS + ' ms)');

// The recorded envelope is a document with numbers in it, not a claim: it names the
// machine, the date and the method.
const envelope = fs.readFileSync(path.join(ROOT, 'docs', 'PERFORMANCE.md'), 'utf8');
assert.match(envelope, /## The performance envelope/, 'the recorded envelope is in the document, with no version number to go stale');
assert.match(envelope, /10,000 synthetic names/, 'with the large case named');
assert.match(envelope, /median/, 'and the statistic named');
console.log('  ok   docs/PERFORMANCE.md records the envelope, with its method');

console.log('perf-guard suite passed');

'use strict';
// 9.9.0: `review`. Check, audit and policy lint are three questions about the same
// repository, and a person opening a pull request wants one answer. The exit code is the
// worst of the three, and a section that could not run never reads as clean.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}
function review(target, extra = []) {
  return run(['review', target, '--offline', '--cache', CACHE].concat(extra));
}

// 1. Three sections, one verdict, and the exit code of the worst of them.
{
  const res = review('fixtures/before');
  assert.strictEqual(res.status, 1, 'a blocked name fails the review: ' + res.stdout);
  assert.match(res.stdout, /FAIL\s+check/);
  assert.match(res.stdout, /BLOCK npm:lodahs/);
  assert.match(res.stdout, /n\/a\s+audit/, 'no lock file is n/a, not a failure');
  assert.match(res.stdout, /ok\s+policy/);
  assert.match(res.stdout, /1 section\(s\) not clean: check \(1\)/);
  console.log('  ok   three sections, one verdict, the worst exit code');
}

// 2. A clean tree passes the review, and the audit being n/a does not block it.
{
  const res = review('fixtures/clean');
  assert.strictEqual(res.status, 0, 'a clean tree is exit 0: ' + res.stdout);
  assert.match(res.stdout, /check, audit and policy are all clean/);
  console.log('  ok   a clean tree passes, and a section that does not apply does not block');
}

// 3. A policy that will not load is exit 2 and reads as UNKNOWN, never as clean.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-review-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: { lodahs: '1.0.0' } }));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ rules: { 'no-such-rule': 'warn' } }));
  const res = run(['review', dir, '--offline', '--cache', CACHE]);
  assert.strictEqual(res.status, 2, 'a broken policy is exit 2: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /UNKNOWN\s+policy/);
  assert.match(res.stdout, /policy \(2\)/);
  console.log('  ok   a policy that will not load is UNKNOWN, and the review exits 2');
}

// 4. The JSON is the same reading as data, and carries the run record.
{
  const res = review('fixtures/before', ['--json']);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(doc.exitCode, 1);
  assert.deepStrictEqual(doc.sections.map((s) => s.name), ['check', 'audit', 'policy', 'decisions']);
  assert.strictEqual(doc.sections.find((s) => s.name === 'audit').state, 'n/a');
  assert.match(doc.run.id, /^[0-9a-f]{16}$/, 'the review names the run it came from');
  assert.match(doc.summary.sentence, /not clean/);
  console.log('  ok   review --json carries the sections, the verdict and the run');
}

// 5. A path that does not exist is a refusal, not a review of nothing.
{
  const res = run(['review', '/no/such/path', '--offline', '--cache', CACHE]);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /no such path/);
  console.log('  ok   a path that does not exist is a refusal');
}

console.log('review suite passed');

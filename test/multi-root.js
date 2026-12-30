'use strict';
// 1.16.0: more than one root in one run - a section per root, one summary, one
// exit code.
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

function cleanProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-clean-'));
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'clean', 'package.json'), path.join(dir, 'package.json'));
  return dir;
}

// 1. Two roots, both dirty: one section each, and the counts add up.
{
  const res = run(['check', 'fixtures/pins', 'fixtures/lockfiles', '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1, 'the run should fail while anything blocks');
  assert.match(res.stdout, /== .*fixtures\/pins/);
  assert.match(res.stdout, /== .*fixtures\/lockfiles/);
  assert.match(res.stdout, /across 2 roots/);
  assert.match(res.stdout, /7 blocked/);
  console.log('  ok   two roots print a section each and one combined summary');
}

// 2. The JSON has a root per section and the same combined summary.
{
  const res = run(['check', 'fixtures/pins', 'fixtures/lockfiles', '--offline', '--cache', CACHE, '--json', '--ci']);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.roots.length, 2);
  assert.ok(doc.roots.every((r) => Array.isArray(r.packages) && r.summary));
  assert.strictEqual(doc.summary.blocked, 7);
  assert.strictEqual(doc.summary.ok, 11);
  const perRoot = doc.roots.reduce((n, r) => n + r.summary.blocked, 0);
  assert.strictEqual(perRoot, doc.summary.blocked, 'the combined count is the sum of the sections');
  console.log('  ok   --json carries a root per section and one combined summary');
}

// 3. One clean root and one dirty root: the run still fails, and the clean one
// says so.
{
  const clean = cleanProject();
  const res = run(['check', clean, 'fixtures/pins', '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1);
  assert.match(res.stdout, /0 blocked/);
  assert.match(res.stdout, /3 blocked/);
  fs.rmSync(clean, { recursive: true, force: true });
  console.log('  ok   a clean root and a dirty root: one section each, the run fails');
}

// 4. Two clean roots exit 0, so the exit code follows the worst section.
{
  const a = cleanProject();
  const b = cleanProject();
  const res = run(['check', a, b, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0, 'two clean roots should pass: ' + res.stdout);
  fs.rmSync(a, { recursive: true, force: true });
  fs.rmSync(b, { recursive: true, force: true });
  console.log('  ok   two clean roots exit 0');
}

// 5. A root that is not there is a failure of the run, not a silent pass.
{
  const res = run(['check', 'fixtures/pins', 'no-such-folder', '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 2, 'a missing root must exit 2');
  assert.match(res.stdout, /could not be scanned/);
  console.log('  ok   a root that is not there exits 2 and says which one');
}

// 6. One root behaves exactly as before.
{
  const res = run(['check', 'fixtures/pins', '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /3 blocked/);
  assert.doesNotMatch(res.stdout, /across 2 roots/);
  assert.doesNotMatch(res.stdout, /== /);
  console.log('  ok   one root is unchanged, with no section header');
}

console.log('multi-root suite passed');

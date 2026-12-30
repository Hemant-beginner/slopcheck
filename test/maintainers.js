'use strict';
// 6.6.0: a package whose maintainers changed since the recorded snapshot is called
// out. The record is the answer this tool shipped, so the comparison needs no
// request, and an offline scan (where the snapshot is the answer) reports nothing.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { diff, reason } = require('../src/maintainers.js');
const { validate } = require('../src/schema.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'check.schema.json'), 'utf8'));
const SNAPSHOT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'snapshot.json'), 'utf8'));

// 1. The comparison itself: added, removed, unchanged, nothing recorded.
{
  assert.deepStrictEqual(diff(['a', 'b'], ['b', 'c']), { recorded: ['a', 'b'], current: ['b', 'c'], added: ['c'], removed: ['a'] });
  assert.strictEqual(diff(['a', 'b'], ['b', 'a']), null, 'the same people in another order is not a change');
  assert.strictEqual(diff([], ['a']), null, 'nothing recorded is not a change');
  assert.strictEqual(diff(['a'], []), null, 'nothing known now is not a change');
  assert.match(reason(diff(['a'], ['a', 'z'])), /added z/);
  console.log('  ok   the comparison names who was added and who was removed');
}

// A name the shipped snapshot covers and the popular list does not, so the answer
// has to come from the cache and the comparison has two real records to compare.
const TOP = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'top-npm.json'), 'utf8')).packages.map((p) => p.name));
const COVERED = Object.keys(SNAPSHOT.entries).find((k) => k.startsWith('npm:') &&
  !TOP.has(k.slice(4)) &&
  SNAPSHOT.entries[k].body && Array.isArray(SNAPSHOT.entries[k].body.maintainers) &&
  SNAPSHOT.entries[k].body.maintainers.length);
assert.ok(COVERED, 'the snapshot covers at least one npm name with maintainers');
const NAME = COVERED.slice(4);
const RECORDED = SNAPSHOT.entries[COVERED].body.maintainers;
const VERSION = SNAPSHOT.entries[COVERED].body.latest;

function project(maintainers) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-maint-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'm', version: '1.0.0', dependencies: { [NAME]: VERSION } }));
  const now = Date.now();
  const body = { name: NAME, latest: VERSION, versions: [VERSION], maintainers, hasProjectUrls: true };
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({
    ['npm:' + NAME]: { t: now, v: { status: 200, body }, pinned: true },
    ['dl:' + NAME]: { t: now, v: { status: 200, body: { weekly: 9000000 } }, pinned: true },
    ['npmv:' + NAME + '@' + VERSION]: { t: now, v: { status: 200, body: { version: VERSION } }, pinned: true }
  }));
  return dir;
}

function run(dir, ...args) {
  return spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--json', ...args],
    { cwd: ROOT, encoding: 'utf8' });
}

// 2. A changed set of maintainers is a warning, with who changed as evidence.
{
  const dir = project([...RECORDED.filter((n) => n !== RECORDED[0]), 'newcomer']);
  const res = run(dir);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.deepStrictEqual(validate(SCHEMA, doc), [], 'the JSON matches the shipped schema');
  const pkg = doc.packages[0];
  assert.strictEqual(pkg.verdict, 'warn');
  assert.strictEqual(pkg.rule, 'maintainer-changed');
  assert.deepStrictEqual(pkg.evidence.maintainers.removed, [RECORDED[0]]);
  assert.deepStrictEqual(pkg.evidence.maintainers.added, ['newcomer']);
  assert.strictEqual(doc.summary.maintainerChanges, 1);
  assert.match(res.stdout, /maintainers changed since the recorded snapshot/);
  // And it gates a build when warnings are the failure line.
  const gate = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--fail-on', 'warn'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(gate.status, 1, 'a maintainer change can fail a build');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a changed set of maintainers warns, names who changed, and can gate');
}

// 3. The same maintainers, and a name the snapshot does not cover, are both quiet.
{
  const same = project(RECORDED);
  const res = run(same);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.packages[0].verdict, 'ok');
  assert.strictEqual(doc.summary.maintainerChanges, 0);
  fs.rmSync(same, { recursive: true, force: true });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-maint-new-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'n', version: '1.0.0', dependencies: { 'never-recorded-name': '1.0.0' } }));
  const now = Date.now();
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({
    'npm:never-recorded-name': { t: now, v: { status: 200, body: { name: 'never-recorded-name', latest: '1.0.0', versions: ['1.0.0'], maintainers: ['someone'], hasProjectUrls: true } }, pinned: true },
    'dl:never-recorded-name': { t: now, v: { status: 200, body: { weekly: 5000 } }, pinned: true }
  }));
  const second = JSON.parse(spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--json'],
    { cwd: ROOT, encoding: 'utf8' }).stdout);
  assert.strictEqual(second.summary.maintainerChanges, 0, 'nothing recorded is not a change');
  assert.strictEqual(second.packages[0].evidence.maintainers, null);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the same maintainers are quiet, and so is a name with no record');
}

// 4. 12.2.0: an account added and none removed is its own finding, because that
//    is what a takeover usually looks like.
{
  const dir = project([...RECORDED, 'newcomer']);
  const res = run(dir);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.deepStrictEqual(validate(SCHEMA, doc), [], 'the JSON matches the shipped schema');
  const pkg = doc.packages[0];
  assert.strictEqual(pkg.verdict, 'warn');
  assert.strictEqual(pkg.rule, 'maintainer-set-changed', 'an added account is its own rule: ' + pkg.rule);
  assert.deepStrictEqual(pkg.evidence.maintainers.added, ['newcomer']);
  assert.deepStrictEqual(pkg.evidence.maintainers.removed, []);
  assert.match(res.stdout, /the maintainer set changed \(\d+ -> \d+\): added newcomer/, res.stdout);
  // The swap case still says what it said: the two shapes stay apart.
  const swap = project([...RECORDED.filter((n) => n !== RECORDED[0]), 'newcomer']);
  const swapDoc = JSON.parse(run(swap).stdout);
  assert.strictEqual(swapDoc.packages[0].rule, 'maintainer-changed', 'a swap is still the swap rule');
  fs.rmSync(swap, { recursive: true, force: true });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an account added with nobody removed is maintainer-set-changed, and a swap is not');
}

console.log('maintainers suite passed');

'use strict';
// 3.9.0: a tree is scanned in windows, so the answers for a few hundred names are
// held rather than every answer for every name. The proof is that the verdicts do
// not change when the window size does.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

// A lockfile big enough to cross several window boundaries, with a few names the
// cache knows: one blocked, one real, and the rest unchecked.
function bigTree(count) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-stream-'));
  const names = ['lodahs', 'express'];
  // The fill count is worked out before the list grows: a loop that measures the
  // list it is appending to stops halfway, which is exactly the bug this test is
  // here to catch.
  const fill = count - names.length;
  for (let i = 0; i < fill; i++) names.push('unseen-pkg-' + String(i).padStart(3, '0'));
  assert.strictEqual(names.length, count, 'the tree has the size it claims');
  const packages = { '': { name: 'big', dependencies: Object.fromEntries(names.map((n) => [n, '^1.0.0'])) } };
  for (const n of names) packages['node_modules/' + n] = { version: '1.0.0' };
  fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ name: 'big', lockfileVersion: 3, packages }));
  return dir;
}

function run(dir, extra) {
  return spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--ci',
    '--max-lock', '0'].concat(extra || []), { cwd: ROOT, encoding: 'utf8' });
}

const dir = bigTree(500);

// 1. Five hundred names: more than one window at the default, one window with a
//    wide enough one. The verdicts have to be identical either way.
{
  const many = run(dir, ['--jobs', '1', '--json']);
  const one = run(dir, ['--jobs', '64', '--json']);
  assert.ok(many.status === 1 || many.status === 2, 'the run finishes: ' + many.stderr);
  const a = JSON.parse(many.stdout);
  const b = JSON.parse(one.stdout);
  assert.ok(a.summary.windows >= 3, '500 names with a 200-name window is at least three windows, got ' + a.summary.windows);
  assert.strictEqual(b.summary.windows, 1, 'a 6400-name window is one window');
  const key = (doc) => doc.packages.map((p) => p.name + ' ' + p.verdict + ' ' + p.rule).sort();
  assert.deepStrictEqual(key(a), key(b), 'the same names, the same verdicts, whatever the window size');
  assert.strictEqual(a.packages.length, 500, 'every name is reported, none dropped at a boundary');
  const blocked = a.packages.filter((p) => p.verdict === 'block').map((p) => p.name);
  assert.deepStrictEqual(blocked, ['lodahs'], 'the blocked name is found in whichever window it lands');
  console.log('  ok   five hundred names, several windows, identical verdicts');
}

// 2. The name that lands exactly on a boundary is still checked. Window sizes are
//    deterministic, so the boundary name can be computed rather than guessed.
{
  const boundary = run(dir, ['--jobs', '1', '--json']);  // window 200: names 199 and 200 straddle it
  const doc = JSON.parse(boundary.stdout);
  const names = doc.packages.map((p) => p.name);
  assert.ok(names.includes('unseen-pkg-197') && names.includes('unseen-pkg-198'), 'both sides of the boundary are reported');
  assert.strictEqual(new Set(names).size, 500, 'no name is reported twice');
  console.log('  ok   names either side of a window boundary are reported once each');
}

// 3. The ceiling still wins over streaming: a tree past --max-names is refused.
{
  const res = run(dir, ['--max-names', '100']);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /past the --max-names ceiling of 100/);
  console.log('  ok   --max-names still refuses a tree it will not hold');
}

// 4. A recorded run still replays across windows, which is the promise 3.0.0 made.
{
  const record = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-stream-rec-')), 'run.json');
  const first = run(dir, ['--record', record, '--jobs', '1', '--json']);
  assert.ok(fs.existsSync(record), 'the run is recorded');
  const cold = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-stream-cold-')), 'cold.json');
  const replay = run(dir, ['--replay', record, '--cache', cold, '--jobs', '4', '--json']);
  const a = JSON.parse(first.stdout);
  const b = JSON.parse(replay.stdout);
  const key = (doc) => doc.packages.map((p) => p.name + ' ' + p.verdict + ' ' + p.reason).sort();
  assert.deepStrictEqual(key(a), key(b), 'the replay says exactly what the recording said');
  assert.strictEqual(b.summary.networkCalls, 0, 'and it asks nobody');
  console.log('  ok   a recorded run replays identically across a different window size');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('streaming suite passed');

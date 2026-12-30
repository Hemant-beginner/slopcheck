'use strict';
// 3.1.0: a dependency bump is a review of what the lock gained, not a re-check of
// everything it already had.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { readNames } = require('../src/parents.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function lock(names) {
  const packages = { '': { name: 'x', dependencies: { express: '^5.0.0' } } };
  for (const name of names) packages['node_modules/' + name] = { version: '1.0.0' };
  return { name: 'x', lockfileVersion: 3, packages };
}

function project(current, old) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-since-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', dependencies: { express: '^5.0.0' } }));
  fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify(lock(current)));
  fs.writeFileSync(path.join(dir, 'old-lock.json'), JSON.stringify(lock(old)));
  return dir;
}

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. A lock file's names can be read on their own, both shapes.
{
  const dir = project(['express', 'lodahs'], ['express']);
  const names = readNames(path.join(dir, 'old-lock.json'));
  assert.deepStrictEqual([...names].sort(), ['express']);
  assert.strictEqual(readNames('/tmp/definitely-not-a-lock.json'), null);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the names in a lock file can be read, and a missing one is null');
}

// 2. Only what the lock gained is checked, and the rest is counted.
{
  const dir = project(['express', 'lodahs', 'body-parser'], ['express', 'lodahs']);
  const res = run(['check', dir, '--since-lock', path.join(dir, 'old-lock.json'), '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0, 'the new name is real, so the run passes: ' + res.stdout);
  assert.match(res.stdout, /body-parser/);
  assert.doesNotMatch(res.stdout, /lodahs/, 'a name that was already there is not re-checked');
  assert.match(res.stdout, /2 name\(s\) unchanged since the older lock/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   only the new names are checked, the rest are counted');
}

// 3. A fake name that is new blocks, even when it sits next to old ones.
{
  const dir = project(['express', 'lodahs'], ['express']);
  const res = run(['check', dir, '--since-lock', path.join(dir, 'old-lock.json'), '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1, 'the new fake should block: ' + res.stdout);
  assert.match(res.stdout, /lodahs/);
  const doc = JSON.parse(run(['check', dir, '--since-lock', path.join(dir, 'old-lock.json'), '--offline', '--cache', CACHE, '--json', '--ci']).stdout);
  assert.strictEqual(doc.summary.sinceSkipped, 1);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a new fake name blocks while the old ones stay quiet');
}

// 4. Nothing new is said out loud, and an unreadable old lock is exit 2.
{
  const dir = project(['express'], ['express']);
  const res = run(['check', dir, '--since-lock', path.join(dir, 'old-lock.json'), '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0);
  assert.match(res.stdout, /nothing new since/);

  const bad = run(['check', dir, '--since-lock', '/tmp/definitely-not-a-lock.json', '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(bad.status, 2, 'an unreadable old lock exits 2');
  assert.match(bad.stderr, /cannot read the old lockfile/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   nothing new is reported, and a bad old lock exits 2');
}

console.log('since-lock suite passed');

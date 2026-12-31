'use strict';
// 15.6.0: snapshots from a cache. update-db asks the registries; a team that has
// already scanned its estate has the answers and no reason to ask again. A
// snapshot built from that cache is the same document, made offline.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache-cran.json');

function run(args, env = {}) {
  return spawnSync(process.execPath, [CLI].concat(args), {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env }
  });
}

function verdicts(stdout) {
  return stdout.split('\n')
    .filter((line) => /^\s+(BLOCK|WARN|\?|ok)\s/.test(line))
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .sort();
}

// 1. A snapshot built from a warm cache answers a scan with the same verdicts.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-snapshot-'));
  const snap = path.join(dir, 'snapshot.json');
  const built = run(['update-db', '--from-cache', '--cache', CACHE, '--out', snap]);
  assert.strictEqual(built.status, 0, 'building from a cache works: ' + built.stdout + built.stderr);
  assert.match(built.stdout, /snapshot: \d+ entries from/, 'and says what it built: ' + built.stdout);
  assert.match(built.stdout, new RegExp('wrote ' + snap.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'naming the file');

  const doc = JSON.parse(fs.readFileSync(snap, 'utf8'));
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(doc.generated), 'the snapshot is dated: ' + doc.generated);
  assert.match(doc.source, /built from the cache at/, 'and says where it came from: ' + doc.source);
  assert.ok(Object.keys(doc.entries).length >= 3, 'with the answers the cache held');

  // The same tree, a cold cache, and the snapshot this run built: the same verdicts.
  const fromCache = run(['check', 'fixtures/renv-app', '--offline', '--cache', CACHE, '--ci']);
  const fromSnapshot = run(['check', 'fixtures/renv-app', '--offline',
    '--cache', path.join(dir, 'cold.json'), '--ci'], { SLOPWRIGHT_SNAPSHOT: snap });
  assert.strictEqual(fromSnapshot.status, fromCache.status, 'the exit code is the same:\n' + fromSnapshot.stdout);
  assert.deepStrictEqual(verdicts(fromSnapshot.stdout), verdicts(fromCache.stdout),
    'a snapshot from the cache answers what the cache answered');
  assert.match(fromSnapshot.stdout, /answer\(s\) from the snapshot supplied to this run, dated/,
    'and the report says the answers came from the snapshot:\n' + fromSnapshot.stdout);

  // 2. A cache with nothing in it is not an empty snapshot: it is nothing to build one from.
  const empty = path.join(dir, 'empty.json');
  const missing = run(['update-db', '--from-cache', '--cache', path.join(dir, 'nope.json'), '--out', snap]);
  assert.strictEqual(missing.status, 2, 'a missing cache is refused: ' + missing.stdout + missing.stderr);
  assert.match(missing.stderr, /no entries in .*run a scan with that cache first/, missing.stderr);

  fs.writeFileSync(empty, JSON.stringify({ version: 1, entries: {} }));
  const nothing = run(['update-db', '--from-cache', '--cache', empty, '--out', snap]);
  assert.strictEqual(nothing.status, 2, 'an empty cache is refused: ' + nothing.stdout);

  // 3. A refusal is a fact about a moment, not about a name: it is left out.
  const refusals = path.join(dir, 'refusals.json');
  fs.writeFileSync(refusals, JSON.stringify({ version: 1, entries: {
    'npm:something': { t: Date.now(), v: { status: 0, body: null, refused: true } }
  } }));
  const refused = run(['update-db', '--from-cache', '--cache', refusals, '--out', snap]);
  assert.strictEqual(refused.status, 2, 'a cache of refusals is refused: ' + refused.stdout + refused.stderr);
  assert.match(refused.stderr, /none of them an answer/, refused.stderr);

  // 4. A cache that holds both keeps the answers and counts what it left out.
  const mixed = path.join(dir, 'mixed.json');
  const real = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  const firstKey = Object.keys(real.entries)[0];
  real.entries['npm:never-answered'] = { t: Date.now(), v: { status: 0, body: null, refused: true } };
  fs.writeFileSync(mixed, JSON.stringify(real));
  const kept = run(['update-db', '--from-cache', '--cache', mixed, '--out', snap]);
  assert.strictEqual(kept.status, 0, 'a mixed cache builds: ' + kept.stdout + kept.stderr);
  assert.match(kept.stdout, /1 not an answer and left out/, 'and says what it left out: ' + kept.stdout);
  const built2 = JSON.parse(fs.readFileSync(snap, 'utf8'));
  assert.ok(!built2.entries['npm:never-answered'], 'the refusal is not in the snapshot');
  assert.ok(built2.entries[firstKey], 'and the answers are: ' + firstKey);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a snapshot built from a cache answers a scan with the same verdicts');
}

console.log('snapshot-from-cache suite passed');

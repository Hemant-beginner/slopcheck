'use strict';
// The offline snapshot, the request pool and the bulk download call.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { Snapshot } = require('../src/snapshot.js');
const { Cache, Registries, mapLimit } = require('../src/registry.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The shipped snapshot is dated, sized and well formed.
{
  const snap = Snapshot.load();
  assert.ok(snap.size > 50, 'the snapshot should carry a real set of answers, got ' + snap.size);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(snap.generated), 'the snapshot needs a date: ' + snap.generated);
  for (const [key, value] of Object.entries(snap.entries)) {
    assert.ok(/^(npm|pypi|cargo|go|dl|npmv|pypiv|cargov):/.test(key), 'unexpected key ' + key);
    assert.ok(value && (value.status === 200 || value.status === 404), 'entry ' + key + ' needs a status');
    if (value.status === 200) assert.ok(value.body, 'entry ' + key + ' needs a body');
  }
  const bytes = fs.statSync(path.join(ROOT, 'data', 'snapshot.json')).size;
  assert.ok(bytes < 3 * 1024 * 1024, 'the snapshot should stay under 3 MB, got ' + bytes);
  console.log('  ok   snapshot: ' + snap.size + ' answers, dated ' + snap.generated + ', ' + Math.round(bytes / 1024) + ' KB');
}

// 2. A cold cache with --offline still gives a verdict, from the snapshot.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-offline-'));
  const cache = path.join(dir, 'cold.json');
  const res = run(['check', 'demo-app', '--offline', '--cache', cache, '--ci']);
  assert.strictEqual(res.status, 1, 'the demo app should still block offline, got ' + res.status + ': ' + res.stdout);
  assert.ok(/lodahs/.test(res.stdout) && /reqeusts/.test(res.stdout), 'both names should be reported');
  assert.ok(/from the bundled snapshot/.test(res.stdout), 'and the run should say where the answers came from');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a cold cache with --offline blocks, from the snapshot');
}

// 3. A name nobody recorded is still unknown, not guessed.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-unknown-'));
  const cache = path.join(dir, 'cold.json');
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src', 'a.py'), 'import notapackagethatanyonehaseverpublished\n');
  const res = run(['check', dir, '--offline', '--cache', cache, '--ci']);
  assert.strictEqual(res.status, 2, 'an unrecorded name offline must exit 2, got ' + res.status + ': ' + res.stdout);
  assert.ok(/unchecked/.test(res.stdout), 'and be counted as unchecked');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an unrecorded name offline is unknown, exit 2');
}

// 4. The pool keeps order and never runs more than its limit at once.
async function poolTest() {
  let live = 0;
  let peak = 0;
  const items = Array.from({ length: 30 }, (_, i) => i);
  const out = await mapLimit(items, 6, async (i) => {
    live++;
    peak = Math.max(peak, live);
    await new Promise((r) => setTimeout(r, 5));
    live--;
    return i * 2;
  });
  assert.deepStrictEqual(out, items.map((i) => i * 2), 'the results must keep their order');
  assert.ok(peak <= 6, 'the pool ran ' + peak + ' at once');
  assert.deepStrictEqual(await mapLimit([], 4, async (x) => x), [], 'an empty list is fine');
  console.log('  ok   the pool keeps order, caps at 6, and handles an empty list');
}

// 5. Download counts come from the cache in one bulk step, offline.
async function bulkTest() {
  const cache = new Cache(CACHE);
  const registries = new Registries({ cache, offline: true, snapshot: Snapshot.load() });
  const got = await registries.npmDownloadsBulk(['lodahs', 'lodash', '@types/node']);
  assert.ok(got.has('lodahs'), 'lodahs should come from the cache');
  assert.strictEqual(typeof got.get('lodahs'), 'number');
  assert.ok(got.has('@types/node'), 'scoped names are asked one at a time, not skipped');
  console.log('  ok   bulk downloads read from the cache, scoped names included');
}

// 6. A project made of popular names needs no network at all: the bundled latest
// version answers the range question, so nothing is looked up.
function knownTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-known-'));
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'top-npm.json'), 'utf8'));
  const deps = {};
  const withLatest = data.packages.filter((p) => p.latest).slice(0, 60);
  for (const pkg of withLatest) deps[pkg.name] = '^' + pkg.latest;
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'known', dependencies: deps }, null, 2));
  const started = Date.now();
  const res = run(['check', dir, '--json', '--cache', path.join(dir, 'cache.json'), '--ci']);
  const took = Date.now() - started;
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.summary.blocked, 0, 'nothing should be blocked');
  assert.strictEqual(doc.summary.networkCalls, 0, 'popular names must not be looked up, made ' + doc.summary.networkCalls + ' calls');
  assert.ok(took < 5000, '60 known names took ' + took + 'ms');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   60 popular names scanned with zero requests in ' + took + 'ms');

  // The same list with a range the latest version does not fit: that is the one
  // case worth a request, because an older version might still be inside it.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-known2-'));
  const deps2 = {};
  for (const pkg of withLatest) deps2[pkg.name] = '^0.0.1';
  fs.writeFileSync(path.join(dir2, 'package.json'), JSON.stringify({ name: 'known2', dependencies: deps2 }, null, 2));
  const res2 = run(['check', dir2, '--json', '--offline', '--cache', path.join(dir2, 'cache.json'), '--ci']);
  const doc2 = JSON.parse(res2.stdout);
  assert.ok(doc2.summary.rangesUnchecked > 0 || doc2.summary.blocked > 0,
    'a range the latest version does not fit must not pass silently');
  fs.rmSync(dir2, { recursive: true, force: true });
  console.log('  ok   a range the latest version does not fit is not passed silently');
}

(async () => {
  await poolTest();
  await bulkTest();
  knownTest();
  console.log('  offline suite passed');
})();

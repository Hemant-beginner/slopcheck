'use strict';
// 2.8.0: the cache carries a format version, compacts, and merges on write so
// roots scanned in parallel cannot drop each other's answers.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { Cache, CACHE_VERSION, CACHE_MAX_ENTRIES } = require('../src/registry.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function file(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-cache-'));
  const target = path.join(dir, 'cache.json');
  if (body !== undefined) fs.writeFileSync(target, typeof body === 'string' ? body : JSON.stringify(body));
  return target;
}

// 1. A file written before the version existed is still read.
{
  const target = file({ 'npm:express': { t: Date.now(), v: { status: 200, body: { latest: '5.3.0' } } } });
  const cache = new Cache(target);
  assert.strictEqual(cache.get('npm:express').body.latest, '5.3.0');
  cache.set('npm:chalk', { status: 200, body: { latest: '6.0.1' } });
  cache.save();
  const raw = JSON.parse(fs.readFileSync(target, 'utf8'));
  assert.strictEqual(raw.version, CACHE_VERSION, 'a save writes the format version');
  assert.ok(raw.entries['npm:express'], 'the old entry survives the migration');
  assert.ok(raw.entries['npm:chalk'], 'and the new one is there');
  fs.rmSync(path.dirname(target), { recursive: true, force: true });
  console.log('  ok   a version 0 cache is read, and a save writes version ' + CACHE_VERSION);
}

// 2. Two caches on one file: whichever saves last keeps both sets of answers.
{
  const target = file();
  const a = new Cache(target);
  const b = new Cache(target);
  a.set('npm:a', { status: 200, body: {} });
  b.set('npm:b', { status: 200, body: {} });
  a.save();
  b.save();
  const cache = new Cache(target);
  assert.ok(cache.get('npm:a'), 'the first save must not be lost');
  assert.ok(cache.get('npm:b'), 'the second save is there too');
  fs.rmSync(path.dirname(target), { recursive: true, force: true });
  console.log('  ok   two caches on one file merge instead of overwriting');
}

// 3. Compaction drops what nobody has needed for a week, keeps what is pinned,
// and respects the cap.
{
  const now = Date.now();
  const old = now - 8 * 24 * 60 * 60 * 1000;
  const body = {
    version: CACHE_VERSION,
    entries: {
      'npm:stale': { t: old, v: { status: 200, body: {} } },
      'npm:pinned': { t: old, pinned: true, v: { status: 200, body: {} } },
      'npm:fresh': { t: now, v: { status: 200, body: {} } }
    }
  };
  const target = file(body);
  const cache = new Cache(target);
  const dropped = cache.compact(now);
  assert.strictEqual(dropped, 1, 'only the stale entry goes');
  assert.ok(cache.get('npm:pinned'), 'a pinned entry never expires');
  assert.ok(cache.get('npm:fresh'));
  assert.strictEqual(cache.get('npm:stale'), null);

  const big = { version: CACHE_VERSION, entries: {} };
  for (let i = 0; i < CACHE_MAX_ENTRIES + 50; i++) big.entries['npm:x' + i] = { t: now - i, v: { status: 200, body: {} } };
  const target2 = file(big);
  const cache2 = new Cache(target2);
  cache2.compact(now);
  assert.strictEqual(Object.keys(cache2.data).length, CACHE_MAX_ENTRIES, 'the cap is respected');
  fs.rmSync(path.dirname(target), { recursive: true, force: true });
  fs.rmSync(path.dirname(target2), { recursive: true, force: true });
  console.log('  ok   compaction drops stale entries, keeps pinned ones, and respects the cap');
}

// 4. Two roots in one run: both are scanned, and the answers of both survive.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-cache-run-'));
  const cachePath = path.join(dir, 'cache.json');
  // A run that learns nothing new must not rewrite the file.
  fs.copyFileSync(CACHE, cachePath);
  const before = fs.readFileSync(cachePath, 'utf8');
  const res = spawnSync(process.execPath,
    [CLI, 'check', 'fixtures/pins', 'fixtures/lockfiles', '--offline', '--cache', cachePath, '--ci'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1);
  assert.match(res.stdout, /across 2 roots/);
  assert.strictEqual(fs.readFileSync(cachePath, 'utf8'), before, 'an offline run with answers in hand writes nothing');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   two roots run together and the cache file stays valid');
}

console.log('cache suite passed');

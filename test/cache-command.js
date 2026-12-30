'use strict';
// 4.8.0: `slopwright cache` handles the cache on purpose - inspect it, prune what
// expired, or age it out - and never drops a pinned answer.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { summarise, drop } = require('../src/cachecmd.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const DAY = 86400000;

function dir(entries) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-cachecmd-'));
  if (entries) fs.writeFileSync(path.join(d, '.slopwright-cache.json'), JSON.stringify({ version: 1, entries }));
  return d;
}

function run(cwd, args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

const now = Date.now();
const sample = {
  'npm:fresh': { t: now - 1000, v: { status: 200 } },
  'npm:old': { t: now - 9 * DAY, v: { status: 200 } },
  'npm:ancient': { t: now - 40 * DAY, v: { status: 200 } },
  'npm:pinned': { t: now - 40 * DAY, v: { status: 200 }, pinned: true }
};

// 1. The arithmetic: pinned is counted apart and never expires.
{
  const summary = summarise(sample, now);
  assert.strictEqual(summary.entries, 4);
  assert.strictEqual(summary.pinned, 1);
  assert.strictEqual(summary.expired, 2, 'the 9-day and 40-day entries are past the 24h lifetime');
  assert.ok(summary.oldest < summary.newest);
  const pruned = drop(sample, { expiredOnly: true, now });
  assert.strictEqual(pruned.dropped, 2);
  assert.deepStrictEqual(Object.keys(pruned.kept).sort(), ['npm:fresh', 'npm:pinned']);
  console.log('  ok   pinned entries are counted apart and never dropped');
}

// 2. Inspect: counts, and the file it read.
{
  const d = dir(sample);
  const res = run(d, ['cache']);
  assert.strictEqual(res.status, 0);
  assert.match(res.stdout, /4 entries\s+·\s+1 pinned\s+·\s+2 older than the 24h lifetime/);
  assert.match(res.stdout, /oldest .* newest /);
  const doc = JSON.parse(run(d, ['cache', '--json']).stdout);
  assert.strictEqual(doc.summary.entries, 4);
  assert.strictEqual(doc.summary.expired, 2);
  assert.strictEqual(doc.missing, false);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   inspect reports the cache it read, as text and as JSON');
}

// 3. Prune drops what expired and keeps the rest, including the pinned entry.
{
  const d = dir(sample);
  const res = run(d, ['cache', 'prune']);
  assert.strictEqual(res.status, 0);
  assert.match(res.stdout, /dropped 2 entries, kept 2/);
  const after = JSON.parse(fs.readFileSync(path.join(d, '.slopwright-cache.json'), 'utf8'));
  assert.deepStrictEqual(Object.keys(after.entries).sort(), ['npm:fresh', 'npm:pinned']);
  assert.strictEqual(after.version, 1, 'the file keeps its shape');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   prune drops the expired entries and keeps the pinned one');
}

// 4. Expire is a deliberate age, not the default lifetime.
{
  const d = dir(sample);
  assert.strictEqual(run(d, ['cache', 'expire', '30']).status, 0);
  const after = JSON.parse(fs.readFileSync(path.join(d, '.slopwright-cache.json'), 'utf8'));
  assert.deepStrictEqual(Object.keys(after.entries).sort(), ['npm:fresh', 'npm:old', 'npm:pinned'],
    'only the 40-day entry is older than 30 days; the 9-day one is kept');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   expire takes a number of days and keeps what is younger');
}

// 5. Nothing to do, and bad input, are both clear.
{
  const empty = dir();
  assert.strictEqual(run(empty, ['cache']).status, 0);
  assert.match(run(empty, ['cache']).stdout, /no cache at /);
  assert.match(run(empty, ['cache', 'prune']).stdout, /nothing to drop/);
  fs.rmSync(empty, { recursive: true, force: true });

  const bad = dir();
  fs.writeFileSync(path.join(bad, '.slopwright-cache.json'), 'not json');
  const res = run(bad, ['cache']);
  assert.strictEqual(res.status, 2, 'a cache nobody can read is a failure');
  assert.match(res.stderr, /cannot read /);
  assert.strictEqual(run(bad, ['cache', 'expire', 'soon']).status, 2);
  assert.strictEqual(run(bad, ['cache', 'nonsense']).status, 2);
  fs.rmSync(bad, { recursive: true, force: true });
  console.log('  ok   a missing cache is fine, an unreadable one and bad arguments are not');
}

// 6. A pruned cache still works for the next scan: the tool refills it.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-cachecmd-scan-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: 'x', dependencies: { express: '^5.0.0' } }));
  run(d, ['cache', 'prune']);
  const res = spawnSync(process.execPath, [CLI, 'check', d, '--offline', '--cache', path.join(d, '.slopwright-cache.json'), '--ci'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  // An offline scan of a popular name answers from the bundled snapshot, so it has
  // nothing to write: the point is that a pruned cache does not break the run.
  assert.match(res.stdout, /1 ok/, 'the scan still answers');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a pruned cache does not break the next scan');
}

console.log('cache-command suite passed');

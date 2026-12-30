'use strict';
// 3.4.0: `slopwright doctor` answers one question - is this install telling me the
// truth right now - and a check nobody could run is never a pass.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { doctor, verdictOf, renderDoctor } = require('../src/doctor.js');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const DATA = path.join(ROOT, 'data');
const SNAPSHOT = path.join(DATA, 'snapshot.json');

async function main() {
function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: cwd || ROOT, encoding: 'utf8' });
}

function dir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-doctor-')); }

function snapshotAt(dirPath, generated, entries) {
  const file = path.join(dirPath, 'snapshot.json');
  fs.writeFileSync(file, JSON.stringify({ generated, entries: entries || { 'npm:express': { status: 200, body: { latest: '5.1.0' } } } }));
  return file;
}

// 1. A current install: every check ok, exit 0, and one plain sentence.
{
  const d = dir();
  const result = await doctor({ root: d, flags: { offline: true }, dataDir: DATA, snapshotFile: SNAPSHOT, version: '9.9.9' });
  const ids = result.checks.map((c) => c.id);
  for (const id of ['version', 'data', 'snapshot', 'config', 'cache', 'registry-npm', 'registry-pypi', 'registry-cargo', 'registry-go']) {
    assert.ok(ids.includes(id), 'missing check ' + id);
  }
  assert.strictEqual(result.exitCode, 0, JSON.stringify(result.checks));
  assert.match(result.sentence, /^This install is current/);
  assert.strictEqual(result.stale, false);
  // Offline means not asked, and it says so instead of claiming a pass.
  const go = result.checks.find((c) => c.id === 'registry-go');
  assert.match(go.detail, /not asked \(--offline\)/);
  const text = renderDoctor(result);
  assert.match(text, /version\s+slopwright 9\.9\.9/);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a current install reports every check and exits 0');
}

// 2. A snapshot past its age is stale: a warning, exit 1, and the fix named.
{
  const d = dir();
  const old = snapshotAt(d, new Date(Date.now() - 200 * 86400000).toISOString().slice(0, 10));
  const result = await doctor({ root: d, flags: { offline: true }, dataDir: DATA, snapshotFile: old, version: '9.9.9' });
  const snap = result.checks.find((c) => c.id === 'snapshot');
  assert.strictEqual(snap.status, 'warn');
  assert.match(snap.detail, /200 days old/);
  assert.match(snap.detail, /update-db/);
  assert.strictEqual(result.exitCode, 1);
  assert.strictEqual(result.stale, true);
  assert.match(result.sentence, /^This install is stale/);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a snapshot past its age is stale, and the fix is named');
}

// 3. A broken snapshot or a bad config is a fail, exit 2, and the first thing said.
{
  const d = dir();
  const broken = path.join(d, 'snapshot.json');
  fs.writeFileSync(broken, '{not json');
  const result = await doctor({ root: d, flags: { offline: true }, dataDir: DATA, snapshotFile: broken, version: '9.9.9' });
  assert.strictEqual(result.checks.find((c) => c.id === 'snapshot').status, 'fail');
  assert.strictEqual(result.exitCode, 2);
  assert.match(result.sentence, /^This install is broken/);
  fs.rmSync(d, { recursive: true, force: true });

  const e = dir();
  fs.writeFileSync(path.join(e, '.slopwrightrc.json'), '{"minAgeDays": "seven"}');
  const bad = await doctor({ root: e, flags: { offline: true }, dataDir: DATA, snapshotFile: SNAPSHOT, version: '9.9.9' });
  const config = bad.checks.find((c) => c.id === 'config');
  assert.strictEqual(config.status, 'fail');
  assert.match(config.detail, /minAgeDays/);
  assert.strictEqual(bad.exitCode, 2);
  fs.rmSync(e, { recursive: true, force: true });
  console.log('  ok   a broken snapshot and a bad config are failures, not warnings');
}

// 4. A cache that cannot be read is said out loud, not treated as empty.
{
  const d = dir();
  const cache = path.join(d, 'cache.json');
  fs.writeFileSync(cache, 'not json at all');
  const result = await doctor({ root: d, flags: { offline: true, cache }, dataDir: DATA, snapshotFile: SNAPSHOT, version: '9.9.9' });
  const c = result.checks.find((x) => x.id === 'cache');
  assert.strictEqual(c.status, 'warn');
  assert.match(c.detail, /unreadable/);
  assert.strictEqual(result.exitCode, 1);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   an unreadable cache is a warning with the reason');
}

// 5. The verdict is decided in one place, and fail beats warn.
{
  assert.strictEqual(verdictOf([{ id: 'version', status: 'ok', detail: '' }]).exitCode, 0);
  assert.strictEqual(verdictOf([{ id: 'snapshot', status: 'warn', detail: 'old' }]).exitCode, 1);
  assert.strictEqual(verdictOf([{ id: 'snapshot', status: 'warn', detail: 'old' },
    { id: 'config', status: 'fail', detail: 'bad' }]).exitCode, 2);
  console.log('  ok   fail beats warn beats ok');
}

// 6. The command itself, as a person runs it.
{
  const out = run(['doctor', '--offline']);
  assert.strictEqual(out.status, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /This install is current/);
  const json = run(['doctor', '--offline', '--json']);
  const doc = JSON.parse(json.stdout);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
  assert.ok(Array.isArray(doc.checks) && doc.checks.length >= 9);
  assert.strictEqual(typeof doc.summary, 'string');
  console.log('  ok   doctor runs offline from the command line, text and JSON');
}

}

main().then(() => console.log('doctor suite passed')).catch((err) => { console.error(err); process.exit(1); });

'use strict';
// 24.9.0: an offline answer is only as good as its date. Every row of the shipped snapshot
// names the endpoint it came from and the day it was fetched, and a snapshot older than the
// stated age says so in the verdict's own sentence instead of passing a shipped record off as
// today's fact.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const { Snapshot, STALE_DAYS } = require('../src/snapshot.js');

function row(name) {
  return { status: 200, endpoint: 'https://registry.npmjs.org/', body: {
    name, description: 'a package', created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z',
    latest: '1.0.0', maintainers: ['owner'], versionCount: 1, versions: ['1.0.0']
  } };
}

// A snapshot file with one row, dated `days` days ago.
function snapshotFile(dir, days) {
  const at = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const file = path.join(dir, 'snap-' + days + '.json');
  fs.writeFileSync(file, JSON.stringify({
    generated: at, fetchedAt: at, source: 'test',
    entries: { 'npm:snapshot-probe': Object.assign(row('snapshot-probe'), { fetchedAt: at }) }
  }));
  return file;
}

function check(file) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-snap-tree-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      name: 'snap-tree', version: '1.0.0', dependencies: { 'snapshot-probe': '^1.0.0' }
    }));
    const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--json',
      '--cache', path.join(dir, 'cache.json')], {
      cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { SLOPWRIGHT_SNAPSHOT: file })
    });
    return { res, doc: JSON.parse(res.stdout) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-snap-'));
try {
  // The shipped snapshot: every row names its endpoint and its date.
  const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'snapshot.json'), 'utf8'));
  const rows = Object.entries(shipped.entries);
  assert.ok(rows.length > 0, 'the shipped snapshot has rows');
  for (const [key, entry] of rows) {
    assert.match(String(entry.endpoint || ''), /^https?:\/\//, key + ' names the endpoint it came from');
    assert.match(String(entry.fetchedAt || ''), /^\d{4}-\d{2}-\d{2}/, key + ' names the day it was fetched');
  }

  // A fresh snapshot answers plainly.
  const fresh = check(snapshotFile(dir, 1));
  const freshRow = fresh.doc.packages.find((p) => p.name === 'snapshot-probe');
  assert.ok(freshRow, 'the name is judged from the snapshot');
  assert.ok(!/days old/.test(freshRow.reason), 'a fresh snapshot does not apologise: ' + freshRow.reason);

  // A stale one says how old it is, in the verdict's own sentence.
  const stale = check(snapshotFile(dir, STALE_DAYS + 30));
  const staleRow = stale.doc.packages.find((p) => p.name === 'snapshot-probe');
  assert.ok(staleRow, 'the name is still judged');
  assert.match(staleRow.reason, new RegExp('snapshot ' + (STALE_DAYS + 30) + ' days old'), 'the age is named: ' + staleRow.reason);
  assert.match(staleRow.reason, /may have moved since/, 'and what it means: ' + staleRow.reason);
  assert.notStrictEqual(staleRow.reason, freshRow.reason, 'the wording changes with the age');
  assert.strictEqual(staleRow.verdict, freshRow.verdict, 'and the verdict itself does not: the record still says what it says');

  // The threshold is one stated number, not a scattered constant.
  assert.strictEqual(typeof STALE_DAYS, 'number');
  const snap = new Snapshot({ generated: '2026-01-01', entries: { 'npm:old': row('old') } });
  assert.strictEqual(snap.provenance('npm:old').stale, true, 'an old row is stale');
  const undated = new Snapshot({ generated: null, entries: { 'npm:x': { status: 200, body: {} } } });
  assert.strictEqual(undated.provenance('npm:x').stale, true, 'an undated row is unknown, not fresh');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('snapshot-provenance suite passed');

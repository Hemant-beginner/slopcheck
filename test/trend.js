'use strict';
// 8.2.0: --trend. The history read back as a table, with the change beside each count,
// so a person sees whether the tree is getting better or worse.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { trend, renderTrend } = require('../src/history.js');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(dir, ...args) {
  return spawnSync(process.execPath, [CLI, 'check', '.', '--offline', '--cache', CACHE, ...args],
    { cwd: dir, encoding: 'utf8' });
}

// 1. The rows: the last N, oldest first, each with its change against the one above.
{
  const entries = [
    { at: '2026-12-01T10:00:00Z', version: '8.0.0', counts: { blocked: 2, warned: 1, ok: 4, unknown: 0 } },
    { at: '2026-12-02T10:00:00Z', version: '8.1.0', counts: { blocked: 1, warned: 1, ok: 5, unknown: 0 } },
    { at: '2026-12-03T10:00:00Z', version: '8.1.0', counts: { blocked: 1, warned: 0, ok: 6, unknown: 0 } }
  ];
  const rows = trend(entries, 2);
  assert.strictEqual(rows.length, 2, 'the last two, not all three');
  assert.strictEqual(rows[0].at, '2026-12-02T10:00:00Z');
  assert.deepStrictEqual(rows[0].change, { blocked: -1, warned: 0, ok: 1, unknown: 0 });
  assert.deepStrictEqual(rows[1].change, { blocked: 0, warned: -1, ok: 1, unknown: 0 });
  const text = renderTrend(rows, 'h.jsonl');
  assert.match(text, /when\s+blocked\s+warned\s+ok\s+unchecked/);
  assert.match(text, /2 run\(s\) from h\.jsonl/);
  assert.strictEqual(trend(entries, 99).length, 3, 'asking for more than there is gives what there is');
  console.log('  ok   the rows are the last N, with the change against the run above');
}

// 2. End to end: a scan recorded twice, then read back, and the JSON carries the rows.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-trend-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 't', version: '1.0.0', dependencies: { lodahs: '1.0.0' } }));
  const file = path.join(dir, 'h.jsonl');
  run(dir, '--history', file);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 't', version: '1.0.0', dependencies: { express: '4.18.2' } }));
  run(dir, '--history', file);
  const res = spawnSync(process.execPath, [CLI, 'check', '.', '--offline', '--cache', CACHE, '--trend', '5', '--history', file],
    { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /slopwright {2}trend/);
  assert.match(res.stdout, /2 run\(s\) from/);
  assert.match(res.stdout, /-1/, 'the block that went away is marked');
  const json = spawnSync(process.execPath, [CLI, 'check', '.', '--offline', '--cache', CACHE, '--trend', '5', '--history', file, '--json'],
    { cwd: dir, encoding: 'utf8' });
  const doc = JSON.parse(json.stdout);
  assert.strictEqual(doc.rows.length, 2);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(doc.rows[1].change.blocked, -1);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   two recorded runs read back as a table, and as JSON');
}

// 3. No history at all is a refusal with a sentence, not an empty table.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-trend-none-'));
  const res = spawnSync(process.execPath, [CLI, 'check', '.', '--offline', '--cache', CACHE, '--trend', '--history', path.join(dir, 'none.jsonl')],
    { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /no recorded runs in .*; run a scan with --history first/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   no history is a refusal that says how to make one');
}

console.log('trend suite passed');

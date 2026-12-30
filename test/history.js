'use strict';
// 8.1.0: --history. A run records itself, and the next run says what changed. The
// numbers a person reads have to be the difference between two entries, not a guess.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { read, delta, describe: describeDelta } = require('../src/history.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-history-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  return dir;
}

function run(dir, ...args) {
  return spawnSync(process.execPath, [CLI, 'check', '.', '--offline', '--cache', CACHE, ...args],
    { cwd: dir, encoding: 'utf8' });
}

// 1. The arithmetic: a delta is the difference, count by count, with its sign.
{
  const previous = { counts: { blocked: 2, warned: 1, ok: 5, unknown: 0 } };
  const now = { counts: { blocked: 3, warned: 0, ok: 5, unknown: 1 } };
  const d = delta(previous, now);
  assert.strictEqual(d.blocked.change, 1);
  assert.strictEqual(d.warned.change, -1);
  assert.strictEqual(d.ok.change, 0);
  assert.strictEqual(d.unknown.change, 1);
  assert.match(describeDelta(d), /3 blocked \(\+1\), 0 warned \(-1\), 1 unknown \(\+1\) since the last recorded run/);
  assert.strictEqual(describeDelta(delta(now, now)), 'no change since the last recorded run');
  console.log('  ok   a delta is the difference, and it reads with its sign');
}

// 2. Three runs: the first is recorded, the second sees the change, the third sees none.
{
  const dir = project({ 'package.json': JSON.stringify({ name: 'h', version: '1.0.0', dependencies: { lodahs: '1.0.0' } }) });
  const file = path.join(dir, 'history.jsonl');
  const first = run(dir, '--history', file);
  assert.match(first.stdout, /first recorded run/);
  assert.strictEqual(fs.readFileSync(file, 'utf8').trim().split('\n').length, 1, 'one line per run');

  // A clean project, recorded against the same history: the block goes away.
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'h', version: '1.0.0', dependencies: { express: '4.18.2' } }));
  const second = run(dir, '--history', file);
  assert.match(second.stdout, /1 blocked \(-1\)|blocked \(-1\)/);
  const third = run(dir, '--history', file);
  assert.match(third.stdout, /no change since the last recorded run/);
  const entries = read(file).entries;
  assert.strictEqual(entries.length, 3);
  assert.strictEqual(entries[0].counts.blocked, 1);
  assert.strictEqual(entries[1].counts.blocked, 0);
  assert.ok(entries[2].at >= entries[1].at, 'the entries are in order');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   three runs: recorded, changed, unchanged');
}

// 3. The JSON carries the entry, the previous one, the delta and the sentence.
{
  const dir = project({ 'package.json': JSON.stringify({ name: 'j', version: '1.0.0', dependencies: { lodahs: '1.0.0' } }) });
  const file = path.join(dir, 'h.jsonl');
  run(dir, '--history', file);
  const res = run(dir, '--history', file, '--json');
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.history.file, file);
  assert.ok(doc.history.entry.at && doc.history.entry.version);
  assert.ok(doc.history.previous, 'the previous entry is named');
  assert.strictEqual(doc.history.delta.blocked.change, 0);
  assert.match(doc.history.sentence, /no change/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the JSON carries the entry, the previous one and the delta');
}

// 4. A history nobody can read stops the run instead of being replaced.
{
  const dir = project({ 'package.json': JSON.stringify({ name: 'b', version: '1.0.0', dependencies: { express: '4.18.2' } }) });
  const file = path.join(dir, 'broken.jsonl');
  fs.writeFileSync(file, '{"at":"2026-01-01T00:00:00Z","counts":{"blocked":0}}\nnot json\n');
  const res = run(dir, '--history', file);
  assert.strictEqual(res.status, 2, 'a broken history is a refusal');
  assert.match(res.stderr, /line 2 of .* is not valid JSON/);
  assert.strictEqual(fs.readFileSync(file, 'utf8').split('\n').length, 3, 'and the file is untouched');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a broken history is refused, and left alone');
}

console.log('history suite passed');

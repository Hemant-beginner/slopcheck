'use strict';
// 18.1.0: history compaction. A nightly monitor writes a run a day and most of them say
// nothing, which makes the file unreadable within a quarter. Compaction folds runs that
// record exactly the same thing into one entry that keeps the first and last time and the
// number folded - and every change stays, which is the thing this test checks.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const history = require('../src/history.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

// Ninety runs: mostly quiet nights, three of them carry a change.
function entries() {
  const out = [];
  for (let i = 0; i < 90; i++) {
    const day = String((i % 28) + 1).padStart(2, '0');
    const month = String(Math.floor(i / 28) + 1).padStart(2, '0');
    const findings = i < 30 ? [] : i < 60 ? ['npm:lodahs'] : ['npm:lodahs', 'npm:reqeusts'];
    out.push({
      at: '2026-' + month + '-' + day + 'T02:00:00.000Z',
      version: '18.0.0',
      root: '/work/app',
      counts: { blocked: findings.length, warned: 0, ok: 10, unknown: 0 },
      findings
    });
  }
  return out;
}

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. The pure function: identical runs fold, different ones do not, and the folded entry
// keeps the first time, the last time and how many it was.
{
  const { entries: kept, folded } = history.compact(entries());
  assert.ok(folded > 80, 'most of ninety quiet runs fold: ' + folded);
  assert.strictEqual(kept.length, 3, 'three runs record three different things: ' + kept.length);
  assert.strictEqual(kept[0].at, '2026-01-01T02:00:00.000Z', 'the first time is kept');
  assert.strictEqual(kept[0].lastAt, '2026-02-02T02:00:00.000Z', 'and the last');
  assert.strictEqual(kept[0].repeat, 30, 'and how many it was: ' + kept[0].repeat);
  assert.strictEqual(kept[0].findings.length, 0);
  assert.deepStrictEqual(kept[2].findings, ['npm:lodahs', 'npm:reqeusts']);
  console.log('  ok   identical runs fold, and the folded entry keeps the first time, the last and the count');
}

// 2. Every change survives compaction: the list of added and resolved names is the same.
{
  const before = history.changes(entries());
  const { entries: kept } = history.compact(entries());
  const after = history.changes(kept);
  assert.deepStrictEqual(after, before, 'compaction changed the change list');
  assert.strictEqual(before.length, 2, 'the fixture has two changes: ' + JSON.stringify(before));
  console.log('  ok   the change list is exactly what it was before compaction');
}

// 3. The command: it writes a smaller file, reports what it folded, and a dry run writes
// nothing.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-compact-'));
  const file = path.join(dir, 'history.jsonl');
  fs.writeFileSync(file, entries().map((e) => JSON.stringify(e)).join('\n') + '\n');
  const before = fs.readFileSync(file, 'utf8');

  const dry = run(['history', dir, '--history', file, '--compact', '--dry-run'], dir);
  assert.strictEqual(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /folded/, dry.stdout);
  assert.match(dry.stdout, /dry run, nothing written/, dry.stdout);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'a dry run writes nothing');

  const real = run(['history', dir, '--history', file, '--compact', '--json'], dir);
  assert.strictEqual(real.status, 0, real.stdout + real.stderr);
  const doc = JSON.parse(real.stdout);
  assert.strictEqual(doc.before, 90);
  assert.strictEqual(doc.after, 3, 'the file is three entries: ' + real.stdout);
  assert.strictEqual(doc.changes, 2, 'and both changes are still there');
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  assert.strictEqual(lines.length, 3, 'the file itself is compacted');
  assert.doesNotThrow(() => lines.forEach((l) => JSON.parse(l)), 'and every line is still an entry');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the command compacts the file, keeps every change, and a dry run writes nothing');
}

console.log('history-compact suite passed');

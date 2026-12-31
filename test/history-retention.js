'use strict';
// 18.7.0: retention. Old runs can go; the run a live waiver cites cannot, because that
// entry is the evidence the decision was taken against. A dry run writes nothing.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const history = require('../src/history.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: cwd || ROOT, encoding: 'utf8' });
}

const day = 24 * 60 * 60 * 1000;
function entry(daysAgo, runId, blocked) {
  return { at: new Date(Date.now() - daysAgo * day).toISOString(), version: '18.6.0', runId,
    root: '/work/app', counts: { blocked, warned: 0, ok: 5, unknown: 0 }, findings: [] };
}

// 1. The module splits at the cutoff and keeps the order of the file.
{
  const entries = [entry(90, 'aaaa1111', 1), entry(40, 'bbbb2222', 2), entry(2, 'cccc3333', 3)];
  const split = history.retention(entries, 30);
  assert.deepStrictEqual(split.drop.map((e) => e.runId), ['aaaa1111', 'bbbb2222']);
  assert.deepStrictEqual(split.keep.map((e) => e.runId), ['cccc3333']);
  assert.ok(split.cutoff, 'the cutoff is reported, not implied');
  console.log('  ok   retention splits entries at the cutoff and says where it was');
}

// 2. A live waiver citing the oldest entry keeps it, and the command names it.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-keep-'));
  const file = path.join(dir, 'history.jsonl');
  const oldest = entry(120, 'aaaa1111', 1);
  fs.writeFileSync(file, [oldest, entry(60, 'bbbb2222', 2), entry(1, 'cccc3333', 3)]
    .map((e) => JSON.stringify(e)).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({
    ignore: [{ name: 'lodahs', reason: 'internal fork', until: '2099-01-01', owner: 'hemant', run: 'aaaa1111' }]
  }, null, 2) + '\n');

  // A dry run says what would happen and writes nothing.
  const dry = run(['history', dir, '--history', file, '--keep', '30', '--dry-run']);
  assert.strictEqual(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /dry run, nothing written/, dry.stdout);
  assert.strictEqual(fs.readFileSync(file, 'utf8').trim().split('\n').length, 3, 'a dry run leaves the file alone');

  const kept = run(['history', dir, '--history', file, '--keep', '30']);
  assert.strictEqual(kept.status, 0, kept.stdout + kept.stderr);
  assert.match(kept.stdout, /kept 2 of 3 entries/, kept.stdout);
  assert.match(kept.stdout, /a live waiver cites it: lodahs/, kept.stdout);
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepStrictEqual(lines.map((e) => e.runId), ['aaaa1111', 'cccc3333'],
    'the cited entry stays, the uncited old one goes, and the order is the order runs happened in');
  console.log('  ok   a live waiver holds its entry, the command names it, and a dry run writes nothing');
  fs.rmSync(dir, { recursive: true, force: true });
}

// 3. An expired waiver holds nothing: it no longer silences anything, so its entry goes.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-keep-expired-'));
  const file = path.join(dir, 'history.jsonl');
  fs.writeFileSync(file, [entry(120, 'aaaa1111', 1), entry(1, 'cccc3333', 3)].map((e) => JSON.stringify(e)).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({
    ignore: [{ name: 'lodahs', reason: 'stale', until: '2020-01-01', run: 'aaaa1111' }]
  }, null, 2) + '\n');
  const res = run(['history', dir, '--history', file, '--keep', '30', '--json']);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.deepStrictEqual(doc.protected, [], 'an expired waiver protects nothing');
  assert.strictEqual(doc.kept, 1);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an expired waiver does not hold an entry back');
}

// 4. A number is required, and a bad one is refused rather than read as zero.
{
  const res = run(['history', '.', '--history', path.join(os.tmpdir(), 'nope.jsonl'), '--keep', 'soon']);
  assert.notStrictEqual(res.status, 0);
  console.log('  ok   --keep with something that is not a number of days is refused');
}

console.log('history-retention suite passed');

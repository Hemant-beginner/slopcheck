'use strict';
// 26.9.0: the accepted ledger. An acceptance is a decision, and a decision that lives only in
// somebody's memory is not reviewable. Each one is recorded with who accepted it, when, why and
// what the tool knew at the time, so a later policy change cannot rewrite the original.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-ledger-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'l', version: '1.0.0', dependencies: { expresss: '^4.0.0', lodahs: '^4.0.0' },
  }, null, 2));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({
    ignore: [{ name: 'lodahs', reason: 'audited by hand', owner: '@hemant', decided: '2026-12-20' }],
  }, null, 2));
  fs.writeFileSync(path.join(dir, 'baseline.json'), JSON.stringify({
    names: [{ name: 'npm:expresss', reason: 'scheduled for removal', owner: '@priya', decided: '2026-12-28' }],
  }, null, 2));
  return dir;
}

const ledgerFile = (dir) => path.join(dir, '.slopwright-ledger.json');

// 1. An acceptance is recorded with who, when, why and the evidence at the time.
{
  const dir = tree();
  const res = run(['ledger', 'record', dir, '--offline', '--cache', CACHE, '--baseline', path.join(dir, 'baseline.json')]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const book = JSON.parse(fs.readFileSync(ledgerFile(dir), 'utf8'));
  const names = book.entries.map((e) => e.name).sort();
  assert.deepStrictEqual(names, ['expresss', 'lodahs'], 'both acceptances are in the ledger');
  const waived = book.entries.find((e) => e.name === 'lodahs');
  assert.strictEqual(waived.owner, '@hemant');
  assert.strictEqual(waived.decided, '2026-12-20');
  assert.strictEqual(waived.reason, 'audited by hand');
  const accepted = book.entries.find((e) => e.name === 'expresss');
  assert.strictEqual(accepted.owner, '@priya');
  assert.strictEqual(accepted.decided, '2026-12-28');
  assert.ok(accepted.evidence.endpoint, 'the evidence at the time is recorded: ' + JSON.stringify(accepted.evidence));
  assert.ok(accepted.evidence.fetchedAt, 'including when the answer was asked for');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an acceptance is recorded with who, when, why and the evidence at the time');
}

// 2. The ledger is a record, not a mirror: running again does not duplicate, and a later policy
//    change does not rewrite what was recorded.
{
  const dir = tree();
  run(['ledger', 'record', dir, '--offline', '--cache', CACHE, '--baseline', path.join(dir, 'baseline.json')]);
  const first = fs.readFileSync(ledgerFile(dir), 'utf8');
  run(['ledger', 'record', dir, '--offline', '--cache', CACHE, '--baseline', path.join(dir, 'baseline.json')]);
  assert.strictEqual(fs.readFileSync(ledgerFile(dir), 'utf8'), first, 'a second record changes nothing');
  // A policy change: the baseline is gone, so expresss is a finding again.
  fs.rmSync(path.join(dir, 'baseline.json'));
  const after = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  assert.match(after.stdout, /BLOCK/, 'the name is blocked again after the policy change');
  const book = JSON.parse(fs.readFileSync(ledgerFile(dir), 'utf8'));
  const accepted = book.entries.find((e) => e.name === 'expresss');
  assert.strictEqual(accepted.owner, '@priya', 'and the ledger still says who accepted it');
  assert.ok(accepted.evidence.fetchedAt, 'with the evidence it had when the decision was taken');
  assert.strictEqual(fs.readFileSync(ledgerFile(dir), 'utf8'), first, 'the policy change rewrote nothing in the ledger');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the ledger still explains the original decision after the policy changes');
}

// 3. Reading the ledger says who, when and why in one line each, and says so when there is none.
{
  const dir = tree();
  const empty = run(['ledger', dir]);
  assert.match(empty.stdout, /no acceptances recorded yet: run `slopwright ledger record`/);
  run(['ledger', 'record', dir, '--offline', '--cache', CACHE, '--baseline', path.join(dir, 'baseline.json')]);
  const text = run(['ledger', dir]).stdout;
  assert.match(text, /npm:lodahs\s+because audited by hand\s+by @hemant on 2026-12-20/, text);
  assert.match(text, /npm:expresss\s+.*by @priya on 2026-12-28/, text);
  const json = JSON.parse(run(['ledger', dir, '--json']).stdout);
  assert.strictEqual(json.entries.length, 2, 'and the same two entries in JSON');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the ledger reads back as who, when and why, in text and in JSON');
}

// 4. A name the tool never asked about is recorded honestly: no evidence, said plainly.
{
  const dir = tree();
  run(['ledger', 'record', dir, '--offline', '--cache', CACHE]);
  const text = run(['ledger', dir]).stdout;
  assert.match(text, /no evidence recorded \(the name was accepted before this run asked\)/, text);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a name accepted before the run asked carries no invented evidence');
}

console.log('ledger suite passed');

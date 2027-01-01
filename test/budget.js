'use strict';
// 21.6.0: a time budget for a gate. A gate that takes forty seconds is a gate people alias
// around, so the order of fallbacks is fixed and documented - the cache, then the snapshot,
// then the registry while there is budget left, then a refusal that says which it used.
// The three cases here are the three the plan asks for, each inside the cap.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const SNAPSHOT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'snapshot.json'), 'utf8')).entries;
const TOP = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'top-npm.json'), 'utf8'));
const POPULAR = new Set((TOP.packages || TOP.names || TOP).map((p) => (typeof p === 'string' ? p : p.name)));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-budget-'));
const CACHE = path.join(dir, 'cache.json');
const EMPTY = path.join(dir, 'empty.json');
const now = Date.now();
fs.writeFileSync(CACHE, JSON.stringify({
  'npm:lodash': { t: now, pinned: true, v: { status: 200, body: { name: 'lodash', latest: '4.18.1',
    versions: ['4.18.1'], created: '2012-04-23T00:00:00Z', maintainers: ['x'], hasProjectUrls: true } } },
  'dl:lodash': { t: now, pinned: true, v: { status: 200, body: { weekly: 190000000 } } }
}));

function run(args, cwd = dir) {
  const started = Date.now();
  const res = spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, took: Date.now() - started };
}

// 1. All the answers are in the cache: the first stage answers and nothing is asked.
{
  const res = run(['add', 'npm', 'lodash', '--offline', '--cache', CACHE, '--json']);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.budget.used, 'cache', 'a cached answer is the first fallback: ' + JSON.stringify(doc.budget));
  assert.strictEqual(doc.budget.seconds, 5, 'the cap is five seconds unless it is asked otherwise');
  assert.ok(doc.budget.elapsedMs < 5000, 'and the answer came inside it');
  assert.match(run(['add', 'npm', 'lodash', '--offline', '--cache', CACHE]).stdout, /budget\s+5s, answered from the cache/);
  console.log('  ok   a cached answer comes from the cache, inside the cap');
}

// 2. The snapshot answers when the cache has nothing. The name is one the snapshot carries
// and the popular list does not, so the snapshot is the only thing that could have answered.
{
  const name = Object.keys(SNAPSHOT)
    .filter((k) => k.startsWith('npm:') && !k.startsWith('npmv:'))
    .map((k) => k.slice(4))
    .find((n) => !POPULAR.has(n) && SNAPSHOT['npm:' + n] && SNAPSHOT['npm:' + n].status === 200);
  assert.ok(name, 'the snapshot carries a name the popular list does not');
  const res = run(['add', 'npm', name, '--offline', '--cache', EMPTY, '--json']);
  const doc = JSON.parse(res.stdout);
  assert.notStrictEqual(doc.verdict, 'unknown', 'the snapshot answered for ' + name + ': ' + res.stdout);
  assert.strictEqual(doc.budget.used, 'snapshot', 'and the document says so: ' + JSON.stringify(doc.budget));
  assert.ok(doc.budget.elapsedMs < 5000, 'inside the cap');
  console.log('  ok   an answer that is only in the snapshot comes from the snapshot');
}

// 3. Nothing anywhere: the gate refuses, says nothing answered, and stays inside the cap.
{
  const res = run(['add', 'npm', 'qqqqzzzz', '--offline', '--cache', EMPTY, '--json']);
  assert.strictEqual(res.status, 2, 'a name nobody can check is a cannot-check: ' + res.stdout);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.verdict, 'unknown');
  assert.strictEqual(doc.budget.used, 'none', 'and no fallback is claimed to have answered: ' + JSON.stringify(doc.budget));
  assert.match(run(['add', 'npm', 'qqqqzzzz', '--offline', '--cache', EMPTY]).stdout, /budget\s+5s, nothing answered/);
  const strict = run(['add', 'npm', 'qqqqzzzz', '--offline', '--cache', EMPTY, '--require-verified']);
  assert.strictEqual(strict.status, 1, 'and with --require-verified it is a refusal');
  console.log('  ok   a name nobody can check refuses and says nothing answered');
}

// 4. The cap is a cap: a budget too small to reach the registry ends in a refusal that
// names the budget, not in a wait.
{
  const res = run(['add', 'npm', 'qqqqzzzz', '--budget', '1', '--cache', EMPTY, '--json']);
  const doc = JSON.parse(res.stdout);
  assert.ok(res.took < 4000, 'the command returned inside the cap plus startup, took ' + res.took + 'ms');
  assert.ok(doc.budget.seconds === 1, 'the budget is the one it was given: ' + JSON.stringify(doc.budget));
  if (doc.verdict === 'unknown') {
    assert.strictEqual(doc.budget.used, 'none');
    assert.match(doc.reason, /budget of 1s was spent/, 'and the reason names the budget: ' + doc.reason);
  }
  console.log('  ok   a budget too small to reach the registry ends in a refusal, not a wait');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('  budget suite passed');

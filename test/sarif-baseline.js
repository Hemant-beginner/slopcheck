'use strict';
// 14.6.0: SARIF baseline state. Code scanning re-raises everything it sees, so a team
// that already accepted a name reads the same alert every week and stops reading any of
// them. One run writes a baseline, a second run marks one result unchanged and one new.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-sarif-base-'));
const baseline = path.join(dir, 'baseline.json');
const sarif = path.join(dir, 'run.sarif');

// 1. A baseline written from one run: the fixture has two findings, and this one accepts
//    only the first of them.
{
  fs.writeFileSync(baseline, JSON.stringify({ saved: '2026-12-30', names: [{ name: 'npm:lodahs', reason: 'held by npm, known' }] }, null, 2));
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--sarif', sarif, '--sarif-baseline', baseline]);
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  const doc = JSON.parse(fs.readFileSync(sarif, 'utf8'));
  const states = doc.runs[0].results.map((r) => ({ id: r.ruleId, state: r.baselineState }));
  assert.ok(states.length >= 2, 'the fixture has findings');
  assert.deepStrictEqual(states.filter((s) => s.state === 'unchanged').map((s) => s.id), ['security-holding', 'security-holding'],
    'the name in the baseline is unchanged: ' + JSON.stringify(states));
  assert.deepStrictEqual(states.filter((s) => s.state === 'new').map((s) => s.id), ['not-on-registry', 'not-on-registry'],
    'and the one that is not is new: ' + JSON.stringify(states));
}

// 2. Without a baseline nothing is claimed: the field is absent rather than guessed.
{
  const plain = path.join(dir, 'plain.sarif');
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--sarif', plain]);
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  const doc = JSON.parse(fs.readFileSync(plain, 'utf8'));
  assert.ok(doc.runs[0].results.every((r) => !('baselineState' in r)), 'no baseline, no state');
}

// 3. A baseline that cannot be read is a refusal, not a run with no baseline.
{
  const broken = path.join(dir, 'broken.json');
  fs.writeFileSync(broken, '{ not json');
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--sarif', sarif, '--sarif-baseline', broken]);
  assert.strictEqual(res.status, 2, 'an unreadable baseline exits 2:\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /cannot read the SARIF baseline/, 'and says so:\n' + res.stderr);
}

// 4. A baseline naming every finding marks them all unchanged: the same tree, seen twice.
{
  const all = path.join(dir, 'all.json');
  fs.writeFileSync(all, JSON.stringify({ names: ['npm:lodahs', 'pypi:reqeusts'] }, null, 2));
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--sarif', sarif, '--sarif-baseline', all]);
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  const doc = JSON.parse(fs.readFileSync(sarif, 'utf8'));
  assert.ok(doc.runs[0].results.every((r) => r.baselineState === 'unchanged'), 'every result is unchanged');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('sarif-baseline suite passed');

'use strict';
// 3.0.0: a run can be recorded and replayed. The evidence travels with the
// finding, so a review tomorrow does not depend on what the registry says then.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function comparable(doc) {
  return {
    summary: Object.fromEntries(Object.entries(doc.summary).filter(([k]) =>
      !['networkCalls', 'snapshotHits', 'snapshotDate'].includes(k))),
    packages: doc.packages.map((p) => ({ name: p.name, verdict: p.verdict, reason: p.reason, rule: p.rule }))
  };
}

// 1. Record a run, replay it cold with no network, and get the same answers.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-replay-'));
  const record = path.join(dir, 'run.json');
  const first = run(['check', 'fixtures/ranges', '--offline', '--cache', CACHE, '--record', record, '--json', '--ci']);
  assert.strictEqual(first.status, 1);
  const recorded = JSON.parse(fs.readFileSync(record, 'utf8'));
  assert.strictEqual(recorded.schemaVersion, SCHEMA_VERSION);
  assert.ok(Object.keys(recorded.answers).length > 5, 'the record should carry the answers the run used');

  // A cold cache, no --offline: the replay itself must keep the network off.
  const replay = run(['check', 'fixtures/ranges', '--replay', record, '--cache', path.join(dir, 'cold.json'), '--json', '--ci']);
  assert.strictEqual(replay.status, 1, 'the replayed run should block the same way');
  const second = JSON.parse(replay.stdout);
  assert.deepStrictEqual(comparable(second), comparable(JSON.parse(first.stdout)),
    'a replay must give the same verdicts, reasons and counts');
  assert.strictEqual(second.summary.networkCalls, 0, 'a replay makes no requests');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a recorded run replays with the same verdicts and no network');
}

// 2. A replay file that cannot be read is exit 2, not a silent clean run.
{
  const res = run(['check', 'fixtures/clean', '--replay', '/tmp/no-such-replay.json', '--ci']);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /cannot read the replay file/);
  console.log('  ok   a replay file that is not there exits 2');
}

// 3. A replay whose answers do not cover a name says so rather than guessing.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-replay2-'));
  const project = path.join(dir, 'project');
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({
    name: 'x', dependencies: { notapackagethatanyonehaseverpublished: '^1.0.0' }
  }));
  const record = path.join(dir, 'run.json');
  fs.writeFileSync(record, JSON.stringify({ schemaVersion: 8, version: '3.0.0', root: '.', answers: {} }));
  const res = run(['check', project, '--replay', record, '--cache', path.join(dir, 'cold.json'), '--ci']);
  assert.strictEqual(res.status, 2, 'a name the record does not cover is unchecked, exit 2');
  assert.match(res.stdout, /could not be checked/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a replay that does not cover a name reports it unchecked, exit 2');
}

console.log('replay suite passed');

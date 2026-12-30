'use strict';
// 5.4.0: `explain --all` is the evidence for every finding in one page. It scans
// once and reads what the scan found; it never asks a registry a second question.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { collect } = require('../src/explain-all.js');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const BASE = ['explain', '--all', 'fixtures/before', '--offline', '--cache', CACHE];

// 1. The text page: one block per finding, with the rule's meaning and the
//    evidence the scan already gathered.
{
  const res = run(BASE);
  assert.strictEqual(res.status, 1, 'the fixture has findings, so the exit is 1: ' + res.stderr);
  assert.match(res.stdout, /2 finding\(s\) in /);
  assert.match(res.stdout, /BLOCK\s+lodahs\s+\(npm\)/);
  assert.match(res.stdout, /rule\s+security-holding - /);
  assert.match(res.stdout, /evidence registry npm, name found/);
  assert.match(res.stdout, /range\s+\^1\.0\.0 -> unsatisfied/);
  assert.match(res.stdout, /where\s+package\.json:7/);
  assert.match(res.stdout, /BLOCK\s+reqeusts\s+\(pypi\)/);
  assert.match(res.stdout, /evidence registry pypi, name missing/);
  console.log('  ok   the text page carries the rule, the evidence and every position');
}

// 2. A clean project explains nothing, and says so.
{
  const res = run(['explain', '--all', 'fixtures/clean', '--offline', '--cache', CACHE]);
  assert.strictEqual(res.status, 0);
  assert.match(res.stdout, /nothing to explain: every name that was checked is real/);
  console.log('  ok   a clean project has nothing to explain');
}

// 3. The markdown page is a table a pull request can carry.
{
  const res = run(BASE.concat(['--markdown']));
  assert.strictEqual(res.status, 1);
  assert.match(res.stdout, /^### slopwright: 2 finding\(s\)/);
  assert.match(res.stdout, /\| `lodahs` \| npm \| block \|/);
  assert.match(res.stdout, /latest 0\.0\.1-security/);
  console.log('  ok   the markdown page is a table with the evidence in it');
}

// 4. JSON carries the same findings as data.
{
  const res = run(BASE.concat(['--json']));
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(doc.findings.length, 2);
  const lodahs = doc.findings.find((f) => f.name === 'lodahs');
  assert.strictEqual(lodahs.rule, 'security-holding');
  assert.ok(lodahs.meaning.startsWith('npm has taken this name over'));
  assert.deepStrictEqual(lodahs.where.map((w) => w.file), ['package.json', 'src/app.js']);
  console.log('  ok   the JSON carries the same findings as data');
}

// 5. It does not ask a second question: a recorded scan replays to the same page
//    with the network off and a cold cache.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-explain-all-'));
  const record = path.join(dir, 'run.json');
  const first = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--record', record]);
  assert.strictEqual(first.status, 1);
  const cold = path.join(dir, 'cold.json');
  const replay = run(['explain', '--all', 'fixtures/before', '--replay', record, '--cache', cold]);
  assert.strictEqual(replay.status, 1);
  assert.match(replay.stdout, /2 finding\(s\)/);
  assert.match(replay.stdout, /evidence registry npm, name found/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a recorded scan explains identically with the network off');
}

// 6. The collector marks what the rest of the tool knows: dev, accepted, age.
{
  const results = [
    { name: 'a', ecosystem: 'npm', verdict: 'warn', rule: 'too-new', reason: 'young', dev: true, age: { days: 1, min: 7 },
      info: { status: 200, body: { latest: '1.0.0', latestPublished: '2026-12-29', versions: ['1.0.0'] } },
      occurrences: [{ file: path.join(ROOT, 'package.json'), line: 3 }] },
    { name: 'b', ecosystem: 'npm', verdict: 'block', rule: 'near-name', reason: 'near', accepted: true,
      info: { status: 200, body: { latest: '2.0.0', downloads: { weekly: 10 } } },
      occurrences: [{ file: path.join(ROOT, 'package.json'), line: 4 }] }
  ];
  const entries = collect(results, ROOT);
  assert.strictEqual(entries[0].dev, true);
  assert.strictEqual(entries[0].age.days, 1);
  assert.strictEqual(entries[0].evidence.published, '2026-12-29');
  assert.strictEqual(entries[1].accepted, true);
  assert.strictEqual(entries[1].evidence.downloads, 10);
  console.log('  ok   the collector carries dev, age, accepted and the downloads');
}

console.log('explain-all suite passed');

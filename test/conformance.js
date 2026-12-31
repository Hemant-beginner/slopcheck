'use strict';
// 19.2.0: the conformance suite. A specification nobody can test is a description, so the
// cases are data and any binary can be held to them - this one, and a deliberately broken
// one, which must fail them.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const conformance = require('../src/conformance.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CASES = path.join(ROOT, 'data', 'conformance.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. This binary passes every case, and the cases are more than one kind of assertion.
{
  const res = run(['conformance', '--json']);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.ok(doc.cases >= 4, 'the suite has cases');
  assert.strictEqual(doc.failed, 0);
  assert.deepStrictEqual(doc.results.filter((r) => !r.ok), []);
  const kinds = new Set(Object.keys(JSON.parse(fs.readFileSync(CASES, 'utf8')).cases[0].expect));
  assert.ok(kinds.has('exit') || kinds.has('json'), 'cases assert an exit code or a document');
  console.log('  ok   this binary passes every conformance case');
}

// 2. A deliberately broken binary fails them, and the failure names the case.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-broken-'));
  const broken = path.join(dir, 'broken.js');
  // A binary that answers every question with success and nothing else. This is the shape
  // of a broken implementation: it does not crash, it just says nothing is wrong.
  fs.writeFileSync(broken, '#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({ schemaVersion: 10, summary: { blocked: 0 }, runs: 0 }) + "\\n");\nprocess.exit(0);\n');
  fs.chmodSync(broken, 0o755);
  const res = run(['conformance', '--binary', broken]);
  assert.strictEqual(res.status, 1, 'a broken binary does not pass: ' + res.stdout);
  assert.match(res.stdout, /FAIL\s+check-blocked-exit-1/, res.stdout);
  assert.match(res.stdout, /exit 0, expected 1/, 'the failure says what was wrong');
  console.log('  ok   a binary that answers success to everything fails the cases, and the failure names why');
}

// 3. A case file that is not a case file is refused, and a missing one is named.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-cases-'));
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, '{"cases": "nope"}\n');
  const res = run(['conformance', '--cases', bad]);
  assert.notStrictEqual(res.status, 0);
  assert.match(res.stderr, /carries no cases/, res.stderr);
  const absent = run(['conformance', '--cases', path.join(dir, 'absent.json')]);
  assert.notStrictEqual(absent.status, 0);
  assert.match(absent.stderr, /no cases at/, absent.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a case file that is not one is refused, not read as an empty suite');
}

// 4. The cases are documents, not a second copy of this implementation's tests: each one
// says why it exists, so a reader can tell a contract from a habit.
{
  const doc = JSON.parse(fs.readFileSync(CASES, 'utf8'));
  for (const testCase of doc.cases) {
    assert.ok(testCase.id, 'every case has an id');
    assert.ok(testCase.why && testCase.why.length > 20, testCase.id + ' does not say why it exists');
    assert.ok(Array.isArray(testCase.args) && testCase.args.length, testCase.id + ' has no arguments');
  }
  console.log('  ok   every case says why it exists');
}

console.log('conformance suite passed');

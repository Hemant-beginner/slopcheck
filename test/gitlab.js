'use strict';
// 14.1.0: the GitLab Code Quality report. The fingerprint is the whole point: it has to
// be the same for the same finding on every run, or GitLab shows the codebase as new
// every pipeline. Two runs of the same tree, compared byte for byte, is the test.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const gitlab = require('../src/gitlab.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The same tree twice: the two reports are the same bytes.
{
  const a = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'gitlab']);
  const b = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'gitlab']);
  assert.strictEqual(a.status, 1, 'the fixture has findings, so the run exits 1');
  assert.strictEqual(a.stdout, b.stdout, 'two runs of the same tree write the same report');
  const report = JSON.parse(a.stdout);
  assert.ok(report.length >= 2, 'the fixture has findings in it');
  for (const entry of report) {
    assert.match(entry.fingerprint, /^[0-9a-f]{64}$/, 'every finding has a fingerprint');
    assert.ok(entry.description && entry.check_name, 'and the fields GitLab reads: ' + JSON.stringify(entry));
    assert.ok(['info', 'minor', 'major', 'critical', 'blocker'].includes(entry.severity), 'and a severity GitLab knows: ' + entry.severity);
    assert.ok(entry.location && entry.location.path, 'and a location');
  }
}

// 2. The fingerprint is derived from the name, the rule and the ecosystem, and from
//    nothing else: the same finding in two files is one finding.
{
  const base = { name: 'lodahs', ecosystem: 'npm', rule: 'near-name', verdict: 'block', reason: 'x',
    occurrences: [{ file: '/a/package.json', line: 3 }] };
  const elsewhere = { ...base, occurrences: [{ file: '/b/other/package.json', line: 91 }] };
  assert.strictEqual(gitlab.fingerprint(base), gitlab.fingerprint(elsewhere), 'the file and the line do not move it');
  const expected = crypto.createHash('sha256').update('npm:lodahs:near-name', 'utf8').digest('hex');
  assert.strictEqual(gitlab.fingerprint(base), expected, 'it is the hash of name, rule and ecosystem');
  assert.notStrictEqual(gitlab.fingerprint(base), gitlab.fingerprint({ ...base, rule: 'near-name-two-edits' }),
    'a different rule is a different finding');
  assert.notStrictEqual(gitlab.fingerprint(base), gitlab.fingerprint({ ...base, ecosystem: 'pypi' }),
    'and a different registry is a different finding');
}

// 3. A clean tree produces an empty report, which is a valid report.
{
  const res = run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--format', 'gitlab']);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.deepStrictEqual(JSON.parse(res.stdout), [], 'no findings, no entries');
}

// 4. The report is one output: asking for two is refused rather than written half.
{
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'gitlab', '--json']);
  assert.strictEqual(res.status, 2, 'two machine outputs at once is a refusal:\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /asks for another/, 'and says why:\n' + res.stderr);
}

console.log('gitlab suite passed');

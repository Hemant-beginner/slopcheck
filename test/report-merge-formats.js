'use strict';
// 15.0.0: the CI-matrix report command. Three projects, each scanned twice into two
// different formats, merged into one answer: deduplicated across roots, the worst
// verdict carried, and every surface written from the merged result rather than from
// one job's file.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const gitlab = require('../src/gitlab.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-matrix-'));
const projects = {
  alpha: { name: 'alpha', dependencies: { lodahs: '^1.0.0' } },
  bravo: { name: 'bravo', dependencies: { express: '^4.19.2' } },
  charlie: { name: 'charlie', dependencies: { express: '^4.19.2' } }
};
const files = [];
const singleRun = [];
for (const [name, manifest] of Object.entries(projects)) {
  const project = path.join(dir, name);
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify(manifest, null, 2));
  const json = path.join(project, 'report.json');
  const sarif = path.join(project, 'report.sarif');
  const a = run(['check', project, '--offline', '--cache', CACHE, '--json', '--json-file', json]);
  assert.ok([0, 1, 2].includes(a.status), name + ' scanned: ' + a.stderr);
  const b = run(['check', project, '--offline', '--cache', CACHE, '--sarif', sarif]);
  assert.ok([0, 1, 2].includes(b.status), name + ' wrote a SARIF: ' + b.stderr);
  files.push(json, sarif);
  singleRun.push({ name, doc: JSON.parse(fs.readFileSync(json, 'utf8')) });
}

// 1. Six files, two formats, one answer: the names are deduplicated and the worst
//    verdict is the one that survives.
{
  const out = path.join(dir, 'merged.json');
  const res = run(['report', '--merge'].concat(files).concat(['--json']));
  assert.strictEqual(res.status, 1, 'the merged answer has a blocked name:\n' + res.stdout + res.stderr);
  const merged = JSON.parse(res.stdout);
  assert.strictEqual(merged.sources.length, 6, 'every file was read');
  assert.deepStrictEqual(merged.sources.map((s) => s.format).sort(), ['json', 'json', 'json', 'sarif', 'sarif', 'sarif'],
    'and each one by its own format: ' + JSON.stringify(merged.sources.map((s) => s.format)));
  const names = merged.packages.map((p) => p.name).sort();
  assert.deepStrictEqual(names, ['express', 'lodahs'], 'two names, not six rows: ' + JSON.stringify(names));
  const lodahs = merged.packages.find((p) => p.name === 'lodahs');
  assert.strictEqual(lodahs.verdict, 'block', 'the worst verdict survives the merge');
  assert.strictEqual(merged.summary.blocked, 1, 'and the summary counts it once');
}

// 2. Every surface, written from the merged answer.
{
  const sarifOut = path.join(dir, 'merged.sarif');
  const junitOut = path.join(dir, 'merged.xml');
  const gitlabOut = path.join(dir, 'merged-gitlab.json');
  const res = run(['report', '--merge'].concat(files).concat(['--sarif', sarifOut, '--junit', junitOut, '--gitlab', gitlabOut]));
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  assert.ok(fs.existsSync(sarifOut) && fs.existsSync(junitOut) && fs.existsSync(gitlabOut), 'all three surfaces were written');

  const sarif = JSON.parse(fs.readFileSync(sarifOut, 'utf8'));
  assert.strictEqual(sarif.version, '2.1.0', 'the SARIF says which version it is');
  assert.ok(sarif.runs[0].results.length >= 1, 'and carries the findings');
  assert.ok(sarif.runs[0].results.every((r) => r.ruleId && r.locations && r.locations.length), 'with a rule and a location each');

  const junit = fs.readFileSync(junitOut, 'utf8');
  assert.match(junit, /<testsuites/, 'the JUnit document is a JUnit document');
  assert.match(junit, /<testcase classname="slopwright\.npm"/, 'keyed by ecosystem like the scanned one');

  const report = JSON.parse(fs.readFileSync(gitlabOut, 'utf8'));
  assert.ok(Array.isArray(report) && report.length >= 1, 'the GitLab report is a list of findings');
  for (const entry of report) assert.match(entry.fingerprint, /^[0-9a-f]{64}$/, 'each with a fingerprint');
}

// 3. The fingerprints are the ones a single run produced: a merge does not invent new
//    findings, so it must not invent new fingerprints either.
{
  const out = path.join(dir, 'merged-gitlab-2.json');
  run(['report', '--merge'].concat(files).concat(['--gitlab', out]));
  const merged = JSON.parse(fs.readFileSync(out, 'utf8'));
  const expected = new Set();
  for (const { doc } of singleRun) {
    for (const pkg of doc.packages) {
      if (pkg.verdict === 'block' || pkg.verdict === 'warn' || pkg.verdict === 'unknown') {
        expected.add(gitlab.fingerprint({ name: pkg.name, ecosystem: pkg.ecosystem, rule: pkg.rule }));
      }
    }
  }
  assert.deepStrictEqual(merged.map((e) => e.fingerprint).sort(), [...expected].sort(),
    'the merged fingerprints are the single-run fingerprints');
}

// 4. A file that is not a report is refused by name, not merged as an empty one.
{
  const junk = path.join(dir, 'junk.json');
  fs.writeFileSync(junk, JSON.stringify({ hello: 'world' }));
  const res = run(['report', '--merge', junk]);
  assert.strictEqual(res.status, 2, 'a file that is not a report exits 2:\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /not a report this reads/, 'and says what it could not read:\n' + res.stderr);
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('report-merge-formats suite passed');

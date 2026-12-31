'use strict';
// 18.3.0: a run manifest. Every file the run wrote, with its hash, so a report can be
// checked against the run that made it - and the inputs that run had, so a reader can see
// which rules and which snapshot produced the numbers.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const runManifest = require('../src/runmanifest.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-manifest-'));

// 1. The module: what matched, what changed and what is gone are three different answers.
{
  const a = path.join(dir, 'a.json');
  const b = path.join(dir, 'b.txt');
  fs.writeFileSync(a, '{"blocked":2}\n');
  fs.writeFileSync(b, 'the report\n');
  const file = path.join(dir, 'run-manifest.json');
  const doc = runManifest.build(file, { root: '/work/app', version: '18.3.0', runId: 'abc123',
    artifacts: [{ kind: 'json', file: a }, { kind: 'html', file: b }, { kind: 'sarif', file: path.join(dir, 'nope.sarif') }],
    inputs: { rules: ['npm-typosquat'] } });
  assert.deepStrictEqual(doc.artifacts.map((row) => row.path).sort(), ['a.json', 'b.txt']);
  assert.strictEqual(doc.notWritten.length, 1, 'a file the run asked for and did not write is recorded');
  assert.strictEqual(doc.notWritten[0].kind, 'sarif');
  runManifest.write(file, doc);

  let result = runManifest.verify(file);
  assert.strictEqual(result.error, null);
  assert.strictEqual(result.ok.length, 2);
  assert.strictEqual(result.changed.length, 0);

  fs.appendFileSync(b, ' ');
  result = runManifest.verify(file);
  assert.deepStrictEqual(result.changed.map((row) => row.path), ['b.txt'], 'one byte changed is caught on that file');
  assert.strictEqual(result.ok.length, 1);

  fs.rmSync(a);
  result = runManifest.verify(file);
  assert.deepStrictEqual(result.missing.map((row) => row.path), ['a.json']);
  console.log('  ok   matched, changed and missing are three different answers');
}

// 2. Paths inside the manifest's directory are relative, so a directory of reports can be
// moved; a report outside it keeps its absolute path.
{
  const outside = path.join(os.tmpdir(), 'slopwright-outside-report.json');
  fs.writeFileSync(outside, '{}\n');
  const file = path.join(dir, 'mixed-manifest.json');
  const doc = runManifest.build(file, { root: '/work/app', version: '18.3.0',
    artifacts: [{ kind: 'json', file: path.join(dir, 'a.json') }, { kind: 'other', file: outside }] });
  const inside = doc.artifacts.find((row) => row.kind === 'other');
  assert.strictEqual(inside.path, outside, 'a file outside the directory is recorded as an absolute path');
  console.log('  ok   a manifest travels with the directory it sits in, and only that directory');
}

// 3. The command: a real scan writes a manifest, verifies clean, and fails when a report
// is edited.
{
  const out = path.join(dir, 'scan');
  fs.mkdirSync(out, { recursive: true });
  const scan = run(['check', 'fixtures/before', '--offline', '--cache', CACHE,
    '--json-file', path.join(out, 'report.json'), '--sarif', path.join(out, 'report.sarif'),
    '--manifest', path.join(out, 'run-manifest.json')]);
  assert.strictEqual(scan.status, 1, 'the fixture has blocked packages, so the scan exits 1');

  const manifestFile = path.join(out, 'run-manifest.json');
  assert.ok(fs.existsSync(manifestFile), 'the manifest is written');
  const doc = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  assert.strictEqual(doc.tool.version, require('../package.json').version);
  assert.ok(doc.runId && /^[0-9a-f]+$/.test(doc.runId), 'the manifest names the run');
  assert.ok(doc.inputs.rules.length > 0, 'the manifest records the rules in force');
  assert.deepStrictEqual(doc.artifacts.map((row) => row.kind).sort(), ['json', 'sarif']);
  assert.deepStrictEqual(doc.inputs.counts, { blocked: 2, warned: 0, ok: 2, unknown: 0 });

  const check = run(['manifest', manifestFile, '--json']);
  assert.strictEqual(check.status, 0, check.stdout + check.stderr);
  const verified = JSON.parse(check.stdout);
  assert.strictEqual(verified.ok, 2);
  assert.strictEqual(verified.changed, 0);

  const report = path.join(out, 'report.sarif');
  const before = fs.readFileSync(report, 'utf8');
  fs.writeFileSync(report, before.replace('"version"', '"versionX"'));
  const tampered = run(['manifest', manifestFile]);
  assert.strictEqual(tampered.status, 1, 'a changed report fails the check: ' + tampered.stdout);
  assert.match(tampered.stdout, /changed\s+report\.sarif/, tampered.stdout);
  assert.match(tampered.stdout, /1 file\(s\) as recorded, 1 changed/, tampered.stdout);
  console.log('  ok   a scan writes the manifest, and one byte changed in a report fails the check');
}

// 4. A manifest that is not a manifest, and a missing one, are errors rather than a pass.
{
  const notManifest = path.join(dir, 'not-a-manifest.json');
  fs.writeFileSync(notManifest, '{"blocked":2}\n');
  const bad = run(['manifest', notManifest]);
  assert.notStrictEqual(bad.status, 0);
  assert.match(bad.stderr, /not a run manifest/, bad.stderr);
  const absent = run(['manifest', path.join(dir, 'absent.json')]);
  assert.notStrictEqual(absent.status, 0);
  assert.match(absent.stderr, /no run manifest at/, absent.stderr);
  console.log('  ok   a file that is not a manifest is refused, not read as an empty one');
}

fs.rmSync(dir, { recursive: true, force: true });
fs.rmSync(path.join(os.tmpdir(), 'slopwright-outside-report.json'), { force: true });
console.log('run-manifest suite passed');

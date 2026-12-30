'use strict';
// 4.0.0: one scan, four outputs, one set of findings. JSON, SARIF, JUnit and HTML
// are produced from the same results, so their counts have to agree.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-formats-'));
const json = path.join(dir, 'out.json');
const sarif = path.join(dir, 'out.sarif');
const junit = path.join(dir, 'out.xml');
const html = path.join(dir, 'out.html');

function run(targets, extra) {
  return spawnSync(process.execPath, [CLI, 'check'].concat(targets).concat(['--offline', '--cache', CACHE, '--ci'])
    .concat(extra || []), { cwd: ROOT, encoding: 'utf8' });
}

// 1. One root: every format is written, and the numbers agree.
{
  const res = run(['fixtures/before'], ['--json-file', json, '--sarif', sarif, '--junit', junit, '--html', html]);
  assert.strictEqual(res.status, 1, 'the fixture blocks');
  for (const file of [json, sarif, junit, html]) assert.ok(fs.existsSync(file), path.basename(file) + ' was written');

  const doc = JSON.parse(fs.readFileSync(json, 'utf8'));
  const findings = doc.packages.filter((p) => p.verdict !== 'ok' && !p.accepted);
  const expected = findings.reduce((n, p) => n + p.occurrences.length, 0);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);

  const s = JSON.parse(fs.readFileSync(sarif, 'utf8'));
  assert.strictEqual(s.version, '2.1.0');
  assert.strictEqual(s.runs.length, 1);
  assert.strictEqual(s.runs[0].results.length, expected, 'SARIF has one result per finding per file');

  const xml = fs.readFileSync(junit, 'utf8');
  const cases = (xml.match(/<testcase /g) || []).length;
  assert.strictEqual(cases, expected, 'JUnit has one case per finding per file');
  assert.strictEqual(Number(/<testsuites [^>]*tests="(\d+)"/.exec(xml)[1]), expected);

  const page = fs.readFileSync(html, 'utf8');
  assert.ok(page.includes('slopwright'), 'the HTML names the tool');
  for (const name of ['lodahs', 'reqeusts']) assert.ok(page.includes(name), 'the HTML shows ' + name);
  console.log('  ok   JSON, SARIF, JUnit and HTML from one scan, with the same counts');
}

// 2. Two roots: SARIF gets a run per root and JUnit a suite per root, so a
//    reader can tell whose finding is whose.
{
  const multi = path.join(dir, 'multi');
  fs.mkdirSync(multi, { recursive: true });
  const s2 = path.join(multi, 'out.sarif');
  const j2 = path.join(multi, 'out.xml');
  const res = run(['fixtures/before', 'fixtures/clean'], ['--sarif', s2, '--junit', j2]);
  assert.strictEqual(res.status, 1);
  const sarifDoc = JSON.parse(fs.readFileSync(s2, 'utf8'));
  assert.strictEqual(sarifDoc.runs.length, 2, 'one run per root');
  assert.ok(sarifDoc.runs[0].results.length > 0, 'the first root has findings');
  assert.strictEqual(sarifDoc.runs[1].results.length, 0, 'the clean root has none');
  const xml = fs.readFileSync(j2, 'utf8');
  assert.strictEqual((xml.match(/<testsuite /g) || []).length, 2, 'one suite per root');
  console.log('  ok   two roots give one SARIF run and one JUnit suite each');
}

// 3. The same scan twice gives the same findings, so a format is a view and not
//    a second opinion.
{
  const again = run(['fixtures/before'], ['--json-file', json]);
  assert.strictEqual(again.status, 1);
  const first = JSON.parse(fs.readFileSync(json, 'utf8'));
  const key = (d) => d.packages.map((p) => p.name + ' ' + p.verdict + ' ' + p.rule).sort();
  const second = run(['fixtures/before'], ['--json-file', json]);
  assert.strictEqual(second.status, 1);
  assert.deepStrictEqual(key(JSON.parse(fs.readFileSync(json, 'utf8'))), key(first));
  console.log('  ok   a repeated scan reports the same findings');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('formats suite passed');

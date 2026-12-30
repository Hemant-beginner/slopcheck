'use strict';
// 4.3.0: several scans, one verdict. A monorepo or a CI matrix writes one report
// per job, and the thing a person needs is one answer and one exit code.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { mergeDocs, flatten } = require('../src/report-merge.js');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-merge-'));

function scan(target, out) {
  const res = spawnSync(process.execPath, [CLI, 'check', target, '--offline', '--cache', CACHE, '--json-file', out],
    { cwd: ROOT, encoding: 'utf8' });
  return res.status;
}

function merge(files, extra) {
  return spawnSync(process.execPath, [CLI, 'report', '--merge'].concat(files).concat(extra || []),
    { cwd: ROOT, encoding: 'utf8' });
}

const before = path.join(dir, 'before.json');
const clean = path.join(dir, 'clean.json');
scan('fixtures/before', before);
scan('fixtures/clean', clean);

// 1. Two scans, one verdict: the worse of the two decides the exit code.
{
  const res = merge([before, clean]);
  assert.strictEqual(res.status, 1, 'a blocked name in either scan fails the merge: ' + res.stdout);
  assert.match(res.stdout, /2 blocked  ·  0 warned  ·  3 ok  ·  0 unchecked  across 2 report\(s\) and 2 root\(s\)/);
  const doc = JSON.parse(merge([before, clean, '--json']).stdout);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(doc.summary.reports, 2);
  assert.strictEqual(doc.summary.roots, 2);
  assert.strictEqual(doc.summary.blocked, 2);
  console.log('  ok   two scans merge into one verdict, and the worse one decides');
}

// 2. The same name in two roots is one finding that names both.
{
  const other = path.join(dir, 'other');
  fs.mkdirSync(other, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'package.json'), path.join(other, 'package.json'));
  const again = path.join(dir, 'again.json');
  scan(other, again);
  const doc = JSON.parse(merge([before, again, '--json']).stdout);
  const lodahs = doc.packages.find((p) => p.name === 'lodahs');
  assert.strictEqual(lodahs.roots.length, 2, 'both roots are named on the one finding');
  assert.strictEqual(doc.packages.filter((p) => p.name === 'lodahs').length, 1, 'it is one row, not two');
  console.log('  ok   the same name in two roots is one finding with both roots');
}

// 3. A report that is not a report, or a file that is not there, is exit 2.
{
  const junk = path.join(dir, 'junk.json');
  fs.writeFileSync(junk, JSON.stringify({ hello: 'world' }));
  const notReport = merge([junk]);
  assert.strictEqual(notReport.status, 2);
  assert.match(notReport.stderr, /not a report this reads/, 'the refusal names what it could not read');

  const missing = merge([path.join(dir, 'nope.json')]);
  assert.strictEqual(missing.status, 2);
  assert.match(missing.stderr, /cannot read/);

  assert.strictEqual(merge([]).status, 2, 'no files is a usage error');
  const noMerge = spawnSync(process.execPath, [CLI, 'report', before], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(noMerge.status, 2, 'report without --merge is a usage error');
  assert.match(noMerge.stderr, /--merge/);
  console.log('  ok   a bad report, a missing file and a bare report command all exit 2');
}

// 4. A multi-root report flattens with each package keeping its own root.
{
  const multi = path.join(dir, 'multi.json');
  spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', 'fixtures/clean', '--offline', '--cache', CACHE, '--json'],
    { cwd: ROOT, encoding: 'utf8' });
  const multiRes = spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', 'fixtures/clean', '--offline', '--cache', CACHE, '--json-file', multi],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(multiRes.status, 1);
  const doc = JSON.parse(fs.readFileSync(multi, 'utf8'));
  assert.ok(Array.isArray(doc.roots), 'the file is a multi-root report');
  const flat = flatten(doc, 'multi.json');
  assert.strictEqual(flat.length, 7);
  assert.ok(flat.every((p) => typeof p.root === 'string' && p.root.length), 'every package keeps a root');
  const merged = merge([multi]);
  assert.strictEqual(merged.status, 1);
  assert.match(merged.stdout, /across 1 report\(s\) and 2 root\(s\)/);
  console.log('  ok   a multi-root report flattens and merges like any other');
}

// 5. Unchecked names still make the merge incomplete, not clean.
{
  const unseen = path.join(dir, 'unseen');
  fs.mkdirSync(unseen, { recursive: true });
  fs.writeFileSync(path.join(unseen, 'package.json'),
    JSON.stringify({ name: 'x', dependencies: { 'totally-unseen-pkg': '^1.0.0' } }));
  const out = path.join(dir, 'unseen.json');
  scan(unseen, out);
  const res = merge([out]);
  assert.strictEqual(res.status, 2, 'an unchecked name is an incomplete merge');
  console.log('  ok   an unchecked name keeps the merge at exit 2');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('report-merge suite passed');

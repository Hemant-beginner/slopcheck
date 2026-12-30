'use strict';
// 14.3.0: Bitbucket Code Insights. A report in the shape the API publishes, annotations
// with stable external ids, and a tree with more annotations than one request accepts
// split into more than one document rather than truncated.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const bitbucket = require('../src/bitbucket.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// A finding, in the shape the scan produces.
function finding(i, verdict = 'block') {
  return { name: 'pkg-' + i, ecosystem: 'npm', rule: 'near-name', verdict, reason: 'one keystroke from something',
    occurrences: [{ file: '/proj/package.json', line: i + 1 }] };
}

// 1. The report has the shape the API publishes, field by field.
{
  const built = bitbucket.build([finding(1), finding(2, 'warn')], { root: '/proj', version: '14.3.0' });
  const report = built.report;
  assert.strictEqual(report.report_type, 'BUG', 'the report type is one the API knows');
  assert.ok(['PASSED', 'FAILED'].includes(report.result), 'and so is the result');
  assert.ok(Array.isArray(report.data) && report.data.every((d) => ['BOOLEAN', 'NUMBER', 'PERCENTAGE', 'DURATION'].includes(d.type)),
    'the data rows are typed the way the API types them');
  for (const annotation of report.annotations) {
    assert.match(annotation.external_id, /^slopwright-[0-9a-f]{32}$/, 'the external id is stable and ours');
    assert.ok(['BUG', 'VULNERABILITY', 'CODE_SMELL'].includes(annotation.annotation_type), 'the annotation type is one the API knows');
    assert.ok(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(annotation.severity), 'and so is the severity');
    assert.ok(annotation.path && Number.isInteger(annotation.line), 'and it says where');
    assert.ok(annotation.summary, 'and why');
  }
  assert.strictEqual(report.result, 'FAILED', 'a blocked name fails the report');
}

// 2. The external id is the same for the same finding on a second run, and different
//    for a different one.
{
  const a = bitbucket.externalId(finding(1));
  const b = bitbucket.externalId({ ...finding(1), occurrences: [{ file: '/elsewhere/package.json', line: 99 }] });
  assert.strictEqual(a, b, 'the file and the line do not move the id');
  assert.notStrictEqual(a, bitbucket.externalId(finding(2)), 'a different name is a different annotation');
}

// 3. More annotations than one request accepts: more than one document, and every
//    finding is in exactly one of them.
{
  const many = Array.from({ length: 250 }, (_, i) => finding(i));
  const built = bitbucket.build(many, { root: '/proj' });
  assert.strictEqual(built.pages.length, 3, '250 annotations make three pages of at most 100');
  assert.ok(built.pages.every((page) => page.length <= bitbucket.ANNOTATIONS_PER_REQUEST), 'no page is over the limit');
  const total = built.pages.reduce((n, page) => n + page.length, 0);
  assert.strictEqual(total, 250, 'and every annotation is on exactly one page');
  assert.strictEqual(built.report.annotations.length, 250, 'the report document carries them all for a reader');
}

// 4. Written to disk: the report and the extra pages, and the count said out loud.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-bitbucket-'));
  const out = path.join(dir, 'report.json');
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'bitbucket', '--out', out]);
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  const report = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.strictEqual(report.title, 'slopwright', 'the report is written where it was asked for');
  assert.match(res.stderr, /wrote .*report\.json/, 'and the run says where');
  fs.rmSync(dir, { recursive: true, force: true });
}

// 5. The split on disk: 250 findings become three files, and the message says so.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-bitbucket-many-'));
  const project = path.join(dir, 'proj');
  fs.mkdirSync(project, { recursive: true });
  const deps = {};
  for (let i = 0; i < 250; i++) deps['pkg-' + i] = '^1.0.0';
  fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'demo', dependencies: deps }, null, 2));
  // Offline with no cache: every name is unchecked, which is still a finding.
  const out = path.join(dir, 'report.json');
  const res = run(['check', project, '--offline', '--cache', path.join(dir, 'cache.json'), '--format', 'bitbucket', '--out', out]);
  assert.ok([1, 2].includes(res.status), 'the run finishes: ' + res.stderr);
  // The cache and the manifest record live in this directory too, and both are
  // dotfiles nobody counts as a report.
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'cache.json' && !f.startsWith('.'));
  assert.strictEqual(files.length, 3, 'three files for 250 annotations: ' + files.join(', '));
  assert.match(res.stderr, /3 more file|2 more file|250 annotation/, 'and the run says how many: ' + res.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('bitbucket suite passed');

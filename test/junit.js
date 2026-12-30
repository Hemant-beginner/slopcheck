'use strict';
// 3.5.0: JUnit XML, because most CI already knows how to read it. One case per
// finding, one suite per root, and the numbers add up.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildJunit, esc, counts } = require('../src/junit.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: cwd || ROOT, encoding: 'utf8' });
}

// A tiny reader, so the test proves the document parses rather than only looks
// like XML. Node has no parser, so this walks the tags it needs.
function parse(xml) {
  const root = /<testsuites ([^>]*)>/.exec(xml);
  assert.ok(root, 'a testsuites element');
  const attrs = (text) => Object.fromEntries([...text.matchAll(/([a-z]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const suites = [...xml.matchAll(/<testsuite ([^>]*)>([\s\S]*?)<\/testsuite>/g)].map((m) => ({
    attrs: attrs(m[1]),
    cases: [...m[2].matchAll(/<testcase ([^>]*)>([\s\S]*?)<\/testcase>/g)].map((c) => ({
      attrs: attrs(c[1]),
      inner: c[2].trim()
    }))
  }));
  return { attrs: attrs(root[1]), suites };
}

// 1. Escaping: every XML metacharacter, and a control character dropped.
{
  assert.strictEqual(esc('a & b < c > d "e" \'f\''), 'a &amp; b &lt; c &gt; d &quot;e&quot; &apos;f&apos;');
  assert.strictEqual(esc('bad\u0000char'), 'badchar');
  assert.strictEqual(esc(null), '');
  console.log('  ok   every XML metacharacter is escaped and a control character is dropped');
}

// 2. The shape: a suite per root, a case per finding per file, and counts that
//    agree with the cases rather than with the findings.
{
  const result = (name, verdict, files) => ({
    name, ecosystem: 'npm', verdict, rule: verdict === 'block' ? 'not-on-registry' : 'near-name',
    reason: verdict === 'block' ? 'not on npm' : 'one keystroke from lodash & <friends>',
    occurrences: files.map((file, i) => ({ file, line: i + 1 }))
  });
  const doc = buildJunit({
    version: '9.9.9',
    sections: [
      { root: '/tmp/one', filesScanned: 3, results: [result('lodahs', 'block', ['/tmp/one/package.json', '/tmp/one/a.js']), result('express', 'ok', ['/tmp/one/package.json'])] },
      { root: '/tmp/two', filesScanned: 1, results: [result('reqeusts', 'warn', ['/tmp/two/requirements.txt'])] }
    ]
  });
  const doc2 = parse(doc);
  assert.strictEqual(doc2.suites.length, 2);
  assert.strictEqual(doc2.suites[0].attrs.name, 'slopwright /tmp/one');
  assert.strictEqual(doc2.suites[0].cases.length, 2, 'one case per finding per file');
  assert.strictEqual(doc2.suites[0].attrs.tests, '2');
  assert.strictEqual(doc2.suites[0].attrs.failures, '2');
  assert.strictEqual(doc2.suites[1].attrs.failures, '1');
  assert.strictEqual(doc2.attrs.tests, '3', 'the root total is the sum of the cases');
  assert.strictEqual(doc2.attrs.failures, '3');
  assert.strictEqual(doc2.attrs.errors, '0');
  // A clean name is not a test case: it has nothing to report.
  assert.ok(!doc.includes('express'), 'a clean name is not a case');
  // The reason travels escaped, so a & does not break the document.
  assert.ok(doc.includes('lodash &amp; &lt;friends&gt;'));
  console.log('  ok   a suite per root, a case per finding per file, and totals that add up');
}

// 3. An unchecked name is an error, not a failure: it is not the code's fault
//    and it is not a pass either.
{
  const doc = parse(buildJunit({ version: '9.9.9', sections: [{ root: '/tmp/one', filesScanned: 1, results: [
    { name: 'mystery', ecosystem: 'npm', verdict: 'unknown', rule: 'unknown', reason: 'registry not checked', occurrences: [{ file: '/tmp/one/package.json', line: 1 }] }
  ] }] }));
  assert.strictEqual(doc.attrs.errors, '1');
  assert.strictEqual(doc.attrs.failures, '0');
  assert.match(doc.suites[0].cases[0].inner, /<error type="unchecked"/);
  console.log('  ok   an unchecked name is an error, not a failure');
}

// 4. From the command line: the file is written, parses, and matches the run.
{
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-junit-')), 'out.xml');
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--junit', file]);
  assert.strictEqual(res.status, 1, 'the fixture has blocked names');
  assert.ok(fs.existsSync(file), 'the file is written');
  const doc = parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(doc.attrs.failures, '4', 'two blocked names, each in two files');
  assert.ok(doc.suites[0].attrs.name.startsWith('slopwright '), 'the suite is named after the root');
  // The default path, so a CI step can name no file at all.
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-junit-cwd-'));
  run(['check', path.join(ROOT, 'fixtures', 'before'), '--offline', '--cache', CACHE, '--ci', '--junit'], cwd);
  assert.ok(fs.existsSync(path.join(cwd, 'slopwright-junit.xml')), 'the default file name is used');
  fs.rmSync(cwd, { recursive: true, force: true });
  console.log('  ok   the command writes JUnit, by name and by default');
}

console.log('junit suite passed');

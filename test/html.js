'use strict';
// The HTML report: one file, no scripts, no network, and nothing unescaped.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { renderHtml } = require('../src/html.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The report from a real blocked scan.
{
  const file = path.join(os.tmpdir(), 'slopwright-report.html');
  fs.rmSync(file, { force: true });
  const res = run(['check', 'demo-app', '--ci', '--offline', '--cache', CACHE, '--html', file]);
  assert.strictEqual(res.status, 1, 'the scan should block, got ' + res.status);
  const html = fs.readFileSync(file, 'utf8');
  assert.ok(html.startsWith('<!doctype html>'), 'it should be a whole document');
  assert.ok(!/<script/i.test(html), 'a report must not carry scripts');
  assert.ok(!/https?:\/\//i.test(html), 'a report must not fetch anything');
  for (const name of ['lodahs', 'reqeusts', 'serfe', 'ginn']) {
    assert.ok(html.includes(name), 'the report should name ' + name);
  }
  assert.ok(/Do not install until these are fixed\./.test(html), 'and say what to do');
  assert.ok(/demo-app\/go\.mod:7/.test(html), 'and keep the file and line');
  console.log('  ok   the report is one self-contained file with the findings');
}

// 2. A clean scan says so.
{
  const html = renderHtml({
    root: '/tmp/clean', version: '9.9.9', configPath: null,
    results: [{ name: 'express', ecosystem: 'npm', verdict: 'ok', reason: 'well known package',
      occurrences: [{ file: '/tmp/clean/package.json', line: 3 }] }],
    summary: { blocked: 0, warned: 0, ok: 1, unknown: 0, scanned: 2, ignored: 0, skipped: 0, snapshotHits: 0 }
  });
  assert.ok(/Every name checked is real\./.test(html));
  console.log('  ok   a clean report says every name is real');
}

// 3. Nothing a package says can break out of the page.
{
  const html = renderHtml({
    root: '/tmp/x', version: '1.0.0', configPath: null,
    results: [{ name: 'evil"><script>alert(1)</script>', ecosystem: 'npm', verdict: 'block',
      reason: '<img src=x onerror=alert(1)>', occurrences: [{ file: '/tmp/x/package.json', line: 1 }] }],
    summary: { blocked: 1, warned: 0, ok: 0, unknown: 0, scanned: 1, ignored: 0, skipped: 0, snapshotHits: 0 }
  });
  assert.ok(!/<script/i.test(html), 'the name must not become a script tag');
  assert.ok(!/<img/i.test(html), 'the reason must not become an image tag');
  assert.ok(html.includes('&lt;script&gt;'), 'it should be escaped and shown as text');
  console.log('  ok   a hostile name or reason is escaped, not executed');
}

// 4. The provenance line only appears when there is something to say.
{
  const html = renderHtml({
    root: '/tmp/x', version: '1.0.0', configPath: '/tmp/x/.slopwrightrc.json',
    results: [], summary: { blocked: 0, warned: 0, ok: 0, unknown: 0, scanned: 0, ignored: 2, skipped: 0, snapshotHits: 0 }
  });
  assert.ok(/config: [^<]*slopwrightrc\.json/.test(html), 'the config file should be named');
  assert.ok(/2 name\(s\) ignored by config/.test(html), 'and what it silenced');
  console.log('  ok   the report names the config it used and what it ignored');
}

// 5. The report carries the evidence: the range behind a version verdict, the
// policy that changed a finding, and the counts.
{
  const html = renderHtml({
    root: process.cwd(),
    version: '1.19.0',
    configPath: null,
    results: [
      { name: 'react', ecosystem: 'npm', verdict: 'block', rule: 'unsatisfiable-range',
        reason: 'no published version satisfies ^20.0.0 (latest is 19.3.1)',
        range: { spec: '^20.0.0', status: 'unsatisfied' },
        occurrences: [{ file: 'package.json', line: 5, source: 'dependencies' }] },
      { name: 'lodahs', ecosystem: 'npm', verdict: 'warn', rule: 'security-holding',
        reason: 'name is held by npm security (downgraded to warn by policy)', policy: 'warn',
        occurrences: [{ file: 'package.json', line: 9, source: 'dependencies' }] }
    ],
    summary: { blocked: 1, warned: 1, ok: 0, unknown: 0, scanned: 1, ignored: 0, skipped: 0,
      accepted: 0, rangesChecked: 1, rangesUnchecked: 0, silencedByPolicy: 0 }
  });
  assert.ok(/class="range unsatisfied"/.test(html), 'an impossible range should be shown as evidence');
  assert.ok(/\^20\.0\.0 &rarr; nothing published/.test(html), 'and say what it found');
  assert.ok(/policy: warn/.test(html), 'a policy change should be visible');
  assert.ok(/1 range\(s\) checked against the published versions/.test(html), 'the counts should be in the footer');
  console.log('  ok   the report carries the range evidence, the policy, and the counts');
}

console.log('  html suite passed');

// 4.7.0: the report grows the columns a reader needs to know why a line says what
// it says - the version's age, the policy that moved the verdict, the baseline.
{
  const { renderHtml } = require('../src/html.js');
  const results = [
    { name: 'fresh-release', ecosystem: 'npm', verdict: 'warn', rule: 'too-new',
      reason: 'published 2 day(s) ago, under the 7-day minimum', age: { days: 2, min: 7 },
      policy: 'block', occurrences: [{ file: 'package.json', line: 3 }] },
    { name: 'lodahs', ecosystem: 'npm', verdict: 'block', rule: 'not-on-registry', reason: 'not on npm',
      accepted: true, occurrences: [{ file: 'package.json', line: 4 }] },
    { name: 'old-thing', ecosystem: 'npm', verdict: 'block', rule: 'near-name', reason: 'one keystroke from old-thing-2',
      baselineExpired: { until: '2026-01-01', reason: 'lapsed' }, occurrences: [{ file: 'package.json', line: 5 }] }
  ];
  const page = renderHtml({ root: '/tmp/x', results, summary: { blocked: 2, warned: 1, ok: 0, unknown: 0, scanned: 1 }, version: '4.7.0' });
  assert.match(page, /<th>Age<\/th><th>Policy<\/th><th>Baseline<\/th>/);
  assert.match(page, /class="age young">2d</, 'a young version is marked');
  assert.match(page, /class="policycell">block</, 'the policy is a column of its own');
  assert.match(page, /class="base accepted">accepted</, 'an accepted name says so');
  assert.match(page, /class="base expired">lapsed 2026-01-01</, 'a lapsed acceptance says when');
  assert.match(page, /<td class="agecell"><span class="none">-<\/span><\/td>/, 'a name with no age shows a dash');
  console.log('  ok   the report carries age, policy and baseline columns');
}

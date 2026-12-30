'use strict';
// 6.9.0: the merged report as one page. A monorepo's CI matrix writes one JSON per
// job; the thing a person reads is one document, with no assets and no network.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function report(dir, name, packages) {
  fs.mkdirSync(dir, { recursive: true });
  const doc = {
    schemaVersion: 8, version: '6.9.0', root: dir, filesScanned: 1, config: null, ignored: [], skipped: 0,
    summary: { blocked: 0, warned: 0, ok: 0, unknown: 0, scanned: packages.length },
    packages: packages.map((p) => ({
      name: p.name, ecosystem: p.ecosystem || 'npm', verdict: p.verdict, rule: p.verdict === 'ok' ? 'clean' : 'not-on-registry',
      reason: p.reason || 'not on npm', accepted: false, dev: false,
      evidence: { registry: p.ecosystem || 'npm', name: p.verdict === 'ok' ? 'found' : 'missing' },
      occurrences: [{ file: path.join(dir, 'package.json'), line: 4, source: 'package.json' }]
    }))
  };
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify(doc));
  return file;
}

// 1. Two roots, one page: the findings, the counts, both sources, and no assets.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-merge-html-'));
  const a = report(path.join(dir, 'web'), 'web.json', [
    { name: 'lodas', verdict: 'block', reason: 'one keystroke from lodash' },
    { name: 'react', verdict: 'ok' }
  ]);
  const b = report(path.join(dir, 'api'), 'api.json', [
    { name: 'expresss', verdict: 'block', reason: 'one keystroke from express' },
    { name: 'requests', ecosystem: 'pypi', verdict: 'warn', reason: 'one keystroke from requests' }
  ]);
  const out = path.join(dir, 'merged.html');
  const res = spawnSync(process.execPath, [CLI, 'report', '--merge', a, b, '--html', out], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, 'two blocks still fail the merge');
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /Merged report/);
  assert.match(html, /2 report\(s\)/);
  assert.match(html, /2 root\(s\)/);
  for (const name of ['lodas', 'expresss', 'requests']) assert.ok(html.includes(name), name + ' is on the page');
  assert.ok(!html.includes('react'), 'a clean name is not a finding');
  assert.ok(html.includes('BLOCK') && html.includes('WARN'), 'both verdicts are shown');
  assert.ok(html.includes('package.json:4'), 'the file and line are on the page');
  // One file: nothing fetched, nothing run.
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /https?:\/\//);
  assert.doesNotMatch(html, /<link\b/i);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   two roots become one page, self-contained, with file and line');
}

// 2. A merge with nothing to report says so, and still writes the page.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-merge-clean-'));
  const a = report(path.join(dir, 'one'), 'one.json', [{ name: 'react', verdict: 'ok' }]);
  const out = path.join(dir, 'clean.html');
  const res = spawnSync(process.execPath, [CLI, 'report', '--merge', a, '--html', out], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 0);
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /No findings/);
  assert.match(html, /Every name across every report is clean/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a clean merge says so, and still writes the page');
}

console.log('report-html suite passed');

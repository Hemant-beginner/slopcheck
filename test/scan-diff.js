'use strict';
// 8.3.0: `scan-diff a.json b.json`. After a dependency bump or a policy change, the
// question is which names appeared, which went away, and which changed their reason.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { validate } = require('../src/schema.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'scan-diff.schema.json'), 'utf8'));

function report(dir, name, packages, root = '/repo') {
  const doc = {
    schemaVersion: 8, version: '8.3.0', root, filesScanned: 1, config: null, ignored: [], skipped: 0,
    summary: { blocked: 0, warned: 0, ok: 0, unknown: 0, scanned: packages.length },
    packages: packages.map((p) => ({
      name: p.name, ecosystem: p.ecosystem || 'npm', verdict: p.verdict, rule: p.rule || 'not-on-registry',
      reason: p.reason || 'not on npm', accepted: false, dev: false,
      evidence: { registry: p.ecosystem || 'npm', name: p.verdict === 'ok' ? 'found' : 'missing' },
      occurrences: [{ file: '/repo/package.json', line: 4, source: 'package.json' }]
    }))
  };
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify(doc));
  return file;
}

// 1. Appeared, went away, and a reason that moved: three lists, each with the reason.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-scandiff-'));
  const a = report(dir, 'a.json', [
    { name: 'lodahs', verdict: 'block', reason: 'one keystroke from lodash' },
    { name: 'express', verdict: 'ok', reason: 'real package' },
    { name: 'left-pad', verdict: 'warn', reason: 'one keystroke from left-pad' }
  ]);
  const b = report(dir, 'b.json', [
    { name: 'express', verdict: 'ok', reason: 'real package' },
    { name: 'left-pad', verdict: 'block', reason: 'not on npm - did you mean lodash?' },
    { name: 'expresss', verdict: 'block', reason: 'one keystroke from express' },
    { name: 'react', verdict: 'ok', reason: 'real package' }
  ]);
  const res = spawnSync(process.execPath, [CLI, 'scan-diff', a, b, '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.deepStrictEqual(validate(SCHEMA, doc), [], 'the JSON matches schema/scan-diff.schema.json');
  assert.deepStrictEqual(doc.appeared.map((x) => x.name), ['expresss'], 'a new finding appears');
  assert.deepStrictEqual(doc.wentAway.map((x) => x.name), ['lodahs'], 'a finding that is gone is listed');
  assert.deepStrictEqual(doc.changed.map((x) => x.name), ['left-pad'], 'a verdict that moved is listed');
  assert.strictEqual(doc.changed[0].from.verdict, 'warn');
  assert.strictEqual(doc.changed[0].to.verdict, 'block');
  assert.match(doc.changed[0].to.reason, /did you mean lodash/);
  assert.strictEqual(doc.summary.appeared, 1);
  // A name that was clean and is still clean is not a change, and neither is a name
  // that was clean in one and absent from the other.
  assert.ok(!doc.appeared.some((x) => x.name === 'react'), 'a clean name is not a finding');
  assert.ok(!doc.wentAway.some((x) => x.name === 'express'), 'a clean name that stayed is not a change');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   appeared, went away and moved are three lists, and a clean name is none of them');
}

// 2. The text report says so in words, and no change says so too.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-scandiff-text-'));
  const a = report(dir, 'a.json', [{ name: 'lodahs', verdict: 'block' }]);
  const b = report(dir, 'b.json', [{ name: 'expresss', verdict: 'block' }]);
  const res = spawnSync(process.execPath, [CLI, 'scan-diff', a, b], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 0);
  assert.match(res.stdout, /NEW\s+npm:expresss/);
  assert.match(res.stdout, /GONE\s+npm:lodahs/);
  assert.match(res.stdout, /1 appeared {2}· {2}1 went away {2}· {2}0 changed/);
  const same = spawnSync(process.execPath, [CLI, 'scan-diff', a, a], { cwd: ROOT, encoding: 'utf8' });
  assert.match(same.stdout, /no change/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the text report names what moved, and says when nothing did');
}

// 3. A file that is not a report, or cannot be read, is a refusal.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-scandiff-bad-'));
  const good = report(dir, 'good.json', [{ name: 'express', verdict: 'ok' }]);
  fs.writeFileSync(path.join(dir, 'nope.json'), '{"hello":"world"}');
  const notReport = spawnSync(process.execPath, [CLI, 'scan-diff', good, path.join(dir, 'nope.json')], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(notReport.status, 2);
  assert.match(notReport.stderr, /not a slopwright report/);
  const missing = spawnSync(process.execPath, [CLI, 'scan-diff', good, path.join(dir, 'missing.json')], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(missing.status, 2);
  assert.match(missing.stderr, /cannot read/);
  const one = spawnSync(process.execPath, [CLI, 'scan-diff', good], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(one.status, 2, 'one file is not a comparison');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a file that is not a report, or is missing, is refused with exit 2');
}

console.log('scan-diff suite passed');

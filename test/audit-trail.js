'use strict';
// 19.0.0: what was known on a date. A directory of three scans across a week, with a
// policy change and a waiver in the middle, and the answer at each date has to match what
// was recorded - and name the files it came from.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const auditTrail = require('../src/audittrail.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function scan(at, blocked, packages) {
  return {
    schemaVersion: 1, version: '19.0.0', root: '/work/app',
    run: { id: 'run-' + at.slice(0, 10), at, root: '/work/app', version: '19.0.0' },
    summary: { blocked, warned: 0, ok: 3 - blocked, unknown: 0 },
    packages
  };
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-trail-'));
fs.mkdirSync(path.join(dir, 'scans'));
fs.mkdirSync(path.join(dir, 'policies'));
const lodahs = { name: 'lodahs', ecosystem: 'npm', verdict: 'block', rule: 'security-holding', reason: 'held by npm security' };
const reqeusts = { name: 'reqeusts', ecosystem: 'pypi', verdict: 'block', rule: 'not-on-registry', reason: 'not on PyPI' };
const okPkg = { name: 'express', ecosystem: 'npm', verdict: 'ok', rule: 'on-registry', reason: 'on the registry' };

fs.writeFileSync(path.join(dir, 'scans', 'scan-1.json'), JSON.stringify(scan('2026-12-01T02:00:00.000Z', 2, [lodahs, reqeusts, okPkg]), null, 2) + '\n');
fs.writeFileSync(path.join(dir, 'scans', 'scan-2.json'), JSON.stringify(scan('2026-12-04T02:00:00.000Z', 1, [reqeusts, okPkg, { ...lodahs, verdict: 'ok', accepted: true }]), null, 2) + '\n');
fs.writeFileSync(path.join(dir, 'scans', 'scan-3.json'), JSON.stringify(scan('2026-12-07T02:00:00.000Z', 1, [reqeusts, okPkg, { ...lodahs, verdict: 'ok', accepted: true }]), null, 2) + '\n');
fs.writeFileSync(path.join(dir, 'policies', 'policy-a.json'), JSON.stringify({ policyVersion: 1, effective: '2026-12-01', ignore: [], failOn: 'block' }, null, 2) + '\n');
fs.writeFileSync(path.join(dir, 'policies', 'policy-b.json'), JSON.stringify({ policyVersion: 1, effective: '2026-12-04',
  ignore: [{ name: 'lodahs', reason: 'internal fork, reviewed 2026-12-03', until: '2099-01-01', owner: 'hemant' }], failOn: 'block' }, null, 2) + '\n');
fs.writeFileSync(path.join(dir, 'history.jsonl'), [
  { at: '2026-12-01T02:00:00.000Z', runId: 'r1', root: '/work/app', counts: { blocked: 2, warned: 0, ok: 1, unknown: 0 } },
  { at: '2026-12-04T02:00:00.000Z', runId: 'r2', root: '/work/app', counts: { blocked: 1, warned: 0, ok: 2, unknown: 0 } },
  { at: '2026-12-07T02:00:00.000Z', runId: 'r3', root: '/work/app', counts: { blocked: 1, warned: 0, ok: 2, unknown: 0 } }
].map((e) => JSON.stringify(e)).join('\n') + '\n');

// 1. Before the policy change: the first scan, and nothing waived.
{
  const result = auditTrail.reconstruct(dir, '2026-12-02');
  assert.strictEqual(path.basename(result.scan.file), 'scan-1.json');
  assert.strictEqual(result.scan.counts.blocked, 2);
  assert.strictEqual(path.basename(result.policy.file), 'policy-a.json');
  assert.deepStrictEqual(result.policy.waivers.filter((w) => w.inForce), []);
  assert.strictEqual(result.history.reduce((n, f) => n + f.runs, 0), 1);
  assert.match(auditTrail.sentence(result), /found 2 blocked/);
  console.log('  ok   before the policy change: the first scan, no waiver in force');
}

// 2. After it: the second scan and the waiver, with the reason and the date it runs to.
{
  const result = auditTrail.reconstruct(dir, '2026-12-05');
  assert.strictEqual(path.basename(result.scan.file), 'scan-2.json');
  assert.strictEqual(result.scan.counts.blocked, 1);
  assert.strictEqual(path.basename(result.policy.file), 'policy-b.json');
  const live = result.policy.waivers.filter((w) => w.inForce);
  assert.deepStrictEqual(live.map((w) => w.name), ['lodahs']);
  assert.strictEqual(live[0].until, '2099-01-01');
  assert.strictEqual(live[0].reason, 'internal fork, reviewed 2026-12-03');
  assert.strictEqual(result.history.reduce((n, f) => n + f.runs, 0), 2);
  const sources = result.sources.map((s) => path.basename(s.file)).sort();
  assert.deepStrictEqual(sources, ['history.jsonl', 'policy-b.json', 'scan-2.json']);
  console.log('  ok   after it: the later scan, the waiver in force, and every source named');
}

// 3. The last scan in the directory, and a scan after the date is not used.
{
  const result = auditTrail.reconstruct(dir, '2026-12-08');
  assert.strictEqual(path.basename(result.scan.file), 'scan-3.json');
  const earlier = auditTrail.reconstruct(dir, '2026-12-04');
  assert.strictEqual(path.basename(earlier.scan.file), 'scan-2.json', 'the scan of that day is in force on that day');
  console.log('  ok   the newest scan on or before the date is the one used');
}

// 4. The command prints the answer and the files, and refuses a date with nothing behind it.
{
  const res = run(['audit-trail', dir, '--on', '2026-12-05']);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /On 2026-12-05: the scan of 2026-12-04 \(\S*scan-2\.json\) found 1 blocked/);
  assert.match(res.stdout, /from .*policy-b\.json: the policy in force/);
  assert.match(res.stdout, /WAIVED lodahs until 2099-01-01 because internal fork/);

  const asJson = JSON.parse(run(['audit-trail', dir, '--on', '2026-12-05', '--json']).stdout);
  assert.strictEqual(asJson.known, true);
  assert.strictEqual(asJson.scan.counts.blocked, 1);

  const empty = run(['audit-trail', dir, '--on', '2026-11-01', '--explain-exit']);
  assert.strictEqual(empty.status, 2, 'a date before anything was recorded cannot be reconstructed');
  assert.match(empty.stdout, /nothing was recorded on or before 2026-11-01/);
  console.log('  ok   the command prints the answer with its sources, and refuses a date with nothing behind it');
}

// 5. A date in the wrong shape is refused rather than guessed at.
{
  const res = run(['audit-trail', dir, '--on', 'last tuesday']);
  assert.notStrictEqual(res.status, 0);
  assert.match(res.stderr, /--on takes a date/);
  console.log('  ok   a date that is not a date is refused');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('audit-trail suite passed');

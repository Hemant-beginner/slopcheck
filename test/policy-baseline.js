'use strict';
// 13.5.0: a baseline becomes dated waivers. The round trip is the test: the names the
// baseline accepts are the names the policy waives, each with a reason, an owner and a
// date, and the linter reads the file it wrote without complaint.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const FIXTURE = path.join(ROOT, 'fixtures', 'baseline-roundtrip');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

const baseline = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'baseline.json'), 'utf8'));
const baselineNames = baseline.names.map((e) => (typeof e === 'string' ? e : e.name)).sort();

// 1. The conversion, and the round trip.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-baseline-'));
  fs.copyFileSync(path.join(FIXTURE, 'baseline.json'), path.join(dir, 'baseline.json'));
  const init = run(['policy', 'init', dir, '--from-baseline', 'baseline.json', '--owner', 'hchoudhary', '--json']);
  assert.strictEqual(init.status, 0, init.stdout + init.stderr);
  const out = JSON.parse(init.stdout);
  assert.strictEqual(out.wrote, true, 'the policy was written');
  const policy = JSON.parse(fs.readFileSync(out.path, 'utf8').replace(/^\/\/.*$/gm, ''));
  assert.deepStrictEqual(policy.ignore.map((e) => e.name).sort(), baselineNames,
    'every name the baseline accepted is a waiver, and nothing else is');
  for (const entry of policy.ignore) {
    assert.ok(entry.reason, entry.name + ' has a reason');
    assert.ok(entry.until, entry.name + ' has a date');
    assert.strictEqual(entry.owner, 'hchoudhary', entry.name + ' has an owner');
  }
  // A date somebody chose is kept; a name with no date gets one.
  const lodahs = policy.ignore.find((e) => e.name === 'npm:lodahs');
  assert.strictEqual(lodahs.until, '2027-06-30', 'the baseline\'s own date is not replaced');
  const leftPad = policy.ignore.find((e) => e.name === 'npm:left-pad');
  assert.ok(leftPad.until > new Date().toISOString().slice(0, 10), 'a name with no date gets one in the future');
  assert.match(leftPad.reason, /accepted in the baseline saved 2026-12-01/, 'and a reason that says where it came from');

  // 2. The file it wrote lints clean, and the linter names the same waivers.
  const lint = run(['policy', 'lint', '--policy-file', out.path, '--json']);
  assert.strictEqual(lint.status, 0, lint.stdout + lint.stderr);
  const linted = JSON.parse(lint.stdout);
  assert.strictEqual(linted.waivers.count, baselineNames.length, 'the linter counts the same waivers');
  assert.deepStrictEqual(linted.waivers.problems, [], 'and finds nothing missing');
  fs.rmSync(dir, { recursive: true, force: true });
}

// 3. No owner: refused, because that is the failure this command exists to fix.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-baseline-'));
  fs.copyFileSync(path.join(FIXTURE, 'baseline.json'), path.join(dir, 'baseline.json'));
  const init = run(['policy', 'init', dir, '--from-baseline', 'baseline.json']);
  assert.strictEqual(init.status, 2, 'no owner exits 2:\n' + init.stdout + init.stderr);
  assert.match(init.stderr, /give --owner/, 'and says what is missing:\n' + init.stderr);
  assert.ok(!fs.existsSync(path.join(dir, 'slopwright.policy.json')), 'and writes nothing');
  fs.rmSync(dir, { recursive: true, force: true });
}

// 4. A baseline that is not there is refused with its path.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-baseline-'));
  const init = run(['policy', 'init', dir, '--from-baseline', 'not-there.json', '--owner', 'hchoudhary']);
  assert.strictEqual(init.status, 2, init.stdout + init.stderr);
  assert.match(init.stderr, /cannot read the baseline at .*not-there\.json/, 'the missing file is named:\n' + init.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('policy-baseline suite passed');

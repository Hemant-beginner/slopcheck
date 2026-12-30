'use strict';
// 14.0.0: a policy bundle. Built from a policy with its baseline, applied to three
// projects with one flag, and compared with the same settings written inline. A bundle
// whose files do not match its manifest is refused, and the file that changed is named.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-bundle-'));
const settings = {
  policyVersion: 1,
  scopes: ['@acme'],
  minAgeDays: 14,
  failOn: 'warn',
  rules: { 'near-name': 'warn' },
  ignore: [{ name: 'npm:lodahs', reason: 'fixture', until: '2027-06-30', owner: 'ops-team' }]
};
const policyPath = path.join(work, 'slopwright.policy.json');
fs.writeFileSync(policyPath, JSON.stringify(settings, null, 2) + '\n');
const baselinePath = path.join(work, 'baseline.json');
fs.writeFileSync(baselinePath, JSON.stringify({ saved: '2026-12-01', names: ['npm:lodahs'] }, null, 2) + '\n');

// 1. The bundle: a directory with a manifest and a checksum per file.
const bundleDir = path.join(work, 'bundle');
{
  const res = run(['policy', 'bundle', policyPath, '--out', bundleDir, '--with', baselinePath]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const manifest = JSON.parse(fs.readFileSync(path.join(bundleDir, 'manifest.json'), 'utf8'));
  assert.strictEqual(manifest.bundleVersion, 1, 'the bundle says which shape it is');
  assert.deepStrictEqual(manifest.files.map((f) => f.path).sort(), ['baseline.json', 'slopwright.policy.json'], 'both files travel');
  for (const file of manifest.files) {
    assert.match(file.sha256, /^[0-9a-f]{64}$/, file.path + ' has a checksum');
    assert.strictEqual(file.bytes, fs.statSync(path.join(bundleDir, file.path)).size, file.path + ' is the size the manifest says');
  }
}

// 2. Applied with one flag to three projects, and equal to the same settings inline.
{
  for (const name of ['alpha', 'bravo', 'charlie']) {
    const project = path.join(work, name);
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name, dependencies: { express: '^4.0.0' } }, null, 2));
    const viaBundle = run(['check', project, '--offline', '--cache', path.join(project, 'a.json'), '--policy-bundle', bundleDir, '--json']);
    // Offline with an age policy, the scan exits 2 because no answer carries a publish
    // date: that is the age policy being honest, and it is the same in both runs below.
    assert.strictEqual(viaBundle.status, 2, viaBundle.stdout + viaBundle.stderr);
    const bundled = JSON.parse(viaBundle.stdout);

    const inline = path.join(work, name + '-inline');
    fs.mkdirSync(inline, { recursive: true });
    fs.writeFileSync(path.join(inline, 'package.json'), JSON.stringify({ name, dependencies: { express: '^4.0.0' } }, null, 2));
    fs.writeFileSync(path.join(inline, '.slopwrightrc.json'), JSON.stringify(settings, null, 2));
    const viaFile = run(['check', inline, '--offline', '--cache', path.join(inline, 'a.json'), '--json']);
    assert.strictEqual(viaFile.status, 2, viaFile.stdout + viaFile.stderr);
    const inlined = JSON.parse(viaFile.stdout);

    assert.strictEqual(bundled.summary.minAgeDays, inlined.summary.minAgeDays, name + ': the same minimum age');
    assert.strictEqual(bundled.summary.minAgeDays, 14, name + ': and it is the policy\'s');
    assert.strictEqual(bundled.summary.privateScoped, inlined.summary.privateScoped, name + ': the same scopes');
    assert.deepStrictEqual(bundled.packages.map((p) => [p.name, p.verdict]), inlined.packages.map((p) => [p.name, p.verdict]),
      name + ': the same verdicts, package for package');
  }
}

// 3. A tampered bundle is refused, and the file that changed is named.
{
  const victim = path.join(bundleDir, 'slopwright.policy.json');
  const original = fs.readFileSync(victim, 'utf8');
  fs.writeFileSync(victim, original.replace('"minAgeDays": 14', '"minAgeDays": 0'));
  const project = path.join(work, 'alpha');
  const res = run(['check', project, '--offline', '--cache', path.join(project, 'b.json'), '--policy-bundle', bundleDir]);
  assert.strictEqual(res.status, 2, 'a tampered bundle exits 2:\n' + res.stdout + res.stderr);
  assert.match(res.stdout + res.stderr, /does not match its manifest/, 'and says what is wrong:\n' + res.stderr);
  assert.match(res.stdout + res.stderr, /slopwright\.policy\.json has changed since the bundle was made/, 'and names the file that changed:\n' + res.stderr);
  fs.writeFileSync(victim, original);
}

// 4. A bundle with no manifest is refused rather than half-read.
{
  const empty = path.join(work, 'empty');
  fs.mkdirSync(empty, { recursive: true });
  const res = run(['check', path.join(work, 'alpha'), '--offline', '--policy-bundle', empty]);
  assert.strictEqual(res.status, 2, 'no manifest exits 2:\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /no readable manifest\.json/, 'and says what is missing:\n' + res.stderr);
}

fs.rmSync(work, { recursive: true, force: true });
console.log('policy-bundle suite passed');

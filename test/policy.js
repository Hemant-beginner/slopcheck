'use strict';
// 1.14.0: per-rule policy. A project can say what a rule means here - block,
// warn or off - and a rule turned off is counted and reported, never hidden.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-policy-'));
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'package.json'), path.join(dir, 'package.json'));
  if (config !== undefined) fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify(config, null, 2));
  return dir;
}

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function scan(dir, extra = []) {
  return run(['check', dir, '--offline', '--cache', CACHE, '--json', '--ci'].concat(extra));
}

// 1. With no policy the fake name blocks, which is the baseline for the rest.
{
  const dir = project(undefined);
  const doc = JSON.parse(scan(dir).stdout);
  assert.strictEqual(doc.packages.find((p) => p.name === 'lodahs').verdict, 'block');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   without a policy, the same finding blocks');
}

// 2. Downgraded to warn: the finding is still reported, the run passes, and the
// reason says why.
{
  const dir = project({ rules: { 'security-holding': 'warn' } });
  const res = scan(dir);
  const doc = JSON.parse(res.stdout);
  const lodahs = doc.packages.find((p) => p.name === 'lodahs');
  assert.strictEqual(lodahs.verdict, 'warn');
  assert.strictEqual(lodahs.policy, 'warn');
  assert.match(lodahs.reason, /downgraded to warn by policy/);
  assert.strictEqual(res.status, 0, 'a downgraded finding should not fail the run');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a rule set to warn is reported as a warning and the run passes');
}

// 3. Turned off: gone from the findings, counted in the summary, said out loud.
{
  const dir = project({ rules: { 'security-holding': 'off' } });
  const res = scan(dir);
  const doc = JSON.parse(res.stdout);
  assert.ok(!doc.packages.some((p) => p.name === 'lodahs'), 'an off rule reports nothing');
  assert.strictEqual(doc.summary.silencedByPolicy, 1, 'and counts what it turned off');
  const text = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  assert.match(text.stdout, /turned off by the rule policy/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a rule set to off is counted and reported, not hidden');
}

// 4. A policy that names nothing real is refused, because a typo there would
// silently change nothing.
{
  const bad = project({ rules: { 'near-nam': 'warn' } });
  const res = run(['check', bad, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 2, 'an unknown rule id must exit 2');
  assert.match(res.stderr, /unknown rule "near-nam"/);
  fs.rmSync(bad, { recursive: true, force: true });

  const badSeverity = project({ rules: { 'near-name': 'ignore' } });
  const res2 = run(['check', badSeverity, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res2.status, 2, 'an unknown severity must exit 2');
  assert.match(res2.stderr, /must be "block", "warn" or "off"/);
  fs.rmSync(badSeverity, { recursive: true, force: true });
  console.log('  ok   an unknown rule id and an unknown severity are both refused, exit 2');
}

// 5. The starter config explains the key, so nobody has to read the source.
{
  const { starter } = require('../src/config.js');
  assert.match(starter(), /"rules"/);
  console.log('  ok   the starter config documents the policy key');
}

console.log('policy suite passed');

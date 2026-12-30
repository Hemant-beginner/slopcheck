'use strict';
// 13.9.0: a policy can carry examples, and `policy test` runs them with no registry and
// no network. The point is to catch a policy change that flips a verdict before it
// reaches a build, so the test breaks one example on purpose and expects a failure.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const FIXTURES = path.join(ROOT, 'fixtures', 'policy-examples');
const POLICY = path.join(FIXTURES, 'slopwright.policy.json');
const CACHE = path.join(FIXTURES, '.slopwright-cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The policy's own examples hold, and the run says no registry was asked.
{
  const res = run(['policy', 'test', POLICY, '--cache', CACHE]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /3 of 3 example\(s\) hold/, 'every example holds:\n' + res.stdout);
  assert.match(res.stdout, /no registry was asked, and no network was used/, 'and the run says so:\n' + res.stdout);
  assert.match(res.stdout, /express\s+expected ok\s+got ok/, 'each example is reported with what it got:\n' + res.stdout);
}

// 2. Breaking one example on purpose fails the run, and names it.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-examples-'));
  const policy = JSON.parse(fs.readFileSync(POLICY, 'utf8'));
  policy.examples[1].expect = 'ok'; // lodahs really blocks; the example now lies
  const broken = path.join(dir, 'slopwright.policy.json');
  fs.writeFileSync(broken, JSON.stringify(policy, null, 2));
  const res = run(['policy', 'test', broken, '--cache', CACHE]);
  assert.strictEqual(res.status, 1, 'a broken example exits 1:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /2 of 3 example\(s\) hold, 1 no longer do/, 'and counts what still holds:\n' + res.stdout);
  assert.match(res.stdout, /FAIL\s+lodahs\s+expected ok\s+got block \(not-on-registry\)/, 'and names the example and the rule:\n' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
}

// 3. The rules map is applied the way a scan applies it: a rule set to "off" means the
//    example's name is no longer a finding.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-examples-off-'));
  const policy = JSON.parse(fs.readFileSync(POLICY, 'utf8'));
  policy.rules = { 'not-on-registry': 'off' };
  policy.examples = [{ name: 'lodahs', expect: 'ok', why: 'the rule is off in this policy' }];
  const file = path.join(dir, 'slopwright.policy.json');
  fs.writeFileSync(file, JSON.stringify(policy, null, 2));
  const res = run(['policy', 'test', file, '--cache', CACHE]);
  assert.strictEqual(res.status, 0, 'a rule set to off makes the finding go away:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /got ok \(not-on-registry\), off by policy/, 'and the report says the policy did it:\n' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
}

// 4. A policy with no examples is a refusal, not a pass: a test suite with no tests is
//    not a suite that passed.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-examples-empty-'));
  const file = path.join(dir, 'slopwright.policy.json');
  fs.writeFileSync(file, JSON.stringify({ policyVersion: 1, failOn: 'block' }, null, 2));
  const res = run(['policy', 'test', file]);
  assert.strictEqual(res.status, 2, 'no examples exits 2:\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /carries no examples/, 'and says why:\n' + res.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
}

// 5. An example with a verdict that is not a verdict is refused where the policy is read.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-examples-bad-'));
  const file = path.join(dir, 'slopwright.policy.json');
  fs.writeFileSync(file, JSON.stringify({ policyVersion: 1, examples: [{ name: 'x', expect: 'maybe' }] }, null, 2));
  const res = run(['policy', 'test', file]);
  assert.strictEqual(res.status, 2, 'a bad expectation is a refusal:\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /"expect" must be "ok", "warn" or "block"/, 'and names the field:\n' + res.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('policy-examples suite passed');

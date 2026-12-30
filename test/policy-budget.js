'use strict';
// 13.4.0: the waiver budget. One fixture under the cap and one over it, and a chain
// that spreads its waivers across two files: the count is of the resolved policy, not
// of the files it came from, so spreading them does not hide them.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const FIXTURES = path.join(ROOT, 'fixtures', 'policy-budget');

function lint(args) {
  return spawnSync(process.execPath, [CLI, 'policy', 'lint'].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. Under the cap: the count is printed, and the policy is fine.
{
  const res = lint(['--policy-file', path.join(FIXTURES, 'under.json')]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /budget   npm 2\/3, total 2\/4/, 'the count is printed against the cap:\n' + res.stdout);
}

// 2. Over the cap: exit 2, with the count and the cap in the message.
{
  const res = lint(['--policy-file', path.join(FIXTURES, 'over.json')]);
  assert.strictEqual(res.status, 2, 'over the cap exits 2:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /over the waiver budget: 2 npm waiver\(s\), cap 1/, 'and says what was used against what was allowed:\n' + res.stdout);
  assert.match(res.stdout, /a policy everyone waives is not a policy/, 'and why that is a refusal:\n' + res.stdout);
}

// 3. The count is of the resolved policy: a chain of two files with one waiver each is
//    two waivers against a cap of one, and the linter says so.
{
  const res = lint(['--policy-file', path.join(FIXTURES, 'inherited.json')]);
  assert.strictEqual(res.status, 2, 'the inherited waivers count together:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /over the waiver budget: 2 npm waiver\(s\), cap 1/, 'the flattened count is what is judged:\n' + res.stdout);
}

// 4. A budget naming something that is not an ecosystem is refused where it is read.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-budget-'));
  fs.writeFileSync(path.join(dir, 'policy.json'), JSON.stringify({ policyVersion: 1, waiverBudget: { npmm: 2 } }, null, 2));
  const res = lint(['--policy-file', path.join(dir, 'policy.json')]);
  assert.strictEqual(res.status, 2, 'a budget for a registry this tool does not read exits 2:\n' + res.stdout + res.stderr);
  assert.match(res.stdout + res.stderr, /is not an ecosystem this reads/, 'and says so:\n' + res.stdout + res.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
}

// 5. A scan with an over-budget policy refuses too, rather than scanning and saying
//    nothing about the count.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-budget-scan-'));
  fs.writeFileSync(path.join(dir, 'policy.json'), fs.readFileSync(path.join(FIXTURES, 'over.json')));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { express: '^4.0.0' } }, null, 2));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ policyFile: './policy.json' }, null, 2));
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json')],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 2, 'a scan over the waiver budget exits 2:\n' + res.stdout + res.stderr);
  assert.match(res.stdout + res.stderr, /over the waiver budget/, 'and says why:\n' + res.stdout + res.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('policy-budget suite passed');

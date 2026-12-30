'use strict';
// 13.3.0: waivers with owners. Each of the three failures lints with the name it
// applies to - no reason, no expiry, an expiry that has passed - and a waiver that
// has all of them, plus an owner, lints clean. A silence with nobody's name on it is
// how a project ends up with waivers instead of a policy.
const assert = require('assert');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const FIXTURES = path.join(ROOT, 'fixtures', 'policy-waivers');

function lint(name) {
  return spawnSync(process.execPath, [CLI, 'policy', 'lint', '--policy-file', path.join(FIXTURES, name)],
    { cwd: ROOT, encoding: 'utf8' });
}

// 1. No reason.
{
  const res = lint('no-reason.json');
  assert.strictEqual(res.status, 1, 'a waiver with no reason warns:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /1 with no reason: npm:reqeusts/, 'and names it:\n' + res.stdout);
}

// 2. No expiry.
{
  const res = lint('no-expiry.json');
  assert.strictEqual(res.status, 1, 'a waiver with no expiry warns:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /1 with no expiry: npm:lodahs/, 'and names it:\n' + res.stdout);
}

// 3. An expiry that has passed.
{
  const res = lint('expired.json');
  assert.strictEqual(res.status, 1, 'an expired waiver warns:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /1 whose expiry has passed: npm:expresss \(until 2020-01-01\)/, 'and names the date:\n' + res.stdout);
}

// 4. No owner: the field that makes a waiver somebody's decision.
{
  const res = lint('no-owner.json');
  assert.strictEqual(res.status, 1, 'a waiver with no owner warns:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /1 with no owner: npm:left-pad/, 'and names it:\n' + res.stdout);
}

// 5. A complete waiver lints clean.
{
  const res = lint('complete.json');
  assert.strictEqual(res.status, 0, 'a complete waiver lints clean:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /1 complete: each has a reason, an owner and a date/, 'and says what makes it complete:\n' + res.stdout);
}

// 6. `ignore add --owner --ticket` writes them, and what it writes lints clean.
{
  const fs = require('fs');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-waiver-'));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), '{\n  "ignore": []\n}\n');
  const add = spawnSync(process.execPath, [CLI, 'ignore', 'add', 'npm:lodahs', '--reason', 'test fixture',
    '--until', '2027-01-31', '--owner', 'hchoudhary', '--ticket', 'OPS-16'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(add.status, 0, add.stdout + add.stderr);
  const written = fs.readFileSync(path.join(dir, '.slopwrightrc.json'), 'utf8');
  assert.match(written, /"owner": "hchoudhary"/, 'the owner is written: ' + written);
  assert.match(written, /"ticket": "OPS-16"/, 'and the ticket: ' + written);
  const linted = spawnSync(process.execPath, [CLI, 'policy', 'lint', dir], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(linted.status, 0, 'and the waiver it wrote lints clean:\n' + linted.stdout + linted.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('policy-waivers suite passed');

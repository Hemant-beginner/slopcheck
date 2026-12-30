'use strict';
// 13.2.0: the policy document says which shape it is. Three cases: the version this
// tool reads, one from the future, and one that says nothing at all. A future version
// is a refusal rather than a best guess, because guessing at a shape is how a policy
// quietly stops meaning what it says.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const FIXTURES = path.join(ROOT, 'fixtures', 'policy-version');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The version this tool reads.
{
  const res = run(['policy', 'lint', '--policy-file', path.join(FIXTURES, 'current.json')]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /policyVersion\s+1 \(as written\)/, 'the version is reported as written:\n' + res.stdout);
}

// 2. One from the future: refused, with both numbers named.
{
  const res = run(['policy', 'lint', '--policy-file', path.join(FIXTURES, 'future.json')]);
  assert.strictEqual(res.status, 2, 'a future version exits 2:\n' + res.stdout + res.stderr);
  const text = res.stdout + res.stderr;
  assert.match(text, /is version 2/, 'the file\'s version is named:\n' + text);
  assert.match(text, /this tool reads version 1/, 'and the version this tool reads:\n' + text);
  assert.match(text, /rather than having it guess/, 'and the refusal says why it will not guess:\n' + text);
}

// 3. One that says nothing: read as the only version this tool knows, and the reader
//    is told that is what happened.
{
  const res = run(['policy', 'lint', '--policy-file', path.join(FIXTURES, 'none.json')]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /none written: read as 1/, 'a file with no version says how it was read:\n' + res.stdout);
}

// 4. A scan refuses a future-version policy too: the refusal is not only the linter's.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-policy-version-'));
  fs.writeFileSync(path.join(dir, 'policy.json'), JSON.stringify({ policyVersion: 2, minAgeDays: 30 }, null, 2));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { express: '^4.0.0' } }, null, 2));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ policyFile: './policy.json' }, null, 2));
  const res = run(['check', dir, '--offline', '--cache', path.join(dir, 'cache.json')]);
  assert.strictEqual(res.status, 2, 'a scan with a future-version policy exits 2:\n' + res.stdout + res.stderr);
  assert.match(res.stdout + res.stderr, /is version 2, and this tool reads version 1/, 'and says the same thing the linter says');
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('policy-version suite passed');

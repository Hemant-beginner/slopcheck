'use strict';
// 11.5.0: Hackage and Stack. The index answers existence, and an index that is
// not there is exit 2 naming the file it wanted: a guess about a Haskell name is
// worse than a refusal.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args, cwd = ROOT, env = {}) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
}

// 1. A name in the index passes; a name outside it is unchecked, never missing.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'haskell-app'), '--ci']);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+aeson\s+hackage\s+in the Hackage index/, res.stdout);
  assert.match(res.stdout, /\?\s+[0-9a-f]{7}\s+definitely-not-a-real-package-xyz[\s\S]*not in the local Hackage index/, res.stdout);
  assert.ok(!/BLOCK/.test(res.stdout), 'a name the index does not cover is not called missing:\n' + res.stdout);
  assert.strictEqual(res.status, 2, 'and the run exits 2, got ' + res.status);
  console.log('  ok   an index hit passes, an index miss is unchecked, and the run exits 2');
}

// 2. stack.yaml.lock and the cabal file are both read.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'haskell-app'), '--ci']);
  assert.match(res.stdout, /stack\.yaml\.lock:\d+/, 'the lock is a source:\n' + res.stdout);
  assert.match(res.stdout, /demo\.cabal:\d+/, 'and so is the cabal file:\n' + res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+base\s+hackage/, 'a cabal dependency is judged');
  console.log('  ok   stack.yaml.lock and the cabal file are both read');
}

// 3. No index at all: exit 2, and the message names the file it wanted.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-hs-'));
  fs.writeFileSync(path.join(d, 'demo.cabal'), 'name: demo\ndependencies:\n- base >= 4.7\n');
  const res = run(['check', d, '--ci']);
  assert.strictEqual(res.status, 2, 'no index is exit 2, got ' + res.status + '\n' + res.stdout);
  assert.match(res.stdout, /no Hackage index at .*hackage-index\.txt/, res.stdout);
  assert.match(res.stdout, /slopwright update-db hackage/, 'and says what to do about it');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a missing index is exit 2, naming the index it wanted');
}

// 4. --hackage-index points the run at an index somewhere else.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-hs2-'));
  fs.writeFileSync(path.join(d, 'demo.cabal'), 'name: demo\ndependencies:\n- base >= 4.7\n');
  const index = path.join(d, 'index.txt');
  fs.writeFileSync(index, 'base\n');
  const res = run(['check', d, '--ci', '--hackage-index', index]);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+base\s+hackage/, 'the flag is honoured:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   --hackage-index points the run at another index');
}

// 5. The corpus Haskell project is clean.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'corpus', 'haskell-cli'), '--ci']);
  assert.strictEqual(res.status, 0, 'the corpus Haskell project is clean:\n' + res.stdout + res.stderr);
  console.log('  ok   the corpus Haskell project scans clean');
}

console.log('haskell suite passed');

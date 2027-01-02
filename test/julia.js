'use strict';
// 11.6.0: Julia names are UUID-keyed, so a name miss and a UUID mismatch are two
// different findings and the report keeps them apart.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. A registered name with the right UUID passes; the two failures are distinct.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'julia-app'), '--ci']);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+Dates\s+julia\s+in the General registry, UUID matches/, res.stdout);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+NotARealPackageXyz\s+julia\s+not in the General registry/, 'a name miss is its own finding:\n' + res.stdout);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+Mismatched\s+julia\s+the registry has Mismatched at aaaaaaaa/, 'and a UUID mismatch is a different one:\n' + res.stdout);
  assert.ok(!/did you mean/.test(res.stdout), 'neither is reported as a typo');
  console.log('  ok   a name miss and a UUID mismatch are two different findings');
}

// 2. No registry: exit 2, naming the file it wanted.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-jl-'));
  fs.writeFileSync(path.join(d, 'Manifest.toml'), '[[deps.JSON]]\nuuid = "682c06a0-de6a-54ab-a142-c8b1cf79cde6"\n');
  const res = run(['check', d, '--ci']);
  assert.strictEqual(res.status, 2, 'no registry is exit 2, got ' + res.status + '\n' + res.stdout);
  assert.match(res.stdout, /no Julia registry at .*julia-registry\.json/, res.stdout);
  assert.match(res.stdout, /update-db julia/, 'and says how to write one');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a missing Julia registry is exit 2, naming the file it wanted');
}

// 3. The corpus Julia project is clean.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'corpus', 'julia-pkg'), '--ci']);
  assert.strictEqual(res.status, 0, 'the corpus Julia project is clean:\n' + res.stdout + res.stderr);
  console.log('  ok   the corpus Julia project scans clean');
}

console.log('julia suite passed');

'use strict';
// 17.4.0: a diff before a write. A dry run that says "three files would change" is not
// reviewable; a patch is, because it can be read line by line and applied with a tool
// everyone already has. The patch is generated from the same computation the write uses,
// so it cannot describe something else than the fix.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { unified } = require('../src/patchdiff.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: cwd || ROOT, encoding: 'utf8' });
}

// 1. The diff of a change is a patch: headers, a hunk, and the line before and after.
{
  const a = '{\n  "dependencies": {\n    "lodahs": "^4.17.21"\n  }\n}\n';
  const b = a.replace('lodahs', 'lodash');
  const diff = unified('package.json', a, b);
  assert.match(diff, /^--- a\/package\.json$/m, diff);
  assert.match(diff, /^\+\+\+ b\/package\.json$/m, diff);
  assert.match(diff, /^@@ -\d+,\d+ \+\d+,\d+ @@$/m, diff);
  assert.match(diff, /^-    "lodahs": "\^4\.17\.21"$/m, diff);
  assert.match(diff, /^\+    "lodash": "\^4\.17\.21"$/m, diff);
  assert.strictEqual(unified('package.json', a, a), '', 'no change is no diff');
  console.log('  ok   a change is a patch with headers, a hunk and both lines');
}

// 2. `--fix --dry-run --diff` prints the patch, writes nothing, and exits 1.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fixdiff-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: { lodahs: '^4.17.21' } }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({
    'npm:lodahs': { t: Date.now(), v: { status: 404, body: { error: 'Not found' } }, pinned: true }
  }));
  const before = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
  const res = run(['check', '.', '--fix', '--dry-run', '--diff', '--offline', '--cache', 'cache.json', '--ci'], dir);
  assert.strictEqual(res.status, 1, 'a project with a blocked name exits 1: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /^--- a\//m, 'the patch has a header: ' + res.stdout);
  assert.match(res.stdout, /^-.*lodahs/m, 'and the line it removes');
  assert.match(res.stdout, /^\+.*lodash/m, 'and the line it adds');
  assert.match(res.stdout, /nothing written/, 'and says nothing was written');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'), before, 'and writes nothing');

  // 3. The patch applies cleanly with patch, which is the point of printing one.
  const patch = res.stdout.split('\n').filter((line) => /^(--- |\+\+\+ |@@ |[-+ ][^-+])/.test(line) || /^(--- |\+\+\+ |@@ )/.test(line)).join('\n') + '\n';
  fs.writeFileSync(path.join(dir, 'fix.patch'), patch);
  const applied = spawnSync('patch', ['-p1', '--dry-run', '-i', path.join(dir, 'fix.patch')], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(applied.status, 0, 'patch should accept the diff: ' + applied.stdout + applied.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the patch is printed, writes nothing, and applies cleanly with patch');
}

// 4. Nothing to fix is no patch, and exit 0.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fixdiff-clean-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: { lodash: '^4.17.21' } }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'cache.json'), '{}');
  const res = run(['check', '.', '--fix', '--dry-run', '--diff', '--offline', '--cache', 'cache.json', '--ci'], dir);
  assert.strictEqual(res.status, 0, 'a clean project exits 0: ' + res.stdout + res.stderr);
  assert.ok(!/^--- a\//m.test(res.stdout), 'and prints no patch: ' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   nothing to fix is no patch and exit 0');
}

console.log('fix-diff suite passed');

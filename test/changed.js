'use strict';
// --changed: only the files this branch or working tree touched.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function git(dir, args) {
  return spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=T'].concat(args),
    { cwd: dir, encoding: 'utf8' });
}

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-changed-'));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', dependencies: { express: '^4' } }, null, 2));
  // A fake name that is already committed: --changed must not report it again.
  fs.writeFileSync(path.join(dir, 'src', 'old.js'), "const _ = require('lodahs');\n");
  git(dir, ['init', '-q']);
  git(dir, ['add', '.']);
  git(dir, ['commit', '-q', '-m', 'first']);
  return dir;
}

// 1. Only the changed file is scanned.
{
  const dir = repo();
  // A new requirements.txt with a name that does not exist on PyPI.
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'reqeusts==2.31.0\n');
  const res = run(['check', '.', '--changed', '--offline', '--cache', CACHE, '--ci'], dir);
  assert.strictEqual(res.status, 1, 'the changed file should block, got ' + res.status + ': ' + res.stdout);
  assert.ok(/reqeusts/.test(res.stdout), 'the new name should be reported');
  assert.ok(!/lodahs/.test(res.stdout), 'the committed name must not be reported again: ' + res.stdout);
  assert.ok(/changed since HEAD: 1 file\(s\)/.test(res.stdout), 'and the header should say what was scanned');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   --changed scans only the changed file');
}

// 2. Nothing changed: nothing to check, and that is a pass.
{
  const dir = repo();
  const res = run(['check', '.', '--changed', '--offline', '--cache', CACHE, '--ci'], dir);
  assert.strictEqual(res.status, 0, 'a clean tree should pass, got ' + res.status);
  assert.ok(/nothing changed since HEAD/.test(res.stdout), 'and say so plainly: ' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an unchanged tree says nothing changed');
}

// 3. An explicit ref works, and a bad one is an error.
{
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'notes.md'), 'a note\n');
  git(dir, ['add', '.']);
  git(dir, ['commit', '-q', '-m', 'second']);
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'reqeusts==2.31.0\n');
  const against = run(['check', '.', '--changed', 'HEAD~1', '--offline', '--cache', CACHE, '--ci'], dir);
  assert.strictEqual(against.status, 1, 'comparing against HEAD~1 should see the new file');
  assert.ok(/reqeusts/.test(against.stdout), 'the new name should be reported');

  const bad = run(['check', '.', '--changed', 'no-such-ref', '--offline', '--cache', CACHE, '--ci'], dir);
  assert.strictEqual(bad.status, 2, 'a bad ref must exit 2');
  assert.ok(/git could not compare/.test(bad.stderr), 'and say what failed: ' + bad.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   --changed takes a ref, and a bad ref exits 2');
}

// 4. Outside a repository it says so instead of guessing.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-norepo-'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"dependencies":{"lodahs":"*"}}');
  const res = run(['check', '.', '--changed', '--offline', '--cache', CACHE, '--ci'], dir);
  assert.strictEqual(res.status, 2, 'no repository must exit 2');
  assert.ok(/needs a git repository/.test(res.stderr), 'and say why: ' + res.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   outside a repository, --changed says so');
}

// 5. The JSON carries what was compared.
{
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'reqeusts==2.31.0\n');
  const doc = JSON.parse(run(['check', '.', '--changed', '--offline', '--cache', CACHE, '--json'], dir).stdout);
  assert.strictEqual(doc.changed.ref, 'HEAD');
  assert.strictEqual(doc.changed.files, 1);
  assert.strictEqual(doc.filesScanned, 1, 'only the changed file should have been read');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the JSON report carries the ref and the file count');
}

console.log('  changed suite passed');

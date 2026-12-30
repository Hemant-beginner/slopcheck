'use strict';
// The git hook, driven by a real git repository.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function git(dir, args) {
  return spawnSync('git', ['-c', 'user.email=test@example.com', '-c', 'user.name=Test',
    '-c', 'commit.gpgsign=false'].concat(args), { cwd: dir, encoding: 'utf8' });
}

// This machine disables git hooks (core.hooksPath=/dev/null), so the hook script
// is run directly against a staged index instead of through `git commit`. What
// that leaves untested is git's own job of calling the file, not our script.
function runHook(dir) {
  return spawnSync('sh', ['.git/hooks/pre-commit'], { cwd: dir, encoding: 'utf8',
    env: { ...process.env, SLOPWRIGHT_ARGS: '--offline --cache ' + CACHE } });
}

function slop(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8',
    env: { ...process.env, SLOPWRIGHT_ARGS: '--offline --cache ' + CACHE } });
}

function newRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-hook-'));
  git(dir, ['init', '-q']);
  fs.writeFileSync(path.join(dir, 'README.md'), '# demo\n');
  git(dir, ['add', '.']);
  git(dir, ['commit', '-q', '-m', 'first']);
  return dir;
}

// 1. install writes an executable hook with markers.
{
  const dir = newRepo();
  const res = slop(['hook', 'install'], dir);
  assert.strictEqual(res.status, 0, 'install should work: ' + res.stderr);
  const file = path.join(dir, '.git', 'hooks', 'pre-commit');
  assert.ok(fs.existsSync(file), 'the hook file should exist');
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.includes('# >>> slopwright hook (pre-commit) >>>'), 'the block should be marked');
  assert.ok((fs.statSync(file).mode & 0o111) !== 0, 'the hook must be executable');
  console.log('  ok   hook install writes an executable, marked hook');
}

// 2. A staged fake name makes the commit fail; removing the name lets it through.
{
  const dir = newRepo();
  slop(['hook', 'install'], dir);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { lodahs: '*' } }, null, 2));
  git(dir, ['add', 'package.json']);
  const blocked = runHook(dir);
  assert.strictEqual(blocked.status, 1, 'the hook must fail on a staged typo, got ' + blocked.status + ': ' + blocked.stdout + blocked.stderr);
  const output = blocked.stdout + blocked.stderr;
  assert.ok(/lodahs/.test(output), 'the hook should name the package: ' + output);
  assert.ok(/do not install/.test(output), 'and say what to do: ' + output);

  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { lodash: '*' } }, null, 2));
  git(dir, ['add', 'package.json']);
  const allowed = runHook(dir);
  assert.strictEqual(allowed.status, 0, 'a fixed manifest must pass: ' + allowed.stdout + allowed.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a staged typo is refused, the fix commits');
}

// 3. A commit that touches nothing relevant does not run the scan at all.
{
  const dir = newRepo();
  slop(['hook', 'install'], dir);
  // The package.json is dirty in the working tree but not staged.
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { lodahs: '*' } }));
  fs.writeFileSync(path.join(dir, 'notes.md'), 'a note\n');
  git(dir, ['add', 'notes.md']);
  const res = runHook(dir);
  assert.strictEqual(res.status, 0, 'an unrelated commit must not be blocked: ' + res.stdout + res.stderr);
  assert.strictEqual((res.stdout + res.stderr).trim(), '', 'and the hook should print nothing at all');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an unrelated commit skips the scan');
}

// 4. Installing twice keeps one block; removing takes only that block away.
{
  const dir = newRepo();
  slop(['hook', 'install'], dir);
  slop(['hook', 'install'], dir);
  const file = path.join(dir, '.git', 'hooks', 'pre-commit');
  const text = fs.readFileSync(file, 'utf8');
  assert.strictEqual(text.split('# >>> slopwright hook (pre-commit) >>>').length - 1, 1, 'only one block should exist');

  const removed = slop(['hook', 'remove'], dir);
  assert.strictEqual(removed.status, 0, 'remove should work: ' + removed.stderr);
  assert.ok(!fs.existsSync(file), 'a hook that only held our block is deleted');
  const again = slop(['hook', 'remove'], dir);
  assert.strictEqual(again.status, 2, 'removing twice is an error, not a crash');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   install is idempotent, remove leaves nothing behind');
}

// 5. Someone else's hook is kept, and only appended to with --force.
{
  const dir = newRepo();
  const file = path.join(dir, '.git', 'hooks', 'pre-commit');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '#!/bin/sh\necho their-hook-ran\n', { mode: 0o755 });

  const refused = slop(['hook', 'install'], dir);
  assert.strictEqual(refused.status, 2, 'install must refuse to clobber an existing hook');
  assert.ok(/--force/.test(refused.stderr), 'and say how to proceed: ' + refused.stderr);

  const forced = slop(['hook', 'install', '--force'], dir);
  assert.strictEqual(forced.status, 0, 'force should work: ' + forced.stderr);
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.includes('echo their-hook-ran'), 'their hook must survive');
  assert.ok(text.includes('# >>> slopwright hook (pre-commit) >>>'), 'ours is added');

  slop(['hook', 'remove'], dir);
  const after = fs.readFileSync(file, 'utf8');
  assert.ok(after.includes('echo their-hook-ran'), 'their hook is still there after remove');
  assert.ok(!after.includes('# >>> slopwright hook (pre-commit) >>>'), 'and ours is gone');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an existing hook is kept, and only ours is removed');
}

// 6. No git, no hook, and a clear message.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-nogit-'));
  const res = slop(['hook', 'install'], dir);
  assert.strictEqual(res.status, 2, 'outside a repository install must fail cleanly');
  assert.ok(/no \.git/.test(res.stderr), 'and say why: ' + res.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   outside a repository it says so');
}

// 7. guard: flags apply to the scan, the command runs only when clean, exit code passes through.
{
  const dir = newRepo();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { lodahs: '*' } }));
  const refused = slop(['guard', '--offline', '--cache', CACHE, '--', 'node', '-e', 'require("fs").writeFileSync("ran.txt","yes")'], dir);
  assert.strictEqual(refused.status, 1, 'guard must block: ' + refused.stdout + refused.stderr);
  assert.ok(/refusing to run: node -e/.test(refused.stderr), 'and name the command: ' + refused.stderr);
  assert.ok(!fs.existsSync(path.join(dir, 'ran.txt')), 'the command must not have run');

  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { lodash: '*' } }));
  const ran = slop(['guard', '--offline', '--cache', CACHE, '--', 'node', '-e', 'process.exit(3)'], dir);
  assert.strictEqual(ran.status, 3, 'the command exit code must pass through, got ' + ran.status);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   guard blocks, then passes the exit code through');
}

console.log('  hook suite passed');

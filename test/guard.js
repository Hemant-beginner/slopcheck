'use strict';
// guard: it scans what the command is about to install, and runs it only if clean.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-guard-'));
  fs.mkdirSync(path.join(dir, 'backend'));
  fs.mkdirSync(path.join(dir, 'frontend'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', dependencies: { express: '^4' } }, null, 2));
  fs.writeFileSync(path.join(dir, 'backend', 'requirements.txt'), 'reqeusts==2.31.0\n');
  fs.writeFileSync(path.join(dir, 'frontend', 'requirements.txt'), 'requests==2.31.0\n');
  return dir;
}

function guard(dir, command) {
  return spawnSync(process.execPath, [CLI, 'guard', '--offline', '--cache', CACHE, '--'].concat(command),
    { cwd: dir, encoding: 'utf8' });
}

// 1. The manifest the command names decides what gets scanned.
{
  const dir = project();
  const res = guard(dir, ['node', '-e', 'require("fs").writeFileSync("ran.txt","yes")', '-r', 'backend/requirements.txt']);
  assert.strictEqual(res.status, 1, 'a fake in the named manifest must block, got ' + res.status);
  assert.ok(/scanning .*backend/.test(res.stdout), 'the scan should say which folder it read: ' + res.stdout);
  assert.ok(/refusing to run/.test(res.stderr), 'and refuse the command');
  assert.ok(!fs.existsSync(path.join(dir, 'ran.txt')), 'the command must not have run');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   -r points the guard at the right folder, and blocks');
}

// 2. The long form works the same way.
{
  const dir = project();
  const res = spawnSync(process.execPath,
    [CLI, 'guard', '--offline', '--cache', CACHE, '--', 'node', '-e', '0', '--requirement=backend/requirements.txt'],
    { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, 'the --requirement= form should block too, got ' + res.status);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   --requirement= is understood');
}

// 3. A clean target runs the command, and the exit code passes through.
{
  const dir = project();
  const res = spawnSync(process.execPath,
    [CLI, 'guard', '--offline', '--cache', CACHE, '--', 'sh', '-c', 'exit 3', '-r', 'frontend/requirements.txt'],
    { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(res.status, 3, 'the command exit code must come back, got ' + res.status);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a clean target runs, and the exit code passes through');
}

// 4. No manifest named: the folder the command runs in is scanned.
{
  const dir = project();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', dependencies: { lodahs: '*' } }));
  const res = guard(dir, ['node', '-e', 'require("fs").writeFileSync("ran.txt","yes")']);
  assert.strictEqual(res.status, 1, 'the current folder must be scanned, got ' + res.status);
  assert.ok(/lodahs/.test(res.stdout), 'and the fake reported');
  assert.ok(!fs.existsSync(path.join(dir, 'ran.txt')), 'the command must not run');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   with no manifest named, the current folder is scanned');
}

// 5. A command that cannot start is an error, not a pass.
{
  const dir = project();
  const res = spawnSync(process.execPath,
    [CLI, 'guard', '--offline', '--cache', CACHE, '--', 'no-such-command-anywhere', '-r', 'frontend/requirements.txt'],
    { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(res.status, 2, 'a command that cannot start must exit 2, got ' + res.status);
  assert.ok(/could not run/.test(res.stderr), 'and say so: ' + res.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a command that cannot start exits 2');
}

// 6. Two manifests: one dirty is enough to refuse.
{
  const dir = project();
  const res = spawnSync(process.execPath,
    [CLI, 'guard', '--offline', '--cache', CACHE, '--', 'node', '-e', '0',
      '-r', 'frontend/requirements.txt', '-r', 'backend/requirements.txt'],
    { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, 'one dirty manifest is enough, got ' + res.status);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   two manifests, one dirty, and the guard refuses');
}

console.log('  guard suite passed');

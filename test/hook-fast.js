'use strict';
// 17.7.0: the hook's fast path. A hook that takes four seconds is a hook people remove,
// and the commit already knows which files it changed. A commit that touches only
// manifests is checked as those files - no walk of the tree - and the names checked are
// the ones in the manifest the commit touches, not the two hundred around it.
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

function repoWith(manifests) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-hookfast-'));
  git(dir, ['init', '-q']);
  for (let i = 0; i < manifests; i++) {
    fs.mkdirSync(path.join(dir, 'pkg' + i), { recursive: true });
    fs.writeFileSync(path.join(dir, 'pkg' + i, 'package.json'), JSON.stringify({
      name: 'p' + i, version: '1.0.0', dependencies: { ['real-pkg-' + i]: '^1.0.0' }
    }, null, 2));
  }
  git(dir, ['add', '.']);
  git(dir, ['commit', '-q', '-m', 'first']);
  return dir;
}

// 1. The installed hook carries the fast path, and it is a fast path: the staged manifest
// is checked as a file, with the tree around it never walked.
{
  const dir = repoWith(200);
  const install = spawnSync(process.execPath, [CLI, 'hook', 'install'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(install.status, 0, install.stdout + install.stderr);
  const hook = fs.readFileSync(path.join(dir, '.git', 'hooks', 'pre-commit'), 'utf8');
  assert.match(hook, /check \$manifests --ci/, 'the hook checks the staged manifests as files: ' + hook);

  const manifest = path.join(dir, 'pkg77', 'package.json');
  const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  pkg.dependencies.lodahs = '^4.17.21';
  fs.writeFileSync(manifest, JSON.stringify(pkg, null, 2));
  git(dir, ['add', 'pkg77/package.json']);

  const started = Date.now();
  const res = spawnSync('sh', ['.git/hooks/pre-commit'], { cwd: dir, encoding: 'utf8',
    env: { ...process.env, SLOPWRIGHT_ARGS: '--offline --cache ' + CACHE } });
  const ms = Date.now() - started;
  assert.strictEqual(res.status, 1, 'a blocked name fails the commit: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /manifests: 1 read/, 'exactly one manifest is read: ' + res.stdout);
  assert.match(res.stdout, /pkg77\/package\.json/, 'the one the commit touches: ' + res.stdout);
  assert.ok(!/pkg12\//.test(res.stdout), 'and none of the two hundred others: ' + res.stdout);
  assert.ok(ms < 15000, 'the hook stays inside a time budget a person would accept, took ' + ms + 'ms');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a manifest-only commit checks that manifest, not the tree around it (' + ms + 'ms)');
}

// 2. A commit that touches source files still gets the whole staged scan, because an
// import is a name too and the fast path only knows manifests.
{
  const dir = repoWith(3);
  spawnSync(process.execPath, [CLI, 'hook', 'install'], { cwd: dir, encoding: 'utf8' });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'app.js'), "const x = require('lodahs');\n");
  git(dir, ['add', 'src/app.js']);
  const res = spawnSync('sh', ['.git/hooks/pre-commit'], { cwd: dir, encoding: 'utf8',
    env: { ...process.env, SLOPWRIGHT_ARGS: '--offline --cache ' + CACHE } });
  assert.strictEqual(res.status, 1, 'the import is caught: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /lodahs/, res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a source commit still scans what the commit staged');
}

console.log('hook-fast suite passed');

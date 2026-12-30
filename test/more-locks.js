'use strict';
// 1.12.0: the lockfiles that were still ignored. A locked version already came
// from a registry, so each is a name question, and a name that is not on a
// registry is exactly as broken when it arrives from a lockfile.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { extract } = require('../src/extract.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const LOCKS = path.join(ROOT, 'fixtures', 'lockfiles');

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-locks-'));
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return dir;
}

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function names(dir) {
  return extract(dir).packages.map((p) => p.ecosystem + ':' + p.name).sort();
}

// 1. poetry.lock and uv.lock: [[package]] blocks, and a block that points at a
// folder is the project itself, not a package anyone published.
{
  const dir = project({
    'poetry.lock': '[[package]]\nname = "requests"\nversion = "2.31.0"\n\n[[package]]\nname = "mylib"\nversion = "0.1.0"\n\n[package.source]\ntype = "directory"\nurl = "../mylib"\n',
    'uv.lock': 'version = 1\n\n[[package]]\nname = "flask"\nversion = "3.1.0"\n\n[[package]]\nname = "workspace-member"\nversion = "0.1.0"\nsource = { editable = "." }\n'
  });
  assert.deepStrictEqual(names(dir), ['pypi:flask', 'pypi:requests'], 'got ' + names(dir).join(', '));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   poetry.lock and uv.lock: packages read, local blocks skipped');
}

// 2. Cargo.lock: only a package that came from a registry counts.
{
  const dir = project({
    'Cargo.lock': [
      'version = 3',
      '',
      '[[package]]',
      'name = "my-crate"',
      'version = "0.1.0"',
      '',
      '[[package]]',
      'name = "serde"',
      'version = "1.0.215"',
      'source = "registry+https://github.com/rust-lang/crates.io-index"',
      '',
      '[[package]]',
      'name = "some-fork"',
      'version = "1.0.0"',
      'source = "git+https://github.com/someone/some-fork"'
    ].join('\n')
  });
  assert.deepStrictEqual(names(dir), ['cargo:serde'], 'got ' + names(dir).join(', '));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   Cargo.lock: registry crates read, the crate itself and a git fork skipped');
}

// 3. Pipfile.lock and go.sum.
{
  const dir = project({
    'Pipfile.lock': JSON.stringify({ default: { pytest: { version: '==8.0.0' } }, develop: { black: { version: '==24.1.0' } } }),
    'go.sum': [
      'github.com/gin-gonic/gin v1.9.1 h1:abc=',
      'github.com/gin-gonic/gin v1.9.1/go.mod h1:abc=',
      'github.com/pkg/errors v0.9.1 h1:def='
    ].join('\n')
  });
  assert.deepStrictEqual(names(dir), ['go:github.com/gin-gonic/gin', 'go:github.com/pkg/errors', 'pypi:black', 'pypi:pytest'],
    'got ' + names(dir).join(', '));
  console.log('  ok   Pipfile.lock and go.sum are read, and go.sum counts a module once');
}

// 4. End to end, offline: a fake name in each lockfile blocks, marked as a lock.
{
  const res = run(['check', LOCKS, '--offline', '--cache', path.join(os.tmpdir(), 'slopwright-locks-cold.json'), '--ci']);
  assert.strictEqual(res.status, 1, 'a fake name in a lockfile should block, got ' + res.status + ': ' + res.stdout);
  for (const [name, where] of [['reqeusts', 'poetry\\.lock'], ['flaask', 'uv\\.lock'], ['serfe', 'Cargo\\.lock'], ['ginn', 'go\\.sum']]) {
    assert.match(res.stdout, new RegExp(name + '[\\s\\S]{0,240}?' + where), name + ' should block from ' + where);
  }
  assert.match(res.stdout, /\(lock\)/, 'the report should say a name came from a lockfile');
  assert.match(res.stdout, /4 blocked/);
  console.log('  ok   offline: one fake name per lockfile blocks, each marked (lock)');
}

// 5. The five files are lock sources, so nothing in them is treated as a pin.
{
  const packages = extract(LOCKS).packages;
  for (const pkg of packages) {
    assert.ok((pkg.occurrences || []).every((o) => o.source === 'lock'), pkg.name + ' should be a lock occurrence');
    assert.ok(!pkg.version, pkg.name + ' should not carry a pinned version from a lockfile');
  }
  console.log('  ok   a lockfile name is never treated as a pin');
}

console.log('more-locks suite passed');

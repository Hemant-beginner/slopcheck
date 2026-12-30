'use strict';
// 1.13.0: --fix repairs a range nobody can install, to the newest published
// version, in the shape that ecosystem writes a range in.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-rangefix-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'x', private: true, dependencies: { react: '^20.0.0', chalk: '^6.0.0' }
  }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'requests>=3.0\nflask~=3.0\n');
  fs.writeFileSync(path.join(dir, 'Cargo.toml'), '[dependencies]\nserde = "99.0"\nanyhow = "1.0"\n');
  fs.writeFileSync(path.join(dir, 'Cargo.lock'), 'version = 3\n\n[[package]]\nname = "serde"\nversion = "1.0.215"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n');
  return dir;
}

function run(args, dir) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: dir, encoding: 'utf8' });
}

// 1. --dry-run says what it would do and writes nothing.
{
  const dir = project();
  const before = ['package.json', 'requirements.txt', 'Cargo.toml'].map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  const res = run(['check', '.', '--offline', '--cache', CACHE, '--fix', '--dry-run'], dir);
  assert.match(res.stdout, /would fix/);
  assert.match(res.stdout, /\^20\.0\.0 -> \^19\.3\.1/);
  assert.match(res.stdout, />=3\.0 -> >=2\./);
  assert.match(res.stdout, /99\.0 -> \^1\.0\./);
  const after = ['package.json', 'requirements.txt', 'Cargo.toml'].map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  assert.deepStrictEqual(after, before, '--dry-run must not write');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   --dry-run shows the repair and writes nothing');
}

// 2. --fix writes it, and the next run is clean.
{
  const dir = project();
  const res = run(['check', '.', '--offline', '--cache', CACHE, '--fix'], dir);
  assert.match(res.stdout, /fix/);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.match(pkg.dependencies.react, /^\^19\./);
  assert.strictEqual(pkg.dependencies.chalk, '^6.0.0', 'a range that already works is left alone');
  const reqs = fs.readFileSync(path.join(dir, 'requirements.txt'), 'utf8');
  assert.match(reqs, /requests>=2\./);
  assert.match(reqs, /flask~=3\.0/, 'a satisfiable requirement is left alone');
  const cargo = fs.readFileSync(path.join(dir, 'Cargo.toml'), 'utf8');
  assert.match(cargo, /serde = "\^1\.0\./);
  assert.match(cargo, /anyhow = "1\.0"/);
  const lock = fs.readFileSync(path.join(dir, 'Cargo.lock'), 'utf8');
  assert.match(lock, /version = "1\.0\.215"/, 'a lockfile is generated, so it is not rewritten');
  const again = run(['check', '.', '--offline', '--cache', CACHE, '--ci'], dir);
  assert.strictEqual(again.status, 0, 'after the fix the project should pass: ' + again.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   --fix rewrites the three specs, leaves the lockfile alone, and the next run passes');
}

console.log('range-fix suite passed');

'use strict';
// Lockfiles and the other manifests: the install, not the wish.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { extract } = require('../src/extract.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. A typo that lives only in the lockfile is found, with the lock line.
{
  const scan = extract(path.join(ROOT, 'fixtures', 'lockfile-dirty'));
  const lodahs = scan.packages.find((p) => p.name === 'lodahs');
  assert.ok(lodahs, 'lodahs should be found in the lockfile');
  const occ = lodahs.occurrences[0];
  assert.strictEqual(path.basename(occ.file), 'package-lock.json');
  assert.strictEqual(occ.source, 'lock');
  assert.strictEqual(occ.line, 18, 'the line should point at the lockfile entry, got ' + occ.line);

  const express = scan.packages.find((p) => p.name === 'express');
  assert.strictEqual(express.occurrences.length, 3, 'one row for three files');
  console.log('  ok   package-lock.json names are found, labelled, with a line');
}

// 2. The CLI blocks on it even though package.json is clean.
{
  const res = run(['check', 'fixtures/lockfile-dirty', '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1, 'a lockfile typo should block, got ' + res.status + ': ' + res.stdout);
  assert.ok(/package-lock\.json:18 \(lock\)/.test(res.stdout), 'the report should name the lock line: ' + res.stdout);
  console.log('  ok   the CLI blocks on a clean manifest with a dirty lockfile');
}

// 3. Every new format is read.
{
  const scan = extract(path.join(ROOT, 'fixtures', 'manifests'));
  const find = (name) => scan.packages.find((p) => p.name === name);
  const files = (name) => (find(name) ? find(name).occurrences.map((o) => path.basename(o.file)).sort() : []);
  assert.deepStrictEqual(files('reqeusts'), ['Pipfile', 'pyproject.toml']);
  assert.deepStrictEqual(files('lodahs'), ['pnpm-lock.yaml', 'yarn.lock']);
  assert.deepStrictEqual(files('@types/node'), ['pnpm-lock.yaml', 'yarn.lock']);
  assert.deepStrictEqual(files('flask'), ['pyproject.toml']);
  assert.deepStrictEqual(files('pytest'), ['Pipfile', 'pyproject.toml']);
  console.log('  ok   pyproject.toml, Pipfile, yarn.lock and pnpm-lock.yaml are read');
}

// 4. A big lockfile is read quickly and its tail is skipped, not dropped.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-biglock-'));
  const packages = { '': { name: 'big', version: '1.0.0' } };
  for (let i = 0; i < 2000; i++) packages['node_modules/pkg-' + i] = { version: '1.0.0' };
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'big', dependencies: {} }));
  fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ name: 'big', lockfileVersion: 3, packages }));

  const started = Date.now();
  const scan = extract(dir);
  const took = Date.now() - started;
  assert.strictEqual(scan.packages.length, 2000, 'every name should be read, got ' + scan.packages.length);
  assert.ok(took < 3000, 'reading 2000 entries took ' + took + 'ms');

  const res = run(['check', dir, '--offline', '--cache', CACHE, '--ci', '--max-lock', '5']);
  assert.ok(/1995 lockfile name\(s\) not checked/.test(res.stdout), 'the tail should be counted: ' + res.stdout.slice(0, 400));
  console.log('  ok   2000-entry lockfile reads in ' + took + 'ms, tail skipped and counted');
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('  lockfile suite passed');

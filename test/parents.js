'use strict';
// 2.1.0: a finding in a lockfile names the top-level dependency that pulled it in,
// because that is the line a person can change.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const parents = require('../src/parents.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const FIXTURE = path.join(ROOT, 'fixtures', 'parents');

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-parents-'));
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, typeof body === 'string' ? body : JSON.stringify(body, null, 2));
  }
  return dir;
}

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. A v3 lock: the nearest top-level dependency, not any ancestor.
{
  const graph = parents.build(FIXTURE);
  assert.deepStrictEqual(graph.parentsOf('lodahs'), ['express']);
  assert.deepStrictEqual(graph.parentsOf('body-parser'), ['express']);
  assert.deepStrictEqual(graph.parentsOf('express'), [], 'a top-level dependency has no parent');
  console.log('  ok   a v3 lock names the top-level dependency that pulled a name in');
}

// 2. Two levels deep is still attributed to the top-level one, and a name nothing
// requires has no parent rather than a guess.
{
  const dir = project({
    'package-lock.json': {
      name: 'x', lockfileVersion: 3,
      packages: {
        '': { name: 'x', dependencies: { a: '^1.0.0' } },
        'node_modules/a': { version: '1.0.0', dependencies: { b: '^1.0.0' } },
        'node_modules/b': { version: '1.0.0', dependencies: { c: '^1.0.0' } },
        'node_modules/c': { version: '1.0.0' },
        'node_modules/orphan': { version: '1.0.0' }
      }
    }
  });
  const graph = parents.build(dir);
  assert.deepStrictEqual(graph.parentsOf('c'), ['a'], 'two levels down still points at the top-level package');
  assert.deepStrictEqual(graph.parentsOf('orphan'), [], 'a name nothing requires has no parent');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a deep name points at the top-level package, an orphan points at nothing');
}

// 3. A v1 lock reads the same way from its nested tree.
{
  const dir = project({
    'package-lock.json': {
      name: 'x', lockfileVersion: 1,
      dependencies: { a: { version: '1.0.0', dependencies: { b: { version: '1.0.0' } } } }
    }
  });
  const graph = parents.build(dir);
  assert.deepStrictEqual(graph.parentsOf('b'), ['a']);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a v1 lock is read from its nested tree');
}

// 4. No lockfile means no parents, and the tool says nothing rather than guessing.
{
  const dir = project({ 'package.json': { name: 'x', dependencies: { express: '^5.0.0' } } });
  assert.strictEqual(parents.build(dir), null);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   no lockfile means no parent claims');
}

// 5. End to end: the terminal says "via express", the JSON carries parents, and
// the finding still blocks with its lock line.
{
  const res = run(['check', FIXTURE, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1);
  assert.match(res.stdout, /lodahs[\s\S]{0,200}?via express/);
  assert.match(res.stdout, /package-lock\.json:26 \(lock\)/);

  const doc = JSON.parse(run(['check', FIXTURE, '--offline', '--cache', CACHE, '--json', '--ci']).stdout);
  const lodahs = doc.packages.find((p) => p.name === 'lodahs');
  assert.deepStrictEqual(lodahs.parents, ['express']);
  const express = doc.packages.find((p) => p.name === 'express');
  assert.deepStrictEqual(express.parents, [], 'a top-level name carries no parent');
  console.log('  ok   the terminal, the JSON and the lock line agree on where it came from');
}

// 6. The HTML report carries it too.
{
  const out = path.join(os.tmpdir(), 'slopwright-parents.html');
  run(['check', FIXTURE, '--offline', '--cache', CACHE, '--html', out, '--ci']);
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /class="via">via express</);
  fs.rmSync(out, { force: true });
  console.log('  ok   the report says via express');
}

console.log('parents suite passed');

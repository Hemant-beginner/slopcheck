'use strict';
// 11.7.0: conda. conda names and PyPI names are different namespaces that look the
// same, so the tool never compares them. Getting that wrong produces confident
// nonsense, which is the failure this project exists to avoid.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache-conda.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. environment.yml: conda names against conda-forge, the pip sub-list against PyPI.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'conda-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+numpy\s+conda\s+real conda package/, res.stdout);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+notarealcondapkgxyz\s+conda\s+not on conda-forge/, res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+requests\s+pypi/, 'the pip sub-list is read as PyPI:\n' + res.stdout);
  console.log('  ok   conda names go to conda-forge and pip names go to PyPI');
}

// 2. A PyPI package that is not a conda package blocks, and the tool never
//    suggests the PyPI one: the namespaces are not comparable.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'conda-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+slopsquat-guard\s+conda/, 'a PyPI-only name blocks in a conda environment:\n' + res.stdout);
  assert.ok(!/PyPI package/.test(res.stdout), 'and the tool never says "but it is a PyPI package":\n' + res.stdout);
  assert.ok(!/did you mean/.test(res.stdout), 'and never suggests a PyPI name for a conda one');
  console.log('  ok   a PyPI name in a conda environment blocks without a cross-namespace suggestion');
}

// 3. The corpus conda environment is clean.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'corpus', 'conda-env'), '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0, 'the corpus conda environment is clean:\n' + res.stdout + res.stderr);
  console.log('  ok   the corpus conda environment scans clean');
}

// 4. `pip` itself and the sdk names are not packages.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-conda-'));
  fs.writeFileSync(path.join(d, 'environment.yml'), 'name: x\ndependencies:\n  - python=3.11\n  - pip\n');
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.ok(!/BLOCK/.test(res.stdout), 'python and pip are not conda packages to look up:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   python and pip are not looked up as conda names');
}

console.log('conda suite passed');

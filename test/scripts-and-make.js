'use strict';
// 20.6.0: shell, make and devcontainers. These are the places a build installs something no
// manifest declares, and a commented-out install is not one of them.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. A Makefile recipe, a shell script and a devcontainer command are all read, each with
// its own file and line.
{
  const doc = JSON.parse(run(['check', 'fixtures/scripts', '--offline', '--cache', CACHE, '--json']).stdout);
  const places = new Map();
  for (const pkg of doc.packages) {
    for (const occurrence of pkg.occurrences || []) {
      const file = occurrence.file.split('/').pop();
      places.set(pkg.ecosystem + ':' + pkg.name + '@' + file + ':' + occurrence.line, true);
    }
  }
  assert.ok(places.has('npm:express@Makefile:2'), 'a Makefile recipe line is read');
  assert.ok(places.has('npm:express@setup.sh:3'), 'a shell script line is read');
  assert.ok(places.has('pypi:requests@devcontainer.json:4'), 'a devcontainer command is read');
  console.log('  ok   make, shell and devcontainer installs are read with their file and line');
}

// 2. A commented-out install is not read, in a Makefile and in a shell script.
{
  const doc = JSON.parse(run(['check', 'fixtures/scripts', '--offline', '--cache', CACHE, '--json']).stdout);
  const reqeusts = doc.packages.find((pkg) => pkg.name === 'reqeusts');
  const files = (reqeusts.occurrences || []).map((occurrence) => occurrence.file.split(path.sep).join('/'));
  assert.ok(!files.some((file) => file.endsWith('Makefile')), 'a commented-out line in a Makefile is not read');
  assert.ok(!files.some((file) => file.endsWith('setup.sh')), 'a commented-out line in a shell script is not read');
  assert.ok(files.some((file) => file.endsWith('devcontainer.json')), 'the live command is still read');
  console.log('  ok   a commented-out install is not read');
}

// 3. A variable assignment in a Makefile is not a command.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-make-'));
  fs.writeFileSync(path.join(dir, 'Makefile'), [
    'PY := pip install reqeusts',
    'install:',
    '\tpip install requests'
  ].join('\n') + '\n');
  const doc = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json']).stdout);
  const names = doc.packages.map((pkg) => pkg.name);
  assert.deepStrictEqual(names, ['requests'], 'a variable assignment is not a recipe line');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a Makefile variable assignment is not read as a command');
}

// 4. A devcontainer image is not a command: only the command fields are read.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-devcontainer-'));
  fs.mkdirSync(path.join(dir, '.devcontainer'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.devcontainer', 'devcontainer.json'), JSON.stringify({
    image: 'pip install reqeusts',
    postCreateCommand: 'npm install express'
  }, null, 2) + '\n');
  const doc = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json']).stdout);
  const names = doc.packages.map((pkg) => pkg.name);
  assert.deepStrictEqual(names, ['express'], 'an image string is not a command');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a devcontainer image is not read as a command');
}

console.log('scripts-and-make suite passed');

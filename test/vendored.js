'use strict';
// 20.8.0: vendored trees. A package copied into node_modules or vendor installs anyway, and
// every check this tool makes is blind to it. The names are read and a name the lock does
// not mention is reported as evidence of a hand-copied package.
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

// 1. A package in node_modules and one in vendor are both reported, each with its directory.
{
  const doc = JSON.parse(run(['check', 'fixtures/vendored', '--offline', '--cache', CACHE, '--json']).stdout);
  const vendored = doc.packages.filter((pkg) => pkg.rule === 'vendored-package');
  assert.deepStrictEqual(vendored.map((pkg) => pkg.name).sort(), ['acme-tool', 'left-pad']);
  assert.ok(vendored.every((pkg) => pkg.verdict === 'warn'), 'a vendored package is evidence, so it warns');
  const leftPad = vendored.find((pkg) => pkg.name === 'left-pad');
  assert.match(leftPad.reason, /node_modules\/left-pad/);
  assert.ok(leftPad.occurrences[0].file.includes('node_modules/left-pad/package.json'));
  console.log('  ok   a package in node_modules or vendor is reported, with its directory');
}

// 2. A package the lock does mention is not reported: the lock is what makes it explainable.
{
  const doc = JSON.parse(run(['check', 'fixtures/vendored', '--offline', '--cache', CACHE, '--json']).stdout);
  assert.ok(!doc.packages.some((pkg) => pkg.name === 'express' && pkg.rule === 'vendored-package'),
    'express is in the lock, so it is not a hand-copied package');
  console.log('  ok   a package the lock mentions is not reported as vendored');
}

// 3. A scoped package is read under its scope, and the directory name alone is not enough.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-vendored-'));
  fs.mkdirSync(path.join(dir, 'node_modules', '@acme', 'tool'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', '@acme', 'tool', 'package.json'), JSON.stringify({ name: '@acme/tool' }) + '\n');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'scoped-fixture', version: '1.0.0' }) + '\n');
  const doc = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json']).stdout);
  const vendored = doc.packages.filter((pkg) => pkg.rule === 'vendored-package').map((pkg) => pkg.name);
  assert.deepStrictEqual(vendored, ['@acme/tool']);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a scoped vendored package is read under its scope');
}

// 4. A tree with no vendored directory says nothing about one.
{
  const doc = JSON.parse(run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--json']).stdout);
  assert.deepStrictEqual(doc.packages.filter((pkg) => pkg.rule === 'vendored-package'), []);
  console.log('  ok   a tree with nothing vendored reports nothing');
}

console.log('vendored suite passed');

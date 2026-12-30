'use strict';
// False-positive suite: real popular source trees, replayed from recorded
// registry answers. No network. If this fails, the tool is wrong about a real
// package, which is the one failure that matters.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { extract } = require('../src/extract.js');
const { judgeNpm, judgePypi } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const cache = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'cache.json'), 'utf8'));
const npmData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'top-npm.json'), 'utf8'));
const pypiData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'top-pypi.json'), 'utf8'));

const npmPopular = npmData.packages;
const npmTop = new Set(npmData.packages.map((p) => p.name));
const pypiPopular = pypiData.names.map((name, i) => ({ name, weekly: 0, rank: i }));
const pypiTop = new Set(pypiData.names.map((n) => n.toLowerCase().replace(/[._-]+/g, '-')));

const TREES = [
  { dir: 'test/fixtures/real-tree/express', npm: 40, pypi: 0 },
  { dir: 'test/fixtures/real-tree/requests', npm: 0, pypi: 3 }
];
const NAME = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i;

let problems = 0;
const all = [];

for (const tree of TREES) {
  const scan = extract(path.join(ROOT, tree.dir));
  const npm = scan.packages.filter((p) => p.ecosystem === 'npm');
  const pypi = scan.packages.filter((p) => p.ecosystem === 'pypi');
  console.log('  ' + tree.dir + ': ' + npm.length + ' npm, ' + pypi.length + ' pypi');
  assert.ok(npm.length >= tree.npm, 'expected at least ' + tree.npm + ' npm names in ' + tree.dir + ', got ' + npm.length);
  assert.ok(pypi.length >= tree.pypi, 'expected at least ' + tree.pypi + ' pypi names in ' + tree.dir + ', got ' + pypi.length);
  for (const pkg of scan.packages) {
    if (!NAME.test(pkg.name)) {
      console.log('  FAIL  not a package name: "' + pkg.name + '" at ' + pkg.file + ':' + pkg.line);
      problems++;
    }
    all.push(pkg);
  }
}

const results = [];
for (const pkg of all) {
  if (pkg.ecosystem === 'npm') {
    const entry = cache['npm:' + pkg.name];
    const dl = cache['dl:' + pkg.name];
    const info = entry ? { status: entry.v.status, body: entry.v.body } : null;
    if (info && dl && dl.v) info.downloads = dl.v.body;
    results.push({ name: pkg.name, ...judgeNpm(pkg.name, info, { popular: npmPopular, topNames: npmTop }) });
  } else {
    const entry = cache['pypi:' + pkg.name.toLowerCase()];
    const info = entry ? { status: entry.v.status, body: entry.v.body } : null;
    results.push({ name: pkg.name, ...judgePypi(pkg.name, info, { popular: pypiPopular, topNames: pypiTop }) });
  }
}

for (const r of results) {
  if (r.verdict !== 'ok') {
    console.log('  FAIL  ' + r.verdict.toUpperCase() + ' ' + r.name + ' - ' + r.reason);
    problems++;
  }
}

console.log('  ' + results.length + ' real package names judged, ' + problems + ' problem(s)');
if (problems > 0) {
  console.log('\nfalse-positive suite failed');
  process.exit(1);
}
console.log('\nfalse-positive suite passed');

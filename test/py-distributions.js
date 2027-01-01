'use strict';
// 20.2.0: an import name is not a distribution name. `yaml` installs PyYAML, and checking
// the import string against PyPI would check the wrong name and call the difference a typo.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const MAP = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'py-distributions.json'), 'utf8'));

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The map ships with its source and its date, because a mapping nobody can date is a
// mapping nobody can check.
{
  assert.ok(MAP.map && Object.keys(MAP.map).length > 40, 'the map holds the common import names');
  assert.match(MAP.source, /import name/i);
  assert.match(MAP.generated, /^\d{4}-\d{2}-\d{2}$/);
  assert.strictEqual(MAP.map.yaml, 'PyYAML');
  assert.strictEqual(MAP.map.bs4, 'beautifulsoup4');
  assert.strictEqual(MAP.map.PIL, 'Pillow');
  console.log('  ok   the map ships with a source and a date, and holds the names that differ');
}

// 2. A mapped import is judged as its distribution, and the finding says which import it
// came from.
{
  const doc = JSON.parse(run(['check', 'fixtures/py-imports', '--offline', '--cache', CACHE, '--json']).stdout);
  const bs4 = doc.packages.find((pkg) => pkg.name === 'beautifulsoup4');
  assert.ok(bs4, 'the import bs4 is judged as beautifulsoup4');
  assert.match(bs4.reason, /imported as bs4/);
  assert.ok(!doc.packages.some((pkg) => pkg.name === 'bs4'), 'the import name is not judged as a package');
  assert.ok(doc.packages.some((pkg) => pkg.name === 'PyYAML'), 'yaml is judged as PyYAML');
  assert.ok(!doc.packages.some((pkg) => pkg.name === 'yaml'), 'yaml is not judged as a package');
  console.log('  ok   a mapped import is judged as its distribution, and says which import it was');
}

// 3. An import the map does not hold is unknown-mapping, not a guess and not a typo.
{
  const doc = JSON.parse(run(['check', 'fixtures/py-imports', '--offline', '--cache', CACHE, '--json']).stdout);
  const unknown = doc.packages.find((pkg) => pkg.name === 'some_internal_thing');
  assert.ok(unknown, 'the unmapped import is reported');
  assert.strictEqual(unknown.rule, 'unknown-mapping');
  // The verdict stays what the registry said - a gap in a map does not make a name safe -
  // and the label says which kind of unknown this is.
  assert.strictEqual(unknown.verdict, 'unknown');
  assert.match(unknown.reason, /no distribution in the shipped map answers to that import name/);
  console.log('  ok   an import the map does not hold is reported as unknown, not judged as a package');
}

// 4. A declared name is still judged as declared: the map is about imports, not manifests.
{
  const doc = JSON.parse(run(['check', 'fixtures/py-imports', '--offline', '--cache', CACHE, '--json']).stdout);
  const declared = doc.packages.find((pkg) => pkg.name === 'PyYAML');
  assert.ok(!/unknown-mapping/.test(declared.rule), 'a declared distribution is judged normally');
  console.log('  ok   a name a manifest declares is judged as declared');
}

console.log('py-distributions suite passed');

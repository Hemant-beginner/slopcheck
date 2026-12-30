'use strict';
// 12.4.0: typosquat families. The popular list is clustered by edit distance once
// and shipped as data, so a hint can name the family a typo could have come from
// instead of one name and a full stop.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { build, FILE } = require('../scripts/families.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const DOC = JSON.parse(fs.readFileSync(FILE, 'utf8'));

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. Every member of a family is a name on the popular list it came from, and no
//    family is a single name: a family of one is not a family.
{
  const lists = {
    npm: JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'top-npm.json'), 'utf8')).packages.map((p) => p.name),
    pypi: JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'top-pypi.json'), 'utf8')).names,
    cargo: JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'top-crates.json'), 'utf8')).crates.map((c) => c.name)
  };
  let total = 0;
  for (const [ecosystem, families] of Object.entries(DOC.families)) {
    const list = new Set(lists[ecosystem]);
    for (const family of families) {
      assert.ok(family.length >= 2, 'a family has at least two members');
      for (const name of family) {
        assert.ok(list.has(name), name + ' is on the ' + ecosystem + ' popular list, which is where the family came from');
      }
      total++;
    }
  }
  assert.ok(total > 10, 'the shipped families are real, not an empty file: ' + total);
  console.log('  ok   every family member is on its popular list, and no family is a single name (' + total + ' families)');
}

// 2. The shipped file is what the script writes today.
{
  const fresh = build();
  assert.deepStrictEqual(DOC.families, fresh.families, 'data/families.json is out of date: run node scripts/families.js');
  console.log('  ok   data/families.json is what the clustering produces today');
}

// 3. The hint names the family in a finding, and says what a family is.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fam-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', dependencies: { extt: '^1.0.0' } }, null, 2));
  const now = Date.now();
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({
    'npm:extt': { t: now, v: { status: 404, body: null }, pinned: true }
  }));
  const res = run(['check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--ci']);
  assert.match(res.stdout, /did you mean ext\?/, res.stdout);
  assert.match(res.stdout, /one of \d+ names one edit apart in the same family: ext, next, nuxt/, 'the hint names the family:\n' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a typo one edit from a family names the family, not one name');
}

// 4. A name with no family is hinted exactly as before: the hint is evidence, not noise.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fam2-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', dependencies: { lodahs: '^4.17.21' } }, null, 2));
  const res = run(['check', dir, '--offline', '--cache', path.join(ROOT, 'test', 'fixtures', 'cache.json'), '--ci']);
  assert.ok(!/in the same family/.test(res.stdout), 'no family, no family sentence:\n' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a name with no family gets the plain hint');
}

console.log('families suite passed');

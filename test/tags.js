'use strict';
// 1.17.0: a bare word in a version field is a dist-tag, and npm resolves it
// through the package's tags rather than through its versions.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project(deps) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-tags-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', private: true, dependencies: deps }, null, 2) + '\n');
  return dir;
}

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function scan(dir) {
  return JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json', '--ci']).stdout);
}

// 1. A tag that exists is a version that exists.
{
  const dir = project({ typescript: 'latest' });
  const doc = scan(dir);
  const pkg = doc.packages[0];
  assert.strictEqual(pkg.verdict, 'ok');
  assert.strictEqual(pkg.range.status, 'satisfied');
  assert.match(pkg.reason, /tag latest is \d/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a tag that exists resolves to its version');
}

// 2. A tag the package does not have cannot resolve, and the block lists the
// tags that do exist so the fix is obvious.
{
  const dir = project({ uuid: 'next' });
  const doc = scan(dir);
  const pkg = doc.packages[0];
  assert.strictEqual(pkg.verdict, 'block');
  assert.match(pkg.reason, /no tag "next" on this package/);
  assert.match(pkg.reason, /latest/);
  assert.strictEqual(pkg.range.status, 'unsatisfied');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a tag that does not exist blocks and names the tags that do');
}

// 3. The fixture that carries every other range still behaves, and the tag case
// is the fourth block there.
{
  const res = run(['check', 'fixtures/ranges', '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /no tag "next"/);
  assert.match(res.stdout, /4 blocked/);
  console.log('  ok   the ranges fixture blocks on the missing tag as well');
}

// 4. A word that is not a version, a range or a tag is still not judged.
{
  const dir = project({ chalk: '^2.0.0 || ^3.0.0' });
  const doc = scan(dir);
  assert.strictEqual(doc.packages[0].range.status, 'unchecked');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a union is still reported as not checked, not as a tag');
}

console.log('tags suite passed');

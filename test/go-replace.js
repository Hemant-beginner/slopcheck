'use strict';
// 1.18.0: a replaced Go module is not downloaded from the proxy, so it is not the
// name to check. The replacement is, when it names a module.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { extract } = require('../src/extract.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const FIXTURE = path.join(ROOT, 'fixtures', 'go-replace');

function project(gomod) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-goreplace-'));
  fs.writeFileSync(path.join(dir, 'go.mod'), gomod);
  return dir;
}

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function names(dir) {
  return extract(dir).packages.map((p) => p.name + ':' + (p.occurrences[0] || {}).source).sort();
}

// 1. A replacement that names a module is the name that gets downloaded.
{
  const dir = project('module example.com/x\n\ngo 1.22\n\nrequire github.com/gin-gonic/gin v1.9.1\n\nreplace github.com/gin-gonic/gin => github.com/gin-gonic/gin v1.9.1\n');
  assert.deepStrictEqual(names(dir), ['github.com/gin-gonic/gin:replace']);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a replaced module is checked at its replacement, once');
}

// 2. A replacement that names a folder is the project's own code, so neither the
// original nor a made-up module path is reported.
{
  const dir = project('module example.com/x\n\ngo 1.22\n\nrequire github.com/pkg/errors v0.9.1\n\nreplace github.com/pkg/errors => ../errors\n');
  assert.deepStrictEqual(names(dir), []);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a replacement that names a folder is skipped entirely');
}

// 3. The block form is read the same way.
{
  const dir = project('module example.com/x\n\ngo 1.22\n\nrequire (\n\tgithub.com/a/b v1.0.0\n\tgithub.com/c/d v1.0.0\n)\n\nreplace (\n\tgithub.com/a/b => github.com/pkg/errors v0.9.1\n\tgithub.com/c/d => ./d\n)\n');
  assert.deepStrictEqual(names(dir), ['github.com/pkg/errors:replace']);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a replace block is read clause by clause');
}

// 4. End to end, offline: the fake replacement blocks, and neither the replaced
// module nor the local one is reported.
{
  const res = run(['check', FIXTURE, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1, 'a replacement that does not exist should block: ' + res.stdout);
  assert.match(res.stdout, /github\.com\/gin-gonic\/ginn/);
  assert.doesNotMatch(res.stdout, /github\.com\/gin-gonic\/gin\s/, 'the replaced module is not downloaded');
  assert.doesNotMatch(res.stdout, /github\.com\/pkg\/errors/, 'a folder replacement is not a module');
  console.log('  ok   offline: the fake replacement blocks, the replaced and local ones do not appear');
}

// 5. A replacement that does exist passes.
{
  const dir = project('module example.com/x\n\ngo 1.22\n\nrequire github.com/pkg/errors v0.9.1\n\nreplace github.com/pkg/errors => github.com/gin-gonic/gin v1.9.1\n');
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0, 'a real replacement should pass: ' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a replacement that exists passes');
}

console.log('go-replace suite passed');

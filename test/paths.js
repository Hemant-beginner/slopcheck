'use strict';
// Paths a real person has: spaces, unicode, a trailing slash, a relative path
// that walks upwards, and a single file. Windows is not tested here; these are
// the portability cases that can be tested on Linux.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: cwd || ROOT, encoding: 'utf8' });
}

// 1. A folder with a space and a non-ASCII character in its name.
{
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-paths-'));
  const dir = path.join(base, 'my project – ünïcode');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'package.json'), path.join(dir, 'package.json'));
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'src', 'app.js'), path.join(dir, 'src', 'app.js'));
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1, 'a path with spaces and unicode must work: ' + res.stderr);
  assert.ok(/lodahs/.test(res.stdout), 'and find the name');

  const doc = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json']).stdout);
  for (const pkg of doc.packages) {
    for (const occ of pkg.occurrences) {
      assert.ok(!path.isAbsolute(occ.file), 'reported paths must be relative: ' + occ.file);
      assert.ok(!occ.file.includes('\\'), 'reported paths use forward slashes');
    }
  }
  fs.rmSync(base, { recursive: true, force: true });
  console.log('  ok   spaces and unicode in the path work, and reports stay relative');
}

// 2. A trailing slash, and a relative path that walks upwards.
{
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-rel-'));
  fs.mkdirSync(path.join(base, 'project', 'src'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'package.json'), path.join(base, 'project', 'package.json'));
  const withSlash = run(['check', path.join(base, 'project') + path.sep, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(withSlash.status, 1, 'a trailing slash must work: ' + withSlash.stderr);
  const upward = run(['check', '..', '--offline', '--cache', CACHE, '--ci'],
    path.join(base, 'project', 'src'));
  assert.strictEqual(upward.status, 1, 'a ../ path must work: ' + upward.stderr);
  fs.rmSync(base, { recursive: true, force: true });
  console.log('  ok   trailing slashes and ../ paths work');
}

// 3. A single file, from inside its own folder, with a relative name.
{
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-file-'));
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'src', 'app.js'), path.join(base, 'app.js'));
  const res = run(['check', 'app.js', '--offline', '--cache', CACHE, '--ci'], base);
  assert.strictEqual(res.status, 1, 'a relative single file must work: ' + res.stderr);
  assert.ok(/lodahs/.test(res.stdout));
  fs.rmSync(base, { recursive: true, force: true });
  console.log('  ok   a relative single file works');
}

// 4. A path that does not exist is an error, not a pass.
{
  const res = run(['check', 'no-such-folder-anywhere', '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 2, 'a missing path must exit 2');
  assert.ok(/no such path/.test(res.stderr), 'and say so: ' + res.stderr);
}

// 5. Deep nesting does not blow the stack.
{
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-deep-'));
  let dir = base;
  for (let i = 0; i < 40; i++) { dir = path.join(dir, 'd' + i); fs.mkdirSync(dir, { recursive: true }); }
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'package.json'), path.join(dir, 'package.json'));
  const res = run(['check', base, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1, '40 levels of nesting must still be found: ' + res.stderr);
  fs.rmSync(base, { recursive: true, force: true });
  console.log('  ok   deep nesting, a missing path, and relative files all behave');
}

console.log('  paths suite passed');

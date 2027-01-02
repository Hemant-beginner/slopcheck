'use strict';
// 10.9.0: a spec that names a place is classified, never looked up. A path
// dependency sent to npm comes back 404, and the current code would report a
// package that resolves perfectly well as one that does not exist.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function dir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-src-')); }

// 1. Every shape of "not a registry" is classified and counted, and none is looked up.
{
  const d = dir();
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({
    name: 'x',
    dependencies: {
      'local-lib': 'git+https://github.com/acme/local-lib.git',
      here: 'file:../here',
      linked: 'link:../linked',
      '@acme/ui': 'workspace:*',
      express: '^4.19.2'
    }
  }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /4 spec\(s\) skipped/, 'four specs are places:\n' + res.stdout);
  assert.match(res.stdout, /1 git source/, 'and the classes are named:\n' + res.stdout);
  assert.match(res.stdout, /2 local path/, 'file: and link: are both local paths:\n' + res.stdout);
  assert.match(res.stdout, /1 workspace link/, res.stdout);
  assert.ok(!/local-lib|here\b|linked|@acme\/ui/.test(res.stdout), 'and none of them is looked up:\n' + res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+express/, 'the real package is still checked');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   git, file, link and workspace specs are classified, counted and not looked up');
}

// 2. A uv source table sends the name somewhere, so it is not a registry name.
{
  const d = dir();
  fs.writeFileSync(path.join(d, 'pyproject.toml'), [
    '[project]',
    'name = "demo"',
    'dependencies = [',
    '  "requests>=2.31",',
    '  "mylib>=1.0",',
    ']',
    '',
    '[tool.uv.sources]',
    'mylib = { git = "https://github.com/acme/mylib" }',
    ''
  ].join('\n'));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.ok(!/mylib/.test(res.stdout), 'a uv git source is not looked up on PyPI:\n' + res.stdout);
  assert.match(res.stdout, /1 git source/, 'and it is counted as a git source:\n' + res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+requests/, 'the real dependency is still checked');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a uv source table entry is a git source, not a PyPI name');
}

// 3. An editable requirement is a place, not a name.
{
  const d = dir();
  fs.writeFileSync(path.join(d, 'requirements.txt'), [
    '-e ../localpkg',
    'git+https://github.com/acme/other.git#egg=other',
    'requests==2.31.0',
    ''
  ].join('\n'));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /1 editable install/, 'an editable line is classified:\n' + res.stdout);
  assert.match(res.stdout, /1 git source/, 'and a git line too:\n' + res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+requests/, 'while the pinned name is checked');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   editable and git requirement lines are classified');
}

console.log('local-sources suite passed');

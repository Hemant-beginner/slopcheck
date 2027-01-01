'use strict';
// 21.0.0: the whole-tree scan. One run reads every place a name can be asked for, each
// finding names the kind of file it came from, and --strict-coverage refuses a clean verdict
// over a tree it did not finish reading.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// The ten places a name can be asked for, and the file each one is written in.
const PLACES = [
  ['express', 'package.json'],
  ['requests', 'requirements.txt'],
  ['left-pad', 'src/app.js'],
  ['reqeusts', 'app/main.py'],
  ['numppy', 'analysis.ipynb'],
  ['flaskk', 'Dockerfile'],
  ['reactt', '.github/workflows/ci.yml'],
  ['lodashh', 'Makefile'],
  ['djangoo', 'setup.sh'],
  ['chalkk', '.devcontainer/devcontainer.json'],
  ['prettierr', 'README.md']
];

// 1. One name in each place, all found, each naming the file it came from.
{
  const doc = JSON.parse(run(['check', 'fixtures/whole-tree', '--offline', '--cache', CACHE, '--json', '--include-docs']).stdout);
  for (const [name, file] of PLACES) {
    const pkg = doc.packages.find((entry) => entry.name === name);
    assert.ok(pkg, name + ' was not found at all');
    const files = (pkg.occurrences || []).map((occurrence) => occurrence.file.split(path.sep).join('/'));
    assert.ok(files.includes(file), name + ' was not found in ' + file + ', only in ' + files.join(', '));
  }
  console.log('  ok   every place a name can be asked for is read, and each finding names its file');
}

// 2. The ledger names the kind behind each of them.
{
  const out = run(['check', 'fixtures/whole-tree', '--offline', '--cache', CACHE, '--ci', '--include-docs']).stdout;
  for (const kind of ['npm-manifest', 'python-requirements', 'javascript', 'python', 'notebook',
    'dockerfile', 'workflow', 'make', 'shell', 'devcontainer', 'markdown']) {
    assert.match(out, new RegExp('read: .*' + kind + ' \\d+'), kind + ' is missing from the ledger:\n' + out);
  }
  console.log('  ok   the ledger names every kind the run read');
}

// 3. --strict-coverage refuses a clean verdict over a tree it did not finish reading.
{
  const res = run(['check', 'fixtures/whole-tree', '--offline', '--cache', CACHE, '--ci', '--strict-coverage']);
  assert.strictEqual(res.status, 2, 'a skipped name-bearing kind is exit 2: ' + res.stdout);
  assert.match(res.stderr, /coverage is not complete: markdown 1 not read/);
  console.log('  ok   --strict-coverage refuses a verdict over a tree it did not finish reading');
}

// 4. With every reader on, the same tree is a normal run: findings, not a coverage refusal.
{
  const res = run(['check', 'fixtures/whole-tree', '--offline', '--cache', CACHE, '--ci', '--strict-coverage', '--include-docs']);
  assert.strictEqual(res.status, 1, 'findings are exit 1, not 2: ' + res.stdout + res.stderr);
  assert.ok(!/coverage is not complete/.test(res.stderr));
  console.log('  ok   with every reader on, the tree is judged rather than refused');
}

// 5. The shipped corpus stays clean with every reader switched on: no false findings from
// reading more of the tree.
{
  const doc = JSON.parse(run(['check', 'fixtures/corpus', '--offline', '--cache', CACHE, '--json', '--include-docs']).stdout);
  const blocked = doc.packages.filter((pkg) => pkg.verdict === 'block').map((pkg) => pkg.name);
  assert.deepStrictEqual(blocked, [], 'the corpus must stay clean with every reader on: ' + blocked.join(', '));
  const res = run(['check', 'fixtures/corpus', '--offline', '--cache', CACHE, '--ci', '--strict-coverage', '--include-docs']);
  // The corpus is offline, so it has names nobody could check and exits 2 for that reason.
  // What it must not do is exit 2 because a kind of file went unread.
  assert.ok(!/coverage is not complete/.test(res.stderr), 'the corpus has no unread kind: ' + res.stderr);
  console.log('  ok   the corpus stays clean with every reader switched on');
}

console.log('whole-tree suite passed');

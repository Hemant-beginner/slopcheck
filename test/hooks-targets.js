'use strict';
// 4.5.0: a commit hook looks at what is being committed, and a push hook looks at
// the whole tree. Two hooks, two blocks, neither eating the other.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-hooks-'));
  const git = (args) => spawnSync('git', ['-C', dir].concat(args), { encoding: 'utf8' });
  git(['init', '-q']);
  git(['config', 'user.email', 'test@example.invalid']);
  git(['config', 'user.name', 'test']);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'h', dependencies: { lodahs: '^1.0.0' } }));
  return { dir, git };
}

function run(cwd, args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. Both hooks install, each in its own file, and neither contains the other.
{
  const { dir } = repo();
  assert.strictEqual(run(dir, ['hook', 'install']).status, 0);
  assert.strictEqual(run(dir, ['hook', 'install', '--pre-push']).status, 0);
  const preCommit = fs.readFileSync(path.join(dir, '.git', 'hooks', 'pre-commit'), 'utf8');
  const prePush = fs.readFileSync(path.join(dir, '.git', 'hooks', 'pre-push'), 'utf8');
  assert.match(preCommit, /slopwright hook \(pre-commit\)/);
  assert.match(preCommit, /check \. --ci --staged/, 'the commit hook scans what is staged');
  assert.match(prePush, /slopwright hook \(pre-push\)/);
  assert.match(prePush, /check \. --ci \$SLOPWRIGHT_ARGS/, 'the push hook scans the tree');
  assert.doesNotMatch(prePush, /--staged/, 'a push is not a staged scan');
  console.log('  ok   two hooks, two files, two different scans');
}

// 2. Removing one leaves the other exactly as it was.
{
  const { dir } = repo();
  run(dir, ['hook', 'install']);
  run(dir, ['hook', 'install', '--pre-push']);
  const before = fs.readFileSync(path.join(dir, '.git', 'hooks', 'pre-commit'), 'utf8');
  const res = run(dir, ['hook', 'remove', '--pre-push']);
  assert.strictEqual(res.status, 0, res.stderr);
  assert.ok(!fs.existsSync(path.join(dir, '.git', 'hooks', 'pre-push')), 'the push hook is gone');
  assert.strictEqual(fs.readFileSync(path.join(dir, '.git', 'hooks', 'pre-commit'), 'utf8'), before,
    'the commit hook is untouched');
  console.log('  ok   removing one hook leaves the other alone');
}

// 3. --staged scans exactly the staged files: a name in an unstaged file is not
//    this commit's problem, and a name in a staged file is.
{
  const { dir, git } = repo();
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'reqeusts==2.31.0\n');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'h', dependencies: { express: '^5.0.0' } }));
  git(['add', '-A']);

  const staged = run(dir, ['check', '.', '--offline', '--cache', CACHE, '--ci', '--staged']);
  assert.strictEqual(staged.status, 1, 'the staged fake blocks: ' + staged.stdout);
  assert.match(staged.stdout, /reqeusts/);
  assert.doesNotMatch(staged.stdout, /lodahs/, 'the unstaged file is not scanned');

  // Unstage the fake: now nothing staged carries a name, so nothing is checked.
  git(['reset', '-q']);
  const empty = run(dir, ['check', '.', '--offline', '--cache', CACHE, '--ci', '--staged']);
  assert.strictEqual(empty.status, 2, 'a scan asked for with nothing staged is not a pass');
  assert.match(empty.stderr, /nothing staged, so nothing was checked/);
  console.log('  ok   --staged reads the index, not the working tree');
}

// 4. --staged outside a repository, and combined with --changed, are both refused.
{
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-hooks-plain-'));
  fs.writeFileSync(path.join(plain, 'package.json'), '{"name":"x"}');
  const res = run(plain, ['check', '.', '--offline', '--cache', CACHE, '--ci', '--staged']);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /--staged needs a git repository/);

  const { dir } = repo();
  const both = run(dir, ['check', '.', '--offline', '--cache', CACHE, '--ci', '--staged', '--changed', 'HEAD']);
  assert.strictEqual(both.status, 2);
  assert.match(both.stderr, /--staged and --changed both narrow the scan/);
  console.log('  ok   no repository and two narrowing flags are both refused');
}

// 5. The installed commit hook really runs: staged fake blocks, clean commit passes.
{
  const { dir, git } = repo();
  run(dir, ['hook', 'install']);
  git(['add', '-A']);
  const hook = spawnSync('sh', [path.join(dir, '.git', 'hooks', 'pre-commit')], { cwd: dir, encoding: 'utf8',
    env: { ...process.env, SLOPWRIGHT_ARGS: '--offline --cache ' + CACHE } });
  assert.strictEqual(hook.status, 1, 'the hook blocks the commit: ' + hook.stdout + hook.stderr);
  assert.match(hook.stdout, /lodahs/);

  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'h', dependencies: { express: '^5.0.0' } }));
  git(['add', '-A']);
  const clean = spawnSync('sh', [path.join(dir, '.git', 'hooks', 'pre-commit')], { cwd: dir, encoding: 'utf8',
    env: { ...process.env, SLOPWRIGHT_ARGS: '--offline --cache ' + CACHE } });
  assert.strictEqual(clean.status, 0, 'a clean commit passes: ' + clean.stdout + clean.stderr);
  console.log('  ok   the installed hook blocks a bad commit and passes a clean one');
}

console.log('hooks-targets suite passed');

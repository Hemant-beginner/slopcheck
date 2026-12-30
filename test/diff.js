'use strict';
// 4.1.0: a pull request is reviewed for what it added. --diff <ref> keeps only the
// names whose occurrence sits on a line the diff added, with no lockfile needed.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function git(cwd, args) {
  const res = spawnSync('git', ['-C', cwd].concat(args), { encoding: 'utf8' });
  assert.strictEqual(res.status, 0, 'git ' + args.join(' ') + ': ' + res.stderr);
  return res.stdout;
}

function repo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-diff-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.email', 'test@example.invalid']);
  git(dir, ['config', 'user.name', 'test']);
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'one']);
  return dir;
}

function run(dir, extra) {
  return spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--ci'].concat(extra || []),
    { cwd: ROOT, encoding: 'utf8' });
}

// 1. The clean case: a line added to requirements.txt, the line above it untouched.
{
  const dir = repo({ 'requirements.txt': 'requests==2.31.0\n' });
  fs.appendFileSync(path.join(dir, 'requirements.txt'), 'reqeusts==2.31.0\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'two']);

  const whole = run(dir);
  assert.strictEqual(whole.status, 1, 'the whole tree blocks: ' + whole.stdout);
  assert.match(whole.stdout, /reqeusts/);

  const diff = run(dir, ['--diff', 'HEAD~1']);
  assert.strictEqual(diff.status, 1, 'the added name blocks: ' + diff.stdout);
  assert.match(diff.stdout, /reqeusts/);
  assert.doesNotMatch(diff.stdout, /requests\s+pypi\s+well known/, 'the untouched name is not re-checked');
  assert.match(diff.stdout, /1 name\(s\) not added by this diff, not re-checked/);

  const doc = JSON.parse(run(dir, ['--diff', 'HEAD~1', '--json']).stdout);
  assert.deepStrictEqual(doc.packages.map((p) => p.name), ['reqeusts']);
  assert.strictEqual(doc.summary.diffSkipped, 1);
  assert.strictEqual(doc.diff.ref, 'HEAD~1');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   only the added name is checked, the untouched one is counted');
}

// 2. A brand new file is entirely added, so everything in it is checked.
{
  const dir = repo({ 'requirements.txt': 'requests==2.31.0\n' });
  fs.writeFileSync(path.join(dir, 'requirements-dev.txt'), 'reqeusts==2.31.0\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'two']);
  const diff = run(dir, ['--diff', 'HEAD~1']);
  assert.strictEqual(diff.status, 1);
  assert.match(diff.stdout, /reqeusts/);
  assert.doesNotMatch(diff.stdout, /requests\s+pypi\s+well known/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a new file counts as added, and an untouched file does not');
}

// 3. Nothing added is a clean pass, said out loud rather than shown as a scan.
{
  const dir = repo({ 'requirements.txt': 'reqeusts==2.31.0\n' });
  const diff = run(dir, ['--diff', 'HEAD']);
  assert.strictEqual(diff.status, 0, 'nothing added, nothing to fail: ' + diff.stdout);
  assert.match(diff.stdout, /nothing added since HEAD: 1 name\(s\) already there, none to check/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   nothing added is a clean pass that says so');
}

// 4. A diff it cannot compute is exit 2, never a clean scan.
{
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-nogit-'));
  fs.writeFileSync(path.join(plain, 'requirements.txt'), 'reqeusts==2.31.0\n');
  const noGit = run(plain, ['--diff', 'HEAD']);
  assert.strictEqual(noGit.status, 2, 'no repository is not a clean pass');
  assert.match(noGit.stderr, /--diff not a git repository/);
  fs.rmSync(plain, { recursive: true, force: true });

  const dir = repo({ 'requirements.txt': 'requests==2.31.0\n' });
  const badRef = run(dir, ['--diff', 'no-such-ref']);
  assert.strictEqual(badRef.status, 2);
  assert.match(badRef.stderr, /--diff git could not compare against no-such-ref/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a diff that cannot be computed exits 2');
}

// 5. --diff composes with the other filters: a private scope still goes quiet.
{
  const dir = repo({ 'package.json': JSON.stringify({ name: 'x', dependencies: { express: '^5.0.0' } }, null, 2) + '\n' });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', dependencies: { express: '^5.0.0', '@acme/lodahs': '^1.0.0' } }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ scopes: ['@acme'] }));
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'two']);
  const diff = run(dir, ['--diff', 'HEAD~1']);
  assert.strictEqual(diff.status, 0, 'the private name is not this diff\'s problem: ' + diff.stdout);
  assert.match(diff.stdout, /1 name\(s\) in your private scopes, not checked/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a private scope stays quiet inside a diff');
}

console.log('diff suite passed');

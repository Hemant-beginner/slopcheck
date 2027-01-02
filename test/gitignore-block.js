'use strict';
// 26.7.1: the run artefacts belong in the user's .gitignore, not only in ours. The block is
// appended, never rewritten, and written once - an ignore file is somebody's file, and a tool
// that reformats it has damaged something it was not asked to touch.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const MARKER = '# slopwright run artefacts (appended by slopwright; edit freely)';

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function repo({ git = true, ignore = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-gitignore-'));
  if (git) spawnSync('git', ['init', '-q', '.'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'g', version: '1.0.0', dependencies: { expresss: '^4.0.0' },
  }, null, 2));
  if (ignore !== null) fs.writeFileSync(path.join(dir, '.gitignore'), ignore);
  return dir;
}

const ignored = (dir, file) => spawnSync('git', ['check-ignore', '-q', file], { cwd: dir }).status === 0;

// 1. A tree with its own .gitignore keeps every byte of it and gains the block once.
{
  const dir = repo({ ignore: 'node_modules/\n*.log\n' });
  const before = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
  const res = run(['comment', dir, '--offline', '--cache', CACHE]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const after = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
  assert.ok(after.startsWith(before), 'the lines somebody wrote are still there, byte for byte:\n' + after);
  assert.strictEqual(after.split(MARKER).length, 2, 'the block is there exactly once');
  assert.ok(ignored(dir, '.slopwright-comment.json'), 'the state file is ignored');
  assert.ok(ignored(dir, 'slopwright-comment.md'), 'and so is the comment it writes');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an existing .gitignore keeps its lines and gains the block once');
}

// 2. Running again does not write the block twice, and changes nothing at all.
{
  const dir = repo({ ignore: 'node_modules/\n' });
  run(['comment', dir, '--offline', '--cache', CACHE]);
  const once = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
  run(['comment', dir, '--offline', '--cache', CACHE]);
  assert.strictEqual(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), once, 'the second run leaves the file alone');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the block is written once, and a rerun changes nothing');
}

// 3. A tree with no .gitignore gets one, and the digest's state file is covered too.
{
  const dir = repo();
  assert.ok(!fs.existsSync(path.join(dir, '.gitignore')));
  const res = run(['digest', dir, '--offline', '--cache', CACHE]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const text = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
  assert.match(text, /\.slopwright-digest\.json/);
  assert.ok(ignored(dir, '.slopwright-digest.json'), 'the digest state is ignored');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a tree with no .gitignore gets one, and the digest is covered');
}

// 4. A tree that is not a git repository gets no file it did not ask for.
{
  const dir = repo({ git: false });
  run(['comment', dir, '--offline', '--cache', CACHE]);
  assert.ok(!fs.existsSync(path.join(dir, '.gitignore')), 'no .gitignore is created outside a git tree');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a tree that is not a git repository is left alone');
}

// 5. A file that already lists one of the entries gets only the lines it is missing.
{
  const dir = repo({ ignore: 'slopwright-comment.md\n' });
  run(['comment', dir, '--offline', '--cache', CACHE]);
  const text = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
  assert.strictEqual((text.match(/^slopwright-comment\.md$/gm) || []).length, 1, 'no duplicate line:\n' + text);
  assert.match(text, /\.slopwright-comment\.json/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a line that is already there is not added twice');
}

// 6. 26.8.0: a .gitignore that cannot be written is said out loud. Silence there leaves a user
//    with untracked artefacts and no explanation of why.
{
  const dir = repo({ ignore: 'node_modules/\n' });
  const file = path.join(dir, '.gitignore');
  const before = fs.readFileSync(file, 'utf8');
  fs.chmodSync(file, 0o444);
  const res = run(['comment', dir, '--offline', '--cache', CACHE]);
  fs.chmodSync(file, 0o644);
  assert.strictEqual(res.status, 0, 'the command still does its job: ' + res.stdout + res.stderr);
  assert.match(res.stderr, /could not add the run artefacts to .*\.gitignore/, res.stderr);
  assert.match(res.stderr, /will show as untracked/, res.stderr);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'and the file it could not write is untouched');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a .gitignore that cannot be written is said out loud, not skipped in silence');
}

console.log('gitignore-block suite passed');

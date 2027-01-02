'use strict';
// 26.6.0: the comment lifecycle. A bot that appends a comment per push trains everyone to
// ignore it, so there is one comment, updated in place behind a marker, with findings that are
// now resolved struck through rather than repeated. Three runs, one comment, shrinking text.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const MARKER = '<!-- slopwright:comment -->';

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function tree(deps) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-comment-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'c', version: '1.0.0', dependencies: deps }, null, 2));
  return dir;
}

const comment = (dir) => path.join(dir, 'slopwright-comment.md');
const body = (dir) => fs.readFileSync(comment(dir), 'utf8');

// 1. Three runs, one comment, and the text shrinks as the findings are fixed.
{
  const dir = tree({ expresss: '^4.0.0', lodahs: '^4.0.0' });
  const sizes = [];
  for (const deps of [{ expresss: '^4.0.0', lodahs: '^4.0.0' }, { expresss: '^4.0.0' }, {}]) {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'c', version: '1.0.0', dependencies: deps }, null, 2));
    const res = run(['comment', dir, '--offline', '--cache', CACHE]);
    assert.strictEqual(res.status, 0, res.stdout + res.stderr);
    sizes.push(body(dir).length);
  }
  assert.ok(sizes[0] > sizes[1] && sizes[1] > sizes[2], 'the comment shrinks as findings are fixed: ' + sizes.join(' > '));
  assert.strictEqual((body(dir).match(new RegExp(MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length, 1,
    'one marker, so a bot finds the same comment every time');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   three runs produce one comment, and its text shrinks as findings are fixed');
}

// 2. A finding that is fixed is struck through once, not repeated and not silently dropped.
{
  const dir = tree({ expresss: '^4.0.0', lodahs: '^4.0.0' });
  run(['comment', dir, '--offline', '--cache', CACHE]);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'c', version: '1.0.0', dependencies: { expresss: '^4.0.0' } }, null, 2));
  const res = run(['comment', dir, '--offline', '--cache', CACHE]);
  assert.match(res.stdout, /1 finding\(s\), 1 resolved since the last run/);
  const text = body(dir);
  assert.match(text, /~~`abf458e` `lodahs`~~ fixed/, 'the fixed finding is struck through, by id and name:\n' + text);
  assert.ok(!/\| `abf458e`/.test(text), 'and it is not also listed as a finding to fix');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a fixed finding is struck through once rather than repeated');
}

// 3. Running again with nothing changed rewrites the same comment: no second comment, no
//    growing tail of history.
{
  const dir = tree({ expresss: '^4.0.0' });
  run(['comment', dir, '--offline', '--cache', CACHE]);
  const first = body(dir);
  run(['comment', dir, '--offline', '--cache', CACHE]);
  assert.strictEqual(body(dir), first, 'the same tree writes the same comment, byte for byte');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a rerun with nothing changed writes the same comment, not a second one');
}

// 4. The memory of what was reported lives beside the tree it describes, and says what it saw.
{
  const dir = tree({ expresss: '^4.0.0', lodahs: '^4.0.0' });
  run(['comment', dir, '--offline', '--cache', CACHE]);
  const state = JSON.parse(fs.readFileSync(path.join(dir, '.slopwright-comment.json'), 'utf8'));
  assert.strictEqual(state.shown.length, 2);
  assert.deepStrictEqual(state.shown.map((row) => row.name).sort(), ['expresss', 'lodahs']);
  assert.match(state.updated, /^\d{4}-\d{2}-\d{2}$/);
  const moved = run(['comment', dir, '--offline', '--cache', CACHE, '--state', path.join(dir, 'other-state.json')]);
  assert.strictEqual(moved.status, 0);
  assert.ok(fs.existsSync(path.join(dir, 'other-state.json')), '--state puts the memory where it is asked for');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the memory of what was reported lives beside the tree, and --state can move it');
}

// 5. A clean tree says so in one sentence rather than writing an empty table.
{
  const dir = tree({});
  const res = run(['comment', dir, '--offline', '--cache', CACHE]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const text = body(dir);
  assert.match(text, /Nothing to fix: no blocked, warned or unchecked names in this tree\./);
  assert.ok(!/\| Finding \|/.test(text), 'and there is no empty table');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a clean tree says so in one sentence');
}

console.log('comment-lifecycle suite passed');

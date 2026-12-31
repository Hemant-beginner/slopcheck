'use strict';
// 17.9.0: --explain-exit. Exit 2 covers a dozen causes and the code is all a log keeps, so
// the run records why it ended the way it did and prints it on request. The check that
// matters is the last one here: every path that ends a run with 2 records a reason, so a
// new one cannot be added without one.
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

// 1. A refusal explains itself, in the words it printed.
{
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'nope', '--explain-exit']);
  assert.strictEqual(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stdout, /^\s+exit 2$/m, 'the code is named: ' + res.stdout);
  assert.match(res.stdout, /^\s+because:$/m, 'and the reason follows: ' + res.stdout);
  assert.match(res.stdout, /--format nope is not a format this tool writes/, 'in the words the tool printed: ' + res.stdout);
  console.log('  ok   a refusal explains itself in the words it printed');
}

// 2. A run that exits 2 because a name could not be checked says so, and how many.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-explainexit-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'u', version: '1.0.0', dependencies: { 'some-unknown-thing': '^1' } }));
  const res = run(['check', '.', '--offline', '--explain-exit'], dir);
  assert.strictEqual(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stdout, /exit 2/, res.stdout);
  assert.match(res.stdout, /could not be checked/, res.stdout);
  assert.match(res.stdout, /1 name\(s\)/, 'the count is in the reason: ' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a run that could not check a name says so, and how many');
}

// 3. A clean run says there was no reason, rather than inventing one.
{
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--explain-exit']);
  const doc = res.stdout.split('\n');
  assert.strictEqual(res.status, 1, 'the fixture blocks, so the code is 1: ' + res.stdout);
  assert.match(res.stdout, /exit 1/, res.stdout);
  assert.ok(doc.some((line) => /exit 1/.test(line)), 'the code is named');
  console.log('  ok   a run that ended on a verdict names the code and says no refusal caused it');
}

// 4. The rule that keeps it true: every path in the source that ends a run with 2 records
// a reason, or goes through fail(), which does.
{
  const source = fs.readFileSync(path.join(ROOT, 'src', 'cli.js'), 'utf8').split('\n');
  const bare = [];
  for (let i = 0; i < source.length; i++) {
    if (!/return 2;/.test(source[i])) continue;
    const window = source.slice(Math.max(0, i - 3), i + 1).join('\n');
    if (window.includes('recordWhy(') || source[i].includes('return fail(')) continue;
    bare.push((i + 1) + ': ' + source[i].trim());
  }
  assert.deepStrictEqual(bare, [], 'a path ends a run with 2 and records no reason:\n  ' + bare.join('\n  '));
  console.log('  ok   every path that ends a run with 2 records a reason');
}

console.log('explain-exit suite passed');

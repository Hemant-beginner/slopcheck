'use strict';
// 5.6.0: `slopwright corpus` scans the real projects shipped with the tool. Every
// name in them is real, so a finding is this tool being wrong - and a name it could
// not judge is counted apart, because the command proves the reader, not the registry.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { summarise, render, projects } = require('../src/corpus.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The shipped projects are there, and the command finds them.
{
  const list = projects(ROOT);
  assert.ok(list.length >= 3, 'at least three real projects ship with the tool');
  assert.ok(list.every((p) => fs.existsSync(p)), 'every one of them is on disk');
  console.log('  ok   the shipped corpus is present and found');
}

// 2. The command scans them and reports no false positive, with the unchecked
//    names counted apart.
{
  const res = run(['corpus']);
  assert.strictEqual(res.status, 0, 'no false positive means exit 0: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /no false positive across \d+ real project\(s\)/);
  assert.match(res.stdout, /rails\s+12 name\(s\)/);
  assert.match(res.stdout, /this command proves the reader, not the registry|every name in them is real/);
  const doc = JSON.parse(run(['corpus', '--json']).stdout);
  assert.strictEqual(doc.falsePositives, 0);
  assert.ok(doc.names >= 20, 'the corpus carries real names: ' + doc.names);
  assert.strictEqual(doc.exitCode, 0);
  console.log('  ok   the command reports no false positive and counts what it could not judge');
}

// 3. A finding in the summary is a failure, and it says so in those words.
{
  const summary = summarise([
    { root: '/tmp/one', results: [
      { name: 'real-gem', verdict: 'ok' },
      { name: 'also-real', verdict: 'unknown' },
      { name: 'wrongly-blocked', verdict: 'block', reason: 'not a gem' }
    ] }
  ]);
  assert.strictEqual(summary.falsePositives, 1);
  assert.strictEqual(summary.exitCode, 1);
  assert.strictEqual(summary.unchecked, 1);
  const text = render(summary);
  assert.match(text, /FALSE POSITIVE\? wrongly-blocked: not a gem/);
  assert.match(text, /every name in them is real, so this is the tool being wrong/);
  console.log('  ok   a finding is reported as a false positive and fails the command');
}

// 4. It scans offline, whatever the caller's cache says: the corpus is a check of
//    the reader, and it must not depend on a warm cache.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-corpus-cmd-'));
  const res = run(['corpus', '--cache', path.join(dir, 'cold.json')]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /no false positive/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the command works with a cold cache, because it does not need one');
}

console.log('corpus-command suite passed');

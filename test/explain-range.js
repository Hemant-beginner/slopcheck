'use strict';
// 1.15.0: explain answers a range question too, with the evidence behind it.
const assert = require('assert');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function explainJson(name, range) {
  const args = ['explain', name, '--offline', '--cache', CACHE, '--json'];
  if (range) args.push('--range', range);
  return JSON.parse(run(args).stdout);
}

// 1. A range that resolves: which version satisfies it, out of how many.
{
  const doc = explainJson('chalk', '^6.0.0');
  assert.strictEqual(doc.range.status, 'satisfied');
  assert.strictEqual(doc.range.satisfiedBy, '6.0.1');
  assert.ok(doc.range.compared > 10, 'the evidence should say how many versions were compared');
  console.log('  ok   a range that resolves names the version that satisfies it');
}

// 2. A range that cannot resolve: nothing fits, and the newest real version is
// named so the fix is obvious.
{
  const doc = explainJson('react', '^20.0.0');
  assert.strictEqual(doc.range.status, 'unsatisfied');
  assert.strictEqual(doc.range.satisfiedBy, null);
  assert.strictEqual(doc.range.newest, '19.3.1');
  const text = run(['explain', 'react', '--range', '^20.0.0', '--offline', '--cache', CACHE, '--ci']).stdout;
  assert.match(text, /the range \^20\.0\.0/);
  assert.match(text, /nothing published satisfies it\s+\(newest is 19\.3\.1/);
  console.log('  ok   an impossible range names the newest version, in the JSON and on screen');
}

// 3. A shape the tool does not read says so instead of guessing.
{
  const doc = explainJson('chalk', '^2.0.0 || ^3.0.0');
  assert.strictEqual(doc.range.status, 'unchecked');
  const text = run(['explain', 'chalk', '--range', '^2.0.0 || ^3.0.0', '--offline', '--cache', CACHE, '--ci']).stdout;
  assert.match(text, /not checked: this tool does not read that shape/);
  console.log('  ok   a shape it does not read is reported as not checked');
}

// 4. Without --range nothing changes, and the field is still there and null.
{
  const doc = explainJson('chalk');
  assert.strictEqual(doc.range, null);
  console.log('  ok   without --range, explain is exactly what it was');
}

// 5. A PyPI range goes through PEP 440, not npm's rules.
{
  const res = run(['explain', 'requests', '--registry', 'pypi', '--range', '>=3.0', '--offline', '--cache', CACHE, '--json']);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.ecosystem, 'pypi');
  assert.strictEqual(doc.range.status, 'unsatisfied');
  console.log('  ok   a PyPI range is judged with PEP 440');
}

console.log('explain-range suite passed');

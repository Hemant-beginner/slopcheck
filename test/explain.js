'use strict';
// `explain` must show the evidence, and must never disagree with `check`.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const BEFORE = path.join(ROOT, 'fixtures', 'before');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. A blocked name: the card names the rule, the facts and the name it meant.
{
  const res = run(['explain', 'lodahs', '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1, 'lodahs should exit 1, got ' + res.status + ': ' + res.stderr);
  assert.ok(/BLOCK/.test(res.stdout), 'the card should say BLOCK');
  assert.ok(/security holding package/.test(res.stdout), 'the registry description should be shown');
  assert.ok(/lodash\s+1 edit/.test(res.stdout), 'the nearest name should be one edit away: ' + res.stdout);
  assert.ok(/why this verdict/.test(res.stdout), 'the rule should be explained');
  console.log('  ok   explain shows the evidence for a blocked name');
}

// 2. A clean name: same shape, no block.
{
  const res = run(['explain', 'lodash', '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0, 'lodash should exit 0, got ' + res.status);
  assert.ok(/\bok\b/.test(res.stdout), 'the card should say ok');
  assert.ok(!/BLOCK/.test(res.stdout), 'and should not say BLOCK');
  console.log('  ok   explain passes a real package');
}

// 3. PyPI, chosen with --registry.
{
  const res = run(['explain', 'reqeusts', '--registry', 'pypi', '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1, 'reqeusts should exit 1, got ' + res.status);
  assert.ok(/did you mean requests/.test(res.stdout), 'and suggest requests: ' + res.stdout);
  assert.ok(/on PyPI/.test(res.stdout), 'and show PyPI facts');
  console.log('  ok   explain works for PyPI with --registry');
}

// 4. --json carries the same thing for a script.
{
  const res = run(['explain', 'lodahs', '--json', '--offline', '--cache', CACHE, '--ci']);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.verdict, 'block');
  assert.strictEqual(doc.rule, 'security-holding');
  assert.strictEqual(doc.ecosystem, 'npm');
  assert.ok(Array.isArray(doc.facts) && doc.facts.length > 3, 'facts should be a list');
  assert.strictEqual(doc.nearest[0].name, 'lodash');
  assert.strictEqual(doc.nearest[0].distance, 1);
  assert.ok(doc.ruleText.length > 20, 'the rule text should be a sentence');
  console.log('  ok   explain --json carries facts, nearest names and the rule');
}

// 5. The two commands never disagree about the same name.
{
  const checked = JSON.parse(run(['check', BEFORE, '--json', '--offline', '--cache', CACHE, '--ci']).stdout);
  for (const pkg of checked.packages) {
    const args = ['explain', pkg.name, '--json', '--offline', '--cache', CACHE, '--ci'];
    if (pkg.ecosystem === 'pypi') args.push('--registry', 'pypi');
    const card = JSON.parse(run(args).stdout);
    assert.strictEqual(card.verdict, pkg.verdict, 'explain and check disagree about ' + pkg.name);
  }
  console.log('  ok   explain and check agree on every name in the fixture');
}

// 6. Offline with nothing recorded: exit 2, not a made-up verdict.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-explain-'));
  const empty = path.join(dir, 'cache.json');
  fs.writeFileSync(empty, '{}');
  const res = run(['explain', 'lodahs', '--offline', '--cache', empty, '--ci']);
  assert.strictEqual(res.status, 2, 'a cold cache should exit 2, got ' + res.status);
  assert.ok(/unknown/.test(res.stdout), 'and the card should say unknown: ' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   explain says unknown, exit 2, when nothing was recorded');
}

console.log('  explain suite passed');

'use strict';
// 16.6.0: popularity in context. A hint prefers the popular name the project already
// uses elsewhere in the tree. A suggestion that contradicts the rest of the project is
// a suggestion a person rejects, and the tree already knows which spelling it chose.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { nearest } = require('../src/distance.js');
const { judgeNpm } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

// Two spellings of the same word, both real packages, one of them already in the tree.
const POPULAR = [{ name: 'color', weekly: 30000000 }, { name: 'colour', weekly: 2000000 },
  { name: 'chalk', weekly: 90000000 }];
function ctx(resolved) {
  return { popular: POPULAR, topNames: new Set(POPULAR.map((p) => p.name)), resolved: resolved ? new Set(resolved) : null };
}

// 1. Without the tree, the closer name wins: colur is one edit from color.
{
  const found = nearest('colur', POPULAR, 2);
  assert.strictEqual(found.name, 'color', 'color is the closer name: ' + found.name);
  console.log('  ok   without the tree the closest name wins');
}

// 2. With the tree, the spelling the project already uses wins, even one edit further.
{
  const found = nearest('colur', POPULAR, 2, undefined, new Set(['colour']));
  assert.strictEqual(found.name, 'colour', 'the project writes colour everywhere: ' + found.name);
  const verdict = judgeNpm('colur', { status: 404, body: null }, ctx(['colour']));
  assert.strictEqual(verdict.near.name, 'colour', 'and the finding suggests it: ' + verdict.near.name);
  assert.ok(verdict.reason.includes('colour'), verdict.reason);
  console.log('  ok   a project that writes colour throughout is pointed at colour');
}

// 3. The preference is a preference, not a licence: a name in the tree that is not
// within reach is not suggested, and a name that is not in the tree is never invented.
{
  const far = nearest('colur', POPULAR, 2, undefined, new Set(['chalk']));
  assert.strictEqual(far.name, 'color', 'chalk is not within reach, so the closest name stands: ' + far.name);
  const none = nearest('colur', POPULAR, 2, undefined, new Set());
  assert.strictEqual(none.name, 'color', 'an empty tree changes nothing');
  console.log('  ok   a name in the tree is only preferred when it is within reach');
}

// 4. A scan reads the tree it is scanning, end to end: the project uses preact, and
// `reac` is one edit from react and two from preact. The hint must name preact.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-context-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'r', version: '1.0.0', dependencies: { preact: '^10.0.0', reac: '^1.0.0' }
  }));
  const body = { name: 'preact', latest: '10.0.0', versions: ['10.0.0'], maintainers: ['x', 'y'], hasProjectUrls: true, created: '2018-01-01T00:00:00Z' };
  const cache = {
    'npm:preact': { t: Date.now(), v: { status: 200, body }, pinned: true },
    'npmv:preact@10.0.0': { t: Date.now(), v: { status: 200, body: { version: '10.0.0' } }, pinned: true },
    'dl:preact': { t: Date.now(), v: { status: 200, body: { weekly: 60000000 } }, pinned: true },
    'npm:reac': { t: Date.now(), v: { status: 404, body: { error: 'Not found' } }, pinned: true }
  };
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify(cache));
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--json'],
    { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(res.stdout);
  const typo = doc.packages.find((p) => p.name === 'reac');
  assert.ok(typo, 'the typo is judged: ' + res.stdout);
  assert.strictEqual(typo.verdict, 'block', 'npm has no such name, so it blocks');
  assert.ok(/preact/.test(typo.reason), 'and the suggestion is the name the project already uses: ' + typo.reason);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a scan prefers the spelling its own tree resolved, end to end');
}

console.log('context-hint suite passed');

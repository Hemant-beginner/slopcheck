'use strict';
// 16.7.0: evidence in the sentence. A typo finding names the distance, the layout it was
// measured on and the name it matched, in one sentence a person can check without the
// docs. "One keystroke" alone is a claim; "1 edit on the qwerty layout from lodash" is
// something a reader can verify.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { judgeNpm, judgePypi } = require('../src/rules.js');
const { setLayout, currentLayout } = require('../src/distance.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

const POPULAR = [{ name: 'lodash', weekly: 190000000 }, { name: 'express', weekly: 30000000 },
  { name: 'chalk', weekly: 90000000 }, { name: 'requests', weekly: 60000000 },
  { name: 'react', weekly: 25000000 }];
function ctx() { return { popular: POPULAR, topNames: new Set(POPULAR.map((p) => p.name)) }; }
function info(weekly, over = {}) {
  return { status: 200, body: { description: 'a package', created: '2020-01-01T00:00:00Z', maintainers: [{}, {}], ...over }, downloads: { weekly } };
}

// The three facts, read out of a sentence.
function facts(reason) {
  const distance = /(\d+) edits? on the ([a-z0-9-]+) layout/.exec(reason);
  return distance ? { distance: Number(distance[1]), layout: distance[2] } : null;
}

// 1. Every typo rule carries the three facts, whichever one answered.
{
  const cases = [
    ['lodahs', { status: 404, body: null }, 'lodash', 'not-on-registry'],
    ['chalks', info(500), 'chalk', 'near-name'],
    ['chalkz', info(null), 'chalk', 'near-name'],
    ['exprsss', info(1000), 'express', 'near-name']
  ];
  for (const [name, answer, matched, rule] of cases) {
    const result = judgeNpm(name, answer, ctx());
    assert.strictEqual(result.rule, rule, name + ' should be ' + rule + ', got ' + result.rule);
    const read = facts(result.reason);
    assert.ok(read, name + ' should name the distance and the layout: ' + result.reason);
    assert.ok(read.distance >= 1, name + ' names the number of edits');
    assert.strictEqual(read.layout, currentLayout(), name + ' names the layout it measured on');
    assert.ok(result.reason.includes(matched), name + ' names the package it matched: ' + result.reason);
  }
  console.log('  ok   every typo rule names the distance, the layout and the name it matched');
}

// 2. PyPI reads the same way, and a configured layout is the one the sentence names.
{
  const pypi = { popular: POPULAR, topNames: new Set(POPULAR.map((p) => p.name)) };
  const result = judgePypi('reqeusts', { status: 404, body: null }, pypi);
  assert.strictEqual(result.rule, 'not-on-registry', result.rule);
  const read = facts(result.reason);
  assert.ok(read && read.distance === 1 && result.reason.includes('requests'), result.reason);

  const before = currentLayout();
  setLayout('dvorak');
  const moved = judgeNpm('lodahs', { status: 404, body: null }, ctx());
  assert.ok(moved.reason.includes('dvorak layout'), 'the sentence names the layout the config declares: ' + moved.reason);
  setLayout(before);
  console.log('  ok   the sentence names the layout the config declares');
}

// 3. Ten findings, read in the HTML page. The page is the surface most people meet
// first, so the sentence has to survive being rendered into it.
{
  const names = ['lodahs', 'chalks', 'chalkz', 'exprsss', 'reqeusts', 'lodaash', 'expresss', 'chalkk', 'reactt', 'lodas'];
  const deps = {};
  for (const name of names) deps[name] = '^1.0.0';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-evidence-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: deps }));
  const cache = {};
  const now = Date.now();
  for (const name of names) {
    cache['npm:' + name] = { t: now, v: { status: 404, body: { error: 'Not found' } }, pinned: true };
  }
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify(cache));
  const out = path.join(dir, 'report.html');
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--html', out],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, 'the findings block the run: ' + res.stdout + res.stderr);
  const html = fs.readFileSync(out, 'utf8');
  const rows = html.split('\n').filter((line) => /edits? on the [a-z0-9-]+ layout/.test(line));
  assert.ok(rows.length >= 10, 'ten findings should carry the evidence in the page, saw ' + rows.length);
  for (const row of rows) {
    const read = facts(row);
    assert.ok(read.distance >= 1, 'the page names the distance: ' + row.trim());
    assert.ok(/did you mean [a-z0-9.-]+/.test(row), 'and the name it matched: ' + row.trim());
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   ten findings carry the evidence in the rendered HTML page');
}

console.log('evidence-sentence suite passed');

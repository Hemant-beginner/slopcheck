'use strict';
// 5.7.0: a name copied from the wrong manifest is its own finding. It looks like a
// typo to the registry, and it is not: it is a package in another ecosystem.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { applyWrongEcosystem } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-wrong-eco-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  return dir;
}

function run(dir) {
  return spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--ci', '--json'],
    { cwd: ROOT, encoding: 'utf8' });
}

// 1. The rule itself: a PyPI name in an npm manifest becomes a wrong-ecosystem
//    finding, and the bigger finding is kept when the name is wrong in both ways.
{
  const ctx = { otherNames: { npm: new Set(), pypi: new Set(['requests']), cargo: new Set() } };
  const result = applyWrongEcosystem({ name: 'requests', ecosystem: 'npm', verdict: 'block', rule: 'not-on-registry', reason: 'not on npm' }, ctx);
  assert.strictEqual(result.rule, 'wrong-ecosystem');
  assert.strictEqual(result.verdict, 'block');
  assert.match(result.reason, /not on npm, but it is a PyPI package - this manifest mixes ecosystems/);
  assert.strictEqual(result.otherEcosystem, 'pypi');

  const clean = applyWrongEcosystem({ name: 'express', ecosystem: 'npm', verdict: 'ok', rule: 'clean', reason: 'real package' }, ctx);
  assert.strictEqual(clean.rule, 'clean', 'a name that is fine is not touched');

  const typo = applyWrongEcosystem({ name: 'lodahs', ecosystem: 'npm', verdict: 'block', rule: 'security-holding', reason: 'held' }, ctx);
  assert.strictEqual(typo.rule, 'security-holding', 'another rule keeps its finding');
  console.log('  ok   the rule names the ecosystem the name belongs to, and leaves other findings alone');
}

// 2. End to end: a PyPI name in a package.json blocks, and says why.
{
  const dir = project({ 'package.json': JSON.stringify({ name: 'x', dependencies: { requests: '^2.31.0' } }) });
  const res = run(dir);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(res.status, 1);
  const found = doc.packages.find((p) => p.name === 'requests');
  assert.strictEqual(found.rule, 'wrong-ecosystem');
  assert.match(found.reason, /PyPI package/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a PyPI name in an npm manifest is blocked as what it is');
}

// 3. The other direction too: an npm name in a requirements file.
{
  const dir = project({ 'requirements.txt': 'express==4.19.2\n' });
  const res = run(dir);
  const doc = JSON.parse(res.stdout);
  const found = doc.packages.find((p) => p.name === 'express');
  assert.strictEqual(found.rule, 'wrong-ecosystem');
  assert.match(found.reason, /npm package/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an npm name in a requirements file is blocked as what it is');
}

// 4. A name that is nowhere is still a plain typo, not a wrong-ecosystem finding.
{
  const dir = project({ 'package.json': JSON.stringify({ name: 'x', dependencies: { 'totally-unseen-pkg': '^1.0.0' } }) });
  const res = run(dir);
  const doc = JSON.parse(res.stdout);
  const found = doc.packages.find((p) => p.name === 'totally-unseen-pkg');
  assert.notStrictEqual(found.rule, 'wrong-ecosystem', 'an unknown name is not claimed to be another ecosystem\'s');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a name that is nowhere stays a plain unknown');
}

// 5. The rule is documented with a worked example, like every other rule.
{
  const { RULES } = require('../src/rules.js');
  assert.ok(RULES['wrong-ecosystem'], 'the rule has a sentence');
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'RULES.md'), 'utf8');
  assert.ok(doc.includes('`wrong-ecosystem`'), 'the docs carry it');
  assert.ok(doc.includes('the manifest mixes ecosystems'), 'with its worked example');
  console.log('  ok   the rule is in the rule list and in the generated docs');
}

console.log('wrong-ecosystem suite passed');

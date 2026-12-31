'use strict';
// 17.2.0: more fixable rules. not-on-registry and scope-typo are as mechanical as the
// near-name case --fix already covered: one is a name one edit from a real one, the other
// is a scope one letter off with a real package inside it. The edit is shown before it is
// written, and a fix never writes a name that is not on the registry.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { planFixes, knownTarget } = require('../src/cli.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function project(deps) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fixrules-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: deps }));
  const now = Date.now();
  const cache = {};
  for (const name of Object.keys(deps)) {
    cache['npm:' + name] = { t: now, v: { status: 404, body: { error: 'Not found' } }, pinned: true };
  }
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify(cache));
  return dir;
}

// 1. A wrong scope is fixed, and the edit is shown before it is written.
{
  const dir = project({ '@tyeps/lodash': '^4.17.21' });
  const dry = run(['check', dir, '--fix', '--dry-run', '--offline', '--cache', path.join(dir, 'cache.json'), '--ci']);
  assert.ok(/@tyeps\/lodash -> @types\/lodash/.test(dry.stdout), 'the plan names the scope fix: ' + dry.stdout);
  assert.match(dry.stdout, /nothing written/, 'and says nothing was written');
  assert.ok(fs.readFileSync(path.join(dir, 'package.json'), 'utf8').includes('@tyeps/lodash'), 'a dry run writes nothing');

  const fixed = run(['check', dir, '--fix', '--offline', '--cache', path.join(dir, 'cache.json'), '--ci']);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.ok(pkg.dependencies['@types/lodash'], 'the scope is rewritten: ' + JSON.stringify(pkg.dependencies));
  assert.ok(!pkg.dependencies['@tyeps/lodash'], 'and the wrong one is gone');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a wrong scope is fixed by name, after the edit is shown');
}

// 2. not-on-registry is fixed by name, the case the plan names.
{
  const dir = project({ lodahs: '^4.17.21' });
  const dry = run(['check', dir, '--fix', '--dry-run', '--offline', '--cache', path.join(dir, 'cache.json'), '--ci']);
  assert.ok(/lodahs -> lodash/.test(dry.stdout), 'the plan names the name fix: ' + dry.stdout);
  const fixed = run(['check', dir, '--fix', '--offline', '--cache', path.join(dir, 'cache.json'), '--ci']);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.ok(pkg.dependencies.lodash, 'the name is rewritten: ' + JSON.stringify(pkg.dependencies));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a name that is not on the registry is fixed by name');
}

// 3. A fix never writes a name that is not on the registry. The candidate is checked
// against the registry's own list, so a data set that can weigh a candidate but cannot
// confirm it produces a refusal rather than a write.
{
  const data = { npmTop: new Set(['lodash']), npmPopular: [{ name: 'lodash', weekly: 190000000 }] };
  assert.strictEqual(knownTarget('npm', 'lodash', data), true, 'lodash is on the list');
  assert.strictEqual(knownTarget('npm', 'not-a-real-package', data), false, 'and an invented name is not');
  assert.strictEqual(knownTarget('unknown-registry', 'lodash', data), false, 'a registry with no list proves nothing');

  // The popular list can name a candidate the registry list cannot confirm.
  const partial = { npmPopular: [{ name: 'lodash', weekly: 190000000 }] };
  const finding = {
    name: 'lodahs', ecosystem: 'npm', verdict: 'block', rule: 'not-on-registry',
    near: { name: 'lodash', weekly: 190000000, distance: 1 },
    occurrences: [{ file: path.join(os.tmpdir(), 'nope.json'), line: 1, kind: 'manifest', source: 'package.json' }]
  };
  const plan = planFixes([finding], partial);
  assert.strictEqual(plan.length, 0, 'nothing is planned: ' + JSON.stringify(plan));
  assert.strictEqual(plan.refused.length, 1, 'and the refusal is printed');
  assert.match(plan.refused[0].why, /not a package on this registry/, plan.refused[0].why);
  console.log('  ok   a fix never writes a name that is not on the registry');
}

// 4. A finding the fixer cannot prove is refused with the reason, not silently dropped.
{
  const data = { npmTop: new Set(['lodash', 'express']), npmPopular: [{ name: 'lodash', weekly: 190000000 }, { name: 'express', weekly: 30000000 }] };
  const finding = { name: 'lodahs', ecosystem: 'npm', verdict: 'block', rule: 'not-on-registry',
    near: { name: 'lodash', weekly: 190000000, distance: 1 }, occurrences: [] };
  const plan = planFixes([finding], data);
  assert.ok(plan.length === 0 || plan.length === 1, 'the plan is a list');
  const blocked = { name: 'x', ecosystem: 'npm', verdict: 'block', rule: 'segmented-name', near: null, occurrences: [] };
  const refused = planFixes([blocked], data);
  assert.match(refused.refused[0].why, /built out of words/, refused.refused[0].why);
  console.log('  ok   a finding the fixer cannot prove is refused with its reason');
}

console.log('fix-rules suite passed');

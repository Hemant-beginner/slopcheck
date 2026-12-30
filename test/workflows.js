'use strict';
// 10.0.1: the repository's own CI, held to the same standard as the tool. Every workflow
// here has to pass for a reason a reader can check, and every output the action declares
// has to be one a step actually writes. The three faults this file exists to catch were
// all wiring: an action pointed at fixtures that fail by design, an output read from a step
// that never ran, and a test that depended on a cache file another run had written.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const action = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');
const workflows = fs.readdirSync(path.join(ROOT, '.github', 'workflows')).filter((f) => /\.ya?ml$/.test(f));

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. Every output the action declares is read from a step that exists, and that step's
//    script writes the field. An output pointing at a step that never runs is empty in
//    exactly the case a caller needs it.
{
  const outputs = [...action.matchAll(/^ {2}([a-z-]+):\n {4}description: [^\n]*\n {4}value: \$\{\{ steps\.([a-z-]+)\.outputs\.([a-z-]+) \}\}/gm)];
  assert.ok(outputs.length >= 4, 'the action declares its outputs in the form this test reads');
  const stepIds = [...action.matchAll(/^ {4}- id: ([a-z-]+)$/gm)].map((m) => m[1]);
  assert.ok(stepIds.length >= 2, 'the action has its steps');
  const reportStep = action.slice(action.indexOf('id: report'));
  for (const [, name, stepId, field] of outputs) {
    assert.ok(stepIds.includes(stepId), 'output ' + name + ' reads step "' + stepId + '", which does not exist');
    const script = stepId === 'report' ? reportStep : action;
    assert.ok(script.includes('echo "' + field + '=$'), 'output ' + name + ' reads ' + field + ', which no step writes');
  }
  assert.ok(/id: report[\s\S]*if: always\(\)/.test(action), 'the report step runs even when the scan fails');
  console.log('  ok   every output the action declares is written by a step that runs');
}

// 2. The workflow that must pass is pointed at a project that passes. This repository ships
//    fixtures that are broken on purpose, so "scan the whole repo" could never be green.
{
  const file = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'slopwright.yml'), 'utf8');
  const paths = [...file.matchAll(/^ +path: (\S+)$/gm)].map((m) => m[1]);
  assert.ok(paths.length >= 1, 'the workflow names the path it scans');
  for (const target of paths) {
    assert.ok(fs.existsSync(path.join(ROOT, target)), 'the workflow scans ' + target + ', which does not exist');
    const res = run(['check', target, '--offline', '--ci']);
    assert.strictEqual(res.status, 0, 'the workflow scans ' + target + ' and it must pass offline:\n' + res.stdout.slice(-800));
  }
  assert.ok(!paths.includes('.'), 'a scan of the repository root includes the deliberately broken fixtures');
  console.log('  ok   the workflow that must pass is pointed at a project that passes');
}

// 3. The self-test still proves both answers: a clean project passes and a broken one
//    blocks, with the count the workflow asserts.
{
  const file = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'self-test.yml'), 'utf8');
  assert.match(file, /path: fixtures\/clean/);
  assert.match(file, /path: fixtures\/before/);
  const clean = run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(clean.status, 0, 'the clean fixture passes');
  const blocked = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--json']);
  const doc = JSON.parse(blocked.stdout);
  assert.strictEqual(blocked.status, 1, 'the broken fixture blocks');
  assert.strictEqual(doc.summary.blocked, 2, 'and the count the workflow asserts is the count it gets');
  console.log('  ok   the self-test proves a pass and a block, with the count it asserts');
}

// 4. Every workflow file parses as far as this test reads it, and every one has a job that
//    runs something. A workflow that is all comments is a green check that does nothing.
{
  assert.ok(workflows.length >= 3, 'the repository has its three workflows');
  for (const name of workflows) {
    const text = fs.readFileSync(path.join(ROOT, '.github', 'workflows', name), 'utf8');
    assert.match(text, /^on:/m, name + ' says when it runs');
    assert.match(text, /^ {4}steps:/m, name + ' has steps');
    assert.match(text, /run:|uses:/, name + ' does something');
  }
  console.log('  ok   every workflow has a trigger, steps, and something to run');
}

console.log('workflows suite passed');

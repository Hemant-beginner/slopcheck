'use strict';
// 2.9.0: every rule has a worked example, the docs carry it, and the CLI can read
// one rule out loud without the docs.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { RULES } = require('../src/rules.js');
const { table, START, END } = require('../scripts/rule-examples.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const examples = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'examples.json'), 'utf8')).examples;
const doc = fs.readFileSync(path.join(ROOT, 'docs', 'RULES.md'), 'utf8');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. Every rule the code can emit has an example, and every example is a real
// rule. A rule without one is a rule nobody has seen work.
{
  const ids = Object.keys(RULES).sort();
  const covered = Object.keys(examples).sort();
  assert.deepStrictEqual(covered, ids, 'the examples and the rules must be the same set');
  for (const [id, example] of Object.entries(examples)) {
    assert.ok(example.name && example.ecosystem && example.why, id + ' needs a name, a registry and a why');
    assert.ok(['block', 'warn', 'ok', 'unknown'].includes(example.verdict), id + ' has a verdict the tool cannot give');
  }
  console.log('  ok   every rule has a worked example, and every example is a rule');
}

// 2. The docs table is generated from the examples and is in sync.
{
  assert.ok(doc.includes(START) && doc.includes(END), 'docs/RULES.md should carry the generated table');
  const inDoc = doc.slice(doc.indexOf(START), doc.indexOf(END) + END.length);
  assert.strictEqual(inDoc, table(examples), 'the docs table is out of date: run node scripts/rule-examples.js');
  for (const id of Object.keys(RULES)) assert.ok(inDoc.includes('`' + id + '`'), 'the table should list ' + id);
  console.log('  ok   the docs table is generated from the examples and in sync');
}

// 3. The CLI reads one rule out loud, with its example.
{
  for (const id of Object.keys(RULES)) {
    const res = run(['--explain-rule', id]);
    assert.strictEqual(res.status, 0, '--explain-rule ' + id + ' should work');
    assert.ok(res.stdout.includes(id), 'it should name the rule');
    assert.ok(res.stdout.includes(RULES[id].slice(0, 20)), 'it should print the rule sentence');
    assert.ok(res.stdout.includes(examples[id].name), 'it should show the example');
  }
  const bad = run(['--explain-rule', 'not-a-rule']);
  assert.strictEqual(bad.status, 2, 'an unknown rule exits 2');
  assert.match(bad.stderr, /no rule called "not-a-rule"/);
  console.log('  ok   --explain-rule answers for every rule and refuses an unknown one');
}

console.log('rule-examples suite passed');

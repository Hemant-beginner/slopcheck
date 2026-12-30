'use strict';
// The JSON output is a contract. This checks it against the schemas shipped in
// schema/, using the small validator in src/schema.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { validate } = require('../src/schema.js');
const { RULES } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

const CHECK_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'check.schema.json'), 'utf8'));
const EXPLAIN_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'explain.schema.json'), 'utf8'));

function json(args) {
  const res = spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(res.stdout);
}

// 1. A blocked scan and a clean scan both match the check schema.
for (const target of ['fixtures/before', 'fixtures/clean']) {
  const doc = json(['check', target, '--offline', '--cache', CACHE, '--json']);
  const errors = validate(CHECK_SCHEMA, doc);
  assert.deepStrictEqual(errors, [], 'check --json does not match schema/check.schema.json: ' + errors.join('; '));
}
console.log('  ok   check --json matches schema/check.schema.json, blocked and clean');

// 2. Every package carries a rule id that the tool actually knows.
{
  const doc = json(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--json']);
  for (const pkg of doc.packages) {
    assert.ok(RULES[pkg.rule], 'unknown rule id on ' + pkg.name + ': ' + pkg.rule);
    assert.ok(pkg.occurrences.every((o) => o.source), 'every occurrence should name its source');
  }
  console.log('  ok   every package carries a known rule id and a source');
}

// 3. explain --json matches its schema, for a block and for a pass.
for (const name of ['lodahs', 'lodash']) {
  const doc = json(['explain', name, '--offline', '--cache', CACHE, '--json']);
  const errors = validate(EXPLAIN_SCHEMA, doc);
  assert.deepStrictEqual(errors, [], 'explain --json does not match its schema for ' + name + ': ' + errors.join('; '));
}
console.log('  ok   explain --json matches schema/explain.schema.json');

// 4. The validator is not a rubber stamp: it rejects what it should.
{
  const broken = json(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--json']);
  broken.packages[0].verdict = 'definitely-not-a-verdict';
  assert.ok(validate(CHECK_SCHEMA, broken).length > 0, 'a bad verdict must be caught');
  delete broken.summary;
  assert.ok(validate(CHECK_SCHEMA, broken).length > 0, 'a missing summary must be caught');
  console.log('  ok   the schema check rejects a bad verdict and a missing field');
}

// 5. Every rule the tool can produce is written down in docs/RULES.md.
{
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'RULES.md'), 'utf8');
  for (const id of Object.keys(RULES)) {
    assert.ok(doc.includes('`' + id + '`'), 'docs/RULES.md should document the rule ' + id);
  }
  console.log('  ok   docs/RULES.md documents every rule id');
}

console.log('  schema suite passed');

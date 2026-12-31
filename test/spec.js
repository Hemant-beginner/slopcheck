'use strict';
// 19.1.0: the written specification. It is generated, so it cannot drift from the schemas,
// the commands and the rule ids it describes - and it never names a source file, because a
// specification that points at an implementation is a description of that implementation.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { SCHEMA_VERSION } = require('./schema-version.js');
const spec = require('../scripts/spec.js');
const { catalogue } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const text = fs.readFileSync(spec.OUT, 'utf8');

// 1. The checked-in file is what the generator writes, so a schema change cannot leave the
// spec describing an older tool.
{
  assert.strictEqual(text, spec.build(), 'docs/SPEC.md is stale: run node scripts/spec.js');
  console.log('  ok   the specification is what the generator writes today');
}

// 2. Every document, every command and every rule id is in it.
{
  for (const doc of spec.schemaDocs()) {
    assert.ok(text.includes(doc.file), 'the spec does not describe ' + doc.file);
  }
  for (const name of spec.commands()) {
    assert.ok(new RegExp('- `' + name + '`').test(text), 'the spec does not name the command ' + name);
  }
  for (const rule of catalogue()) {
    assert.ok(text.includes('`' + rule.id + '`'), 'the spec does not carry the rule id ' + rule.id);
  }
  console.log('  ok   every document, command and rule id is in the specification');
}

// 3. The versions it states are the versions the tool has.
{
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  assert.match(text, new RegExp('Tool version: ' + version.replace(/\./g, '\\.') + '\\.'));
  assert.match(text, new RegExp('Document schema version: ' + SCHEMA_VERSION + '\\.'));
  console.log('  ok   the specification states the tool version and the schema version the tool has');
}

// 4. It names no source file: the only dotted names in it are the schema documents.
{
  assert.ok(!/\bsrc\//.test(text), 'the specification refers to a source directory');
  const dotted = [...text.matchAll(/[\w./-]+\.js\b/g)].map((m) => m[0]).filter((name) => !name.endsWith('.schema.json'));
  assert.deepStrictEqual(dotted, [], 'the specification names implementation files: ' + dotted.join(', '));
  console.log('  ok   the specification names no source file');
}

// 5. The contract page cannot go back to stating an old schema number: it says the number
// the code writes, and the test fails when the two disagree.
{
  const contract = fs.readFileSync(path.join(ROOT, 'docs', 'CONTRACT.md'), 'utf8');
  // The page also describes what older schemas added; the claim that must be current is
  // the one about what a caller receives today.
  const stated = [...contract.matchAll(/carries `schemaVersion: (\d+)`/g)].map((m) => Number(m[1]));
  assert.ok(stated.length, 'the contract page states a schema version');
  assert.deepStrictEqual([...new Set(stated)], [SCHEMA_VERSION],
    'docs/CONTRACT.md states schema ' + stated.join(', ') + ' but the tool writes ' + SCHEMA_VERSION);
  console.log('  ok   the contract page states the schema version the tool writes');
}

console.log('spec suite passed');

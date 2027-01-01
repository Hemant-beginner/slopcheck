'use strict';
// 8.5.0: the rule catalogue as data. A policy is written against the same list the
// scanner judges with, so the list cannot be a second, stale copy.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { RULES, RULE_META, catalogue } = require('../src/rules.js');
const { validate } = require('../src/schema.js');
const { build, FILE } = require('../scripts/rule-catalogue.js');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'rules.schema.json'), 'utf8'));

// 1. Every rule has a sentence and metadata, and the catalogue is those two joined.
{
  const ids = Object.keys(RULES);
// The rules whose subject is not a registry ecosystem: a workflow action, checked against
// GitHub's API, is a repository and not a package.
const NON_REGISTRY = new Set(['missing-action', 'action-unchecked']);
  assert.deepStrictEqual(catalogue().map((r) => r.id).sort(), ids.sort(), 'the catalogue covers every rule');
  for (const id of ids) {
    assert.ok(RULE_META[id], id + ' has metadata');
    assert.ok(['block', 'warn', 'ok', 'unknown'].includes(RULE_META[id].severity), id + ' has a known severity');
    // 20.5.0: a rule about a workflow action is not about a registry. It names no
    // ecosystem on purpose, and the ones that do are listed here so a rule cannot lose its
    // ecosystems quietly.
    if (NON_REGISTRY.has(id)) assert.deepStrictEqual(RULE_META[id].ecosystems, [], id + ' is about no registry and names none');
    else assert.ok(RULE_META[id].ecosystems.length > 0, id + ' names at least one ecosystem');
  }
  const saved = RULE_META['not-on-registry'];
  delete RULE_META['not-on-registry'];
  assert.throws(() => catalogue(), /has no metadata/, 'a rule with no metadata is an error, not a silent gap');
  RULE_META['not-on-registry'] = saved;
  console.log('  ok   every rule has a sentence and metadata, and the catalogue is both');
}

// 2. The shipped file is exactly what the generator writes now, so it cannot go stale.
{
  const shipped = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const fresh = build();
  assert.deepStrictEqual(validate(SCHEMA, shipped), [], 'the shipped catalogue matches its schema');
  assert.deepStrictEqual(shipped.rules, fresh.rules, 'data/rules.json is what the rules say today');
  assert.strictEqual(shipped.rules.length, Object.keys(RULES).length);
  console.log('  ok   data/rules.json is the current rules, and matches its schema');
}

// 3. --rules-json prints the catalogue, and nothing else: no scan, no network.
{
  const res = spawnSync(process.execPath, [CLI, 'check', '--rules-json'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
  assert.deepStrictEqual(doc.rules.map((r) => r.id), catalogue().map((r) => r.id));
  assert.deepStrictEqual(validate(SCHEMA, { generated: '2026-12-30', note: doc.note, rules: doc.rules }), [],
    'what it prints matches the schema too');
  // The security-holding rule is npm's alone, and the catalogue says so.
  const holding = doc.rules.find((r) => r.id === 'security-holding');
  assert.deepStrictEqual(holding.ecosystems, ['npm']);
  assert.strictEqual(holding.severity, 'block');
  console.log('  ok   --rules-json prints the catalogue and returns');
}

console.log('rule-catalogue suite passed');

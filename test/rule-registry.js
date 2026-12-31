'use strict';
// 19.5.0: the rule id registry. An id is what a policy, a baseline and a waiver all refer
// to, so it is permanent: never reused for a different rule, and never quietly dropped.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const registry = require('../scripts/rule-registry.js');
const { catalogue } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'data', 'rule-registry.json');

// 1. Every rule the tool reports is in the registry, once, and nothing else is.
{
  const doc = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const ids = doc.rules.map((rule) => rule.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'an id appears twice in the registry');
  const live = catalogue().map((rule) => rule.id).sort();
  assert.deepStrictEqual(ids.slice().sort(), live, 'the registry and the catalogue disagree');
  for (const rule of doc.rules) {
    assert.ok(rule.firstVersion, rule.id + ' does not say when it appeared');
    assert.strictEqual(typeof rule.retired, 'boolean', rule.id + ' does not say whether it is retired');
  }
  console.log('  ok   every rule id is in the registry exactly once, and nothing else is');
}

// 2. The checked-in file is what the script writes, so a new rule cannot ship unregistered.
{
  const current = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const built = registry.build(current, JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version);
  assert.deepStrictEqual(built.rules, current.rules, 'data/rule-registry.json is stale: run node scripts/rule-registry.js');
  console.log('  ok   the registry on disk is what the script writes today');
}

// 3. A rule that is gone stays in the registry, marked retired, and keeps its place: the
// id is not free for the next rule to take.
{
  const existing = { rules: [{ id: 'a-rule-that-no-longer-exists', sentence: 'gone', severity: 'warn', firstVersion: 'pre-registry', retired: false }] };
  const merged = registry.merge(existing, catalogue(), '19.5.0');
  const retired = merged.find((rule) => rule.id === 'a-rule-that-no-longer-exists');
  assert.ok(retired, 'a rule that stopped existing was dropped from the registry');
  assert.strictEqual(retired.retired, true, 'a rule that stopped existing is marked retired');
  assert.strictEqual(merged.filter((rule) => rule.id === 'a-rule-that-no-longer-exists').length, 1);
  console.log('  ok   a rule that stops existing is retired, not deleted, and its id is not reused');
}

// 4. An id already in the registry keeps the version it first appeared in, even when the
// rule's sentence changes.
{
  const existing = { rules: [{ id: catalogue()[0].id, sentence: 'old words', severity: 'warn', firstVersion: '12.3.0', retired: false }] };
  const merged = registry.merge(existing, catalogue(), '19.5.0');
  const kept = merged.find((rule) => rule.id === catalogue()[0].id);
  assert.strictEqual(kept.firstVersion, '12.3.0', 'the version an id first appeared in is not rewritten');
  assert.notStrictEqual(kept.sentence, 'old words', 'the sentence follows the rule');
  console.log('  ok   an id keeps the version it first appeared in');
}

console.log('rule-registry suite passed');

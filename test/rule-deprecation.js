'use strict';
// 13.6.0: rule deprecation. A rule that has a replacement says so in the catalogue, and
// a policy naming it is told which rule to use instead.
//
// No rule in the shipped catalogue is deprecated today, and the test says so rather
// than pretending otherwise: the warning is proved against an injected catalogue, and
// the shipped list is asserted to be free of the flag until something really is
// superseded.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const policy = require('../src/policy.js');
const { catalogue } = require('../src/rules.js');

// 1. The shipped catalogue carries no deprecation today, and the shape is there when
//    one is added.
{
  const shipped = catalogue();
  assert.strictEqual(shipped.filter((r) => r.deprecated).length, 0,
    'no rule in the shipped catalogue is deprecated, so none is claimed to be');
  assert.ok(shipped.every((r) => r.deprecated === undefined), 'and the flag is absent rather than false');
  const written = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'rules.json'), 'utf8'));
  assert.strictEqual(written.rules.filter((r) => r.deprecated).length, 0, 'the written catalogue agrees');
}

// 2. A policy naming a deprecated rule warns, and names the replacement.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-deprecated-'));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ rules: { 'near-name': 'warn' } }, null, 2));
  // The shipped id is used, so the policy parses; the injected catalogue is the thing
  // that says this rule has been superseded.
  const injected = catalogue().map((entry) => (entry.id === 'near-name'
    ? { ...entry, deprecated: { replacement: 'look-alike', since: '13.6.0' } }
    : entry));
  const result = policy.lint({ root: dir, flags: {} }, injected);
  assert.strictEqual(result.exitCode, 1, 'a deprecated rule is a warning, not a pass');
  const line = result.checks.find((c) => c.id === 'rules');
  assert.strictEqual(line.status, 'warn', 'the rules line carries it: ' + JSON.stringify(line));
  assert.match(line.detail, /near-name is deprecated: use look-alike instead/, 'and names the replacement: ' + line.detail);
  fs.rmSync(dir, { recursive: true, force: true });
}

// 3. A policy naming a rule the catalogue does not have at all is refused where it is
//    read, which is the older promise this one extends.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-unknown-rule-'));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ rules: { 'not-a-rule': 'warn' } }, null, 2));
  const result = policy.lint({ root: dir, flags: {} });
  assert.strictEqual(result.exitCode, 2, 'an unknown rule id is a refusal: ' + JSON.stringify(result.checks));
  assert.match(result.errors[0], /not-a-rule/, 'and the id is named: ' + result.errors[0]);
  fs.rmSync(dir, { recursive: true, force: true });
}

// 4. A policy naming only current rules lints clean: the warning is about the id, not
//    about having a rules table.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-current-rule-'));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ rules: { 'near-name': 'warn' } }, null, 2));
  const result = policy.lint({ root: dir, flags: {} });
  assert.strictEqual(result.exitCode, 0, 'a current rule id lints clean: ' + JSON.stringify(result.checks));
  const line = result.checks.find((c) => c.id === 'rules');
  assert.match(line.detail, /near-name=warn/, 'and the line lists it');
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('rule-deprecation suite passed');

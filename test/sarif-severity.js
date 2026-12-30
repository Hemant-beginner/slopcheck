'use strict';
// 5.8.0: SARIF severity follows the finding's own level, so a rule a project raised
// to a block ranks as one - and every rule the tool knows appears in the metadata,
// because a rule that vanishes from it goes quiet without anyone deciding that.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildSarif, RULE_IDS } = require('../src/sarif.js');
const { RULES } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project(rc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-sarif-sev-'));
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'package.json'), path.join(dir, 'package.json'));
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'requirements.txt'), path.join(dir, 'requirements.txt'));
  if (rc) fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify(rc));
  return dir;
}

function sarifFor(dir, out) {
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--ci', '--sarif', out],
    { cwd: ROOT, encoding: 'utf8' });
  return { status: res.status, doc: JSON.parse(fs.readFileSync(out, 'utf8')) };
}

// 1. Every rule in the rule list is in the SARIF rule ids: a new rule cannot go
//    quiet just because somebody forgot a list.
{
  for (const id of Object.keys(RULES)) {
    assert.ok(RULE_IDS.includes(id), 'SARIF knows the rule ' + id);
  }
  assert.ok(RULE_IDS.includes('too-new') && RULE_IDS.includes('wrong-ecosystem'),
    'the rules added this block are there');
  console.log('  ok   every rule the tool knows is in the SARIF rule ids');
}

// 2. Each rule carries a security-severity a code-scanning reader can rank by.
{
  const dir = project(null);
  const out = path.join(dir, 'out.sarif');
  const { doc } = sarifFor(dir, out);
  const rules = doc.runs[0].tool.driver.rules;
  assert.ok(rules.length >= 2, 'the fixture produces rules');
  for (const rule of rules) {
    assert.ok(['error', 'warning', 'note'].includes(rule.defaultConfiguration.level));
    assert.match(rule.properties['security-severity'], /^[0-9]\.[0-9]$/);
  }
  const error = rules.find((r) => r.defaultConfiguration.level === 'error');
  assert.strictEqual(error.properties['security-severity'], '8.0');
  console.log('  ok   every rule carries a rankable security-severity');
}

// 3. A finding's severity follows the level it actually got: the policy can raise a
//    warning rule to a block, and the SARIF says error and 8.0.
{
  const raised = project({ rules: { 'near-name-two-edits': 'block', 'new-and-thin': 'block' } });
  const out = path.join(raised, 'raised.sarif');
  const { doc } = sarifFor(raised, out);
  for (const result of doc.runs[0].results) {
    assert.strictEqual(result.properties['security-severity'], '8.0', 'a block ranks 8.0 whatever its rule');
  }
  // And a project that turns a rule down to a warning gets 5.0 for that finding.
  const lowered = project({ rules: { 'not-on-registry': 'warn' } });
  const out2 = path.join(lowered, 'lowered.sarif');
  const { doc: doc2 } = sarifFor(lowered, out2);
  const loweredResult = doc2.runs[0].results.find((r) => r.ruleId === 'not-on-registry');
  assert.strictEqual(loweredResult.level, 'warning');
  assert.strictEqual(loweredResult.properties['security-severity'], '5.0');
  fs.rmSync(raised, { recursive: true, force: true });
  fs.rmSync(lowered, { recursive: true, force: true });
  console.log('  ok   a raised rule ranks as a block, and a lowered one as a warning');
}

// 4. The unit shape: a result with no policy takes its rule's default level.
{
  const doc = buildSarif({ version: '9.9.9', results: [
    { name: 'x', ecosystem: 'npm', verdict: 'warn', rule: 'too-new', reason: 'young',
      occurrences: [{ file: path.join(ROOT, 'package.json'), line: 1 }] }
  ] });
  assert.strictEqual(doc.runs[0].results[0].level, 'warning');
  assert.strictEqual(doc.runs[0].results[0].properties['security-severity'], '5.0');
  assert.ok(doc.runs[0].tool.driver.rules.some((r) => r.id === 'too-new'));
  console.log('  ok   a finding with no policy takes its rule\'s own level');
}

console.log('sarif-severity suite passed');

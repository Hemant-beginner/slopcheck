'use strict';
// SARIF and the annotations GitHub reads. No network.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildSarif, buildAnnotations } = require('../src/sarif.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const LEVELS = new Set(['none', 'note', 'warning', 'error']);

// The fields SARIF 2.1.0 requires for a run with results, checked directly.
function checkSarif(doc, { expectResults }) {
  assert.strictEqual(doc.version, '2.1.0', 'version must be 2.1.0');
  assert.ok(Array.isArray(doc.runs) && doc.runs.length === 1, 'exactly one run');
  const run_ = doc.runs[0];
  assert.strictEqual(run_.tool.driver.name, 'slopwright');
  assert.ok(/^\d+\.\d+\.\d+/.test(run_.tool.driver.version), 'driver version must look like semver');
  assert.ok(Array.isArray(run_.results), 'results must be an array');
  const ruleIds = new Set((run_.tool.driver.rules || []).map((r) => r.id));
  for (const rule of run_.tool.driver.rules || []) {
    assert.ok(rule.shortDescription && rule.shortDescription.text, 'rule ' + rule.id + ' needs a description');
    assert.ok(LEVELS.has(rule.defaultConfiguration.level), 'rule ' + rule.id + ' needs a valid level');
  }
  for (const result of run_.results) {
    assert.ok(result.ruleId, 'every result needs a ruleId');
    assert.ok(ruleIds.has(result.ruleId), 'ruleId ' + result.ruleId + ' must exist in driver.rules');
    assert.ok(LEVELS.has(result.level), 'level must be one of none/note/warning/error');
    assert.ok(result.message && result.message.text, 'every result needs a message');
    assert.ok(Array.isArray(result.locations) && result.locations.length >= 1, 'every result needs a location');
    const physical = result.locations[0].physicalLocation;
    assert.ok(physical.artifactLocation.uri, 'a location needs a uri');
    assert.ok(!physical.artifactLocation.uri.startsWith('/'), 'the uri must be relative: ' + physical.artifactLocation.uri);
    assert.ok(!physical.artifactLocation.uri.includes('\\'), 'the uri must use forward slashes');
    assert.ok(Number.isInteger(physical.region.startLine) && physical.region.startLine >= 1, 'startLine must be >= 1');
  }
  if (expectResults === 0) assert.strictEqual(run_.results.length, 0, 'a clean scan writes no findings');
  else assert.ok(run_.results.length >= expectResults, 'expected at least ' + expectResults + ' findings');
}

// 1. A blocked project: findings with rule, level, file and line.
{
  const res = run(['check', 'demo-app', '--offline', '--cache', CACHE, '--ci', '--sarif', '/tmp/slopwright-test.sarif']);
  assert.strictEqual(res.status, 1, 'the demo app should block, got ' + res.status);
  const doc = JSON.parse(fs.readFileSync('/tmp/slopwright-test.sarif', 'utf8'));
  checkSarif(doc, { expectResults: 4 });
  const rules = doc.runs[0].tool.driver.rules.map((r) => r.id).sort();
  assert.deepStrictEqual(rules, ['not-on-registry', 'security-holding'],
    'the demo app has two kinds of finding: names held by npm, and names not on a registry');
  console.log('  ok   SARIF has the required shape, rules and locations');
}

// 2. A clean project writes a valid SARIF with no findings.
{
  const res = run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--ci', '--sarif', '/tmp/slopwright-clean.sarif']);
  assert.strictEqual(res.status, 0, 'the clean fixture should pass, got ' + res.status);
  checkSarif(JSON.parse(fs.readFileSync('/tmp/slopwright-clean.sarif', 'utf8')), { expectResults: 0 });
  console.log('  ok   a clean scan writes an empty, valid SARIF');
}

// 3. Annotations carry the file and line GitHub needs.
{
  const res = run(['check', 'demo-app', '--offline', '--cache', CACHE, '--ci', '--github-annotations']);
  const sarif = JSON.parse(fs.readFileSync('/tmp/slopwright-test.sarif', 'utf8'));
  const findings = sarif.runs[0].results.length;
  const lines = res.stdout.split('\n').filter((l) => l.startsWith('::'));
  assert.strictEqual(lines.length, findings, 'one annotation per finding, got ' + lines.length + ' for ' + findings);
  assert.ok(lines.every((l) => /^::error file=[^,]+,line=\d+,title=slopwright::/.test(l)), 'annotation format: ' + lines[0]);
  assert.ok(lines.some((l) => /lodahs/.test(l)), 'the blocked name should be named');
  console.log('  ok   annotations are well formed');
}

// 4. The JSON file the action reads carries what it needs.
{
  const file = path.join(os.tmpdir(), 'slopwright-action.json');
  run(['check', 'demo-app', '--offline', '--cache', CACHE, '--ci', '--json-file', file]);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const blocked = doc.packages.filter((p) => p.verdict === 'block');
  assert.strictEqual(doc.summary.blocked, blocked.length, 'the summary and the rows must agree');
  assert.ok(blocked.length >= 2, 'the demo app should block at least two names, got ' + blocked.length);
  assert.ok(doc.packages.every((p) => p.rule), 'every package should carry a rule id');
  console.log('  ok   the JSON report carries the counts and rules');
}

// 5. buildSarif is honest: an ok result produces no finding.
{
  const doc = buildSarif({ version: '9.9.9', results: [
    { name: 'express', ecosystem: 'npm', verdict: 'ok', rule: 'clean', reason: 'real', occurrences: [{ file: 'a.js', line: 1 }] }
  ] });
  assert.strictEqual(doc.runs[0].results.length, 0);
  assert.strictEqual(doc.runs[0].tool.driver.version, '9.9.9');
  assert.strictEqual(buildAnnotations([{ name: 'x', verdict: 'ok', occurrences: [] }]).length, 0);
  console.log('  ok   a passing name never becomes a finding');
}

console.log('  sarif suite passed');

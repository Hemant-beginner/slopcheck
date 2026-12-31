'use strict';
// 18.9.0: the export an auditor reads. Every finding in the run is in the file, with the
// evidence behind it and the decision that applied - including "none" - plus the rules in
// force and the version of the tool that judged them.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const auditExport = require('../src/auditexport.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-audit-'));
fs.cpSync(path.join(ROOT, 'fixtures', 'before'), dir, { recursive: true });
fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({
  ignore: [{ name: 'lodahs', reason: 'internal fork, reviewed 2026-12-01', until: '2099-01-01', owner: 'hemant' }]
}, null, 2) + '\n');
const out = path.join(dir, 'audit.json');

// 1. The export is written, and it carries the tool, the counts and the rules in force.
{
  const res = run(['audit-export', dir, '--offline', '--cache', CACHE, '--out', out]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.strictEqual(doc.tool.name, 'slopwright');
  assert.strictEqual(doc.tool.version, require('../package.json').version);
  assert.ok(doc.rules.length > 10, 'the rules in force are listed');
  assert.ok(doc.rules.every((rule) => rule.id), 'every rule has an id');
  assert.strictEqual(doc.counts.blocked, 1, 'the waived name is not counted as blocked');
  console.log('  ok   the export carries the tool, the counts and the rules in force');
}

// 2. Every finding in the report is in the export with evidence and a decision.
{
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  const report = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json']).stdout);
  const exported = new Map(doc.findings.map((f) => [f.ecosystem + ':' + f.name, f]));
  for (const pkg of report.packages) {
    const finding = exported.get(pkg.ecosystem + ':' + pkg.name);
    assert.ok(finding, 'missing from the export: ' + pkg.name);
    assert.ok(finding.evidence, 'no evidence for ' + pkg.name);
    assert.ok(finding.decision, 'no decision for ' + pkg.name);
    assert.ok(['none', 'waiver', 'baseline'].includes(finding.decision.kind), 'unexpected decision kind');
  }
  const coverage = auditExport.audit(doc, report.packages);
  assert.deepStrictEqual(coverage.problems, []);
  console.log('  ok   every finding in the report is exported with its evidence and a decision');
}

// 3. The decision says where it came from and why, and an unwaived finding says "none"
// rather than leaving the field out.
{
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  const waived = doc.findings.find((f) => f.name === 'lodahs');
  assert.ok(waived, 'a name a decision silences is exported too, so the file says what was accepted');
  assert.strictEqual(waived.verdict, 'accepted');
  assert.strictEqual(waived.decision.kind, 'waiver');
  assert.match(waived.decision.where, /\.slopwrightrc\.json:\d+/);
  assert.strictEqual(waived.decision.reason, 'internal fork, reviewed 2026-12-01');
  assert.strictEqual(waived.decision.until, '2099-01-01');
  assert.strictEqual(waived.decision.owner, 'hemant');
  const plain = doc.findings.find((f) => f.name === 'reqeusts');
  assert.strictEqual(plain.decision.kind, 'none', 'a finding with no decision says none');
  assert.strictEqual(plain.decision.where, null);
  console.log('  ok   a decision is exported with its file, line, reason and owner; none is explicit');
}

// 4. A report with a finding the export does not carry is a failure, not a smaller file.
{
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  const result = auditExport.audit(doc, [{ name: 'not-in-the-export', ecosystem: 'npm' }]);
  assert.strictEqual(result.ok, false);
  assert.match(result.problems[0], /missing from the export: npm:not-in-the-export/);
  console.log('  ok   a finding the export does not carry is caught, not passed over');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('audit-export suite passed');

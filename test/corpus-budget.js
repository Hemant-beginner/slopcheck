'use strict';
// 17.0.0: the false-positive budget. No rule may fire on the shipped real projects
// without a written justification, and the justification lives in a checked-in table.
// A new finding fails the suite until somebody writes down why it is right, which is
// the difference between a rule that was measured and one that merely passed.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const rules = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'fixtures', 'corpus-budget.json');
const NAMES = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', 'corpus-names.json'), 'utf8'));
const BUDGET = JSON.parse(fs.readFileSync(FILE, 'utf8'));

// The answer every corpus name really has, the same one the corpus test uses.
function realPackage() {
  return {
    status: 200,
    body: {
      description: 'a real package', latest: '1.0.0', versions: ['1.0.0'], versionCount: 20,
      maintainers: [{}, {}], created: '2016-01-01T00:00:00Z', firstUpload: '2016-01-01T00:00:00Z',
      fileCount: 20, hasProjectUrls: true, repository: true, hasInstallScript: false
    },
    downloads: { weekly: 120000 }
  };
}

const JUDGE = {
  npm: rules.judgeNpm, pypi: rules.judgePypi, cargo: rules.judgeCargo, go: rules.judgeGo,
  rubygems: rules.judgeRubygems, packagist: rules.judgePackagist, maven: rules.judgeMaven,
  nuget: rules.judgeNuget, pub: rules.judgePub, hex: rules.judgeHex, swift: rules.judgeSwift,
  cocoapods: rules.judgeCocoapods, hackage: rules.judgeHackage, julia: rules.judgeJulia,
  conda: rules.judgeConda, cran: rules.judgeCran
};

function read(file) { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', file), 'utf8')); }
const LISTS = {};
function context(ecosystem) {
  if (LISTS[ecosystem]) return LISTS[ecosystem];
  let ctx = { popular: [], topNames: new Set() };
  if (ecosystem === 'npm') { const d = read('top-npm.json'); ctx = { popular: d.packages, topNames: new Set(d.packages.map((p) => p.name)) }; }
  else if (ecosystem === 'pypi') { const d = read('top-pypi.json'); ctx = { popular: d.names.map((n, i) => ({ name: n, weekly: 0, rank: i })), topNames: new Set(d.names.map((n) => n.toLowerCase().replace(/[._-]+/g, '-'))) }; }
  else if (ecosystem === 'cargo') { const c = read('top-crates.json').crates || []; ctx = { popular: c.map((x) => ({ name: x.name, weekly: x.downloads || 0 })), topNames: new Set(c.map((x) => x.name)) }; }
  else if (ecosystem === 'rubygems') { const g = read('top-rubygems.json').gems || []; ctx = { popular: g.map((n) => ({ name: n, weekly: 0 })), topNames: new Set(g) }; }
  LISTS[ecosystem] = ctx;
  return ctx;
}

// Every finding the corpus produces, as a key the budget table can carry.
function findings(extra = null) {
  const out = [];
  for (const project of NAMES.projects) {
    for (const entry of project.names) {
      const judge = JUDGE[entry.ecosystem];
      if (!judge) continue;
      const result = judge(entry.name, realPackage(), context(entry.ecosystem));
      if (result && (result.verdict === 'block' || result.verdict === 'warn')) {
        out.push({ project: project.project, name: entry.name, ecosystem: entry.ecosystem, rule: result.rule, reason: result.reason });
      }
      if (extra) {
        const noise = extra(entry);
        if (noise) out.push({ project: project.project, name: entry.name, ecosystem: entry.ecosystem, rule: noise, reason: 'injected' });
      }
    }
  }
  return out;
}

function key(finding) { return finding.ecosystem + ':' + finding.name + ':' + finding.rule; }

// The budget check: a finding with no entry in the table fails, and says what to write.
function budget(findingsList, table) {
  const justified = new Set((table.findings || []).map(key));
  const missing = findingsList.filter((f) => !justified.has(key(f)));
  const unused = (table.findings || []).filter((f) => !findingsList.some((x) => key(x) === key(f)));
  return { missing, unused };
}

// 1. The table is well formed: a finding, and a sentence a reviewer can argue with.
{
  assert.match(BUDGET.generated, /^\d{4}-\d{2}-\d{2}$/, 'the table says when it was written');
  assert.ok(BUDGET.note && BUDGET.note.length > 80, 'and what it is for');
  for (const entry of BUDGET.findings) {
    assert.ok(entry.name && entry.ecosystem && entry.rule, 'every entry names a finding: ' + JSON.stringify(entry));
    assert.ok(entry.why && entry.why.trim().length >= 30, 'and carries a written justification: ' + key(entry));
  }
  console.log('  ok   the budget table is well formed, ' + BUDGET.findings.length + ' entr(ies)');
}

// 2. Every finding on a real name is in the table. Today that means none, and the
// check is the same either way.
{
  const produced = findings();
  const { missing, unused } = budget(produced, BUDGET);
  assert.deepStrictEqual(missing.map(key), [], 'a rule fires on a real name with no justification in fixtures/corpus-budget.json:\n  ' +
    missing.map((f) => key(f) + ' - ' + f.reason).join('\n  '));
  assert.deepStrictEqual(unused.map(key), [], 'the table justifies a finding the corpus no longer produces:\n  ' + unused.map(key).join('\n  '));
  console.log('  ok   every finding on a real name carries a written justification');
}

// 3. The check has teeth: a new finding - here, an injected noisy rule - fails until
// it is justified in the table.
{
  const noisy = findings(() => 'noisy-rule');
  assert.ok(noisy.length > 0, 'the injection must produce findings');
  const { missing } = budget(noisy, BUDGET);
  assert.ok(missing.length > 0, 'a finding with no entry must be reported missing');
  const allowed = budget(noisy, { findings: noisy.map((f) => ({ ...f, why: 'injected on purpose, and justified in the same breath' })) });
  assert.deepStrictEqual(allowed.missing, [], 'and an entry in the table clears it');
  console.log('  ok   a new finding fails the budget until it is written down and justified');
}

// 4. The corpus command itself runs inside the suite, so the budget is checked against
// a real scan and not only against these direct calls.
{
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(/node test\/corpus-command\.js/.test(pkg.scripts.test), 'the corpus command is in the suite');
  const res = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'slopwright.js'), 'corpus', '--json'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.falsePositives, 0, 'the corpus run reports no false positive: ' + res.stdout);
  console.log('  ok   the corpus runs inside the suite, and the budget agrees with it');
}

console.log('corpus-budget suite passed');

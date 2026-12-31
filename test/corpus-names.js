'use strict';
// 16.8.0: the corpus name lists are a fixture of their own. Every name in the shipped
// real projects is a name somebody actually depends on, so a rule that fires on one is
// the tool being wrong. This measures the rules against those names directly, before a
// change ships, instead of waiting for the scan to notice.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const rules = require('../src/rules.js');
const { build, FILE } = require('../scripts/corpus-names.js');

const DOC = JSON.parse(fs.readFileSync(FILE, 'utf8'));

// The answer every one of these names actually has: a real package, published years ago,
// with an audience. Anything a rule says against that is a false positive.
function realPackage() {
  return {
    status: 200,
    body: {
      description: 'a real package', latest: '1.0.0', versions: ['1.0.0'], versionCount: 20,
      maintainers: [{}, {}], created: '2016-01-01T00:00:00Z', firstUpload: '2016-01-01T00:00:00Z',
      fileCount: 20, hasProjectUrls: true, repository: true, hasInstallScript: false
    },
    // Just above the line that makes an audience an audience, so a rule change that
    // moves that line is caught here rather than in somebody's repository.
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

// The popular lists the tool ships, read the way the scanner reads them.
const DATA_DIR = path.join(__dirname, '..', 'data');
const read = (f) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8'));

function context(ecosystem) {
  const cache = context.cache || (context.cache = {});
  if (cache[ecosystem]) return cache[ecosystem];
  let ctx = { popular: [], topNames: new Set(), resolved: null };
  if (ecosystem === 'npm') {
    const npm = read('top-npm.json');
    ctx = { popular: npm.packages, topNames: new Set(npm.packages.map((p) => p.name)), resolved: null };
  } else if (ecosystem === 'pypi') {
    const pypi = read('top-pypi.json');
    ctx = { popular: pypi.names.map((name, i) => ({ name, weekly: 0, rank: i })),
      topNames: new Set(pypi.names.map((n) => n.toLowerCase().replace(/[._-]+/g, '-'))), resolved: null };
  } else if (ecosystem === 'cargo') {
    const crates = read('top-crates.json').crates || [];
    ctx = { popular: crates.map((c) => ({ name: c.name, weekly: c.downloads || 0 })), topNames: new Set(crates.map((c) => c.name)), resolved: null };
  } else if (ecosystem === 'rubygems') {
    const gems = read('top-rubygems.json').gems || [];
    ctx = { popular: gems.map((name) => ({ name, weekly: 0 })), topNames: new Set(gems), resolved: null };
  } else if (ecosystem === 'packagist') {
    const names = read('top-packagist.json').packages || [];
    ctx = { popular: names.map((name) => ({ name, weekly: 0 })), topNames: new Set(names.map((n) => n.toLowerCase())), resolved: null };
  } else if (ecosystem === 'maven') {
    const names = read('top-maven.json').artifacts || [];
    ctx = { popular: names.map((name) => ({ name, weekly: 0 })), topNames: new Set(names), resolved: null };
  } else if (ecosystem === 'nuget') {
    const names = read('top-nuget.json').packages || [];
    ctx = { popular: names.map((p) => ({ name: p.name, weekly: p.downloads || 0 })), topNames: new Set(names.map((p) => p.name.toLowerCase())), resolved: null };
  } else if (ecosystem === 'pub') {
    const names = read('top-pub.json').packages || [];
    ctx = { popular: names.map((p) => ({ name: p.name, weekly: p.likes || 0 })), topNames: new Set(names.map((p) => p.name.toLowerCase())), resolved: null };
  } else if (ecosystem === 'hex') {
    const names = read('top-hex.json').packages || [];
    ctx = { popular: names.map((p) => ({ name: p.name, weekly: p.downloads || 0 })), topNames: new Set(names.map((p) => p.name.toLowerCase())), resolved: null };
  }
  cache[ecosystem] = ctx;
  return ctx;
}

// The measurement: every name, with the answer it really has, through the rule that owns
// its ecosystem. `extra` is where a deliberately noisy rule is added by the check below.
function measure(doc, extra = null) {
  const findings = [];
  for (const project of doc.projects) {
    for (const entry of project.names) {
      const judge = JUDGE[entry.ecosystem];
      if (!judge) continue;
      const result = judge(entry.name, realPackage(), context(entry.ecosystem));
      if (result && (result.verdict === 'block' || result.verdict === 'warn')) {
        findings.push(project.project + ': ' + entry.ecosystem + ':' + entry.name + ' - ' + result.rule + ' - ' + result.reason);
      }
      if (extra) {
        const noise = extra(entry);
        if (noise) findings.push(project.project + ': ' + entry.ecosystem + ':' + entry.name + ' - ' + noise);
      }
    }
  }
  return findings;
}

// 1. The fixture is the names the projects actually carry: regenerating it changes nothing.
{
  const fresh = build();
  assert.deepStrictEqual(fresh.projects, DOC.projects,
    'fixtures/corpus-names.json is out of date: run node scripts/corpus-names.js');
  const total = DOC.projects.reduce((n, p) => n + p.names.length, 0);
  assert.ok(DOC.projects.length >= 9, 'at least nine real projects, as the plan says: ' + DOC.projects.length);
  assert.ok(total >= 60, 'and their names: ' + total);
  console.log('  ok   the fixture is the names the ' + DOC.projects.length + ' projects carry, ' + total + ' in all');
}

// 2. No rule fires on a real name that has the answer a real name has.
{
  const findings = measure(DOC);
  assert.deepStrictEqual(findings, [], 'a rule fires on a real project name:\n  ' + findings.join('\n  '));
  console.log('  ok   no rule fires on a name from the real projects');
}

// 3. The measurement has teeth: a deliberately noisy rule fails it, which is what a rule
// change that fires on a real name would do.
{
  const noisy = measure(DOC, (entry) => (entry.name.includes('e') ? 'noisy-rule - fires on anything with an e' : null));
  assert.ok(noisy.length > 0, 'a noisy rule must be caught by this measurement');
  assert.ok(noisy.length > 20, 'and caught on many names, not one: ' + noisy.length);
  console.log('  ok   a deliberately noisy rule fails the measurement (' + noisy.length + ' findings)');
}

console.log('corpus-names suite passed');

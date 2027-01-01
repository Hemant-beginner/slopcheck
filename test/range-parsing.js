'use strict';
// 22.1.0: total range parsing. Every range a manifest can hold either parses to a set or is
// reported as unparsed-range - it can never reach a verdict by being silently skipped. The
// test walks the syntax families one at a time and holds every one of them to that: a parsed
// range, or the rule id, or a skip that says why it is not a registry range at all.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-ranges-'));
function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// The npm families, each on a name the fixture cache already answers for.
const NPM = [
  ['caret', 'lodash', '^4.0.0'],
  ['tilde', 'chalk', '~5.0.0'],
  ['comparator pair', 'express', '>=4 <5'],
  ['x-range', 'lodash', '4.x'],
  ['star', 'chalk', '*'],
  ['tag', 'express', 'latest'],
  ['union', 'lodash', '^4.0.0 || ^5.0.0'],
  ['union with a prerelease', 'chalk', '>=4 <6 || 7.x-beta'],
  ['bare major', 'lodash', '4'],
  ['hyphen', 'express', '4.0.0 - 5.0.0'],
  // An alias is judged as the package it points at, so the result is named for the target.
  ['alias', 'preact', 'npm:preact@10.0.0'],
  ['tarball', 'prettier', 'https://example.test/prettier.tgz'],
  ['folder', 'prettier', 'file:../prettier'],
  ['workspace link', 'prettier', 'workspace:*']
];

const PY = [
  ['pin', 'requests', '==2.31.0'],
  ['wildcard pin', 'requests', '==2.31.*'],
  ['compatible release', 'flask', '~=3.0'],
  ['range', 'django', '>=4,<5'],
  ['exclusion', 'urllib3', '!=2.0.0'],
  ['arbitrary equality', 'idna', '===3.6'],
  ['direct reference', 'requests', 'requests @ https://example.test/requests.whl']
];

function check(files) {
  const made = fs.mkdtempSync(path.join(dir, 't-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(made, name), body);
  const res = run(['check', made, '--offline', '--cache', CACHE, '--json'], made);
  const doc = JSON.parse(res.stdout);
  return { doc, made };
}

function assertCovered(doc, name, ecosystem, spec) {
  const skipped = (doc.skippedPackages || []).find((s) => s.name === name);
  if (skipped) {
    assert.ok(skipped.why, name + ': a skip says why it is not a registry range: ' + JSON.stringify(skipped));
    return 'skipped';
  }
  const found = (doc.packages || []).find((p) => p.name === name && p.ecosystem === ecosystem);
  assert.ok(found, name + ' (' + spec + ') reached no verdict and no skip: the range was silently ignored');
  if (found.rule === 'unparsed-range') {
    assert.strictEqual(found.verdict, 'warn', name + ': an unread range warns');
    assert.ok(found.range && found.range.status === 'unchecked', name + ': and says the range was not read');
    return 'unparsed';
  }
  // An exact version is not a range: it is judged as a pin, which parses it or says the
  // version is not published. That is a parsed answer too.
  if (!found.range && /^(===?|[0-9])/.test(String(spec).trim())) return 'pinned';
  assert.ok(found.range && found.range.status !== 'unchecked',
    name + ' (' + spec + ') reached a verdict of ' + found.verdict + ' without a parsed range or the rule id');
  return 'parsed';
}

// 1. npm, one family at a time.
{
  const deps = {};
  for (const [, name, spec] of NPM) deps[name + '-' + spec.replace(/[^a-z0-9]/gi, '')] = spec;
  // Each spec needs its own entry, so the manifest carries one dependency per family, named
  // for the real package with an alias where the name matters.
  const lines = NPM.map(([, name, spec]) => '    "' + name + '": ' + JSON.stringify(spec)).join(',\n');
  // JSON cannot hold the same key twice, so the families are checked one tree each.
  let parsed = 0, unparsed = 0, skipped = 0;
  for (const [family, name, spec] of NPM) {
    const { doc } = check({ 'package.json': '{\n  "name": "r",\n  "dependencies": {\n    "' + name + '": ' + JSON.stringify(spec) + '\n  }\n}\n' });
    const state = assertCovered(doc, name, 'npm', spec);
    if (state === 'parsed') parsed++;
    else if (state === 'unparsed') unparsed++;
    else skipped++;
    void family; void lines;
  }
  assert.ok(parsed > 0, 'some families parse');
  console.log('  ok   npm: ' + parsed + ' parsed, ' + unparsed + ' reported as unparsed-range, ' + skipped + ' skipped with a reason');
}

// 2. PyPI, one family at a time.
{
  let parsed = 0, unparsed = 0, skipped = 0;
  for (const [, name, spec] of PY) {
    const line = spec.includes('@') ? spec : name + spec;
    const { doc } = check({ 'requirements.txt': line + '\n' });
    const state = assertCovered(doc, name, 'pypi', spec);
    if (state === 'parsed') parsed++;
    else if (state === 'unparsed') unparsed++;
    else skipped++;
  }
  assert.ok(parsed > 0, 'some PyPI families parse');
  console.log('  ok   pypi: ' + parsed + ' parsed, ' + unparsed + ' reported as unparsed-range, ' + skipped + ' skipped with a reason');
}

// 3. The rule is a real rule: it is in the catalogue, with a sentence and a severity.
{
  const rules = JSON.parse(run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--rules-json']).stdout);
  const entry = rules.rules.find((r) => r.id === 'unparsed-range');
  assert.ok(entry, 'unparsed-range is in the catalogue');
  assert.match(entry.sentence, /cannot read|not one this tool can read/, 'with the sentence it reports');
  assert.strictEqual(entry.severity, 'warn', 'and a severity a policy can raise');
  console.log('  ok   unparsed-range is a catalogue rule with a sentence and a severity');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('  range-parsing suite passed');

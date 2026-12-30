'use strict';
// 14.5.0: JUnit per rule. A CI that trends the per-finding view trends file names, which
// change with every refactor; this view trends rules, which do not. Two runs of the same
// tree must produce the same class names and the same case names, or the trend is noise.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { catalogue } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function cases(xml) {
  return [...xml.matchAll(/<testcase classname="([^"]+)" name="([^"]+)"/g)].map((m) => ({ classname: m[1], name: m[2] }));
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-junit-rules-'));
const first = path.join(dir, 'a.xml');
const second = path.join(dir, 'b.xml');

// 1. One case per rule in the catalogue, and the same set of cases on a second run.
{
  const a = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--junit-rules', first]);
  const b = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--junit-rules', second]);
  assert.strictEqual(a.status, 1, a.stdout + a.stderr);
  const xmlA = fs.readFileSync(first, 'utf8');
  const xmlB = fs.readFileSync(second, 'utf8');
  assert.deepStrictEqual(cases(xmlA), cases(xmlB), 'two runs of the same tree produce the same cases');

  const listed = cases(xmlA);
  assert.strictEqual(listed.length, catalogue().length, 'one case per rule in the catalogue');
  assert.deepStrictEqual(listed.map((c) => c.name).sort(), catalogue().map((r) => r.id).sort(), 'and the names are the rule ids');
  assert.ok(listed.every((c) => c.classname === 'slopwright.rules'), 'with one stable class name');
}

// 2. A rule that fired is a failing case that names the names; a rule that did not is a
//    passing case that is still there.
{
  const xml = fs.readFileSync(first, 'utf8');
  const notOnRegistry = /<testcase classname="slopwright.rules" name="not-on-registry" time="0">\s*<failure type="rule" message="([^"]+)"/.exec(xml);
  assert.ok(notOnRegistry, 'the rule that fired has a failure element:\n' + xml);
  assert.match(notOnRegistry[1], /1 name\(s\): reqeusts \(pypi\)/, 'and the message names the name: ' + notOnRegistry[1]);
  assert.match(xml, /<testcase classname="slopwright.rules" name="archived-package" time="0"\/>/, 'a rule that did not fire is a passing case');
}

// 3. The counts agree with the document: two rules fired, and the suites say so.
{
  const xml = fs.readFileSync(first, 'utf8');
  const failing = (xml.match(/<failure type="rule"/g) || []).length;
  assert.strictEqual(failing, 2, 'two rules fired on this fixture');
  assert.match(xml, new RegExp('tests="' + catalogue().length + '" failures="2"'), 'the suite counts what it wrote:\n' + xml.split('\n')[1]);
}

// 4. The per-finding view is still written beside it, unchanged, and asking for both is
//    two files rather than one document with two shapes.
{
  const both = path.join(dir, 'findings.xml');
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--junit', both, '--junit-rules', second]);
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  assert.ok(fs.existsSync(both), 'the per-finding document is written');
  assert.match(fs.readFileSync(both, 'utf8'), /classname="slopwright\.npm"/, 'and it still keys by ecosystem');
  assert.match(fs.readFileSync(second, 'utf8'), /classname="slopwright\.rules"/, 'while the per-rule one keys by rules');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('junit-rules suite passed');

'use strict';
const assert = require('assert');
const path = require('path');
const { distance, nearest } = require('../src/distance.js');
const { extract, packageNameFromSpecifier } = require('../src/extract.js');
const { judgeNpm, judgePypi } = require('../src/rules.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (err) { console.log('  FAIL ' + name + '\n       ' + err.message); process.exitCode = 1; }
}

test('one keystroke: swap two letters', () => {
  assert.strictEqual(distance('lodahs', 'lodash'), 1);
  assert.strictEqual(distance('reqeusts', 'requests'), 1);
});

test('two edits are two', () => {
  assert.strictEqual(distance('exprss', 'express'), 1);
  assert.strictEqual(distance('exprs', 'express'), 2);
});

test('separators are ignored', () => {
  assert.strictEqual(distance('cross_env', 'crossenv'), 1);
});

test('nearest picks the popular name', () => {
  const near = nearest('lodahs', [{ name: 'lodash', weekly: 190000000 }, { name: 'lodash.merge', weekly: 1000 }]);
  assert.strictEqual(near.name, 'lodash');
  assert.strictEqual(near.distance, 1);
});

test('specifier to package name', () => {
  assert.strictEqual(packageNameFromSpecifier('lodash/fp'), 'lodash');
  assert.strictEqual(packageNameFromSpecifier('@scope/pkg/sub'), '@scope/pkg');
  assert.strictEqual(packageNameFromSpecifier('./local'), null);
  assert.strictEqual(packageNameFromSpecifier('node:fs'), null);
});

test('extract finds the planted names', () => {
  const scan = extract(path.join(__dirname, '..', 'fixtures', 'before'));
  const names = scan.packages.map((p) => p.ecosystem + ':' + p.name).sort();
  assert.deepStrictEqual(names, ['npm:express', 'npm:lodahs', 'pypi:reqeusts', 'pypi:requests']);
});

test('extract keeps line numbers', () => {
  const scan = extract(path.join(__dirname, '..', 'fixtures', 'before'));
  const lodahs = scan.packages.find((p) => p.name === 'lodahs');
  const lines = lodahs.occurrences.map((o) => o.file.split(/[\\/]/).pop() + ':' + o.line);
  assert.ok(lines.includes('app.js:2'), 'expected app.js:2 in ' + lines.join(', '));
  assert.ok(lines.includes('package.json:7'), 'expected package.json:7 in ' + lines.join(', '));
});

test('clean fixture has nothing fake', () => {
  const scan = extract(path.join(__dirname, '..', 'fixtures', 'clean'));
  const names = scan.packages.map((p) => p.name).sort();
  assert.deepStrictEqual(names, ['express', 'lodash', 'requests']);
});

const popular = [{ name: 'lodash', weekly: 190552547 }];
const top = new Set(['lodash', 'express']);

test('missing npm package blocks with a suggestion', () => {
  const v = judgeNpm('lodahs', { status: 404, body: null }, { popular, topNames: top });
  assert.strictEqual(v.verdict, 'block');
  assert.match(v.reason, /did you mean lodash/);
});

test('npm security holding package blocks', () => {
  const v = judgeNpm('lodahs', { status: 200, body: { description: 'security holding package', latest: '0.0.1-security', maintainers: ['x'], created: '2019-11-25T00:00:00Z' } }, { popular, topNames: top });
  assert.strictEqual(v.verdict, 'block');
});

test('popular package passes', () => {
  const v = judgeNpm('express', { status: 200, body: { description: 'web framework', latest: '4.19.2', maintainers: ['a'], created: '2010-01-01T00:00:00Z' } }, { popular, topNames: top });
  assert.strictEqual(v.verdict, 'ok');
});

test('brand new single-maintainer package warns', () => {
  const v = judgeNpm('some-new-thing', { status: 200, body: { description: 'x', latest: '1.0.0', maintainers: ['a'], created: new Date().toISOString() }, downloads: { weekly: 12 } }, { popular, topNames: top });
  assert.strictEqual(v.verdict, 'warn');
});

test('missing pypi package blocks with a suggestion', () => {
  const v = judgePypi('reqeusts', { status: 404, body: null }, { popular: [{ name: 'requests', weekly: 0 }], topNames: new Set(['requests']) });
  assert.strictEqual(v.verdict, 'block');
  assert.match(v.reason, /did you mean requests/);
});

test('unknown when offline with no cache', () => {
  const v = judgeNpm('anything', null, { popular, topNames: top });
  assert.strictEqual(v.verdict, 'unknown');
});

console.log('\n' + passed + ' checks passed');

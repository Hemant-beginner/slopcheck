'use strict';
// 20.1.0: the import that never got declared. A manifest reader answers a narrower question
// than people think it answered, so the imports are read too - tolerantly, as a lexer, over
// JS, TS and JSX, including the dynamic form.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const imports = require('../src/imports.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The lexer classifies a specifier four ways, and only one of them can be undeclared.
{
  assert.strictEqual(imports.classify('./helper'), 'relative');
  assert.strictEqual(imports.classify('../up'), 'relative');
  assert.strictEqual(imports.classify('node:fs'), 'builtin');
  assert.strictEqual(imports.classify('fs'), 'builtin');
  assert.strictEqual(imports.classify('@/lib'), 'alias');
  assert.strictEqual(imports.classify('@components/helper', new Set(['@components'])), 'alias');
  assert.strictEqual(imports.classify('lodash'), 'package');
  assert.strictEqual(imports.classify('@scope/name/deep'), 'package');
  assert.strictEqual(imports.packageOf('@scope/name/deep'), '@scope/name');
  assert.strictEqual(imports.packageOf('lodash/fp'), 'lodash');
  console.log('  ok   relative, builtin, alias and package are told apart');
}

// 2. Comments are not imports, and the four statement shapes are.
{
  const text = [
    "// require('commented-out')",
    "/* import x from 'also-commented' */",
    "const a = require('real-a');",
    "import b from 'real-b';",
    "import 'real-c';",
    "export { d } from 'real-d';",
    "const e = await import('real-e');"
  ].join('\n');
  const found = imports.specifiersIn(text).map((entry) => entry.specifier).sort();
  assert.deepStrictEqual(found, ['real-a', 'real-b', 'real-c', 'real-d', 'real-e']);
  console.log('  ok   a comment is not an import, and every statement shape is read');
}

// 3. On the fixture: JSX, a dynamic import and a plain require are found; the declared name,
// the builtin, the relative path and the tsconfig alias are not reported.
{
  const doc = JSON.parse(run(['check', 'fixtures/undeclared', '--offline', '--cache', CACHE, '--json']).stdout);
  const undeclared = doc.packages.filter((pkg) => pkg.rule === 'undeclared-import').map((pkg) => pkg.name).sort();
  assert.deepStrictEqual(undeclared, ['left-pad', 'lodash', 'react']);
  for (const name of ['express', 'path', 'helper', '@components/helper']) {
    assert.ok(!undeclared.includes(name), name + ' should not be reported as undeclared');
  }
  const leftPad = doc.packages.find((pkg) => pkg.name === 'left-pad');
  assert.strictEqual(leftPad.verdict, 'warn', 'an undeclared import warns rather than blocking the build');
  assert.match(leftPad.reason, /src\/app\.js:7 and declared in no manifest/);
  console.log('  ok   JSX, a dynamic import and a require are found; declared names, builtins, relatives and aliases are not');
}

// 4. One name is one row, even when the registry judged it too.
{
  const doc = JSON.parse(run(['check', 'fixtures/undeclared', '--offline', '--cache', CACHE, '--json']).stdout);
  for (const name of ['left-pad', 'lodash', 'react']) {
    const rows = doc.packages.filter((pkg) => pkg.name === name);
    assert.strictEqual(rows.length, 1, name + ' appears in ' + rows.length + ' rows');
  }
  console.log('  ok   one name is one row, whatever else judged it');
}

// 5. --no-imports is the way out, and it leaves the registry verdicts alone.
{
  const doc = JSON.parse(run(['check', 'fixtures/undeclared', '--offline', '--cache', CACHE, '--json', '--no-imports']).stdout);
  assert.deepStrictEqual(doc.packages.filter((pkg) => pkg.rule === 'undeclared-import'), []);
  assert.ok(doc.packages.some((pkg) => pkg.name === 'express' && pkg.verdict === 'ok'), 'the declared name is still judged');
  console.log('  ok   --no-imports turns the rule off and leaves the rest of the scan as it was');
}

console.log('undeclared-imports suite passed');

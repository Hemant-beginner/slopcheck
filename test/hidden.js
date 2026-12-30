'use strict';
// 1.11.0: a name only gets checked if the line it sits on is read. These are the
// places a dependency hides: package.json overrides and resolutions, and the two
// Python setup files.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { extract } = require('../src/extract.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const HIDDEN = path.join(ROOT, 'fixtures', 'hidden');

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-hidden-'));
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return dir;
}

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function found(dir) {
  return extract(dir).packages.map((p) => ({
    name: p.name, ecosystem: p.ecosystem, spec: p.spec || null,
    sources: (p.occurrences || []).map((o) => o.source),
    lines: (p.occurrences || []).map((o) => o.line)
  }));
}

// 1. npm overrides and yarn resolutions, in the shapes people write them.
{
  const dir = project({
    'package.json': JSON.stringify({
      name: 'x',
      dependencies: { express: '^5.0.0' },
      overrides: { lodash: '4.17.21', nested: { inner: '1.0.0' }, '@scope/thing': '2.0.0' },
      resolutions: { '**/prettier': '3.3.3', 'some-parent/chalk': '6.0.1' }
    }, null, 2)
  });
  const names = found(dir).map((p) => p.name);
  for (const name of ['lodash', 'inner', '@scope/thing', 'prettier', 'chalk']) {
    assert.ok(names.includes(name), 'overrides and resolutions should give ' + name + ', got ' + names.join(', '));
  }
  const lodash = found(dir).find((p) => p.name === 'lodash');
  assert.deepStrictEqual(lodash.sources, ['overrides']);
  assert.ok(lodash.lines[0] > 1, 'an override keeps its line');
  const prettier = found(dir).find((p) => p.name === 'prettier');
  assert.deepStrictEqual(prettier.sources, ['resolutions']);
  assert.strictEqual(prettier.spec, '3.3.3');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   overrides and resolutions are read, with their own source and line');
}

// 2. setup.cfg: install_requires and extras_require.
{
  const dir = project({
    'setup.cfg': [
      '[metadata]',
      'description = a package that is not a dependency',
      '',
      '[options]',
      'install_requires =',
      '    requests>=2.31',
      '    reqeusts>=2.31',
      '',
      '[options.extras_require]',
      'dev =',
      '    pytest>=8.0'
    ].join('\n')
  });
  const names = found(dir).map((p) => p.name).sort();
  assert.deepStrictEqual(names, ['pytest', 'reqeusts', 'requests']);
  const requests = found(dir).find((p) => p.name === 'requests');
  assert.strictEqual(requests.spec, '>=2.31');
  assert.deepStrictEqual(requests.lines, [6]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   setup.cfg: install_requires and extras are read, the description is not');
}

// 3. setup.py is read as text, never executed. A dict key is not a package, and
// a name assembled at runtime is not invented by the parser.
{
  const dir = project({
    'setup.py': [
      'from setuptools import setup',
      'DESCRIPTION = "A setup.py that names its dependencies"',
      'EXTRA = "built-" + "at-runtime"',
      'setup(',
      '    description=DESCRIPTION,',
      '    install_requires=[',
      '        "flask>=3.0",',
      '        "flaask>=3.0",',
      '        EXTRA,',
      '    ],',
      '    extras_require={"test": ["pytest>=8.0"]},',
      ')'
    ].join('\n')
  });
  const names = found(dir).map((p) => p.name).sort();
  assert.deepStrictEqual(names, ['flaask', 'flask', 'pytest'], 'got ' + names.join(', '));
  assert.ok(!names.includes('test'), 'an extras key is not a package');
  assert.ok(!names.includes('A'), 'a description is not a package');
  const flask = found(dir).find((p) => p.name === 'flask');
  assert.deepStrictEqual(flask.lines, [7]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   setup.py: the requirement list is read, keys and runtime names are not');
}

// 4. End to end, offline, from the recorded answers: the planted names in the
// hidden places block, with the file and line to change.
{
  const res = run(['check', HIDDEN, '--offline', '--cache', path.join(os.tmpdir(), 'slopwright-hidden-cold.json'), '--ci']);
  assert.strictEqual(res.status, 1, 'a fake name in overrides should block, got ' + res.status + ': ' + res.stdout);
  assert.match(res.stdout, /lodahs[\s\S]{0,240}?package\.json:9/);
  assert.match(res.stdout, /chalkk[\s\S]{0,240}?package\.json:10/);
  assert.match(res.stdout, /prettierr[\s\S]{0,240}?package\.json:14/);
  assert.match(res.stdout, /reqeusts[\s\S]{0,240}?setup\.cfg:8/);
  assert.match(res.stdout, /flaask[\s\S]{0,240}?setup\.py:10/);
  assert.match(res.stdout, /5 blocked/);
  console.log('  ok   offline: five planted names in hidden places block, each with its line');
}

// 5. The JSON names the field each finding came from, so a surprise is traceable.
{
  const res = run(['check', HIDDEN, '--offline', '--cache', path.join(os.tmpdir(), 'slopwright-hidden-json.json'), '--json', '--ci']);
  const doc = JSON.parse(res.stdout);
  const lodahs = doc.packages.find((p) => p.name === 'lodahs');
  assert.strictEqual(lodahs.occurrences[0].source, 'overrides');
  assert.strictEqual(lodahs.occurrences[0].file, 'package.json');
  const flaask = doc.packages.find((p) => p.name === 'flaask');
  assert.strictEqual(flaask.occurrences[0].source, 'setup.py');
  console.log('  ok   --json says which field each name came from');
}

console.log('hidden suite passed');

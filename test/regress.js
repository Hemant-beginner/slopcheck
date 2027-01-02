'use strict';
// Every false positive found by running the tool over three real projects
// (webpack, a React app, Flask) becomes a test here.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { extract } = require('../src/extract.js');
const { judgeNpm } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-regress-'));
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return dir;
}

function names(dir) {
  return extract(dir).packages.map((p) => p.name).sort();
}

// 1. webpack: a JSDoc type import is documentation, not a dependency.
{
  const dir = project({
    'package.json': JSON.stringify({ dependencies: { webpack: '^5' } }),
    'lib/CompatibilityPlugin.js': [
      "const ConstDependency = require('./dependencies/ConstDependency');",
      '/** @typedef {import("estree").CallExpression} CallExpression */',
      'module.exports = ConstDependency;'
    ].join('\n')
  });
  assert.deepStrictEqual(names(dir), ['webpack'], 'estree is a type, not a package');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a JSDoc import is not a dependency');
}

// 2. webpack: a string that happens to contain require( is not a dependency.
{
  const dir = project({
    'lib/hmr.runtime.js': [
      'function warn(module) {',
      '  console.warn("[HMR] unexpected require(" + module.id + ") to disposed module");',
      '}'
    ].join('\n')
  });
  assert.deepStrictEqual(names(dir), [], 'the string should not be read as a require');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   require( inside a string is not a dependency');
}

// 3. Flask: a code sample in a docstring is not an import.
{
  const dir = project({
    'src/app.py': [
      'class App:',
      '    """An app.',
      '',
      '    Example::',
      '',
      '        from yourapplication import default_config',
      '    """',
      '',
      '    def go(self):',
      '        import flask',
      '        return flask'
    ].join('\n')
  });
  assert.deepStrictEqual(names(dir), ['flask'], 'only the real import counts');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a docstring code sample is not an import');
}

// 4. Flask: prose that starts with "from" is not an import.
{
  const dir = project({
    'src/app.py': [
      '"""',
      '    import name of your application. For example the Flask-SQLAlchemy',
      '    from the SessionMixin. We recommend just subclassing a dict',
      '    from a Flask which does not __import__.',
      '"""',
      'import os'
    ].join('\n')
  });
  assert.deepStrictEqual(names(dir), [], 'prose must not be read as imports');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   prose starting with import or from is not an import');
}

// 5. Flask: private modules and the standard library are not packages.
{
  const dir = project({
    'tests/conftest.py': 'from _pytest.monkeypatch import MonkeyPatch\nimport _typeshed\nimport tomllib\n'
  });
  assert.deepStrictEqual(names(dir), [], '_pytest, _typeshed and tomllib are not installable');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   private modules and the standard library are skipped');
}

// 6. Flask: the project's own modules are not packages.
{
  const dir = project({
    'flaskr/__init__.py': 'from flaskr.views import bp\nimport helpers\n',
    'helpers.py': 'import flask\n',
    'tests/test_app.py': 'from flaskr import create_app\n'
  });
  assert.deepStrictEqual(names(dir), ['flask'], 'flaskr and helpers live here, flask does not');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the project\'s own modules are skipped');
}

// 7. Flask: a pyproject classifier is not a package.
{
  const dir = project({
    'pyproject.toml': [
      '[project]',
      'name = "flask"',
      'dependencies = [',
      '  "werkzeug>=3.0",',
      ']',
      'classifiers = [',
      '  "Programming Language :: Python",',
      '  "Topic :: Internet :: WWW/HTTP",',
      ']',
      '',
      '[project.optional-dependencies]',
      'test = ["pytest>=8"]'
    ].join('\n')
  });
  assert.deepStrictEqual(names(dir), ['pytest', 'werkzeug'], 'classifiers are not dependencies');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   pyproject classifiers are not dependencies');
}

// 8. webpack: a real package two edits from another is not worth a warning.
{
  const popular = [{ name: 'prettier', weekly: 185000000 }];
  const top = new Set(['prettier']);
  const body = { name: 'prettier-2', description: 'a fork', latest: '1.0.0', maintainers: ['a'],
    created: '2020-01-01T00:00:00Z', versionCount: 2, hasInstallScript: false, repository: true };
  const withAudience = judgeNpm('prettier-2', { status: 200, body, downloads: { weekly: 120000 } }, { popular, topNames: top });
  assert.strictEqual(withAudience.verdict, 'ok', 'a package with 120k downloads is not a warning');
  const withoutAudience = judgeNpm('prettier-2', { status: 200, body, downloads: { weekly: 40 } }, { popular, topNames: top });
  assert.strictEqual(withoutAudience.verdict, 'warn', 'the same name with no audience still warns');
  console.log('  ok   a two-edit warning needs the suspect to have no audience');
}

// 9. Flask: an import that only appears in tests warns instead of blocking.
{
  const dir = project({
    'tests/test_instance_config.py': 'from reqeusts import app\n',
    'src/app.py': 'import flask\n'
  });
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--ci'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 0, 'a test-only import should not fail the run, got ' + res.status + ': ' + res.stdout);
  assert.ok(/WARN\s+[0-9a-f]{7}\s+reqeusts/.test(res.stdout), 'but it should be reported: ' + res.stdout);
  assert.ok(/imported only from test files/.test(res.stdout), 'and say why it is only a warning');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an import seen only in tests warns, and says so');
}

console.log('  regress suite passed');

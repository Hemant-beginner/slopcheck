'use strict';
// 5.3.0: the two new ecosystems are judged on real manifests, not on the fixture
// written to make them pass. Every name in these three projects is a real one, so
// a finding here would be a false positive.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { extract } = require('../src/extract.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopcheck.js');
const CORPUS = ['fixtures/corpus/rails', 'fixtures/corpus/laravel', 'fixtures/corpus/symfony'];

// A recorded answer for every name the corpus uses: a real gem or package with an
// audience. The answers are fixtures; what the test proves is that the reader and
// the rules do not turn a real manifest into a finding.
function cacheFor(names) {
  const entries = {};
  for (const name of names) {
    const ecosystem = name.includes('/') ? 'packagist' : 'rubygems';
    const body = ecosystem === 'packagist'
      ? { name, latest: '1.0.0', versions: ['1.0.0'], versionCount: 1, hasProjectUrls: true }
      : { name, latest: '1.0.0', downloads: 5000000, created: '2015-01-01T00:00:00Z', hasProjectUrls: true, repository: true };
    entries[ecosystem + ':' + name.toLowerCase()] = { t: Date.now(), v: { status: 200, body }, pinned: true };
  }
  return { version: 1, entries };
}

// 1. Every corpus project reads without a finding when the registry says the names
//    are real.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopcheck-corpus-'));
  for (const project of CORPUS) {
    const names = extract(path.join(ROOT, project)).packages.map((p) => p.name);
    assert.ok(names.length > 5, project + ' should carry real names');
    const cache = path.join(dir, path.basename(project) + '.json');
    fs.writeFileSync(cache, JSON.stringify(cacheFor(names)));
    const res = spawnSync(process.execPath, [CLI, 'check', project, '--offline', '--cache', cache, '--ci', '--json'],
      { cwd: ROOT, encoding: 'utf8' });
    const doc = JSON.parse(res.stdout);
    const findings = doc.packages.filter((p) => p.verdict === 'block' || p.verdict === 'warn');
    assert.deepStrictEqual(findings.map((f) => f.name + ' ' + f.reason), [],
      project + ' should have no false positive');
    assert.strictEqual(res.status, 0, project + ' should pass: ' + res.stdout);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   three real projects, no false positive');
}

// 2. Dev dependencies are marked, and --ignore-dev skips them by name and count.
{
  const names = extract(path.join(ROOT, 'fixtures/corpus/laravel')).packages;
  const dev = names.filter((p) => p.dev).map((p) => p.name).sort();
  assert.deepStrictEqual(dev, ['fakerphp/faker', 'laravel/pint', 'mockery/mockery', 'nunomaduro/collision', 'phpunit/phpunit']);
  const prod = names.filter((p) => !p.dev).map((p) => p.name).sort();
  assert.ok(prod.includes('laravel/framework'));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopcheck-corpus-dev-'));
  const cache = path.join(dir, 'cache.json');
  fs.writeFileSync(cache, JSON.stringify(cacheFor(names.map((p) => p.name))));
  const withDev = spawnSync(process.execPath, [CLI, 'check', 'fixtures/corpus/laravel', '--offline', '--cache', cache, '--ci', '--json'],
    { cwd: ROOT, encoding: 'utf8' });
  const all = JSON.parse(withDev.stdout).packages.length;
  const skipped = spawnSync(process.execPath, [CLI, 'check', 'fixtures/corpus/laravel', '--offline', '--cache', cache, '--ci', '--json', '--ignore-dev'],
    { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(skipped.stdout);
  assert.strictEqual(doc.summary.devSkipped, 5, 'five dev dependencies are counted as skipped');
  assert.strictEqual(doc.packages.length, all - 5, 'and they are not in the report');
  assert.ok(!doc.packages.some((p) => p.name === 'phpunit/phpunit'), 'a dev package is gone from the list');
  const text = spawnSync(process.execPath, [CLI, 'check', 'fixtures/corpus/laravel', '--offline', '--cache', cache, '--ci', '--ignore-dev'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.match(text.stdout, /5 dev dependency\(ies\) not checked \(--ignore-dev\)/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   dev dependencies are marked, and skipping them is counted out loud');
}

// 3. The config can carry the choice, and a bad value is refused.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopcheck-corpus-cfg-'));
  fs.writeFileSync(path.join(dir, 'composer.json'), JSON.stringify({
    require: { 'laravel/framework': '^11.0' },
    'require-dev': { 'phpunit/phpunit': '^11.0' }
  }));
  fs.writeFileSync(path.join(dir, '.slopcheckrc.json'), JSON.stringify({ ignoreDev: true }));
  const cache = path.join(dir, 'cache.json');
  fs.writeFileSync(cache, JSON.stringify(cacheFor(['laravel/framework', 'phpunit/phpunit'])));
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', cache, '--ci', '--json'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(JSON.parse(res.stdout).summary.devSkipped, 1);
  fs.writeFileSync(path.join(dir, '.slopcheckrc.json'), JSON.stringify({ ignoreDev: 'yes' }));
  const bad = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', cache, '--ci'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(bad.status, 2);
  assert.match(bad.stderr, /ignoreDev" must be true or false/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the config carries ignoreDev, and a bad value is refused');
}

console.log('corpus-new-ecosystems suite passed');

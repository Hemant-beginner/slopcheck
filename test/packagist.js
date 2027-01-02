'use strict';
// 5.2.0: PHP. composer.json and composer.lock name vendor/package pairs, and a
// platform requirement - php, ext-*, lib-*, composer-* - is not a package.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { fromComposerJson, fromComposerLock } = require('../src/extract.js');
const { judgePackagist } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function write(name, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-php-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  return file;
}

// 1. A composer.json: require and require-dev, platform requirements skipped.
{
  const file = write('composer.json', JSON.stringify({
    name: 'demo/app',
    require: { php: '>=8.1', 'ext-json': '*', 'lib-curl': '*', 'composer-runtime-api': '^2.0', 'laravel/framework': '^10.0' },
    'require-dev': { 'phpunit/phpunit': '^10.0' }
  }, null, 2));
  const pkgs = fromComposerJson(file);
  assert.deepStrictEqual(pkgs.map((p) => p.name), ['laravel/framework', 'phpunit/phpunit']);
  assert.strictEqual(pkgs[0].spec, '^10.0');
  assert.ok(pkgs[0].line > 0, 'the line is found in the file');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   composer.json is read, and platform requirements are not packages');
}

// 2. A composer.lock: packages and packages-dev, with versions.
{
  const file = write('composer.lock', JSON.stringify({
    packages: [{ name: 'laravel/framework', version: 'v10.48.0' }],
    'packages-dev': [{ name: 'phpunit/phpunit', version: 'v10.5.0' }]
  }, null, 2));
  const pkgs = fromComposerLock(file);
  assert.deepStrictEqual(pkgs.map((p) => p.name), ['laravel/framework', 'phpunit/phpunit']);
  assert.deepStrictEqual(pkgs.map((p) => p.version), ['10.48.0', '10.5.0'], 'the v prefix is dropped');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   composer.lock is read from both package lists');
}

// 3. A file that is not valid JSON is not a crash and not a guess.
{
  const file = write('composer.json', '{ not json');
  assert.deepStrictEqual(fromComposerJson(file), []);
  assert.deepStrictEqual(fromComposerLock(file), []);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   a manifest that does not parse contributes nothing');
}

// 4. The rules: a missing package names what it probably meant; a near name warns.
{
  const ctx = { popular: [{ name: 'guzzlehttp/guzzle', weekly: 0 }], topNames: new Set(['laravel/framework']) };
  const missing = judgePackagist('guzzlehttp/guzzel', { status: 404, body: null }, ctx);
  assert.strictEqual(missing.verdict, 'block');
  assert.match(missing.reason, /not on packagist\.org - did you mean guzzlehttp\/guzzle\?/);
  const near = judgePackagist('guzzlehttp/guzzle', { status: 200, body: { latest: '7.8.0' } }, ctx);
  assert.strictEqual(near.verdict, 'ok', 'a name in the popular list is clean without a request');
  const unchecked = judgePackagist('x/y', null, ctx);
  assert.strictEqual(unchecked.verdict, 'unknown');
  console.log('  ok   the rules read a missing package and an unchecked one');
}

// 5. End to end, offline: the fixture scans with the typo blocked.
{
  const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/php', '--offline', '--cache', CACHE, '--ci'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+guzzlehttp\/guzzel\s+packagist/);
  assert.match(res.stdout, /did you mean guzzlehttp\/guzzle\?/);
  assert.doesNotMatch(res.stdout, /ext-json|"php"/, 'a platform requirement is not a package');
  for (const name of ['laravel/framework', 'phpunit/phpunit', 'nesbot/carbon']) {
    assert.match(res.stdout, new RegExp('ok\\s+[0-9a-f]{7}\\s+' + name.replace('/', '\\/') + '\\s+packagist'), name + ' is clean');
  }
  console.log('  ok   the PHP fixture scans: one blocked package, the rest clean');
}

// 6. A package outside the popular list is judged on packagist's answer.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-php-scan-'));
  fs.writeFileSync(path.join(dir, 'composer.json'), JSON.stringify({
    require: { 'spatie/laravel-permission': '^6.0', 'monolog/monologg': '^3.0' }
  }));
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--ci'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+spatie\/laravel-permission/, 'a real package is clean');
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+monolog\/monologg/, 'a missing package is blocked');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a package outside the popular list is judged on the registry answer');
}

console.log('packagist suite passed');

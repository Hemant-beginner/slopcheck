'use strict';
// 7.8.0: --fix in Ruby and PHP. A Gemfile, a gemspec and a composer.json are hand
// written, so a wrong name there is repaired; a lock file is generated, so it is not.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function dir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fix-ruby-'));
}

function run(cwd, ...args) {
  return spawnSync(process.execPath, [CLI, 'check', '.', '--offline', '--cache', CACHE, ...args],
    { cwd, encoding: 'utf8' });
}

// 1. A Gemfile: a plain gem and one inside a group block, both repaired; the lock is
//    left alone and the plan says so.
{
  const d = dir();
  const gemfile = [
    'source "https://rubygems.org"',
    '',
    'gem "sinatraa", "~> 2.1"',
    '',
    'group :development do',
    '  gem "rake-typo"',
    'end'
  ].join('\n');
  const lock = [
    'GEM',
    '  remote: https://rubygems.org/',
    '  specs:',
    '    sinatraa (2.1.0)',
    '    rake-typo (13.0.0)',
    '',
    'PLATFORMS',
    '  ruby'
  ].join('\n');
  fs.writeFileSync(path.join(d, 'Gemfile'), gemfile);
  fs.writeFileSync(path.join(d, 'Gemfile.lock'), lock);
  const dry = run(d, '--fix', '--dry-run');
  assert.strictEqual(dry.status, 1, dry.stdout + dry.stderr);
  // 10.1.0: the name is one edit from `sinatra` and nothing else popular is, so
  // the guard proves it. `rake-typo` is not close to anything and stays refused.
  assert.match(dry.stdout, /sinatraa -> sinatra/);
  assert.match(dry.stdout, /NO FIX  rake-typo/);
  assert.match(dry.stdout, /lock occurrence\(s\) left alone/);
  assert.strictEqual(fs.readFileSync(path.join(d, 'Gemfile.lock'), 'utf8'), lock, 'a dry run writes nothing at all');
  run(d, '--fix');
  const after = fs.readFileSync(path.join(d, 'Gemfile'), 'utf8');
  assert.match(after, /gem "sinatra", "~> 2.1"/, 'the name is repaired and the requirement is not touched');
  assert.strictEqual(fs.readFileSync(path.join(d, 'Gemfile.lock'), 'utf8'), lock,
    'the lock file is never rewritten by a name fix');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a Gemfile is repaired, and its lock file is left for the next install');
}

// 2. A gemspec dependency is repaired too.
{
  const d = dir();
  const gemspec = [
    'Gem::Specification.new do |spec|',
    '  spec.name = "demo"',
    '  spec.add_dependency "nokogir", "~> 1.16"',
    'end'
  ].join('\n');
  fs.writeFileSync(path.join(d, 'demo.gemspec'), gemspec);
  const dry = run(d, '--fix', '--dry-run');
  assert.match(dry.stdout, /nokogir -> nokogiri/);
  run(d, '--fix');
  assert.match(fs.readFileSync(path.join(d, 'demo.gemspec'), 'utf8'), /add_dependency "nokogiri", "~> 1\.16"/);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a gemspec dependency is repaired');
}

// 3. composer.json: require and require-dev, with the lock untouched.
{
  const d = dir();
  const json = JSON.stringify({
    require: { 'guzzlehttp/guzzel': '^7.0', 'laravel/framework': '^11.0' },
    'require-dev': { 'phpunit/phpuni': '^10.0' }
  }, null, 2);
  const lock = JSON.stringify({ packages: [{ name: 'guzzlehttp/guzzel', version: '7.0.0' }], 'packages-dev': [] }, null, 2);
  fs.writeFileSync(path.join(d, 'composer.json'), json);
  fs.writeFileSync(path.join(d, 'composer.lock'), lock);
  const dry = run(d, '--fix', '--dry-run');
  assert.match(dry.stdout, /guzzlehttp\/guzzel -> guzzlehttp\/guzzle/);
  assert.match(dry.stdout, /phpunit\/phpuni -> phpunit\/phpunit/);
  run(d, '--fix');
  const after = JSON.parse(fs.readFileSync(path.join(d, 'composer.json'), 'utf8'));
  assert.strictEqual(after.require['guzzlehttp/guzzle'], '^7.0', 'the requirement stays as it was');
  assert.ok(after.require['laravel/framework'], 'a correct name is untouched');
  assert.strictEqual(after['require-dev']['phpunit/phpunit'], '^10.0');
  assert.strictEqual(fs.readFileSync(path.join(d, 'composer.lock'), 'utf8'), lock, 'the lock is not rewritten');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a composer.json is repaired in require and require-dev, lock untouched');
}

console.log('fix-ruby-php suite passed');

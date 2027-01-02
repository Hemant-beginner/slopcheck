'use strict';
// 5.1.0: Ruby. A Gemfile, a Gemfile.lock and a gemspec are three views of the same
// dependency set, and a gem with a path: or git: is not on rubygems.org by design.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { fromGemfile, fromGemfileLock, fromGemspec } = require('../src/extract.js');
const { judgeRubygems } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function write(name, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-ruby-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  return file;
}

// 1. A Gemfile: registry gems are read, a path or git gem is not.
{
  const file = write('Gemfile', [
    'source "https://rubygems.org"',
    'gem "rails", "~> 7.1.0"',
    "gem 'pg'",
    'gem "my-local-gem", path: "../local"',
    'gem "sidekiq", github: "sidekiq/sidekiq"',
    'gem "lodahs" # a typo'
  ].join('\n'));
  const gems = fromGemfile(file);
  assert.deepStrictEqual(gems.map((g) => g.name), ['rails', 'pg', 'lodahs']);
  assert.strictEqual(gems[0].version, null, 'a range is not an exact version');
  assert.strictEqual(gems[2].line, 6);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   a Gemfile is read, and a path or git gem is left alone');
}

// 2. A lock file: only the GEM section's specs, never PATH or GIT.
{
  const file = write('Gemfile.lock', [
    'GEM',
    '  remote: https://rubygems.org/',
    '  specs:',
    '    concurrent-ruby (1.2.2)',
    '    rails (7.1.3)',
    '',
    'PATH',
    '  remote: ../local',
    '  specs:',
    '    my-local-gem (0.1.0)'
  ].join('\n'));
  const gems = fromGemfileLock(file);
  assert.deepStrictEqual(gems.map((g) => g.name), ['concurrent-ruby', 'rails']);
  assert.strictEqual(gems[1].version, '7.1.3');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   a lock file is read from its GEM section only');
}

// 3. A gemspec: runtime and development dependencies both count.
{
  const file = write('demo.gemspec', [
    'Gem::Specification.new do |spec|',
    '  spec.add_dependency "nokogiri", "~> 1.16"',
    '  spec.add_development_dependency "rspec", "~> 3.12"',
    'end'
  ].join('\n'));
  const gems = fromGemspec(file);
  assert.deepStrictEqual(gems.map((g) => g.name), ['nokogiri', 'rspec']);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   a gemspec contributes its runtime and development gems');
}

// 4. The rules: a gem one keystroke from a popular one with no audience is a
//    typosquat; a missing gem names what it probably meant.
{
  const popular = [{ name: 'sinatra', weekly: 0 }, { name: 'rails', weekly: 0 }];
  const topNames = new Set(['sinatra', 'rails']);
  const ctx = { popular, topNames };
  const missing = judgeRubygems('sinatraa', { status: 404, body: null }, ctx);
  assert.strictEqual(missing.verdict, 'block');
  assert.match(missing.reason, /not a gem on rubygems\.org - did you mean sinatra\?/);
  const squat = judgeRubygems('railz', { status: 200, body: { downloads: 12, created: '2020-01-01T00:00:00Z' } }, ctx);
  assert.strictEqual(squat.verdict, 'block', 'no audience and one keystroke away is a block');
  const real = judgeRubygems('rack-attack', { status: 200, body: { downloads: 120000000, created: '2012-01-01T00:00:00Z', hasProjectUrls: true } }, ctx);
  assert.strictEqual(real.verdict, 'ok');
  assert.match(real.reason, /120\.0M downloads/);
  const unchecked = judgeRubygems('anything', null, ctx);
  assert.strictEqual(unchecked.verdict, 'unknown', 'nothing asked is not a pass');
  console.log('  ok   the rules read a missing gem, a squat and a real one');
}

// 5. End to end, offline: the fixture scans with the fake gem blocked.
{
  const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/ruby', '--offline', '--cache', CACHE, '--ci'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+lodahs\s+rubygems/);
  assert.match(res.stdout, /did you mean loofah|not a gem on rubygems\.org/);
  assert.doesNotMatch(res.stdout, /my-local-gem/, 'a path gem is not checked');
  assert.doesNotMatch(res.stdout, /sidekiq/, 'a git gem is not checked');
  for (const name of ['rails', 'pg', 'nokogiri', 'rspec', 'concurrent-ruby']) {
    assert.match(res.stdout, new RegExp('ok\\s+[0-9a-f]{7}\\s+' + name + '\\s+rubygems'), name + ' is checked and clean');
  }
  console.log('  ok   the Ruby fixture scans: one blocked gem, the rest clean, local gems untouched');
}

// 6. A gem outside the popular list goes to rubygems.org and is judged on the
//    answer, which is the path a real project takes.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-ruby-scan-'));
  fs.writeFileSync(path.join(dir, 'Gemfile'), 'gem "rack-attack"\ngem "sinatraa"\n');
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--ci'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+rack-attack/, 'a real gem is clean, with its download count');
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+sinatraa/, 'a missing gem is blocked');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a gem outside the popular list is judged on the registry answer');
}

console.log('rubygems suite passed');

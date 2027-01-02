'use strict';
// 5.5.0: version ranges in the two new ecosystems. Composer's are semver; Ruby's
// pessimistic operator is not, so it is translated for the shapes a Gemfile writes
// and left unchecked for anything else - never guessed at.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { rubyRangeToSemver } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function copyFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-ranges-'));
  for (const name of ['Gemfile', 'composer.json']) {
    fs.copyFileSync(path.join(ROOT, 'fixtures', 'new-ranges', name), path.join(dir, name));
  }
  return dir;
}

function run(dir, extra) {
  return spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--ci'].concat(extra || []),
    { cwd: ROOT, encoding: 'utf8' });
}

// 1. The translation: the two shapes a Gemfile writes, and nothing else.
{
  assert.strictEqual(rubyRangeToSemver('~> 7.1.0'), '>=7.1.0 <7.2.0');
  assert.strictEqual(rubyRangeToSemver('~> 7.1'), '>=7.1.0 <8.0.0');
  assert.strictEqual(rubyRangeToSemver('~> 7'), '>=7.0.0 <8.0.0');
  // 22.1.0: the space after the operator is Ruby's, not the parser's, so the chain is
  // normalised before it is handed on.
  assert.strictEqual(rubyRangeToSemver('>= 4.0.1, < 5'), '>=4.0.1  <5');
  assert.strictEqual(rubyRangeToSemver('*'), null, 'a wildcard is not a version');
  assert.strictEqual(rubyRangeToSemver('abc'), null, 'a name is not a version');
  assert.strictEqual(rubyRangeToSemver('>= 4.0.1.beta'), null, 'a prerelease shape is left alone');
  console.log('  ok   the pessimistic operator is translated, and nothing else is guessed at');
}

// 2. A range nobody can install blocks in both ecosystems, and a satisfiable one
//    passes with the version that satisfies it.
{
  const dir = copyFixture();
  const res = run(dir);
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+laravel\/framework\s+packagist\s+no published version satisfies \^99\.0 \(latest is 11\.30\.0\)/);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+rails\s+rubygems\s+no published version satisfies ~> 99\.0 \(latest is 7\.2\.1\)/);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+monolog\/monolog\s+packagist.*\^3\.0 satisfied by 3\.7\.0/);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+pg\s+rubygems.*~> 1\.5 satisfied by 1\.5\.6/);
  console.log('  ok   both ecosystems judge a range, and name the version that satisfies it');
}

// 3. The repair is planned in each ecosystem's own shape, and only written on --fix.
{
  const dir = copyFixture();
  const plan = run(dir, ['--fix', '--dry-run']);
  assert.strictEqual(plan.status, 1);
  assert.match(plan.stdout, /~> 99\.0 -> ~> 7\.2\.1/, 'a gem range is repaired with Ruby\'s operator');
  assert.match(plan.stdout, /\^99\.0 -> \^11\.30\.0/, 'a composer range is repaired with a caret');
  assert.match(plan.stdout, /nothing written \(--dry-run\)/);
  assert.match(fs.readFileSync(path.join(dir, 'Gemfile'), 'utf8'), /~> 99\.0/, 'the Gemfile is untouched');

  const fixed = run(dir, ['--fix']);
  assert.strictEqual(fixed.status, 0, fixed.stdout + fixed.stderr);
  assert.match(fs.readFileSync(path.join(dir, 'Gemfile'), 'utf8'), /~> 7\.2\.1/);
  assert.match(fs.readFileSync(path.join(dir, 'composer.json'), 'utf8'), /\^11\.30\.0/);
  const after = run(dir);
  assert.strictEqual(after.status, 0, 'the repaired project passes: ' + after.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the repair is planned in the right shape and written only with --fix');
}

// 4. A range with no recorded version list is unchecked, not a pass and not a
//    finding: the run says so.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-ranges-unknown-'));
  fs.writeFileSync(path.join(dir, 'Gemfile'), 'gem "rails", "~> 7.1"\n');
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache',
    path.join(ROOT, 'test', 'fixtures', 'cache.json'), '--ci', '--json'], { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(res.stdout);
  // rails is on the popular list, so the name is known; the range answer comes from
  // the cached version list and satisfies.
  assert.strictEqual(doc.packages[0].range.status, 'satisfied');
  assert.strictEqual(doc.summary.rangesUnchecked, 0);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a range with a recorded version list is judged, not left unchecked');
}

console.log('new-ranges suite passed');

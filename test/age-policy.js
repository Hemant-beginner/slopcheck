'use strict';
// 3.3.0: a release published yesterday has had no time to be read. The policy is
// asked for explicitly, and a policy that cannot judge a name says so.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { applyAge } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();

function answer(name, publishedDaysAgo) {
  return {
    status: 200,
    body: {
      name,
      description: 'a small helper',
      created: daysAgo(publishedDaysAgo + 900),
      modified: daysAgo(publishedDaysAgo),
      latest: '1.4.0',
      latestPublished: daysAgo(publishedDaysAgo),
      maintainers: ['one', 'two'],
      versionCount: 12,
      versions: ['1.4.0'],
      distTags: { latest: '1.4.0' },
      hasInstallScript: false,
      repository: true
    }
  };
}

// A cache written by the test, so the dates are fixed rather than recorded.
function project(deps, rc, answers) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-age-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', dependencies: deps }));
  if (rc) fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), typeof rc === 'string' ? rc : JSON.stringify(rc));
  const entries = {};
  for (const [key, value] of Object.entries(answers)) entries[key] = { t: Date.now(), v: value, pinned: true };
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({ version: 1, entries }));
  return dir;
}

function run(dir, extra) {
  return spawnSync(process.execPath, [CLI, 'check', dir, '--cache', path.join(dir, 'cache.json'), '--ci']
    .concat(extra || []), { cwd: ROOT, encoding: 'utf8' });
}

const clean = (name, publishedDaysAgo) => ({
  name,
  verdict: 'ok',
  rule: 'clean',
  reason: 'real package',
  info: answer(name, publishedDaysAgo)
});

// 1. The policy itself: a young release warns, an old one passes.
{
  const young = applyAge(clean('fresh-release', 2), { minAgeDays: 7 });
  assert.strictEqual(young.verdict, 'warn');
  assert.strictEqual(young.rule, 'too-new');
  assert.match(young.reason, /under the 7-day minimum/);
  const old = applyAge(clean('quiet-helper', 400), { minAgeDays: 7 });
  assert.strictEqual(old.verdict, 'ok');
  assert.ok(old.age && old.age.days > 7);
  // Off is off: no policy, no change.
  const off = applyAge(clean('fresh-release', 2), { minAgeDays: 0 });
  assert.strictEqual(off.rule, 'clean');
  console.log('  ok   a young release warns, an old one passes, and no policy changes nothing');
}

// 2. A finding that is already bigger keeps its rule; the age is still recorded.
{
  const blocked = applyAge({ ...clean('fresh-release', 2), verdict: 'block', rule: 'not-on-registry', reason: 'not on npm' },
    { minAgeDays: 7 });
  assert.strictEqual(blocked.rule, 'not-on-registry');
  assert.strictEqual(blocked.verdict, 'block');
  assert.ok(blocked.age);
  console.log('  ok   a blocked name keeps the bigger finding');
}

// 3. End to end: the flag, the reason line, and the exit code.
{
  const dir = project({ 'fresh-release': '^1.0.0' }, null, { 'npm:fresh-release': answer('fresh-release', 2) });
  const res = run(dir, ['--min-age', '7']);
  assert.strictEqual(res.status, 0, 'a warn alone does not fail the run: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /too-new|under the 7-day minimum/);
  assert.match(res.stdout, /1 name\(s\) judged against the 7-day minimum age/);
  const strict = run(dir, ['--min-age', '7', '--fail-on', 'warn']);
  assert.strictEqual(strict.status, 1, 'with --fail-on warn it fails');
  const doc = JSON.parse(run(dir, ['--min-age', '7', '--json']).stdout);
  assert.strictEqual(doc.summary.minAgeDays, 7);
  assert.strictEqual(doc.summary.ageJudged, 1);
  assert.strictEqual(doc.packages[0].age.min, 7);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   --min-age warns, and --fail-on warn makes it fail');
}

// 4. The config can carry the policy, and the rule policy can raise it to a block.
{
  const dir = project({ 'fresh-release': '^1.0.0' }, { minAgeDays: 7, rules: { 'too-new': 'block' } },
    { 'npm:fresh-release': answer('fresh-release', 2) });
  const res = run(dir);
  assert.strictEqual(res.status, 1, 'the config raised it to a block: ' + res.stdout);
  assert.match(res.stdout, /raised to block by policy/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   minAgeDays in the config, raised to a block by the rule policy');
}

// 5. A policy nobody can apply is not a pass.
{
  // A real name, answered from the bundled snapshot: the name is fine, but the
  // snapshot carries no publish dates, so the policy judged nothing at all.
  const dir = project({ express: '^5.0.0' }, null, {});
  const res = run(dir, ['--min-age', '7', '--offline']);
  assert.strictEqual(res.status, 2, 'no publish dates, so the policy judged nothing: ' + res.stdout);
  assert.match(res.stderr, /age policy could not judge any name/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a policy with no dates to judge exits 2');
}

// 6. Bad values are refused, not rounded.
{
  const dir = project({ 'quiet-helper': '^1.0.0' }, { minAgeDays: '7' }, { 'npm:quiet-helper': answer('quiet-helper', 400) });
  const bad = run(dir);
  assert.strictEqual(bad.status, 2);
  assert.match(bad.stderr, /minAgeDays/);
  fs.rmSync(dir, { recursive: true, force: true });
  const ok = project({ 'quiet-helper': '^1.0.0' }, null, { 'npm:quiet-helper': answer('quiet-helper', 400) });
  const neg = run(ok, ['--min-age', '-1']);
  assert.strictEqual(neg.status, 2);
  assert.match(neg.stderr, /--min-age/);
  fs.rmSync(ok, { recursive: true, force: true });
  console.log('  ok   a non-integer config value and a negative flag are refused');
}

console.log('age-policy suite passed');

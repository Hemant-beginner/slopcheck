'use strict';
// 1.9.0: a range is a set of versions. When nothing published is inside it, the
// install cannot resolve, whatever the name is worth.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const semver = require('../src/semver.js');
const pep440 = require('../src/pep440.js');
const { applyRange } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const RANGES = path.join(ROOT, 'fixtures', 'ranges');
const SNAPSHOT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'snapshot.json'), 'utf8')).entries;
const TOP = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'top-npm.json'), 'utf8')).packages;

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-range-'));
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

function holds(version, spec) {
  const sets = semver.parseRange(spec);
  return sets ? semver.satisfies(version, sets) : null;
}

// 1. The range shapes, each one a case someone writes by hand or an AI writes.
{
  assert.strictEqual(holds('4.21.2', '^4.19.2'), true);
  assert.strictEqual(holds('5.0.0', '^4.19.2'), false);
  assert.strictEqual(holds('4.17.21', '~4.17.0'), true);
  assert.strictEqual(holds('4.18.0', '~4.17.0'), false);
  assert.strictEqual(holds('1.2.9', '1.2'), true, '1.2 means 1.2.x');
  assert.strictEqual(holds('1.3.0', '1.2'), false);
  assert.strictEqual(holds('1.2.3', '1.2.x'), true);
  assert.strictEqual(holds('2.0.0', '>=1.0.0 <2.0.0'), false);
  assert.strictEqual(holds('1.9.0', '>=1.0.0 <2.0.0'), true);
  assert.strictEqual(holds('1.5.0', '1.2.3 - 2.0.0'), true);
  assert.strictEqual(holds('2.1.0', '1.2.3 - 2.0.0'), false);
  assert.strictEqual(holds('1.3.0', '>1.2'), true, '>1.2 means after 1.2.x');
  assert.strictEqual(holds('1.2.9', '>1.2'), false);
  assert.strictEqual(holds('0.2.5', '^0.2.3'), true);
  assert.strictEqual(holds('0.3.0', '^0.2.3'), false, 'caret on 0.x stops at the minor');
  assert.strictEqual(holds('9.9.9', '*'), true);
  console.log('  ok   caret, tilde, x-range, comparison, hyphen, partial and wildcard');
}

// 2. npm's prerelease rule: a prerelease only matches when the range names one
// of the same major.minor.patch.
{
  assert.strictEqual(holds('5.0.0-beta.1', '^4.17.0'), false);
  assert.strictEqual(holds('5.0.0-beta.1', '^5.0.0-beta.0'), true);
  assert.strictEqual(holds('5.0.0', '^5.0.0-beta.0'), true, 'a release clears its own prereleases');
  console.log('  ok   a prerelease does not satisfy a plain range, the way npm behaves');
}

// 3. The shapes it refuses to judge. Each returns null, so the caller reports
// "not checked" rather than a verdict it cannot support.
{
  for (const spec of ['^2.0.0 || ^3.0.0', 'latest', 'next', 'npm:foo@1.2.3', 'git+https://github.com/x/y.git',
    'file:../local', 'workspace:*', 'https://example.com/x.tgz', '']) {
    assert.strictEqual(semver.parseRange(spec), null, spec + ' must not be judged');
  }
  console.log('  ok   unions, aliases, tags, tarballs and workspace links are not judged');
}

// 4. The verdict, on its own.
{
  const ok = { verdict: 'ok', rule: 'clean', reason: 'well known package' };
  const bad = applyRange(ok, { status: 'unsatisfied', spec: '^20.0.0', latest: '19.3.1' });
  assert.strictEqual(bad.verdict, 'block');
  assert.strictEqual(bad.rule, 'unsatisfiable-range');
  assert.match(bad.reason, /no published version satisfies \^20\.0\.0 \(latest is 19\.3\.1\)/);

  const good = applyRange(ok, { status: 'satisfied', spec: '^6.0.0', satisfiedBy: '6.0.1' });
  assert.strictEqual(good.verdict, 'ok');
  assert.match(good.reason, /\^6\.0\.0 satisfied by 6\.0\.1/);

  // 22.1.0: an unread shape is no longer silence. The name is still real, but nothing about
  // the version was checked, and that is a warning with its own rule id rather than a clean
  // verdict over a range nobody read.
  const unchecked = applyRange(ok, { status: 'unchecked', spec: '^2.0.0 || ^3.0.0' });
  assert.strictEqual(unchecked.verdict, 'warn', 'an unread shape is reported, not ignored');
  assert.strictEqual(unchecked.rule, 'unparsed-range');
  assert.match(unchecked.reason, /no version was checked/);
  assert.strictEqual(unchecked.range.status, 'unchecked');
  const blockedName = applyRange({ verdict: 'block', rule: 'not-on-registry', reason: 'not on npm' },
    { status: 'unchecked', spec: '^2.0.0 || ^3.0.0' });
  assert.strictEqual(blockedName.rule, 'not-on-registry', 'a missing name is still the finding, not its range');

  const already = applyRange({ verdict: 'block', rule: 'not-on-registry', reason: 'not on npm' },
    { status: 'unsatisfied', spec: '^20.0.0', latest: '19.3.1' });
  assert.strictEqual(already.reason, 'not on npm', 'a missing name is the finding, not its range');
  console.log('  ok   verdicts: an empty set blocks, a fitting range passes, an unread shape is reported');
}

// 4b. Python: PEP 440, one clause at a time.
{
  const holds = (version, spec) => {
    const clauses = pep440.parseSpec(spec);
    return clauses ? clauses.every((clause) => pep440.test(pep440.parse(version), clause)) : null;
  };
  assert.strictEqual(holds('2.34.2', '>=3.0'), false);
  assert.strictEqual(holds('3.0.1', '>=3.0'), true);
  assert.strictEqual(holds('3.1.3', '~=3.0'), true, '~=3.0 means 3.x');
  assert.strictEqual(holds('4.0.0', '~=3.0'), false);
  assert.strictEqual(holds('5.2.20', '>=5,<6'), true);
  assert.strictEqual(holds('6.0.0', '>=5,<6'), false);
  assert.strictEqual(holds('2.31.0', '==2.31.0'), true);
  assert.strictEqual(holds('2.31.0', '!=2.31.0'), false);
  assert.strictEqual(holds('1.2.9', '==1.2.*'), true);
  assert.strictEqual(holds('1.3.0', '==1.2.*'), false);
  assert.strictEqual(holds('1.0.0', '>=1.0.0; python_version<"3.8"'), true, 'a marker is not the version question');
  assert.strictEqual(holds('3.0.0', '===3.0.0'), null, 'arbitrary equality is not judged');
  assert.strictEqual(holds('1.0.0', '>=1.0.0rc1'), null, 'a prerelease bound is not judged');
  assert.strictEqual(pep440.pick(['2.31.0', '2.34.2'], '>=3.0').status, 'unsatisfied');
  assert.strictEqual(pep440.pick(['2.31.0', '2.34.2'], '>=2.30').satisfiedBy, '2.34.2');
  console.log('  ok   python: == != >= <= ~= wildcards and markers, and what is not judged');
}

// 4c. Cargo reads a bare version as a caret, npm reads it as an x-range. The
// same string, two different answers.
{
  const npmSets = semver.parseRange('1.2');
  const cargoSets = semver.parseRange('1.2', { bareIsCaret: true });
  assert.strictEqual(semver.satisfies('1.2.9', npmSets), true);
  assert.strictEqual(semver.satisfies('1.5.0', npmSets), false, 'npm: 1.2 means 1.2.x');
  assert.strictEqual(semver.satisfies('1.5.0', cargoSets), true, 'cargo: 1.2 means ^1.2');
  assert.strictEqual(semver.satisfies('2.0.0', cargoSets), false);
  assert.strictEqual(semver.satisfies('1.40.0', semver.parseRange('>=1.40, <2.0', { bareIsCaret: true })), true,
    'a cargo requirement may separate its clauses with a comma');
  console.log('  ok   the same "1.2" is a caret in Cargo and an x-range in npm');
}

// 5. End to end, offline, from the recorded version lists.
{
  const res = run(['check', RANGES, '--offline', '--cache', path.join(os.tmpdir(), 'slopwright-range-cold.json'), '--ci']);
  assert.strictEqual(res.status, 1, 'an impossible range should block, got ' + res.status + ': ' + res.stdout);
  assert.match(res.stdout, /no published version satisfies \^20\.0\.0 \(latest is 19\.3\.1\)/);
  assert.match(res.stdout, /no published version satisfies >=3\.0 \(latest is 2\./);
  assert.match(res.stdout, /no published version satisfies 99\.0 \(latest is 1\./);
  assert.match(res.stdout, /\^6\.0\.0 satisfied by 6\.0\.1/);
  assert.match(res.stdout, /4 blocked/, 'three impossible ranges and one missing tag');
  assert.match(res.stdout, /1 range\(s\) not checked/, 'the union is reported as not checked');
  console.log('  ok   offline: an impossible range blocks in npm, PyPI and Cargo; a real one passes');
}

// 6. The JSON carries what was read and what was decided.
{
  const res = run(['check', RANGES, '--offline', '--cache', path.join(os.tmpdir(), 'slopwright-range-json.json'), '--json', '--ci']);
  const doc = JSON.parse(res.stdout);
  const react = doc.packages.find((p) => p.name === 'react');
  assert.deepStrictEqual(react.range, { spec: '^20.0.0', status: 'unsatisfied', satisfiedBy: null });
  const chalk = doc.packages.find((p) => p.name === 'chalk');
  assert.strictEqual(chalk.range.status, 'satisfied');
  assert.strictEqual(chalk.range.satisfiedBy, '6.0.1');
  assert.strictEqual(doc.summary.rangesChecked, 12);
  assert.strictEqual(doc.summary.rangesUnsatisfiable, 4);
  assert.strictEqual(doc.summary.rangesUnchecked, 1);
  const requests = doc.packages.find((p) => p.name === 'requests');
  assert.deepStrictEqual(requests.range, { spec: '>=3.0', status: 'unsatisfied', satisfiedBy: null });
  const tokio = doc.packages.find((p) => p.name === 'tokio');
  assert.strictEqual(tokio.range.status, 'satisfied');
  console.log('  ok   --json carries the range, what satisfied it, and the counts');
}

// 7. A popular name whose latest version fits the range costs no request at all:
// the bundled latest version is the answer.
{
  const dir = project({
    'package.json': JSON.stringify({
      name: 'x',
      dependencies: { chalk: '^' + (TOP.find((p) => p.name === 'chalk') || { latest: '6.0.0' }).latest }
    })
  });
  const res = run(['check', dir, '--json', '--offline', '--cache', path.join(dir, 'cache.json'), '--ci']);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.summary.networkCalls, 0, 'a fitting range on a known name needs no request');
  assert.strictEqual(doc.packages[0].range.status, 'satisfied');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a range the bundled latest version fits costs no request');
}

// 8. When the latest version does not fit and no version list is at hand, the
// range is not checked, and the run says so rather than guessing.
{
  const name = TOP.filter((p) => p.latest).map((p) => p.name).find((n) => !SNAPSHOT['npm:' + n]);
  assert.ok(name, 'the popular list should carry a name the snapshot does not');
  const dir = project({
    'package.json': JSON.stringify({ name: 'x', dependencies: { [name]: '^99.0.0' } })
  });
  const res = run(['check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--ci']);
  assert.match(res.stdout, /range\(s\) not checked/, 'an unproven range must be reported: ' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a range that cannot be proved offline is reported, not guessed');
}

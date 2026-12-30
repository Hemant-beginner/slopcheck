'use strict';
// 13.7.0: what a policy change does to the names a reviewer already signed off. A
// baseline of ten accepted names, and a policy change that would un-accept two of
// them: the diff has to say which two, because that is the question being asked.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const FIXTURES = path.join(ROOT, 'fixtures', 'policy-diff');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. Two of the ten accepted names would no longer be accepted, and both are named.
{
  const res = run(['policy', 'diff', path.join(FIXTURES, 'before.json'), path.join(FIXTURES, 'after.json'),
    '--against-baseline', path.join(FIXTURES, 'baseline.json')]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /2 accepted name\(s\) would no longer be accepted:/, 'the count is said in words:\n' + res.stdout);
  assert.match(res.stdout, /npm:delta/, 'the first name is named:\n' + res.stdout);
  assert.match(res.stdout, /npm:hotel/, 'and the second:\n' + res.stdout);
  assert.ok(!/npm:alpha/.test(res.stdout.split('would no longer be accepted')[1] || ''), 'a name that stays accepted is not listed as lost');
}

// 2. The same answer in JSON, with the counts a reviewer can check.
{
  const res = run(['policy', 'diff', path.join(FIXTURES, 'before.json'), path.join(FIXTURES, 'after.json'),
    '--against-baseline', path.join(FIXTURES, 'baseline.json'), '--json']);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.accepted.accepted, 10, 'the baseline accepts ten names');
  assert.strictEqual(doc.accepted.unaccepted, 2, 'two would be lost');
  assert.strictEqual(doc.accepted.stillAccepted, 8, 'eight stay');
  assert.deepStrictEqual(doc.unaccepted.sort(), ['npm:delta', 'npm:hotel'], 'and the names are the two the change removed');
  assert.match(doc.summary, /2 of the 10 accepted name\(s\) would no longer be accepted/, 'the sentence matches the counts');
}

// 3. A change that removes nothing accepted says so plainly.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-diff-'));
  fs.copyFileSync(path.join(FIXTURES, 'baseline.json'), path.join(dir, 'baseline.json'));
  const before = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'before.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'same.json'), JSON.stringify(before, null, 2));
  const res = run(['policy', 'diff', path.join(FIXTURES, 'before.json'), path.join(dir, 'same.json'),
    '--against-baseline', path.join(dir, 'baseline.json')]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /every accepted name stays accepted/, 'nothing lost is said in those words:\n' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
}

// 4. A waiver whose date has passed is not an acceptance, so a change cannot "lose"
//    something that had already lapsed.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-diff-expired-'));
  const lapsed = { policyVersion: 1, ignore: [
    { name: 'npm:alpha', reason: 'lapsed', until: '2020-01-01', owner: 'ops' },
    { name: 'npm:bravo', reason: 'live', until: '2099-01-01', owner: 'ops' }
  ] };
  const after = { policyVersion: 1, ignore: [
    { name: 'npm:bravo', reason: 'live', until: '2099-01-01', owner: 'ops' }
  ] };
  fs.writeFileSync(path.join(dir, 'before.json'), JSON.stringify(lapsed, null, 2));
  fs.writeFileSync(path.join(dir, 'after.json'), JSON.stringify(after, null, 2));
  fs.writeFileSync(path.join(dir, 'baseline.json'), JSON.stringify({ names: ['npm:alpha', 'npm:bravo'] }, null, 2));
  const res = run(['policy', 'diff', path.join(dir, 'before.json'), path.join(dir, 'after.json'),
    '--against-baseline', path.join(dir, 'baseline.json'), '--json']);
  const doc = JSON.parse(res.stdout);
  assert.deepStrictEqual(doc.unaccepted, [], 'a waiver that had already lapsed is not a name this change lost');
  assert.strictEqual(doc.accepted.stillAccepted, 1, 'only the live waiver counted as accepted');
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('policy-diff-baseline suite passed');

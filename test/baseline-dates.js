'use strict';
// 3.7.0: a baseline entry is a decision, and a decision can carry a reason and a
// date. An expired acceptance stops applying, and a malformed one is refused.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const BASE = ['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci'];

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function baseline(names) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-baseline-')), 'baseline.json');
  fs.writeFileSync(file, JSON.stringify({ version: 'test', saved: '2026-12-30', names }));
  return file;
}

const future = '2099-01-01';
const past = '2020-01-01';

// 1. The same entry with a date in the future still accepts; the date alone does
//    not change the answer.
{
  const file = baseline([{ name: 'npm:lodahs', reason: 'known fixture', until: future },
    { name: 'pypi:reqeusts', reason: 'known fixture', until: future }]);
  const res = run(BASE.concat(['--baseline', file]));
  assert.strictEqual(res.status, 0, 'both are accepted: ' + res.stdout);
  assert.match(res.stdout, /2 name\(s\) accepted by the baseline/);
  const doc = JSON.parse(run(BASE.concat(['--baseline', file, '--json'])).stdout);
  assert.strictEqual(doc.summary.accepted, 2);
  assert.strictEqual(doc.summary.baselineExpired, 0);
  console.log('  ok   a dated entry still accepts while its date is ahead');
}

// 2. An expired entry stops applying, and says so on the finding itself.
{
  const file = baseline([{ name: 'npm:lodahs', reason: 'old decision', until: past }]);
  const res = run(BASE.concat(['--baseline', file]));
  assert.strictEqual(res.status, 1, 'the expired acceptance is back to blocking');
  assert.match(res.stdout, /a baseline acceptance for this expired on 2020-01-01/);
  assert.match(res.stdout, /1 baseline acceptance\(s\) expired and no longer apply/);
  const doc = JSON.parse(run(BASE.concat(['--baseline', file, '--json'])).stdout);
  const lodahs = doc.packages.find((p) => p.name === 'lodahs');
  assert.strictEqual(lodahs.accepted, false);
  assert.deepStrictEqual(lodahs.baselineExpired, { until: past, reason: 'old decision' });
  assert.strictEqual(doc.summary.baselineExpired, 1);
  console.log('  ok   an expired acceptance returns the finding, with the date it lapsed');
}

// 3. A baseline nobody can read is refused, not treated as empty.
{
  const cases = [
    ['{"names": {}}', /"names" must be a list/],
    ['{"names": [42]}', /must be a name or an object/],
    ['{"names": [{"reason": "no name"}]}', /needs a "name"/],
    ['{"names": [{"name": "npm:lodahs", "until": "soon"}]}', /"until" must be a date/],
    ['{"names": [{"name": "npm:lodahs", "reason": 7}]}', /"reason" must be text/]
  ];
  for (const [body, why] of cases) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-baseline-bad-'));
    const file = path.join(dir, 'baseline.json');
    fs.writeFileSync(file, body);
    const res = run(BASE.concat(['--baseline', file]));
    assert.strictEqual(res.status, 2, body + ' should be refused: ' + res.stdout);
    assert.match(res.stderr, why);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('  ok   five malformed baselines are refused with the reason');
}

// 4. Saving writes the decision, so the next person reads why and until when.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-baseline-save-'));
  const file = path.join(dir, 'baseline.json');
  const res = run(BASE.concat(['--save-baseline', file, '--baseline-until', '2026-12-31',
    '--baseline-reason', 'known fixture']));
  assert.strictEqual(res.status, 1, 'the fixture still blocks');
  assert.match(res.stdout, /lapses on 2026-12-31/);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepStrictEqual(doc.names[0], { name: 'npm:lodahs', reason: 'known fixture', until: '2026-12-31' });
  assert.strictEqual(doc.names.length, 2);
  // The saved file is a valid baseline in turn.
  assert.strictEqual(run(BASE.concat(['--baseline', file])).status, 0);
  // And a plain save stays a plain list of names.
  const plain = path.join(dir, 'plain.json');
  run(BASE.concat(['--save-baseline', plain]));
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(plain, 'utf8')).names, ['npm:lodahs', 'pypi:reqeusts']);
  // A date that is not a date is refused.
  assert.strictEqual(run(BASE.concat(['--save-baseline', plain, '--baseline-until', 'soon'])).status, 2);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   saving writes the reason and the date, and still writes plain lists');
}

console.log('baseline-dates suite passed');

'use strict';
// 2.2.0: an ignore is a decision, and a decision can have a date. An expired one
// stops applying, and the finding says whose silence lapsed.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-ignore-'));
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'package.json'), path.join(dir, 'package.json'));
  if (config !== undefined) fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify(config, null, 2));
  return dir;
}

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const FUTURE = '2099-01-01';
const PAST = '2020-01-01';

// 1. An ignore with a date in the future silences the finding, as before.
{
  const dir = project({ ignore: [{ name: 'npm:lodahs', reason: 'a fixture, not a real dependency', until: FUTURE }] });
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0, 'an unexpired ignore should silence it: ' + res.stdout);
  assert.match(res.stdout, /1 name\(s\) ignored by config/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an ignore with a future date still silences the finding');
}

// 2. An expired ignore does not. The finding comes back, and says why it lapsed.
{
  const dir = project({ ignore: [{ name: 'npm:lodahs', reason: 'was a fixture', until: PAST }] });
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1, 'an expired ignore must not silence anything');
  assert.match(res.stdout, /lodahs/);
  assert.match(res.stdout, /an ignore for this expired on 2020-01-01: was a fixture/);
  assert.match(res.stdout, /1 ignore\(s\) expired and no longer apply/);

  const doc = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json', '--ci']).stdout);
  assert.strictEqual(doc.summary.expiredIgnores, 1);
  const lodahs = doc.packages.find((p) => p.name === 'lodahs');
  assert.deepStrictEqual(lodahs.ignoreExpired, { until: PAST, reason: 'was a fixture' });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an expired ignore brings the finding back with the date and the reason');
}

// 3. A bare name still works, so an old config keeps its meaning.
{
  const dir = project({ ignore: ['npm:lodahs'] });
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a bare name in "ignore" still works');
}

// 4. A decision with a date that is written wrong is refused, not guessed at.
{
  const badDate = project({ ignore: [{ name: 'npm:lodahs', until: 'next month' }] });
  const res = run(['check', badDate, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 2, 'a bad date must exit 2');
  assert.match(res.stderr, /"until" must be a date, YYYY-MM-DD/);
  fs.rmSync(badDate, { recursive: true, force: true });

  const noName = project({ ignore: [{ reason: 'because' }] });
  const res2 = run(['check', noName, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res2.status, 2);
  assert.match(res2.stderr, /needs a "name"/);
  fs.rmSync(noName, { recursive: true, force: true });
  console.log('  ok   a malformed ignore is refused at load time, exit 2');
}

// 5. The starter config shows the shape, so nobody has to read the source.
{
  const { starter } = require('../src/config.js');
  assert.match(starter(), /"until"/);
  console.log('  ok   the starter config shows an ignore with a reason and a date');
}

console.log('ignore-expiry suite passed');

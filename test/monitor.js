'use strict';
// 8.4.0: `slopwright monitor`. A scheduled run should be quiet about what the team
// already knows and loud only about a finding that was not there last time.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project(deps) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-monitor-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'm', version: '1.0.0', dependencies: deps }));
  return dir;
}

function monitor(dir, ...args) {
  return spawnSync(process.execPath, [CLI, 'monitor', '.', '--offline', '--cache', CACHE, ...args],
    { cwd: dir, encoding: 'utf8' });
}

// 1. The first run records what is there and passes; the second is quiet; a new
//    finding fails it, and --quiet says nothing when there is nothing to say.
{
  const dir = project({ lodahs: '1.0.0' });
  const first = monitor(dir);
  assert.strictEqual(first.status, 0, 'a first run records and passes: ' + first.stdout + first.stderr);
  assert.match(first.stdout, /first recorded run: 1 finding\(s\) recorded as known/);
  assert.match(first.stdout, /KNOWN npm:lodahs/);
  const historyFile = path.join(dir, '.slopwright-history.jsonl');
  const entries = fs.readFileSync(historyFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.strictEqual(entries.length, 1);
  assert.deepStrictEqual(entries[0].findings, ['npm:lodahs'], 'the finding names are recorded');

  const second = monitor(dir);
  assert.strictEqual(second.status, 0, 'nothing new passes');
  assert.match(second.stdout, /no new finding since/);
  assert.doesNotMatch(second.stdout, /NEW /);

  // A new name with a new finding: the run fails, and names only the new one.
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'm', version: '1.0.0', dependencies: { lodahs: '1.0.0', expresss: '4.18.2' }
  }));
  const third = monitor(dir);
  assert.strictEqual(third.status, 1, 'a new finding fails a scheduled run: ' + third.stdout);
  assert.match(third.stdout, /NEW {2}npm:expresss/);
  assert.doesNotMatch(third.stdout, /NEW {2}npm:lodahs/, 'the known finding is not news');

  // --quiet prints nothing when there is nothing new.
  const quiet = monitor(dir, '--quiet');
  assert.strictEqual(quiet.status, 0);
  assert.strictEqual(quiet.stdout.trim(), '', 'a quiet run with nothing new says nothing');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   first run records, the next is quiet, a new finding fails, --quiet is silent');
}

// 2. A name nobody could check is exit 2, because a scheduled run that cannot see the
//    registry must not report all clear.
{
  const dir = project({ 'never-recorded-name': '1.0.0' });
  const res = monitor(dir);
  assert.strictEqual(res.status, 2, 'an unchecked name is exit 2: ' + res.stdout);
  assert.match(res.stdout, /could not be checked/);
  assert.match(res.stdout, /exit 2: something could not be checked/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a run that could not check a name is exit 2, not all clear');
}

// 3. A history file it cannot read is a refusal before any scan.
{
  const dir = project({ lodahs: '1.0.0' });
  fs.writeFileSync(path.join(dir, '.slopwright-history.jsonl'), 'not json\n');
  const res = monitor(dir);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /is not valid JSON/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a broken history stops a scheduled run before it scans');
}

console.log('monitor suite passed');

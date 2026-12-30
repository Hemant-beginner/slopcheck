'use strict';
// 9.6.0: `monitor --state`. A scheduled run with a memory of its own: the findings it has
// already reported, and since when. First run records and passes; after that only a finding
// that was not there last time fails the run; a finding that went away is reported as gone,
// because a monitor that only ever adds is a monitor nobody trusts.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}
function monitor(target, state, extra = []) {
  return run(['monitor', target, '--offline', '--cache', CACHE, '--state', state].concat(extra));
}
function statePath() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-monitor-')), 'state.json');
}

// 1. A first run records what is there and passes: a scheduler must not fail on its first
//    night for findings it inherited.
{
  const state = statePath();
  const first = monitor('fixtures/before', state);
  assert.strictEqual(first.status, 0, 'the first run passes: ' + first.stdout);
  assert.match(first.stdout, /first recorded run: 2 finding\(s\) recorded as known/);
  assert.match(first.stdout, /KNOWN npm:lodahs/);
  const doc = JSON.parse(fs.readFileSync(state, 'utf8'));
  assert.strictEqual(doc.runs, 1);
  assert.deepStrictEqual(Object.keys(doc.known).sort(), ['npm:lodahs', 'pypi:reqeusts']);
  assert.ok(doc.known['npm:lodahs'].firstSeen, 'each known finding records since when');
  console.log('  ok   a first run records what it found and passes');
}

// 2. The same tree again is nothing new, and the memory keeps counting without losing the
//    date a finding was first seen.
{
  const state = statePath();
  monitor('fixtures/before', state);
  const firstSeen = JSON.parse(fs.readFileSync(state, 'utf8')).known['npm:lodahs'].firstSeen;
  const second = monitor('fixtures/before', state);
  assert.strictEqual(second.status, 0);
  assert.match(second.stdout, /no new finding since /);
  const doc = JSON.parse(fs.readFileSync(state, 'utf8'));
  assert.strictEqual(doc.runs, 2, 'the memory counts its runs');
  assert.strictEqual(doc.known['npm:lodahs'].firstSeen, firstSeen, 'and does not move the date it first saw a finding');
  console.log('  ok   a second run of the same tree is nothing new, and the dates stay put');
}

// 3. A finding that was not there last time fails the run, and is the only thing called
//    new.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-monitor-grow-'));
  const state = path.join(dir, 'state.json');
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: { lodahs: '1.0.0' } }));
  const first = monitor(repo, state);
  assert.strictEqual(first.status, 0);
  // The new finding is a PyPI name this time, so the manifest that carries it is a
  // requirements file rather than the package.json the first run already had.
  fs.writeFileSync(path.join(repo, 'requirements.txt'), 'reqeusts==2.31.0\n');
  const second = monitor(repo, state);
  assert.strictEqual(second.status, 1, 'a finding that was not there last time is exit 1: ' + second.stdout);
  assert.match(second.stdout, /NEW\s+pypi:reqeusts/);
  assert.strictEqual(/NEW\s+npm:lodahs/.test(second.stdout), false, 'the known finding is not called new');
  console.log('  ok   a new finding fails the run, and only that finding is new');
}

// 4. A finding that goes away is reported gone and dropped from the memory, so a fixed
//    problem does not haunt the state file for ever.
{
  const state = statePath();
  monitor('fixtures/before', state);
  const gone = monitor('fixtures/clean', state);
  assert.strictEqual(gone.status, 0);
  assert.match(gone.stdout, /GONE\s+npm:lodahs/);
  const doc = JSON.parse(fs.readFileSync(state, 'utf8'));
  assert.deepStrictEqual(doc.known, {}, 'the memory holds only what is still there');
  console.log('  ok   a finding that went away is reported gone and dropped');
}

// 5. A state file nobody can read is a refusal before the scan: reporting everything as
//    new, or nothing, would both be a lie, and neither is a choice this tool makes.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-monitor-bad-'));
  const state = path.join(dir, 'state.json');
  fs.writeFileSync(state, '{not json\n');
  const res = monitor('fixtures/before', state);
  assert.strictEqual(res.status, 2, 'a corrupt memory is exit 2');
  assert.match(res.stderr, /is not valid JSON/);
  assert.strictEqual(fs.readFileSync(state, 'utf8'), '{not json\n', 'and the file is left exactly as it was');
  console.log('  ok   a state file nobody can read is a refusal, and it is not overwritten');
}

// 6. One memory at a time.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-monitor-both-'));
  const res = run(['monitor', 'fixtures/before', '--offline', '--cache', CACHE,
    '--state', path.join(dir, 'state.json'), '--history', path.join(dir, 'history.jsonl')]);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /one memory: --state or --history, not both/);
  console.log('  ok   asking for two memories is a refusal');
}

// 7. A name nobody could check is still exit 2, whatever the memory says.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-monitor-unchecked-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: { 'nobody-has-this-name-xyzzy': '1.0.0' } }));
  const res = run(['monitor', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--state', path.join(dir, 'state.json')]);
  assert.strictEqual(res.status, 2, 'an unchecked name is exit 2 on a first run too');
  assert.match(res.stdout, /could not be checked/);
  console.log('  ok   an unchecked name is exit 2 even on a first run');
}

console.log('monitor-state suite passed');

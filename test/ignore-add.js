'use strict';
// 4.4.0: an ignore is a decision, so it is written with a reason and a date - and
// writing it must not delete the comments somebody left in the config.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { addEntry, findKey } = require('../src/ignore.js');
const config = require('../src/config.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function dir(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-ignore-'));
  for (const [name, body] of Object.entries(files || {})) fs.writeFileSync(path.join(d, name), body);
  return d;
}

function run(cwd, args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. A starter config keeps every comment, and the entry lands inside ignore.
{
  const d = dir();
  assert.strictEqual(run(d, ['init']).status, 0);
  const before = fs.readFileSync(path.join(d, '.slopwrightrc.json'), 'utf8');
  const res = run(d, ['ignore', 'add', 'npm:lodahs', '--reason', 'test fixture', '--until', '2026-12-31', '--owner', '@tester']);
  assert.strictEqual(res.status, 0, res.stderr);
  const after = fs.readFileSync(path.join(d, '.slopwrightrc.json'), 'utf8');
  const comments = before.split('\n').filter((l) => l.trim().startsWith('//'));
  for (const line of comments) assert.ok(after.includes(line), 'the comment survived: ' + line);
  const parsed = config.parse(after, 'test');
  assert.deepStrictEqual(parsed.ignore, [{ name: 'npm:lodahs', reason: 'test fixture', until: '2026-12-31', owner: '@tester', decided: new Date().toISOString().slice(0, 10) }]);
  console.log('  ok   a starter config keeps its comments and gains the entry');
}

// 2. Adding to a config with no ignore key, and to one with entries already.
{
  const empty = dir({ '.slopwrightrc.json': '{}' });
  assert.strictEqual(run(empty, ['ignore', 'add', 'npm:x', '--reason', 'why', '--owner', '@tester']).status, 0);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(empty, '.slopwrightrc.json'), 'utf8')),
    { ignore: [{ name: 'npm:x', reason: 'why', owner: '@tester', decided: new Date().toISOString().slice(0, 10) }] });

  const existing = dir({ '.slopwrightrc.json': '{"ignore": ["npm:a"], "failOn": "warn"}' });
  assert.strictEqual(run(existing, ['ignore', 'add', 'npm:b', '--reason', 'why', '--owner', '@tester']).status, 0);
  const parsed = JSON.parse(fs.readFileSync(path.join(existing, '.slopwrightrc.json'), 'utf8'));
  assert.strictEqual(parsed.failOn, 'warn', 'the other keys are untouched');
  assert.strictEqual(parsed.ignore.length, 2);
  assert.deepStrictEqual(parsed.ignore[1], { name: 'npm:b', reason: 'why', owner: '@tester', decided: new Date().toISOString().slice(0, 10) });
  console.log('  ok   a config with no ignore key, and one with entries, both take the entry');
}

// 3. A silence with no reason is refused: that is the whole point.
{
  const d = dir({ '.slopwrightrc.json': '{}' });
  const res = run(d, ['ignore', 'add', 'npm:x', '--owner', '@tester']);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /give --reason, because a silence with no reason is a trap/);
  assert.strictEqual(fs.readFileSync(path.join(d, '.slopwrightrc.json'), 'utf8'), '{}', 'nothing was written');
  const badDate = run(d, ['ignore', 'add', 'npm:x', '--reason', 'why', '--until', 'soon', '--owner', '@tester']);
  assert.strictEqual(badDate.status, 2);
  assert.match(badDate.stderr, /--until must be a date/);
  console.log('  ok   no reason and a bad date are both refused, with nothing written');
}

// 4. A name already ignored is refused rather than written twice.
{
  const d = dir({ '.slopwrightrc.json': '{"ignore": [{"name": "npm:x", "reason": "first"}]}' });
  const res = run(d, ['ignore', 'add', 'npm:x', '--reason', 'second', '--owner', '@tester']);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /already ignored: npm:x/);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(d, '.slopwrightrc.json'), 'utf8')).ignore.length, 1);
  console.log('  ok   a name already ignored is not written twice');
}

// 5. A config that does not parse is reported, not patched.
{
  const d = dir({ '.slopwrightrc.json': '{"ignore": [}' });
  const res = run(d, ['ignore', 'add', 'npm:x', '--reason', 'why', '--owner', '@tester']);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /bad config/);
  assert.strictEqual(fs.readFileSync(path.join(d, '.slopwrightrc.json'), 'utf8'), '{"ignore": [}', 'left alone');
  console.log('  ok   a config that does not parse is reported and left alone');
}

// 6. The insertion finds the key even when a string contains a brace.
{
  // "cache" is a known key, and its value is a string with a brace in it.
  const raw = '{"cache": "a } brace", "ignore": ["npm:a"]}';
  assert.ok(findKey(raw, 'ignore') > 0, 'the key is found past a brace inside a string');
  const added = addEntry(raw, { name: 'npm:b', reason: 'r' });
  assert.strictEqual(added.error, undefined);
  assert.deepStrictEqual(JSON.parse(added.text).ignore.length, 2);
  console.log('  ok   a brace inside a string does not confuse the edit');
}

// 7. The ignore takes effect: the same scan goes quiet.
{
  const d = dir({ 'package.json': JSON.stringify({ name: 'x', dependencies: { lodahs: '^1.0.0' } }) });
  const cache = path.join(ROOT, 'test', 'fixtures', 'cache.json');
  const before = spawnSync(process.execPath, [CLI, 'check', d, '--offline', '--cache', cache, '--ci'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(before.status, 1);
  assert.strictEqual(run(d, ['ignore', 'add', 'npm:lodahs', '--reason', 'fixture', '--owner', '@tester']).status, 0);
  const after = spawnSync(process.execPath, [CLI, 'check', d, '--offline', '--cache', cache, '--ci'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(after.status, 0, 'the ignored name no longer fails the run: ' + after.stdout);
  assert.match(after.stdout, /1 name\(s\) ignored by config/, 'and the run says it was ignored');
  console.log('  ok   the written ignore takes effect, and the run says so');
}

console.log('ignore-add suite passed');

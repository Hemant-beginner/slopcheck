'use strict';
// 17.8.0: doctor --fix. doctor diagnoses and stops; three of its checks name something
// mechanical, and only those three are repaired - a cache that cannot be read, a snapshot
// that can be rebuilt from that cache, and a config with a key this build does not read.
// Everything else is refused with the reason, because a repair nobody can explain is a
// second bug.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function dir(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-doctorfix-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(d, name), body);
  return d;
}
function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. A cache that cannot be read is rewritten as an empty one, and the tool says what it
// dropped rather than pretending nothing happened.
{
  const d = dir({ '.slopwright-cache.json': 'not json at all' });
  const res = run(['doctor', '--fix', '--offline'], d);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /fixed\s+cache/, res.stdout);
  assert.match(res.stdout, /unreadable data dropped/, res.stdout);
  const doc = JSON.parse(fs.readFileSync(path.join(d, '.slopwright-cache.json'), 'utf8'));
  assert.deepStrictEqual(doc, { entries: {} }, 'the cache is a valid empty cache');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   an unreadable cache is rewritten, and the repair says what it dropped');
}

// 2. A config with a key this build does not read has that key removed, and the rest of the
// file - comments, order, the keys that are read - is left as it was.
{
  const d = dir({ '.slopwrightrc.json': '{\n  "failOn": "block",\n  "deadKey": true\n}\n' });
  const res = run(['doctor', '--fix', '--offline'], d);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /fixed\s+config/, res.stdout);
  assert.match(res.stdout, /removed deadKey/, res.stdout);
  const after = fs.readFileSync(path.join(d, '.slopwrightrc.json'), 'utf8');
  assert.ok(!after.includes('deadKey'), 'the dead key is gone: ' + after);
  assert.ok(after.includes('"failOn": "block"'), 'and the live one is untouched: ' + after);
  assert.doesNotThrow(() => JSON.parse(after), 'and the file still parses: ' + after);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a dead key is removed and the rest of the config is left alone');
}

// 3. A config this tool cannot repair is refused, not rewritten.
{
  const d = dir({ '.slopwrightrc.json': '{ this is not json at all\n' });
  const before = fs.readFileSync(path.join(d, '.slopwrightrc.json'), 'utf8');
  const res = run(['doctor', '--fix', '--offline'], d);
  assert.strictEqual(res.status, 1, 'a refusal exits 1: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /REFUSED\s+config/, res.stdout);
  assert.strictEqual(fs.readFileSync(path.join(d, '.slopwrightrc.json'), 'utf8'), before, 'and writes nothing');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a config it cannot repair is refused and left alone');
}

// 4. A snapshot that can be rebuilt from the cache is rebuilt; one that cannot is refused
// with the command that would do it.
{
  const { repair } = require('../src/doctor.js');
  const d = dir({
    '.slopwright-cache.json': JSON.stringify({ entries: { 'npm:lodash': { t: Date.now(), v: { status: 200, body: { name: 'lodash' } } } } }),
    'snapshot.json': JSON.stringify({ generated: '2020-01-01', entries: {} })
  });
  const snapshotFile = path.join(d, 'snapshot.json');
  const result = { checks: [{ id: 'snapshot', status: 'warn', detail: 'stale' }, { id: 'cache', status: 'ok', detail: '' }, { id: 'config', status: 'ok', detail: '' }] };
  const rows = repair(result, { root: d, flags: {}, snapshotFile });
  const snap = rows.find((r) => r.id === 'snapshot');
  assert.strictEqual(snap.status, 'fixed', JSON.stringify(rows));
  const rebuilt = JSON.parse(fs.readFileSync(snapshotFile, 'utf8'));
  assert.ok(rebuilt.entries['npm:lodash'], 'the snapshot carries the cached answer');

  const empty = dir({ '.slopwright-cache.json': JSON.stringify({ entries: {} }) });
  const rows2 = repair({ checks: [{ id: 'snapshot', status: 'warn', detail: 'stale' }] },
    { root: empty, flags: {}, snapshotFile: path.join(empty, 'snapshot.json') });
  assert.strictEqual(rows2[0].status, 'refused', JSON.stringify(rows2));
  assert.match(rows2[0].detail, /update-db/, 'and names the command that would');
  fs.rmSync(d, { recursive: true, force: true });
  fs.rmSync(empty, { recursive: true, force: true });
  console.log('  ok   a snapshot is rebuilt from a warm cache, and refused without one');
}

console.log('doctor-fix suite passed');

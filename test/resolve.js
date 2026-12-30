'use strict';
// 11.0.0: the block proved. `slopwright resolve` answers the version question on
// its own: from the manifest alone, would every range install? The document is
// schema-pinned, every failure names the constraint that caused it, and the nine
// corpus projects are the oracle: what their lock contains must not be a failure.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'resolve.schema.json'), 'utf8'));
const { validate } = require('../src/schema.js');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. A range nothing satisfies fails, and the document says which constraint.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-resolve-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({
    name: 'x', dependencies: { express: '^4.19.2', prettier: '^99.0.0' }
  }, null, 2));
  const res = run(['resolve', d, '--offline', '--cache', CACHE, '--json']);
  assert.strictEqual(res.status, 1, 'a range nothing satisfies is exit 1:\n' + res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.deepStrictEqual(validate(SCHEMA, doc), [], 'the document matches its schema');
  const failure = doc.failures.find((f) => f.name === 'prettier');
  assert.ok(failure, 'the failure is named: ' + JSON.stringify(doc.failures));
  assert.strictEqual(failure.spec, '^99.0.0', 'with the spec that caused it');
  assert.match(failure.reason, /no published version satisfies \^99\.0\.0/, failure.reason);
  assert.ok(doc.resolved.find((r) => r.name === 'express' && r.status === 'satisfied'), 'and the one that works is satisfied');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a range nothing satisfies fails, with the constraint named');
}

// 2. Nothing to check is not a pass: unchecked ranges are exit 2.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-resolve2-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({
    name: 'x', dependencies: { 'not-in-the-cache-at-all': '^1.0.0' }
  }, null, 2));
  const res = run(['resolve', d, '--offline', '--cache', CACHE, '--json']);
  assert.strictEqual(res.status, 2, 'an unchecked range is exit 2, got ' + res.status + '\n' + res.stdout);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.summary.unchecked, 1);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a range nobody could check is exit 2, not a pass');
}

// 3. The nine corpus projects are the oracle: a version their own lock contains
//    is never reported as a failure, and every failure is a name the scan blocks.
{
  const resolve = run(['resolve', path.join(ROOT, 'fixtures', 'corpus'), '--offline', '--cache', CACHE, '--json']);
  const doc = JSON.parse(resolve.stdout);
  assert.deepStrictEqual(validate(SCHEMA, doc), [], 'the corpus document matches the schema');
  const scan = run(['check', path.join(ROOT, 'fixtures', 'corpus'), '--offline', '--cache', CACHE, '--json']);
  const blocked = new Set(JSON.parse(scan.stdout).packages.filter((p) => p.verdict === 'block').map((p) => p.name));
  for (const failure of doc.failures) {
    assert.ok(blocked.has(failure.name), 'a resolve failure that the scan does not block would be a false alarm: ' + failure.name);
  }
  // And the corpus really was read: nine projects, and ranges found in them.
  assert.ok(doc.summary.ranges >= 9, 'the corpus contributes ranges: ' + doc.summary.ranges);
  assert.ok(doc.summary.satisfied >= 1, 'and at least one of them resolves');
  console.log('  ok   across the nine corpus projects, every resolve failure is a name the scan blocks');
}

console.log('resolve suite passed');

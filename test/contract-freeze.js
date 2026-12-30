'use strict';
// 10.0.0: the contract, checked rather than claimed. Two halves: every command that writes
// JSON is validated against the schema it ships, and every document this tool has ever
// written (schemas 3 to 9, checked in) is read by the current reader.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { upgrade } = require('../src/run.js');
const { reader } = require('../src/contract.js');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. Every command's document matches the schema it ships, and the reader accepts a
//    document from every schema version in the fixture set.
{
  const res = run(['contract']);
  assert.strictEqual(res.status, 0, 'the contract holds: ' + res.stdout);
  assert.match(res.stdout, /the contract holds/);
  assert.match(res.stdout, /ok {4}check/);
  assert.match(res.stdout, /ok {4}merge/);
  assert.match(res.stdout, /ok {4}history/);
  assert.match(res.stdout, /upgraded/, 'the older documents are upgraded, not refused');
  console.log('  ok   every command matches its schema, and every old document is read');
}

// 2. The fixture set covers every schema version the tool has written, with no gap: a
//    reader tested only against the versions it happened to have is a reader with a hole.
{
  const docs = reader();
  const versions = docs.map((d) => d.doc.schemaVersion).sort((a, b) => a - b);
  assert.deepStrictEqual(versions, [3, 4, 5, 6, 7, 8, 9], 'one document per version from 3 to 9');
  for (const { file, doc } of docs) {
    const up = upgrade(doc);
    assert.ok(up, file + ' should be readable');
    assert.strictEqual(up.from, doc.schemaVersion);
    assert.strictEqual(up.upgraded, true, file + ' has no run record, so it is upgraded');
    assert.strictEqual(up.doc.schemaVersion, SCHEMA_VERSION, 'and comes out as the current schema');
    assert.match(up.doc.run.id, /^[0-9a-f]{16}$/, 'with a run id derived from its own findings');
  }
  console.log('  ok   one document per schema version 3 to 9, each read and upgraded');
}

// 3. The check is not a rubber stamp: a document that breaks its schema is caught.
{
  const { validate } = require('../src/schema.js');
  const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'check.schema.json'), 'utf8'));
  const doc = JSON.parse(run(['check', 'fixtures/clean', '--offline', '--cache', path.join(ROOT, 'test', 'fixtures', 'cache.json'), '--json']).stdout);
  assert.deepStrictEqual(validate(schema, doc), [], 'the real document is valid');
  delete doc.run;
  assert.ok(validate(schema, doc).length > 0, 'a missing run record is caught');
  console.log('  ok   the check catches a document that breaks its schema');
}

// 4. The JSON form of the check is the same reading as data.
{
  const doc = JSON.parse(run(['contract', '--json']).stdout);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(doc.exitCode, 0);
  assert.strictEqual(doc.summary.failed, 0);
  assert.strictEqual(doc.summary.documents, 7);
  assert.deepStrictEqual(doc.reader.map((r) => r.from), [3, 4, 5, 6, 7, 8, 9]);
  console.log('  ok   contract --json carries the same reading');
}

console.log('contract-freeze suite passed');

'use strict';
// 19.4.0: version negotiation. A reader accepts documents from schema 3 to the one it
// writes, reports which version it read, and refuses a document older than a floor the
// caller sets - rather than guessing at a document it was never built to read.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const runRecord = require('../src/run.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CONTRACT = path.join(ROOT, 'fixtures', 'contract');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. One document per version, from 3 to the current writer, and each says what it read.
{
  const doc = JSON.parse(run(['contract', '--json']).stdout);
  assert.deepStrictEqual(doc.readerRange, { from: runRecord.MIN_SCHEMA, to: runRecord.CURRENT_SCHEMA });
  const versions = doc.reader.map((row) => row.from).sort((a, b) => a - b);
  assert.deepStrictEqual(versions, [3, 4, 5, 6, 7, 8, 9], 'one document per version is read');
  for (const row of doc.reader) {
    assert.strictEqual(row.ok, true, row.file + ' did not read');
    assert.strictEqual(row.upgraded, true, row.file + ' should be upgraded to the current schema');
  }
  console.log('  ok   a document per version from 3 to 9 reads, and each reports what it was');
}

// 2. A document at the current version reads as itself, not as an upgrade.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-negotiation-'));
  const file = path.join(dir, 'current.json');
  fs.writeFileSync(file, run(['check', 'fixtures/clean', '--offline', '--cache', path.join(ROOT, 'test', 'fixtures', 'cache.json'), '--json']).stdout);
  const read = run(['contract', '--doc', file, '--schema', path.join(ROOT, 'schema', 'check.schema.json'), '--json']);
  assert.strictEqual(read.status, 0, read.stdout + read.stderr);
  const doc = JSON.parse(read.stdout);
  assert.strictEqual(doc.valid, true);
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).schemaVersion, runRecord.CURRENT_SCHEMA);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a document at the current version reads as itself');
}

// 3. A floor refuses what is older than it, and names both numbers.
{
  const older = path.join(CONTRACT, 'schema-3.json');
  const newer = path.join(CONTRACT, 'schema-9.json');
  const refused = run(['contract', '--doc', older, '--schema', path.join(ROOT, 'schema', 'check.schema.json'),
    '--require-schema', '9', '--explain-exit']);
  assert.strictEqual(refused.status, 2, refused.stdout + refused.stderr);
  assert.match(refused.stderr, /is schema 3, older than the floor of 9/, refused.stderr);
  assert.match(refused.stdout, /the document is schema 3 and the floor asked for is 9/, 'the reason is recorded');

  const allowed = run(['contract', '--doc', newer, '--schema', path.join(ROOT, 'schema', 'check.schema.json'), '--require-schema', '9']);
  assert.notStrictEqual(allowed.status, 2, 'a document at the floor is not refused: ' + allowed.stdout + allowed.stderr);
  console.log('  ok   a document older than the floor is refused, and both versions are named');
}

// 4. A floor on the whole contract marks the documents below it, and the summary counts them.
{
  const doc = JSON.parse(run(['contract', '--json', '--require-schema', '7']).stdout);
  const below = doc.reader.filter((row) => row.belowFloor).map((row) => row.from);
  assert.deepStrictEqual(below, [3, 4, 5, 6]);
  assert.ok(doc.summary.failed >= below.length);
  assert.strictEqual(doc.exitCode, 1);
  console.log('  ok   a floor on the whole contract marks what is below it');
}

// 5. A document older than the reader accepts is refused as unknown, not upgraded by guess.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-negotiation-old-'));
  const file = path.join(dir, 'schema-2.json');
  fs.writeFileSync(file, JSON.stringify({ schemaVersion: 2, packages: [] }) + '\n');
  const read = run(['contract', '--doc', file, '--schema', path.join(ROOT, 'schema', 'check.schema.json'), '--json']);
  assert.notStrictEqual(read.status, 0, 'a schema 2 document does not validate against schema 10');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a document older than the reader accepts is not read as if it were new');
}

console.log('version-negotiation suite passed');

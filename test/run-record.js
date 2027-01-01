'use strict';
// 9.0.0: the run record. Every report says which run it is, and the id comes from what
// the run found rather than from when it ran: two scans of the same tree agree on any
// machine and any clock, and a changed finding changes the id. That is what lets a merge
// or a history entry name a run without trusting a timestamp.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { validate } = require('../src/schema.js');
const { SCHEMA_VERSION } = require('./schema-version.js');
const { findingsId, record, upgrade, CURRENT_SCHEMA } = require('../src/run.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const CHECK_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'check.schema.json'), 'utf8'));
const MERGE_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'merge.schema.json'), 'utf8'));

function json(args) {
  const res = spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
  return { doc: JSON.parse(res.stdout), status: res.status, stderr: res.stderr };
}

// 1. The id is the findings, not the clock or the path: the same tree twice is one id,
//    and the order the results arrive in does not matter.
{
  const a = json(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--json']).doc;
  const b = json(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--json']).doc;
  assert.strictEqual(a.schemaVersion, SCHEMA_VERSION, 'a report carries the current schema version');
  assert.deepStrictEqual(validate(CHECK_SCHEMA, a), [], 'check --json matches the schema-9 contract');
  assert.match(a.run.id, /^[0-9a-f]{16}$/, 'the run id is 16 hex characters');
  assert.strictEqual(a.run.id, b.run.id, 'two scans of the same tree are the same run');
  assert.notStrictEqual(a.run.at, null, 'and the record still says when it ran');
  const shuffled = a.packages.slice().reverse();
  assert.strictEqual(findingsId(shuffled), a.run.id, 'the id does not depend on the order of the results');
  console.log('  ok   the same tree is the same run id, whatever the order or the clock');
}

// 2. A different finding is a different run. An id that survived a changed verdict would
//    be worse than no id, because it would look like nothing changed.
{
  const clean = json(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--json']).doc;
  const blocked = json(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--json']).doc;
  assert.notStrictEqual(clean.run.id, blocked.run.id, 'a blocked tree is not the same run as a clean one');
  const moved = blocked.packages.map((p) => ({ ...p }));
  moved[0] = { ...moved[0], verdict: moved[0].verdict === 'ok' ? 'warn' : 'ok' };
  assert.notStrictEqual(findingsId(moved), blocked.run.id, 'a changed verdict changes the id');
  const accepted = blocked.packages.map((p) => ({ ...p }));
  accepted[0] = { ...accepted[0], accepted: !accepted[0].accepted };
  assert.notStrictEqual(findingsId(accepted), blocked.run.id, 'a baseline acceptance is part of the run');
  console.log('  ok   a changed verdict or acceptance is a different run');
}

// 3. A merge of 9 documents has its own run id, over the merged findings, and nothing
//    needed upgrading.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-run-'));
  const write = (name) => {
    const doc = json(['check', name, '--offline', '--cache', CACHE, '--json']).doc;
    const file = path.join(dir, path.basename(name) + '.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    return { file, doc };
  };
  const a = write('fixtures/clean');
  const b = write('fixtures/before');
  const res = spawnSync(process.execPath, [CLI, 'report', '--merge', a.file, b.file, '--json'], { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(res.stdout);
  assert.deepStrictEqual(validate(MERGE_SCHEMA, doc), [], 'merge --json matches the schema-9 contract');
  assert.deepStrictEqual(doc.upgraded, [], 'two 9 documents need no upgrading');
  assert.strictEqual(doc.run.id, findingsId(doc.packages), 'the merged run id is the merged findings');
  console.log('  ok   a merge of two 9 reports carries its own run id');
}

// 4. A 9 reader reads an 8 document, and says so. The id it derives is the id a 9 scan of
//    the same findings would produce, so nothing is invented.
{
  const old = {
    schemaVersion: 8, version: '8.9.0', root: '/tmp/old',
    filesScanned: 2,
    summary: { blocked: 1, warned: 0, ok: 1, unknown: 0 },
    packages: [
      { name: 'lodahs', ecosystem: 'npm', verdict: 'block', rule: 'near-name', reason: 'one edit from lodash' },
      { name: 'left-pad', ecosystem: 'npm', verdict: 'ok', rule: null, reason: 'real' }
    ]
  };
  const up = upgrade(old);
  assert.strictEqual(up.from, 8);
  assert.strictEqual(up.upgraded, true);
  assert.strictEqual(CURRENT_SCHEMA, SCHEMA_VERSION, 'the reader upgrades to the schema the tool ships');
  assert.strictEqual(up.doc.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(up.doc.run.id, findingsId(old.packages), 'the id is derived from the findings in the document');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-run8-'));
  const file = path.join(dir, 'old.json');
  fs.writeFileSync(file, JSON.stringify(old));
  const res = spawnSync(process.execPath, [CLI, 'report', '--merge', file, '--json'], { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(res.status, 1, 'the merged verdict still blocks');
  assert.deepStrictEqual(doc.upgraded, [{ file, from: 8 }], 'the merge names the document it upgraded');
  assert.strictEqual(doc.run.id, findingsId(doc.packages));
  console.log('  ok   an 8 document is read, upgraded, and the merge says so');
}

// 5. A document from a schema this reader does not know is refused, not guessed at.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-run-bad-'));
  const file = path.join(dir, 'ancient.json');
  fs.writeFileSync(file, JSON.stringify({ schemaVersion: 2, packages: [] }));
  const res = spawnSync(process.execPath, [CLI, 'report', '--merge', file, '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 2, 'an unknown schema version is exit 2');
  assert.match(res.stderr, new RegExp('is not one this reader knows \\(3 to ' + CURRENT_SCHEMA + '\\)'));
  assert.strictEqual(upgrade({ schemaVersion: 2 }), null);
  console.log('  ok   an unknown schema version is refused with the range it does know');
}

// 6. The history record carries the run id, so a page can name the run that added a name.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-run-hist-'));
  const file = path.join(dir, 'history.jsonl');
  const first = json(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--history', file, '--json']).doc;
  json(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--history', file, '--json']);
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.strictEqual(lines[0].runId, first.run.id, 'the recorded entry names the run it came from');
  assert.notStrictEqual(lines[0].runId, lines[1].runId, 'and two different runs are two different ids');
  const hist = json(['history', '--history', file, '--json']).doc;
  assert.strictEqual(hist.rows[0].runId, lines[0].runId, 'the history reading carries the id through');
  assert.strictEqual(hist.changes[0].runId, lines[1].runId, 'and so does the change between two runs');
  console.log('  ok   the history record and the history page carry the run id');
}

console.log('run-record suite passed');

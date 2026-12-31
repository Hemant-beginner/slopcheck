'use strict';
// 18.5.0: an in-toto statement of a run, and the shipped check for one. The statement is
// built from the run manifest, so the subjects are the files that run wrote and the
// predicate is what it found. A statement edited after the fact, a report edited after the
// fact, and a manifest edited after the fact are three different failures, told apart.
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

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-attest-'));
const report = path.join(dir, 'report.json');
const manifest = path.join(dir, 'run-manifest.json');
const statementFile = path.join(dir, 'attestation.json');

const scan = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--json-file', report, '--manifest', manifest]);
assert.strictEqual(scan.status, 1, 'the fixture has blocked packages');
const made = run(['attest', manifest]);
assert.strictEqual(made.status, 0, made.stdout + made.stderr);
assert.match(made.stdout, /1 subject\(s\), 2 finding\(s\)/);

// 1. The statement is the shape a supply-chain review reads, and it says what the run found.
{
  const statement = JSON.parse(fs.readFileSync(statementFile, 'utf8'));
  assert.strictEqual(statement._type, 'https://in-toto.io/Statement/v1');
  assert.strictEqual(statement.predicateType, 'https://slopwright.dev/attestation/v1');
  assert.strictEqual(statement.subject.length, 1);
  assert.strictEqual(statement.subject[0].name, 'report.json');
  assert.match(statement.subject[0].digest.sha256, /^[0-9a-f]{64}$/);
  const manifestDoc = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  assert.strictEqual(statement.subject[0].digest.sha256, manifestDoc.artifacts[0].sha256,
    'the subject hash is the manifest hash, not a second reading');
  assert.strictEqual(statement.predicate.runId, manifestDoc.runId);
  assert.deepStrictEqual(statement.predicate.findings.packages.map((p) => p.name).sort(), ['lodahs', 'reqeusts']);
  assert.ok(statement.predicate.manifest.sha256, 'the statement names the manifest it speaks for');
  console.log('  ok   the statement carries the manifest\'s subjects and the run\'s findings');
}

// 2. A valid statement verifies.
{
  const check = run(['attest', '--verify', statementFile, '--json']);
  assert.strictEqual(check.status, 0, check.stdout + check.stderr);
  const doc = JSON.parse(check.stdout);
  assert.strictEqual(doc.ok, 1);
  assert.strictEqual(doc.bad, 0);
  assert.strictEqual(doc.manifestState, 'as recorded');
  console.log('  ok   a statement written from the manifest verifies against it');
}

// 3. A subject hash changed in the statement is a statement edited, not a report edited.
{
  const original = fs.readFileSync(statementFile, 'utf8');
  const edited = JSON.parse(original);
  edited.subject[0].digest.sha256 = 'f'.repeat(64);
  fs.writeFileSync(statementFile, JSON.stringify(edited, null, 2) + '\n');
  const check = run(['attest', '--verify', statementFile]);
  assert.strictEqual(check.status, 1, check.stdout);
  assert.match(check.stdout, /statement edited {2}report\.json/, check.stdout);
  fs.writeFileSync(statementFile, original);
  console.log('  ok   a changed subject hash is caught, and named as the statement being edited');
}

// 4. A report changed on disk after the run is a file changed; a deleted one is missing.
{
  const before = fs.readFileSync(report, 'utf8');
  fs.writeFileSync(report, before + '\n');
  const changed = run(['attest', '--verify', statementFile]);
  assert.strictEqual(changed.status, 1, changed.stdout);
  assert.match(changed.stdout, /file changed {2}report\.json/, changed.stdout);

  fs.rmSync(report);
  const missing = run(['attest', '--verify', statementFile]);
  assert.strictEqual(missing.status, 1, missing.stdout);
  assert.match(missing.stdout, /file missing {2}report\.json/, missing.stdout);
  fs.writeFileSync(report, before);
  console.log('  ok   a report changed or lost after the run is caught on that file');
}

// 5. A manifest changed after the statement was written is its own failure, because the
// statement is then speaking for a record that no longer exists.
{
  const original = fs.readFileSync(manifest, 'utf8');
  const doc = JSON.parse(original);
  doc.inputs.counts.blocked = 0;
  fs.writeFileSync(manifest, JSON.stringify(doc, null, 2) + '\n');
  const check = run(['attest', '--verify', statementFile]);
  assert.strictEqual(check.status, 1, check.stdout);
  assert.match(check.stdout, /manifest changed/, check.stdout);
  fs.writeFileSync(manifest, original);
  console.log('  ok   a manifest edited after the statement fails the check as a changed manifest');
}

// 6. Something that is not a statement is refused rather than read as an empty one.
{
  const notStatement = path.join(dir, 'not-statement.json');
  fs.writeFileSync(notStatement, JSON.stringify({ subject: [], predicate: {} }) + '\n');
  const check = run(['attest', '--verify', notStatement]);
  assert.notStrictEqual(check.status, 0);
  assert.match(check.stderr, /not an in-toto statement/, check.stderr);
  console.log('  ok   a file that is not a statement is refused');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('attestation suite passed');

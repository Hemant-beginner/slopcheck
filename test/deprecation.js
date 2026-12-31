'use strict';
// 19.3.0: deprecation. A field marked deprecated says what replaces it and which schema
// version will not carry it; a document that uses it still reads, and the reader says so.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const deprecation = require('../src/deprecation.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const SCHEMA = path.join(ROOT, 'schema', 'check.schema.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The schema's own deprecations are complete: each names a replacement and a version
// that will not carry it, so a field cannot be half-retired.
{
  assert.deepStrictEqual(deprecation.audit(path.join(ROOT, 'schema')), []);
  const schema = JSON.parse(fs.readFileSync(SCHEMA, 'utf8'));
  assert.ok(schema.properties.sbom.deprecated, 'the deprecated field is marked');
  assert.ok(schema.properties.sbom.deprecated.replacement);
  assert.strictEqual(schema.properties.sbom.deprecated.removeIn, 20);
  console.log('  ok   every deprecated field names its replacement and its removal version');
}

// 2. A document that uses the field reads, and says what is deprecated in it.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-deprecation-'));
  const sbom = path.join(dir, 'sbom.json');
  const report = path.join(dir, 'report.json');
  const made = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--sbom', sbom, '--json']);
  assert.strictEqual(made.status, 1, 'the fixture has blocked packages, so the scan exits 1');
  fs.writeFileSync(report, made.stdout);
  const doc = JSON.parse(fs.readFileSync(report, 'utf8'));
  assert.ok(doc.sbom, 'the report carries the field this version deprecated');

  const read = run(['contract', '--doc', report, '--schema', SCHEMA, '--json']);
  assert.strictEqual(read.status, 0, 'a document with a deprecated field still reads: ' + read.stdout);
  const result = JSON.parse(read.stdout);
  assert.strictEqual(result.valid, true);
  assert.strictEqual(result.deprecations.length, 1);
  assert.strictEqual(result.deprecations[0].path, 'sbom');
  assert.strictEqual(result.deprecations[0].removeIn, 20);
  assert.match(result.deprecations[0].sentence, /sbom is deprecated, use the run manifest/);

  const text = run(['contract', '--doc', report, '--schema', SCHEMA]);
  assert.match(text.stdout, /deprecated {2}sbom is deprecated/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a document using a deprecated field still reads, and the reader names it');
}

// 3. A document without the field says nothing is deprecated, rather than staying silent.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-deprecation-clean-'));
  const report = path.join(dir, 'report.json');
  fs.writeFileSync(report, run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--json']).stdout);
  const read = run(['contract', '--doc', report, '--schema', SCHEMA]);
  assert.strictEqual(read.status, 0, read.stdout + read.stderr);
  assert.match(read.stdout, /nothing deprecated in it/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a document without the field says so');
}

// 4. A nested deprecation is found at the path it is used, not only at the top level.
{
  const schema = { properties: { packages: { items: { properties: {
    oldName: { type: 'string', deprecated: { replacement: 'name', removeIn: 20 } }
  } } } } };
  const warnings = deprecation.warnings(schema, { packages: [{ name: 'a' }, { oldName: 'b' }] });
  assert.deepStrictEqual(warnings.map((warning) => warning.path), ['packages[1].oldName']);
  console.log('  ok   a deprecated field inside a list is found at its own path');
}

console.log('deprecation suite passed');

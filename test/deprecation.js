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

// 1. The schemas ship no deprecation today, and the annotations that are there are
// complete. The first one this tool ever made - `sbom` - completed in 20.0.0 and the field
// is gone, which is the machinery working rather than a gap.
{
  assert.deepStrictEqual(deprecation.audit(path.join(ROOT, 'schema')), []);
  const schema = JSON.parse(fs.readFileSync(SCHEMA, 'utf8'));
  assert.ok(!schema.properties.sbom, 'a field deprecated for removal in 20 is still in the schema');
  console.log('  ok   the schemas carry no half-retired field, and the annotations that remain are complete');
}

// 2. A document that uses a deprecated field reads, and says what is deprecated in it.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-deprecation-'));
  const schemaFile = path.join(dir, 'schema.json');
  const docFile = path.join(dir, 'doc.json');
  fs.writeFileSync(schemaFile, JSON.stringify({
    type: 'object',
    properties: {
      schemaVersion: { type: 'integer' },
      sbom: { type: ['string', 'null'], deprecated: { replacement: 'the run manifest', removeIn: 20, since: 19 } }
    },
    required: ['schemaVersion']
  }, null, 2) + '\n');
  fs.writeFileSync(docFile, JSON.stringify({ schemaVersion: 20, sbom: 'sbom.json' }) + '\n');

  const read = run(['contract', '--doc', docFile, '--schema', schemaFile, '--json']);
  assert.strictEqual(read.status, 0, 'a document with a deprecated field still reads: ' + read.stdout);
  const result = JSON.parse(read.stdout);
  assert.strictEqual(result.valid, true);
  assert.strictEqual(result.deprecations.length, 1);
  assert.strictEqual(result.deprecations[0].path, 'sbom');
  assert.strictEqual(result.deprecations[0].removeIn, 20);
  assert.match(result.deprecations[0].sentence, /sbom is deprecated, use the run manifest/);

  const text = run(['contract', '--doc', docFile, '--schema', schemaFile]);
  assert.match(text.stdout, /deprecated {2}sbom is deprecated/);

  // A document without the field says so, rather than staying silent.
  const clean = path.join(dir, 'clean.json');
  fs.writeFileSync(clean, JSON.stringify({ schemaVersion: 20 }) + '\n');
  const nothing = run(['contract', '--doc', clean, '--schema', schemaFile]);
  assert.strictEqual(nothing.status, 0, nothing.stdout + nothing.stderr);
  assert.match(nothing.stdout, /nothing deprecated in it/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a document using a deprecated field still reads, and one without it says so');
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

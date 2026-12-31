'use strict';
// 18.6.0: every recorded time says whose clock it came from. A published date is the
// registry's claim; a fetch time is this machine's. A report that blurs them cannot be
// audited, so each time field is declared once, and a schema that grows one without a
// declaration fails here.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const timeOrigin = require('../src/timeorigin.js');
const { validate } = require('../src/schema.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const SCHEMA_DIR = path.join(ROOT, 'schema');

// The names this project uses for a time. A new one is a new decision, and this list is
// where the suite notices it.
const TIME_NAMES = new Set(['at', 'recorded', 'fetchedAt', 'published', 'generated',
  'since', 'until', 'snapshotDate', 'date']);

function timeFields(node, found = new Set()) {
  if (!node || typeof node !== 'object') return found;
  if (node.properties && typeof node.properties === 'object') {
    for (const [name, schema] of Object.entries(node.properties)) {
      // A count called sinceSkipped is a number, not a time: only a string can be a date.
      const type = schema && schema.type;
      const isText = type === 'string' || type === undefined || (Array.isArray(type) && type.includes('string'));
      if (TIME_NAMES.has(name) && isText) found.add(name);
      timeFields(schema, found);
    }
  }
  for (const key of ['items', 'additionalProperties', 'oneOf', 'anyOf', 'allOf']) {
    const value = node[key];
    if (Array.isArray(value)) value.forEach((v) => timeFields(v, found));
    else timeFields(value, found);
  }
  return found;
}

// 1. Every time field in every schema is declared, and every declaration is used.
{
  const declared = new Set(Object.keys(timeOrigin.ORIGINS));
  const used = new Set();
  const files = fs.readdirSync(SCHEMA_DIR).filter((f) => f.endsWith('.json'));
  assert.ok(files.length > 5, 'the schemas are here');
  for (const file of files) {
    const schema = JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, file), 'utf8'));
    for (const field of timeFields(schema)) {
      assert.ok(declared.has(field), file + ' has a time field with no declared origin: ' + field);
      used.add(field);
    }
  }
  // The report carries a few of them that no schema names as a property, because they are
  // labels rather than data. Those are the ones the report declares for itself.
  for (const field of timeOrigin.REPORT_FIELDS) used.add(field);
  const invented = [...declared].filter((field) => !used.has(field));
  assert.deepStrictEqual(invented, [], 'declared but used by nothing: ' + invented.join(', '));
  console.log('  ok   every time field in every schema has a declared origin, and no origin is invented');
}

// 2. An origin is one of the closed set, and it says what it means.
{
  for (const [field, declared] of Object.entries(timeOrigin.ORIGINS)) {
    assert.ok(timeOrigin.KINDS.has(declared.origin), field + ' has an origin nobody defined: ' + declared.origin);
    assert.ok(declared.means && declared.means.length > 10, field + ' does not say what it means');
  }
  console.log('  ok   every origin is from the closed set and carries a sentence');
}

// 3. The two facts a report must never blur are labelled differently, in the report itself.
{
  const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', '--offline', '--cache', CACHE, '--json'],
    { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(res.stdout);
  assert.ok(doc.timeOrigins, 'check --json carries the origins');
  assert.strictEqual(doc.timeOrigins.published.origin, 'registry', 'a published date is the registry\'s');
  assert.strictEqual(doc.timeOrigins.at.origin, 'scan', 'the run time is this machine\'s');
  assert.notStrictEqual(doc.timeOrigins.published.origin, doc.timeOrigins.at.origin,
    'a published date and a scan time must not claim the same clock');
  const schema = JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, 'check.schema.json'), 'utf8'));
  assert.deepStrictEqual(validate(schema, doc), [], 'the report with origins still matches its schema');
  console.log('  ok   a published date and a fetch time are labelled as different facts');
}

// 4. The JSON file report carries them too, so a report read from disk is not poorer than
// the one on stdout.
{
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-time-'));
  const file = path.join(dir, 'report.json');
  spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', '--offline', '--cache', CACHE, '--json-file', file],
    { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(doc.timeOrigins.published.origin, 'registry');
  assert.strictEqual(doc.timeOrigins.fetchedAt.origin, 'scan');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the JSON file report carries the same origins');
}

console.log('time-origin suite passed');

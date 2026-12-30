'use strict';
// 2.0.0: the contract. Exit codes that mean one thing, a versioned JSON schema,
// evidence behind every verdict, and a tree big enough to matter scanned fast.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const CHECK_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'check.schema.json'), 'utf8'));
const EXPLAIN_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'explain.schema.json'), 'utf8'));

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function tmp(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-contract-'));
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return dir;
}

// A tiny validator for the parts of JSON Schema these files use. The suite already
// validates against the real schemas elsewhere; here it is about the contract.
function validate(value, schema, at = '$') {
  const errors = [];
  const type = schema.type;
  const typeOf = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  if (type) {
    const allowed = Array.isArray(type) ? type : [type];
    const match = allowed.some((t) => (t === 'integer' ? Number.isInteger(value) : t === 'null' ? value === null : t === 'object' ? typeOf === 'object' : t === 'array' ? typeOf === 'array' : t === typeOf));
    if (!match) errors.push(at + ': expected ' + allowed.join(' or ') + ', got ' + typeOf);
  }
  if (schema.enum && !schema.enum.includes(value)) errors.push(at + ': not one of ' + schema.enum.join(', '));
  if (schema.required && typeOf === 'object') {
    for (const key of schema.required) if (!(key in value)) errors.push(at + ': missing ' + key);
  }
  if (schema.properties && typeOf === 'object') {
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) if (!schema.properties[key]) errors.push(at + ': unexpected ' + key);
    }
    for (const [key, sub] of Object.entries(schema.properties)) {
      if (key in value && value[key] !== undefined) errors.push(...validate(value[key], sub, at + '.' + key));
    }
  }
  if (schema.items && typeOf === 'array') {
    value.forEach((item, i) => errors.push(...validate(item, schema.items, at + '[' + i + ']')));
  }
  return errors;
}

// 1. The exit codes, case by case.
{
  const clean = tmp({ 'package.json': JSON.stringify({ name: 'x', dependencies: { chalk: '^6.0.0' } }) });
  assert.strictEqual(run(['check', clean, '--offline', '--cache', CACHE, '--ci']).status, 0, 'a clean tree exits 0');

  const dirty = tmp({ 'package.json': JSON.stringify({ name: 'x', dependencies: { lodahs: '^1.0.0' } }) });
  assert.strictEqual(run(['check', dirty, '--offline', '--cache', CACHE, '--ci']).status, 1, 'a blocked name exits 1');

  const unknown = tmp({ 'package.json': JSON.stringify({ name: 'x', dependencies: { notapackagethatanyonehaseverpublished: '^1.0.0' } }) });
  assert.strictEqual(run(['check', unknown, '--offline', '--cache', path.join(unknown, 'cold.json'), '--ci']).status, 2,
    'a name nobody could check exits 2');

  assert.strictEqual(run(['check', 'no-such-folder', '--offline', '--cache', CACHE, '--ci']).status, 2, 'a missing path exits 2');
  assert.strictEqual(run(['check', ROOT, '--changed', 'no-such-ref', '--offline', '--cache', CACHE, '--ci']).status, 2,
    'a ref that does not resolve exits 2');
  assert.strictEqual(run(['explain', 'notapackagethatanyonehaseverpublished', '--offline', '--cache', path.join(os.tmpdir(), 'cold-explain.json'), '--json']).status, 2,
    'explain on an unrecorded name exits 2');
  for (const dir of [clean, dirty, unknown]) fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the exit codes are 0 clean, 1 blocked, 2 unknown or could not run');
}

// 2. --fail-on warn turns a warning into exit 1, and only then.
{
  const warnOnly = tmp({
    'package.json': JSON.stringify({ name: 'x', dependencies: { lodahs: '^1.0.0' } }),
    '.slopwrightrc.json': JSON.stringify({ rules: { 'security-holding': 'warn' } })
  });
  assert.strictEqual(run(['check', warnOnly, '--offline', '--cache', CACHE, '--ci']).status, 0, 'a warning alone exits 0');
  assert.strictEqual(run(['check', warnOnly, '--offline', '--cache', CACHE, '--ci', '--fail-on', 'warn']).status, 1,
    '--fail-on warn makes a warning exit 1');
  fs.rmSync(warnOnly, { recursive: true, force: true });
  console.log('  ok   --fail-on warn is the only thing that makes a warning fail the run');
}

// 3. The JSON is versioned and matches the schema it ships.
{
  const res = run(['check', 'fixtures/pins', '--offline', '--cache', CACHE, '--json', '--ci']);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION, 'check --json carries the current schema version');
  const errors = validate(doc, CHECK_SCHEMA);
  assert.deepStrictEqual(errors, [], 'check --json must match its schema: ' + errors.slice(0, 3).join('; '));

  const explainRes = run(['explain', 'chalk', '--offline', '--cache', CACHE, '--json']);
  const explainDoc = JSON.parse(explainRes.stdout);
  assert.strictEqual(explainDoc.schemaVersion, SCHEMA_VERSION, 'explain --json carries the current schema version');
  const explainErrors = validate(explainDoc, EXPLAIN_SCHEMA);
  assert.deepStrictEqual(explainErrors, [], 'explain --json must match its schema: ' + explainErrors.slice(0, 3).join('; '));
  console.log('  ok   both JSON outputs carry schemaVersion 9 and match the shipped schema');
}

// 4. Every verdict carries evidence, including the ones that were not checked.
{
  const res = run(['check', 'fixtures/lockfiles', '--offline', '--cache', CACHE, '--json', '--ci']);
  const doc = JSON.parse(res.stdout);
  for (const pkg of doc.packages) {
    assert.ok(pkg.evidence, pkg.name + ' should carry evidence');
    assert.ok(['found', 'missing', 'bundled', 'not-checked'].includes(pkg.evidence.name),
      pkg.name + ' has an unexpected evidence name: ' + pkg.evidence.name);
    assert.strictEqual(pkg.evidence.registry, pkg.ecosystem);
  }
  const missing = doc.packages.find((p) => p.verdict === 'block');
  assert.strictEqual(missing.evidence.name, 'missing', 'a name that is not there says so');
  console.log('  ok   every verdict carries evidence, including a name that is missing');
}

// 5. Every popular name at once, cold cache, no network: the promise is five
// seconds. The tree is as large as the shipped popular list allows, which is the
// only set of names that can honestly be checked with no network at all.
{
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'top-npm.json'), 'utf8'));
  const deps = {};
  for (const pkg of data.packages.filter((p) => p.latest)) deps[pkg.name] = '^' + pkg.latest;
  const count = Object.keys(deps).length;
  const dir = tmp({ 'package.json': JSON.stringify({ name: 'big', dependencies: deps }) });
  const started = Date.now();
  const res = run(['check', dir, '--json', '--offline', '--cache', path.join(dir, 'cold.json'), '--ci']);
  const took = Date.now() - started;
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.summary.blocked, 0, 'no popular name should block');
  assert.strictEqual(doc.summary.networkCalls, 0, 'a popular tree needs no network');
  assert.ok(count >= 400, 'the popular list should carry enough names to be a real test, got ' + count);
  assert.ok(took < 5000, count + ' names took ' + took + 'ms, over the five second promise');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   ' + count + ' names, cold cache, zero requests, in ' + took + 'ms');
}

console.log('contract suite passed');

// 5.0.0: the merged report is in the contract too, and every JSON command says
// schemaVersion 5.
{
  const mergeSchema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'merge.schema.json'), 'utf8'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-contract-merge-'));
  const one = path.join(dir, 'one.json');
  spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', '--offline', '--cache', CACHE, '--json-file', one],
    { cwd: ROOT, encoding: 'utf8' });
  const merged = spawnSync(process.execPath, [CLI, 'report', '--merge', one, '--json'], { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(merged.stdout);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(mergeSchema.title.includes('(v' + SCHEMA_VERSION + ')'), true, 'the schema is titled with the version it ships');
  assert.strictEqual(mergeSchema.properties.schemaVersion.const, SCHEMA_VERSION);
  for (const key of mergeSchema.required) assert.ok(key in doc, 'the merged report has ' + key);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the merged report is the current schema and carries what the schema requires');
}

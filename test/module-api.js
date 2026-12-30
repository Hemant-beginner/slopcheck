'use strict';
// 8.6.0: the module API. `require('slopwright')` gives a program the same scan the command
// line runs, and the shape is pinned here so a change to it is a decision, not an accident.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const api = require(path.join(ROOT, 'package.json').main ? path.join(ROOT, 'src', 'index.js') : '../src/index.js');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

// 1. Exactly these exports, each of the documented type.
{
  assert.deepStrictEqual(Object.keys(api).sort(),
    ['API_VERSION', 'RULES', 'VERSION', 'catalogue', 'check', 'extract', 'scan'],
    'the exported names are the documented ones');
  assert.strictEqual(typeof api.scan, 'function');
  assert.strictEqual(api.check, api.scan, 'check is the same function as scan');
  assert.strictEqual(typeof api.extract, 'function');
  assert.strictEqual(typeof api.catalogue, 'function');
  assert.strictEqual(typeof api.RULES, 'object');
  assert.strictEqual(api.VERSION, pkg.version, 'the API reports the package version');
  assert.ok(Number.isInteger(api.API_VERSION) && api.API_VERSION >= 1, 'the API has its own integer version');
  assert.strictEqual(pkg.main, 'src/index.js', 'package.json points at the API');
  console.log('  ok   the exports are the documented ones, with their types');
}

// 2. A scan returns the documented object, and says nothing on stdout or stderr.
async function scanShape() {
  const out = [];
  const write = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.stderr.write = (chunk) => { out.push(String(chunk)); return true; };
  let result;
  try {
    result = await api.scan(path.join(ROOT, 'fixtures', 'pins'), { offline: true, cache: CACHE });
  } finally {
    process.stdout.write = write;
    process.stderr.write = errWrite;
  }
  assert.deepStrictEqual(out, [], 'a programmatic scan prints nothing');
  assert.deepStrictEqual(Object.keys(result).sort(),
    ['cfg', 'exitCode', 'filesScanned', 'ignored', 'results', 'root', 'skipped', 'summary'],
    'the returned object is the documented one');
  assert.ok(Array.isArray(result.results) && result.results.length > 0);
  for (const finding of result.results) {
    for (const key of ['name', 'ecosystem', 'verdict', 'rule', 'reason']) {
      assert.ok(key in finding, 'a result carries ' + key);
    }
  }
  assert.ok(['block', 'warn', 'ok', 'unknown'].includes(result.results[0].verdict));
  assert.strictEqual(typeof result.summary.blocked, 'number');
  assert.strictEqual(result.exitCode, 1, 'the exit code is in the result, not in process.exitCode');
  assert.strictEqual(process.exitCode, undefined, 'and process.exitCode is untouched');
  console.log('  ok   a scan returns the documented object and prints nothing');
}

// 3. The other exports do what they say.
async function rest() {
  const extracted = api.extract(path.join(ROOT, 'fixtures', 'pins'));
  assert.ok(Array.isArray(extracted.packages), 'extract returns packages');
  assert.ok(extracted.filesScanned > 0);
  const catalogue = api.catalogue();
  assert.deepStrictEqual(catalogue.map((r) => r.id).sort(), Object.keys(api.RULES).sort(),
    'the catalogue covers every rule the API exposes');
  console.log('  ok   extract and catalogue do what they say');
}

scanShape().then(rest).then(() => console.log('module-api suite passed'))
  .catch((err) => { console.error(err); process.exit(1); });

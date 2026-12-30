'use strict';
// 11.9.0: conformance. One row per ecosystem, one corpus project, one fixture, and
// a test that the table, the readers and the endpoints agree. Delete a corpus
// project and this suite fails, which is the whole point of the minor.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { ECOSYSTEMS } = require('../src/ecosystems.js');
const { RULES, RULE_META } = require('../src/rules.js');
const { DEFAULT_ENDPOINTS, ECOSYSTEM_ENDPOINTS } = require('../src/registry.js');
const { build, table, FILE, DOC, START, END } = require('../scripts/ecosystems.js');
const { spawnSync } = require('child_process');
const CLI = path.join(__dirname, '..', 'bin', 'slopwright.js');

const ROOT = path.join(__dirname, '..');

// 1. The table covers exactly the ecosystems the rules can fire in.
{
  const inRules = new Set();
  for (const meta of Object.values(RULE_META)) for (const eco of meta.ecosystems) inRules.add(eco);
  const inTable = new Set(ECOSYSTEMS.map((e) => e.ecosystem));
  assert.deepStrictEqual([...inTable].sort(), [...inRules].sort(), 'the table and the rules cover the same ecosystems');
  assert.strictEqual(inTable.size, ECOSYSTEMS.length, 'no ecosystem appears twice');
  console.log('  ok   the table covers exactly the ecosystems the rules can fire in');
}

// 2. Every endpoint a row names exists, and the registry knows the ecosystem.
{
  for (const e of ECOSYSTEMS) {
    assert.ok(ECOSYSTEM_ENDPOINTS[e.ecosystem], e.ecosystem + ' is wired into the registry');
    assert.ok(e.endpoints.length > 0, e.ecosystem + ' names at least one endpoint');
    for (const name of e.endpoints) {
      assert.ok(DEFAULT_ENDPOINTS[name], e.ecosystem + ' names an endpoint the registry has: ' + name);
    }
  }
  console.log('  ok   every endpoint a row names exists in the registry');
}

// 3. Every row has a corpus project and a fixture on disk, and the corpus project
//    really contains a file the reader claims to understand.
{
  for (const e of ECOSYSTEMS) {
    const corpus = path.join(ROOT, 'fixtures', 'corpus', e.corpus);
    assert.ok(fs.existsSync(corpus), e.ecosystem + ' has a corpus project at fixtures/corpus/' + e.corpus);
    const fixture = path.join(ROOT, 'fixtures', e.fixture);
    assert.ok(fs.existsSync(fixture), e.ecosystem + ' has a fixture at fixtures/' + e.fixture);
    const files = fs.readdirSync(corpus, { recursive: true }).map(String);
    const matched = e.manifests.some((pattern) => {
      const re = new RegExp('^' + pattern.replace(/[.]/g, '\\.').replace(/\*/g, '[^/]*') + '$');
      return files.some((file) => re.test(path.basename(file)));
    });
    assert.ok(matched, e.ecosystem + ' corpus project holds one of its manifests: ' + e.manifests.join(', '));
  }
  console.log('  ok   every ecosystem has a corpus project holding a manifest it claims to read, and a fixture');
}

// 4. The shipped matrix is what the code says today.
{
  const shipped = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const fresh = build();
  assert.deepStrictEqual(shipped.ecosystems, fresh.ecosystems, 'data/ecosystems.json is out of date: run node scripts/ecosystems.js');
  assert.strictEqual(shipped.count, ECOSYSTEMS.length);
  console.log('  ok   data/ecosystems.json is what the code says today');
}

// 5. Every rule that can fire names at least one ecosystem in the table.
{
  for (const [id, meta] of Object.entries(RULE_META)) {
    for (const eco of meta.ecosystems) {
      assert.ok(ECOSYSTEMS.some((e) => e.ecosystem === eco), id + ' can fire in ' + eco + ', which the table must carry');
    }
  }
  assert.ok(RULES['not-on-registry'], 'the catalogue is loaded');
  console.log('  ok   every rule fires only in ecosystems the table carries');
}

// 6. 12.0.0: the command prints the matrix, and the docs page carries it.
{
  const res = spawnSync(process.execPath, [CLI, 'ecosystems', '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.count, ECOSYSTEMS.length, 'the command prints every ecosystem');
  assert.deepStrictEqual(doc.ecosystems.map((e) => e.ecosystem).sort(), ECOSYSTEMS.map((e) => e.ecosystem).sort());
  const page = fs.readFileSync(DOC, 'utf8');
  const start = page.indexOf(START);
  const end = page.indexOf(END);
  assert.ok(start !== -1 && end !== -1, 'docs/ECOSYSTEMS.md carries its generated block');
  assert.strictEqual(page.slice(start + START.length, end).trim(), table(), 'the docs table is in sync: run node scripts/ecosystems.js');
  console.log('  ok   slopwright ecosystems prints the matrix, and the docs page carries it');
}

// 7. 12.0.0: one run over every corpus project names the ecosystem on every finding.
{
  const res = spawnSync(process.execPath, [CLI, 'check', path.join(ROOT, 'fixtures', 'corpus'), '--offline',
    '--cache', path.join(ROOT, 'test', 'fixtures', 'cache.json'), '--json'],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const doc = JSON.parse(res.stdout);
  const known = new Set(ECOSYSTEMS.map((e) => e.ecosystem));
  const seen = new Set();
  for (const section of doc.sections || [doc]) {
    for (const pkg of section.packages || []) {
      assert.ok(pkg.ecosystem && known.has(pkg.ecosystem), 'every finding names an ecosystem in the table: ' + JSON.stringify(pkg));
      seen.add(pkg.ecosystem);
    }
  }
  assert.ok(seen.size >= 8, 'the corpus run really covers many ecosystems, saw ' + [...seen].join(', '));
  console.log('  ok   the corpus run names the ecosystem on every finding (' + [...seen].sort().join(', ') + ')');
}

console.log('ecosystems suite passed');

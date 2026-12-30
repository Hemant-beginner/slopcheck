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
const { build, FILE } = require('../scripts/ecosystems.js');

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

console.log('ecosystems suite passed');

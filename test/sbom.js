'use strict';
// 7.6.0: --sbom. The same scan that judges the names writes a CycloneDX inventory, so
// a security team gets the bill of materials and the typo check from one run.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { purl, build } = require('../src/sbom.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

// 1. A package URL per the purl spec, including npm's escaped scope and Maven's pair.
{
  assert.strictEqual(purl('npm', 'lodash', '4.17.21'), 'pkg:npm/lodash@4.17.21');
  assert.strictEqual(purl('npm', '@acme/ui', '1.0.0'), 'pkg:npm/%40acme/ui@1.0.0');
  assert.strictEqual(purl('pypi', 'requests', '2.31.0'), 'pkg:pypi/requests@2.31.0');
  assert.strictEqual(purl('cargo', 'serde', '1.0.0'), 'pkg:cargo/serde@1.0.0');
  assert.strictEqual(purl('go', 'github.com/pkg/errors', '0.9.1'), 'pkg:golang/github.com/pkg/errors@0.9.1');
  assert.strictEqual(purl('rubygems', 'rails', '7.1.0'), 'pkg:gem/rails@7.1.0');
  assert.strictEqual(purl('packagist', 'symfony/console', '7.1.0'), 'pkg:composer/symfony/console@7.1.0');
  assert.strictEqual(purl('maven', 'org.springframework:spring-core', '6.1.0'), 'pkg:maven/org.springframework/spring-core@6.1.0');
  assert.strictEqual(purl('nuget', 'Newtonsoft.Json', '13.0.3'), 'pkg:nuget/Newtonsoft.Json@13.0.3');
  assert.strictEqual(purl('npm', 'no-version'), 'pkg:npm/no-version', 'a name with no version is still a purl');
  console.log('  ok   a purl per ecosystem, including the escaped scope and the Maven pair');
}

// 2. The document has the shape CycloneDX 1.5 requires at the top level and per
//    component, one component per package, with the declaring file kept as evidence.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-sbom-'));
  const out = path.join(dir, 'sbom.json');
  const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/nuget', '--offline', '--cache', CACHE, '--ci', '--sbom', out],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, 'the scan still blocks');
  assert.match(res.stderr, /wrote .* component\(s\)/);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.strictEqual(doc.bomFormat, 'CycloneDX');
  assert.strictEqual(doc.specVersion, '1.5');
  assert.strictEqual(doc.version, 1);
  assert.match(doc.serialNumber, /^urn:uuid:[0-9a-f-]{36}$/);
  assert.ok(doc.metadata && doc.metadata.timestamp && Array.isArray(doc.metadata.tools));
  assert.strictEqual(doc.metadata.tools[0].name, 'slopwright');
  const json = spawnSync(process.execPath, [CLI, 'check', 'fixtures/nuget', '--offline', '--cache', CACHE, '--ci', '--json'],
    { cwd: ROOT, encoding: 'utf8' });
  const scan = JSON.parse(json.stdout);
  assert.strictEqual(doc.components.length, scan.packages.length, 'one component per package the scan saw');
  for (const component of doc.components) {
    assert.strictEqual(component.type, 'library');
    assert.ok(component.name, 'a component has a name');
    assert.match(component.purl, /^pkg:/, 'and a purl');
    assert.strictEqual(component['bom-ref'], component.purl, 'the reference is the purl, so two components cannot collide');
    const props = new Map(component.properties.map((p) => [p.name, p.value]));
    assert.ok(props.get('slopwright:ecosystem'), 'the ecosystem travels with the component');
    assert.ok(props.get('slopwright:declared-in'), 'and the file that declared it');
  }
  // A blocked name is still in the inventory: a bill of materials is not a verdict.
  const blocked = doc.components.find((c) => c.name === 'Microsoft.Extensions.Loggin');
  assert.ok(blocked, 'the blocked name is in the inventory');
  assert.match(blocked.properties.find((p) => p.name === 'slopwright:verdict').value, /^block$/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a CycloneDX 1.5 inventory, one component per package, blocked names included');
}

// 3. A directory it cannot write to is a refusal, not a silent scan.
{
  const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/pins', '--offline', '--cache', CACHE, '--ci',
    '--sbom', '/no/such/directory/sbom.json'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 2, 'an SBOM that could not be written is exit 2');
  assert.match(res.stderr, /could not write the SBOM/);
  console.log('  ok   an SBOM nobody could write is a refusal, not a quiet success');
}

// 4. The document is built from the results, so a scan with one package has one
//    component and a scan with none has none.
{
  const empty = build({ root: '/tmp/x', results: [], version: '7.6.0', timestamp: '2026-01-01T00:00:00.000Z' });
  assert.deepStrictEqual(empty.components, []);
  assert.strictEqual(empty.metadata.timestamp, '2026-01-01T00:00:00.000Z');
  console.log('  ok   the inventory follows the scan, including a scan with nothing in it');
}

console.log('sbom suite passed');

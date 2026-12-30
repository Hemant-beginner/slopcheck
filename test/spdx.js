'use strict';
// 9.5.0: the same inventory in SPDX 2.3 as well as CycloneDX 1.5. One scan, one set of
// facts, two documents: a licence review and a procurement pipeline both take the bill of
// materials without anybody converting it by hand.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { build, spdxId } = require('../src/spdx.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}
function json(args) {
  return JSON.parse(run(args).stdout);
}

const RESULTS = [
  { name: 'express', ecosystem: 'npm', verdict: 'ok', reason: 'real package', version: '5.3.0', occurrences: [{ file: 'package.json', line: 3 }] },
  { name: '@acme/ui', ecosystem: 'npm', verdict: 'block', reason: 'not on npm', version: null, occurrences: [{ file: 'package.json', line: 4 }] },
  { name: 'a/b', ecosystem: 'packagist', verdict: 'warn', reason: 'two edits from a popular name', version: '1.0.0', occurrences: [] },
  { name: 'a-b', ecosystem: 'packagist', verdict: 'ok', reason: 'real package', version: '2.0.0', occurrences: [] }
];

// 1. The document has what SPDX 2.3 requires at the top, and a package per result.
{
  const doc = build({ root: '/work/app', results: RESULTS, version: '9.5.0', timestamp: '2026-12-30T00:00:00Z' });
  assert.strictEqual(doc.spdxVersion, 'SPDX-2.3');
  assert.strictEqual(doc.dataLicense, 'CC0-1.0');
  assert.strictEqual(doc.SPDXID, 'SPDXRef-DOCUMENT');
  assert.ok(/^https:\/\//.test(doc.documentNamespace), 'a document namespace');
  assert.deepStrictEqual(doc.creationInfo.creators, ['Tool: slopwright-9.5.0']);
  assert.strictEqual(doc.creationInfo.created, '2026-12-30T00:00:00Z');
  assert.strictEqual(doc.packages.length, RESULTS.length);
  for (const pkg of doc.packages) {
    assert.ok(/^[A-Za-z0-9.-]+$/.test(pkg.SPDXID), 'an SPDXID only carries letters, digits, dot and dash: ' + pkg.SPDXID);
    assert.strictEqual(pkg.filesAnalyzed, false, 'nothing was analysed for files');
    assert.strictEqual(pkg.licenseConcluded, 'NOASSERTION');
    assert.strictEqual(pkg.externalRefs[0].referenceType, 'purl');
    assert.ok(pkg.comment.startsWith('slopwright: '), 'the verdict is written where a reader looks for a note');
  }
  console.log('  ok   an SPDX 2.3 document with a package per result');
}

// 2. Every package is described by the document, and no two packages share an id - even
//    when two names reduce to the same slug, which is exactly what a hand-rolled id does.
{
  const doc = build({ root: '/work/app', results: RESULTS, version: '9.5.0', timestamp: '2026-12-30T00:00:00Z' });
  const ids = doc.packages.map((p) => p.SPDXID);
  assert.strictEqual(new Set(ids).size, ids.length, 'SPDXIDs are unique');
  assert.strictEqual(doc.relationships.length, RESULTS.length);
  for (const rel of doc.relationships) {
    assert.strictEqual(rel.spdxElementId, 'SPDXRef-DOCUMENT');
    assert.strictEqual(rel.relationshipType, 'DESCRIBES');
    assert.ok(ids.includes(rel.relatedSpdxElement), 'the relationship points at a package in the document');
  }
  assert.notStrictEqual(spdxId(0, 'packagist', 'a/b'), spdxId(1, 'packagist', 'a-b'), 'two names that slug the same still differ');
  console.log('  ok   every package is described once, with a unique id');
}

// 3. The CLI writes it when asked, says which format it wrote, and still defaults to
//    CycloneDX so nothing changes for a script that does not ask.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-spdx-'));
  const spdxFile = path.join(dir, 'out.spdx.json');
  const spdxRun = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--sbom', spdxFile, '--sbom-format', 'spdx']);
  assert.match(spdxRun.stderr, /SPDX 2\.3/);
  const doc = JSON.parse(fs.readFileSync(spdxFile, 'utf8'));
  assert.strictEqual(doc.spdxVersion, 'SPDX-2.3');

  const cdxFile = path.join(dir, 'out.cdx.json');
  const cdxRun = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--sbom', cdxFile]);
  assert.match(cdxRun.stderr, /CycloneDX 1\.5/);
  const cdx = JSON.parse(fs.readFileSync(cdxFile, 'utf8'));
  assert.strictEqual(cdx.bomFormat, 'CycloneDX');
  assert.strictEqual(cdx.specVersion, '1.5');

  // The same scan, the same facts: the purls are the same set in both documents.
  const purls = (d) => d.packages.map((p) => p.externalRefs[0].referenceLocator).sort();
  const cdxPurls = cdx.components.map((c) => c.purl).sort();
  assert.deepStrictEqual(purls(doc), cdxPurls, 'both documents describe the same packages');
  console.log('  ok   the CLI writes SPDX on request, still defaults to CycloneDX, and both describe the same tree');
}

// 4. A format nobody implements is a refusal, and it writes nothing: a CycloneDX file
//    named .spdx.json would be worse than no file.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-spdx-bad-'));
  const file = path.join(dir, 'out.json');
  const res = run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--sbom', file, '--sbom-format', 'nope']);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /--sbom-format nope is not a format this tool writes \(cyclonedx, spdx\)/);
  assert.ok(!fs.existsSync(file), 'and no file is written');
  console.log('  ok   an unknown SBOM format is a refusal that writes nothing');
}

console.log('spdx suite passed');

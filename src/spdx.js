'use strict';
// 9.5.0: the same inventory in SPDX 2.3. CycloneDX came first because a security team
// usually wants it; SPDX is what a licence review and some procurement pipelines take, and
// asking a team to convert a bill of materials by hand is asking them to convert it wrong.
// One scan, one set of facts, two documents.
const crypto = require('crypto');
const { purl } = require('./sbom.js');

// An SPDXID may only carry letters, digits, "." and "-", so a package URL has to be
// reduced to that: two different names must never reduce to the same id, which is why the
// escaping keeps the separators distinct.
function spdxId(index, ecosystem, name) {
  const slug = (ecosystem + '-' + name).replace(/[^A-Za-z0-9.-]+/g, '-').replace(/^-+|-+$/g, '');
  return 'SPDXRef-Package-' + slug + '-' + index;
}

function build({ root, results, version, timestamp = new Date().toISOString() }) {
  const used = new Set();
  const packages = [];
  const relationships = [];
  results.forEach((result, index) => {
    const pkgVersion = result.version || (result.info && result.info.body && result.info.body.latest) || null;
    let id = spdxId(index, result.ecosystem, result.name);
    while (used.has(id)) id = id + '-x';
    used.add(id);
    const where = (result.occurrences || []).map((o) => o.file + (o.line ? ':' + o.line : '')).join(', ');
    packages.push({
      SPDXID: id,
      name: result.name,
      ...(pkgVersion ? { versionInfo: pkgVersion } : {}),
      downloadLocation: 'NOASSERTION',
      filesAnalyzed: false,
      licenseConcluded: 'NOASSERTION',
      licenseDeclared: 'NOASSERTION',
      copyrightText: 'NOASSERTION',
      // The verdict is this tool's fact about the package, so it is written where a
      // reader of an SPDX document expects a note rather than invented as a licence field.
      comment: 'slopwright: ' + result.ecosystem + ' ' + result.verdict + ' - ' + result.reason +
        (where ? ' (declared in ' + where + ')' : ''),
      externalRefs: [{
        referenceCategory: 'PACKAGE-MANAGER',
        referenceType: 'purl',
        referenceLocator: purl(result.ecosystem, result.name, pkgVersion)
      }]
    });
    relationships.push({ spdxElementId: 'SPDXRef-DOCUMENT', relationshipType: 'DESCRIBES', relatedSpdxElement: id });
  });
  const name = 'slopwright-' + (root ? root.split('/').filter(Boolean).pop() || 'scan' : 'scan');
  return {
    spdxVersion: 'SPDX-2.3',
    dataLicense: 'CC0-1.0',
    SPDXID: 'SPDXRef-DOCUMENT',
    name,
    documentNamespace: 'https://slopwright.dev/spdx/' + crypto.randomUUID(),
    creationInfo: {
      created: timestamp,
      creators: ['Tool: slopwright-' + version]
    },
    packages,
    relationships
  };
}

module.exports = { build, spdxId };

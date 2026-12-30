'use strict';
// A CycloneDX inventory from the same scan that judged the names. A security team
// wants the bill of materials and the typo check from one run, not two tools that
// disagree about what is installed.
const crypto = require('crypto');

// A package URL, per the purl spec: the ecosystem's type, the name (with npm's scope
// escaped), and the version when the manifest states one.
const PURL_TYPE = {
  npm: 'npm', pypi: 'pypi', cargo: 'cargo', go: 'golang',
  rubygems: 'gem', packagist: 'composer', maven: 'maven', nuget: 'nuget'
};

function purlName(ecosystem, name) {
  const text = String(name);
  if (ecosystem === 'npm' && text.startsWith('@')) {
    const [scope, rest] = text.split('/');
    return encodeURIComponent(scope) + '/' + (rest || '');
  }
  if (ecosystem === 'maven') return text.split(':').join('/');
  return text;
}

function purl(ecosystem, name, version) {
  const type = PURL_TYPE[ecosystem] || ecosystem;
  return 'pkg:' + type + '/' + purlName(ecosystem, name) + (version ? '@' + version : '');
}

// The whole document. `serialNumber` is random per run, which is what the spec wants:
// two inventories of the same tree are still two documents.
function build({ root, results, version, timestamp = new Date().toISOString() }) {
  const components = results.map((result) => {
    const version = result.version || (result.info && result.info.body && result.info.body.latest) || null;
    const where = (result.occurrences || []).map((o) => o.file + (o.line ? ':' + o.line : ''));
    const component = {
      type: 'library',
      'bom-ref': purl(result.ecosystem, result.name, version),
      name: result.name,
      purl: purl(result.ecosystem, result.name, version),
      properties: [
        { name: 'slopwright:ecosystem', value: result.ecosystem },
        { name: 'slopwright:verdict', value: result.verdict },
        { name: 'slopwright:declared-in', value: where.join(', ') || '(unknown)' }
      ]
    };
    if (version) component.version = version;
    return component;
  }).sort((a, b) => a.purl.localeCompare(b.purl));
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    serialNumber: 'urn:uuid:' + crypto.randomUUID(),
    version: 1,
    metadata: {
      timestamp,
      tools: [{ vendor: 'slopwright', name: 'slopwright', version }],
      component: { type: 'application', name: root, 'bom-ref': 'root' }
    },
    components
  };
}

module.exports = { build, purl };

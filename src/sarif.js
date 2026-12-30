'use strict';
const path = require('path');
const { RULES } = require('./rules.js');

const RULE_IDS = ['not-on-registry', 'unsatisfiable-range', 'security-holding', 'scope-typo', 'near-name', 'near-name-two-edits', 'new-and-thin', 'clean', 'unknown'];

function ruleLevel(rule) {
  if (rule === 'not-on-registry' || rule === 'unsatisfiable-range' || rule === 'security-holding' ||
    rule === 'near-name' || rule === 'scope-typo') return 'error';
  if (rule === 'near-name-two-edits' || rule === 'new-and-thin') return 'warning';
  return 'note';
}

function uri(file) {
  return path.relative(process.cwd(), file).split(path.sep).join('/');
}

// SARIF 2.1.0, the shape GitHub code scanning reads. Only the fields we can
// honestly fill: rule, level, message, and the exact file and line.
function buildSarif({ results, version }) {
  const rules = RULE_IDS.filter((id) => results.some((r) => r.verdict !== 'ok' && (r.rule || 'unknown') === id)).map((id) => ({
    id,
    name: id.replace(/(^|-)([a-z])/g, (m, dash, ch) => ch.toUpperCase()),
    shortDescription: { text: RULES[id] },
    defaultConfiguration: { level: ruleLevel(id) }
  }));

  const findings = [];
  for (const result of results) {
    if (result.verdict === 'ok') continue;
    const rule = result.rule || 'unknown';
    for (const occ of result.occurrences || []) {
      const properties = { ecosystem: result.ecosystem, verdict: result.verdict, source: occ.source || 'source' };
      // The policy that produced this verdict travels with it, so a reader can
      // tell a default block from one a project raised or lowered.
      if (result.policy) properties.policy = result.policy;
      if (result.range) properties.range = result.range.status;
      if (result.parents && result.parents.length) properties.via = result.parents.join(', ');
      const finding = {
        ruleId: rule,
        level: result.verdict === 'block' ? 'error' : result.verdict === 'warn' ? 'warning' : 'note',
        message: { text: result.name + ': ' + result.reason },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: uri(occ.file), uriBaseId: '%SRCROOT%' },
            region: { startLine: occ.line || 1 }
          }
        }],
        properties
      };
      // A finding a baseline accepted is silenced, not deleted: SARIF says so
      // with a suppression, so the alert can still be seen and re-reviewed.
      if (result.accepted) {
        finding.suppressions = [{ kind: 'external', justification: 'accepted by the slopcheck baseline' }];
      }
      findings.push(finding);
    }
  }

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'slopcheck', version, rules } },
      results: findings
    }]
  };
}

// GitHub Actions annotations, so the pull request shows the line without code
// scanning being switched on. Same facts as the SARIF, one line each.
function buildAnnotations(results, limit = 50) {
  const lines = [];
  for (const result of results) {
    if (result.verdict !== 'block' && result.verdict !== 'warn') continue;
    const level = result.verdict === 'block' ? 'error' : 'warning';
    for (const occ of (result.occurrences || []).slice(0, 3)) {
      if (lines.length >= limit) return lines;
      const where = occ.line ? ' file=' + uri(occ.file) + ',line=' + occ.line : ' file=' + uri(occ.file);
      lines.push('::' + level + where + ',title=slopcheck::' + result.name + ': ' + result.reason);
    }
  }
  return lines;
}

module.exports = { buildSarif, buildAnnotations, RULE_IDS };

'use strict';
const path = require('path');
const { RULES } = require('./rules.js');

// Every rule the tool knows, taken from the rule list itself: a new rule that is
// not added here would vanish from the SARIF metadata, which is how a rule goes
// quiet without anyone deciding it should.
const RULE_IDS = Object.keys(RULES);

function ruleLevel(rule) {
  if (rule === 'not-on-registry' || rule === 'unsatisfiable-range' || rule === 'security-holding' ||
    rule === 'near-name' || rule === 'scope-typo' || rule === 'wrong-ecosystem') return 'error';
  if (rule === 'near-name-two-edits' || rule === 'new-and-thin' || rule === 'too-new') return 'warning';
  return 'note';
}

// GitHub ranks code-scanning alerts by this number, 0 to 10. It follows the level
// the finding actually got, so a rule a project raised to a block ranks as one.
const SECURITY_SEVERITY = { error: '8.0', warning: '5.0', note: '2.0' };

function uri(file) {
  return path.relative(process.cwd(), file).split(path.sep).join('/');
}

// SARIF 2.1.0, the shape GitHub code scanning reads. Only the fields we can
// honestly fill: rule, level, message, and the exact file and line.
// 14.6.0: a SARIF run can say whether a result is new since a baseline. Code scanning
// re-raises everything it sees, so without this a team that has already accepted a name
// reads the same alert every week and stops reading any of them. The baseline is the
// tool's own file - the same one --baseline takes - and the state is carried on the
// result rather than decided by the reader.
function buildSarif({ results, version, baseline = null }) {
  const rules = RULE_IDS.filter((id) => results.some((r) => r.verdict !== 'ok' && (r.rule || 'unknown') === id)).map((id) => ({
    id,
    name: id.replace(/(^|-)([a-z])/g, (m, dash, ch) => ch.toUpperCase()),
    shortDescription: { text: RULES[id] },
    defaultConfiguration: { level: ruleLevel(id) },
    properties: { 'security-severity': SECURITY_SEVERITY[ruleLevel(id)] || '2.0' }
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
      const level = result.verdict === 'block' ? 'error' : result.verdict === 'warn' ? 'warning' : 'note';
      // The rank a reader sees follows the level this finding actually got, which
      // is the policy's answer when a project raised or lowered the rule.
      properties['security-severity'] = SECURITY_SEVERITY[level];
      const finding = {
        ruleId: rule,
        level,
        message: { text: result.name + ': ' + result.reason },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: uri(occ.file), uriBaseId: '%SRCROOT%' },
            region: { startLine: occ.line || 1 }
          }
        }],
        properties
      };
      // 14.6.0: new or unchanged against the baseline the run was given. A name in the
      // baseline has been seen before; anything else is new this run. Without a
      // baseline nothing is claimed, and the field is left out rather than guessed.
      if (baseline) {
        finding.baselineState = baseline.has(result.name) || baseline.has(result.ecosystem + ':' + result.name)
          ? 'unchanged' : 'new';
      }
      // A finding a baseline accepted is silenced, not deleted: SARIF says so
      // with a suppression, so the alert can still be seen and re-reviewed.
      if (result.accepted) {
        finding.suppressions = [{ kind: 'external', justification: 'accepted by the slopwright baseline' }];
      }
      findings.push(finding);
    }
  }

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'slopwright', version, rules } },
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
      lines.push('::' + level + where + ',title=slopwright::' + result.name + ': ' + result.reason);
    }
  }
  return lines;
}

module.exports = { buildSarif, buildAnnotations, RULE_IDS };

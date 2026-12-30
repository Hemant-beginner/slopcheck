'use strict';
// 14.1.0: the GitLab Code Quality report.
//
// GitLab keys a finding by its fingerprint: same fingerprint, same finding, still open.
// A report whose fingerprints move every run shows the whole codebase as new on every
// pipeline, which is the same as showing nothing. So the fingerprint is derived from
// what identifies a finding - the name, the rule and the ecosystem - and never from a
// file path, a line number or the clock.
const crypto = require('crypto');
const path = require('path');

// The three things that make a finding itself. A typo in two manifests is one finding;
// the same name blocked by two rules is two.
function fingerprint(result) {
  const basis = [result.ecosystem || '', result.name || '', result.rule || ''].join(':');
  return crypto.createHash('sha256').update(basis, 'utf8').digest('hex');
}

const SEVERITY = { block: 'major', warn: 'minor', unknown: 'info', ok: 'info' };

function build(results, { root = process.cwd(), version = null } = {}) {
  const out = [];
  for (const result of results) {
    if (result.accepted) continue;
    if (result.verdict !== 'block' && result.verdict !== 'warn' && result.verdict !== 'unknown') continue;
    const where = (result.occurrences || [])[0] || null;
    out.push({
      description: result.name + ' (' + result.ecosystem + '): ' + result.reason,
      check_name: result.rule,
      fingerprint: fingerprint(result),
      severity: SEVERITY[result.verdict] || 'info',
      location: {
        path: where ? path.relative(root, where.file) || path.basename(where.file) : '.',
        lines: { begin: where && where.line ? where.line : 1 }
      }
    });
  }
  // Sorted by fingerprint so two runs of the same tree produce the same bytes, whatever
  // order the scan happened to finish in.
  out.sort((a, b) => (a.fingerprint < b.fingerprint ? -1 : a.fingerprint > b.fingerprint ? 1 : 0));
  return out;
}

module.exports = { build, fingerprint, SEVERITY };

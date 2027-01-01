'use strict';
// `slopwright corpus`: the real manifests shipped with the tool, scanned as a
// false-positive check. Every name in them is a real one, so a block or a warning
// here is this tool being wrong. Names it could not judge are counted separately:
// the command proves the reader, not the registry.
const fs = require('fs');
const path = require('path');

function projects(root) {
  const dir = path.join(root, 'fixtures', 'corpus');
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return []; }
  return entries.filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name)).sort();
}

function summarise(sections) {
  const rows = sections.map((s) => {
    // 22.1.0: a range the reader cannot parse is a gap in the reader, not a wrong verdict
    // about a real name, so it is counted apart instead of being called a false positive.
    const unreadRanges = (s.results || []).filter((r) => r.rule === 'unparsed-range').length;
    const findings = (s.results || []).filter((r) => (r.verdict === 'block' || r.verdict === 'warn') &&
      !r.accepted && r.rule !== 'unparsed-range');
    return {
      project: path.basename(s.root),
      names: (s.results || []).length,
      findings: findings.map((f) => f.name + ': ' + f.reason),
      // 16.9.0: which rule produced each finding, so a noisy rule is visible by name.
      byRule: findings.reduce((acc, f) => {
        const id = f.rule || 'unknown';
        acc[id] = (acc[id] || 0) + 1;
        return acc;
      }, {}),
      unreadRanges,
      unchecked: (s.results || []).filter((r) => r.verdict === 'unknown').length,
      ok: (s.results || []).filter((r) => r.verdict === 'ok').length
    };
  });
  const falsePositives = rows.reduce((n, r) => n + r.findings.length, 0);
  const names = rows.reduce((n, r) => n + r.names, 0);
  const unchecked = rows.reduce((n, r) => n + r.unchecked, 0);
  const unreadRanges = rows.reduce((n, r) => n + (r.unreadRanges || 0), 0);
  return { rows, falsePositives, names, unchecked, unreadRanges, exitCode: falsePositives > 0 ? 1 : 0 };
}

// 16.9.0: `corpus --precision`. A rule that fires twice on nine clean projects is a rule
// that will fire on every project, and this is where a person sees that before a user
// meets it: one line per rule, with the number of findings it produced on real names.
function precision(summary, ruleIds) {
  const counts = new Map();
  for (const row of summary.rows) {
    for (const [id, n] of Object.entries(row.byRule || {})) counts.set(id, (counts.get(id) || 0) + n);
  }
  const ids = (ruleIds && ruleIds.length ? ruleIds.slice() : [...counts.keys()]).sort();
  const rows = ids.map((id) => ({ rule: id, findings: counts.get(id) || 0 }));
  return { rules: rows.length, findings: summary.falsePositives, names: summary.names, rows };
}

function renderPrecision(doc) {
  const lines = [];
  const width = Math.max(4, ...doc.rows.map((r) => r.rule.length));
  lines.push('  rule' + ' '.repeat(Math.max(1, width - 3)) + '  findings');
  for (const row of doc.rows) {
    lines.push('  ' + row.rule.padEnd(width) + '  ' + String(row.findings).padStart(8));
  }
  lines.push('');
  lines.push('  ' + doc.findings + ' finding(s) on ' + doc.names + ' real name(s) across ' +
    'the shipped projects; every one of them is this tool being wrong.');
  if (doc.unreadRanges) {
    lines.push('  ' + doc.unreadRanges + ' range(s) this reader does not parse, counted apart: a gap in the');
    lines.push('  reader, not a wrong verdict about a name.');
  }
  return lines.join('\n') + '\n';
}

function render(summary) {
  const lines = [];
  for (const row of summary.rows) {
    lines.push('  ' + row.project.padEnd(12) + String(row.names).padStart(3) + ' name(s)  ' +
      String(row.ok).padStart(3) + ' ok  ' + String(row.unchecked).padStart(3) + ' unchecked  ' +
      String(row.findings.length).padStart(2) + ' finding(s)');
    for (const finding of row.findings) lines.push('      FALSE POSITIVE? ' + finding);
  }
  lines.push('');
  if (summary.falsePositives) {
    lines.push('  ' + summary.falsePositives + ' finding(s) across ' + summary.rows.length +
      ' real project(s): every name in them is real, so this is the tool being wrong.');
  } else {
    lines.push('  no false positive across ' + summary.rows.length + ' real project(s), ' +
      summary.names + ' name(s).');
  }
  if (summary.unchecked) {
    lines.push('  ' + summary.unchecked + ' name(s) could not be judged here (offline, no recorded answer);');
    lines.push('  this command proves the reader, not the registry.');
  }
  return lines.join('\n') + '\n';
}

module.exports = { projects, summarise, render, precision, renderPrecision };

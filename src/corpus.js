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
    const findings = (s.results || []).filter((r) => (r.verdict === 'block' || r.verdict === 'warn') && !r.accepted);
    return {
      project: path.basename(s.root),
      names: (s.results || []).length,
      findings: findings.map((f) => f.name + ': ' + f.reason),
      unchecked: (s.results || []).filter((r) => r.verdict === 'unknown').length,
      ok: (s.results || []).filter((r) => r.verdict === 'ok').length
    };
  });
  const falsePositives = rows.reduce((n, r) => n + r.findings.length, 0);
  const names = rows.reduce((n, r) => n + r.names, 0);
  const unchecked = rows.reduce((n, r) => n + r.unchecked, 0);
  return { rows, falsePositives, names, unchecked, exitCode: falsePositives > 0 ? 1 : 0 };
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

module.exports = { projects, summarise, render };

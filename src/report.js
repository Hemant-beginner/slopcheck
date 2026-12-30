'use strict';
const path = require('path');

const COLORS = {
  block: '\x1b[31m', warn: '\x1b[33m', ok: '\x1b[32m', unknown: '\x1b[90m',
  dim: '\x1b[2m', bold: '\x1b[1m', reset: '\x1b[0m'
};

const LABEL = { block: 'BLOCK', warn: 'WARN ', ok: 'ok   ', unknown: '?    ' };

function makePaint(enabled) {
  return (color, text) => (enabled ? COLORS[color] + text + COLORS.reset : text);
}

function rel(root, file) {
  const r = path.relative(process.cwd(), file);
  return r.length < file.length ? r : file;
}

function printReport({ root, results, summary, colour, stream = process.stdout }) {
  const p = makePaint(colour);
  const out = [];
  out.push('');
  out.push(p('bold', 'slopcheck') + p('dim', '  ' + rel(process.cwd(), root)));
  out.push('');
  if (!results.length) out.push('  no package names found');
  const width = results.reduce((w, r) => Math.max(w, r.name.length), 0);
  for (const r of results) {
    const pad = ' '.repeat(Math.max(0, width - r.name.length));
    out.push('  ' + p(r.verdict, LABEL[r.verdict]) + '  ' + r.name + pad + '  ' +
      p('dim', r.ecosystem.padEnd(4)) + '  ' + r.reason);
    const where = (r.occurrences || []).slice(0, 3)
      .map((o) => rel(process.cwd(), o.file) + (o.line ? ':' + o.line : ''))
      .join('  ');
    if (where) out.push('         ' + p('dim', where));
  }
  out.push('');
  out.push('  ' + summary.blocked + ' blocked  ·  ' + summary.warned + ' warned  ·  ' +
    summary.ok + ' ok  ·  ' + summary.unknown + ' unchecked');
  if (summary.blocked > 0) out.push('  ' + p('block', 'do not install until these are fixed'));
  out.push('');
  stream.write(out.join('\n') + '\n');
}

module.exports = { printReport, COLORS };

#!/usr/bin/env node
'use strict';
// Turns the --json output into a pull request summary, a plain text report,
// or a single field for the action's outputs.
const fs = require('fs');

const file = process.argv[2];
const mode = process.argv[3] || '--markdown';
let result;
try {
  result = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (e) {
  process.stderr.write('summary: cannot read ' + file + '\n');
  process.exit(2);
}

const packages = result.packages || [];
const summary = result.summary || {};
const blocked = packages.filter((p) => p.verdict === 'block');
const warned = packages.filter((p) => p.verdict === 'warn');

if (mode === '--field') {
  const field = process.argv[4];
  if (field === 'blocked') process.stdout.write(String(blocked.length) + '\n');
  else if (field === 'warned') process.stdout.write(String(warned.length) + '\n');
  else if (field === 'verdict') process.stdout.write((blocked.length ? 'block' : 'ok') + '\n');
  else process.stdout.write('\n');
  process.exit(0);
}

if (mode === '--text') {
  const lines = ['Slopcheck: ' + packages.length + ' packages, ' + blocked.length + ' blocked, ' + warned.length + ' warned'];
  for (const p of blocked.concat(warned)) {
    const where = (p.occurrences || [])[0];
    lines.push('  ' + p.verdict.toUpperCase() + ' ' + p.name + ' (' + p.ecosystem + ') - ' + p.reason +
      (where ? ' [' + where.file + (where.line ? ':' + where.line : '') + ']' : ''));
  }
  process.stdout.write(lines.join('\n') + '\n');
  process.exit(0);
}

const out = [];
out.push('## Slopcheck');
out.push('');
out.push(blocked.length === 0
  ? 'Every package name in `' + (result.root || '.') + '` exists on its registry.'
  : '**' + blocked.length + ' package name(s) should not be installed.**');
out.push('');
if (packages.length) {
  out.push('| Package | Registry | Verdict | Why | File |');
  out.push('| --- | --- | --- | --- | --- |');
  for (const p of packages) {
    if (p.verdict === 'ok') continue;
    const where = (p.occurrences || [])[0];
    out.push('| `' + p.name + '` | ' + p.ecosystem + ' | ' + p.verdict.toUpperCase() + ' | ' +
      String(p.reason).replace(/\|/g, '\\|') + ' | ' +
      (where ? '`' + where.file + (where.line ? ':' + where.line : '') + '`' : '') + ' |');
  }
  out.push('');
}
out.push('<sub>' + packages.length + ' package names checked in ' + (summary.scanned || 0) + ' files.</sub>');
process.stdout.write(out.join('\n') + '\n');

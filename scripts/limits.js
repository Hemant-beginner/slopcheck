#!/usr/bin/env node
'use strict';
// 19.9.0: the limits page. Every check this tool does not make, taken from the annotations in
// the code itself. A promise written on a plan page is a promise nobody can grep; this makes
// the same promise a file the tool prints, and the suite fails when an annotation is missing
// from it.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'LIMITS.md');
const SRC = path.join(ROOT, 'src');

// An annotation is a comment block whose first line begins LIMIT: and whose following lines
// continue it. Each one becomes a paragraph.
function annotations() {
  const found = [];
  for (const file of fs.readdirSync(SRC).filter((name) => name.endsWith('.js')).sort()) {
    const lines = fs.readFileSync(path.join(SRC, file), 'utf8').split('\n');
    let current = null;
    for (const line of lines) {
      const start = /^\s*\/\/\s*LIMIT:\s*(.*)$/.exec(line);
      if (start) {
        if (current) found.push(current);
        current = { file, text: start[1].trim() };
        continue;
      }
      const more = /^\s*\/\/\s?(.*)$/.exec(line);
      if (current && more) { current.text += ' ' + more[1].trim(); continue; }
      if (current) { found.push(current); current = null; }
    }
    if (current) found.push(current);
  }
  return found.map((entry) => ({ ...entry, text: entry.text.replace(/\s+/g, ' ').trim() }));
}

function build(list = annotations()) {
  const lines = [];
  lines.push('# What this tool does not check');
  lines.push('');
  lines.push('Every limit below is written in the code as an annotation, and this page is generated');
  lines.push('from them by `scripts/limits.js`. `slopwright limits` prints the same list.');
  lines.push('');
  lines.push(list.length + ' limit(s).');
  lines.push('');
  for (const entry of list) {
    lines.push('- ' + entry.text);
  }
  lines.push('');
  lines.push('A limit that is not here is not a limit this tool has thought about, which is a');
  lines.push('different and worse problem than a limit it has.');
  lines.push('');
  return lines.join('\n');
}

if (require.main === module) {
  fs.writeFileSync(OUT, build());
  process.stdout.write('wrote ' + path.relative(ROOT, OUT) + ' (' + annotations().length + ' limit(s))\n');
}

module.exports = { build, annotations, OUT };

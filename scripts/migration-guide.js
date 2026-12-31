#!/usr/bin/env node
'use strict';
// 19.8.0: the migration guide, generated from structured changelog entries. A guide written
// by hand is a guide somebody has to remember to write; this one is built from the same
// entries the changelog is, so a release that ships without them is a release the suite
// refuses.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data', 'changelog.json');
const OUT = path.join(ROOT, 'docs', 'MIGRATION.md');

function entries() {
  return JSON.parse(fs.readFileSync(DATA, 'utf8')).entries || [];
}

// A major is where a reader has to do something: a schema it must accept, a default that
// changed, a command that moved. The guide groups by major and keeps the minors under it,
// because that is the order somebody upgrading actually reads.
function build() {
  const all = entries().slice().sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }));
  const majors = new Map();
  for (const entry of all) {
    if (!majors.has(entry.major)) majors.set(entry.major, []);
    majors.get(entry.major).push(entry);
  }
  const lines = [];
  lines.push('# Migration guide');
  lines.push('');
  lines.push('What changed at every major, and the releases inside it. Generated from the structured');
  lines.push('changelog entries by `scripts/migration-guide.js`; the prose changelog remains the page');
  lines.push('to read for the reasoning.');
  lines.push('');
  const sortedMajors = [...majors.keys()].sort((a, b) => a - b);
  for (const major of sortedMajors) {
    const releases = majors.get(major);
    const head = releases.find((entry) => entry.version === major + '.0.0');
    lines.push('## ' + major + '.x' + (head && head.date ? ' (' + head.date + ')' : ''));
    lines.push('');
    if (head) {
      const summary = (head.sections.added || []).concat(head.sections.changed || []).slice(0, 3);
      if (summary.length) {
        lines.push('The major itself:');
        lines.push('');
        for (const item of summary) lines.push('- ' + item);
        lines.push('');
      }
    }
    const withChange = releases.filter((entry) => Object.keys(entry.sections).length);
    lines.push(withChange.length + ' release(s) in this major: ' +
      withChange.map((entry) => entry.version).join(', ') + '.');
    lines.push('');
    const changed = releases.flatMap((entry) => (entry.sections.changed || []).map((item) => ({ version: entry.version, item })));
    if (changed.length) {
      lines.push('Changes to behaviour, oldest first:');
      lines.push('');
      for (const row of changed.slice(0, 40)) lines.push('- ' + row.version + ': ' + row.item);
      lines.push('');
    }
  }
  lines.push('## Checking a version against the specification');
  lines.push('');
  lines.push('`slopwright conformance --binary <path>` runs the specification\'s cases against any');
  lines.push('binary, and `docs/COMPATIBILITY.md` says which documents a release reads and writes.');
  lines.push('');
  return lines.join('\n');
}

if (require.main === module) {
  fs.writeFileSync(OUT, build());
  process.stdout.write('wrote ' + path.relative(ROOT, OUT) + '\n');
}

module.exports = { build, entries, OUT, DATA };

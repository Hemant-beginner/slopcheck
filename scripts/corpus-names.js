#!/usr/bin/env node
'use strict';
// 16.8.0: the corpus name lists as a fixture of their own. The corpus command scans the
// real projects shipped here; this writes down every name it found, so a rule change is
// measured against real names by the suite, before it ships, without a scan.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { projects } = require('../src/corpus.js');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'fixtures', 'corpus-names.json');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function names() {
  const out = [];
  for (const dir of projects(ROOT)) {
    const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--json'],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    let doc = null;
    try { doc = JSON.parse(res.stdout); } catch (e) { doc = null; }
    if (!doc) throw new Error('could not read the names of ' + path.basename(dir) + ': ' + res.stderr);
    const seen = new Map();
    for (const pkg of doc.packages) seen.set(pkg.ecosystem + ':' + pkg.name, { name: pkg.name, ecosystem: pkg.ecosystem });
    out.push({ project: path.basename(dir), names: [...seen.values()].sort((a, b) => (a.ecosystem + a.name).localeCompare(b.ecosystem + b.name)) });
  }
  return out;
}

function build() {
  return { generated: new Date().toISOString().slice(0, 10), projects: names() };
}

function main() {
  const doc = build();
  fs.writeFileSync(FILE, JSON.stringify(doc, null, 2) + '\n');
  const total = doc.projects.reduce((n, p) => n + p.names.length, 0);
  console.log('wrote ' + total + ' names from ' + doc.projects.length + ' real projects into fixtures/corpus-names.json');
}

if (require.main === module) main();
module.exports = { build, FILE, names };

#!/usr/bin/env node
'use strict';
// 12.4.0: the popular list clustered by edit distance, once, and shipped as data.
// A cluster is a fact about the list, not a judgement about a package: it says
// "these names are one edit apart from each other", and a hint can then say one
// edit from three names in the same family instead of naming one and stopping.
const fs = require('fs');
const path = require('path');
const { typoDistance } = require('../src/distance.js');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'data', 'families.json');
const SOURCES = { npm: 'top-npm.json', pypi: 'top-pypi.json', cargo: 'top-crates.json' };

function namesFor(ecosystem) {
  const file = SOURCES[ecosystem];
  if (!file) return [];
  const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', file), 'utf8'));
  if (Array.isArray(doc.packages)) return doc.packages.map((p) => (typeof p === 'string' ? p : p.name));
  if (Array.isArray(doc.names)) return doc.names;
  if (Array.isArray(doc.crates)) return doc.crates.map((c) => (typeof c === 'string' ? c : c.name));
  return [];
}

// Union-find over the pairs that are one edit apart.
function cluster(names) {
  const parent = new Map(names.map((n) => [n, n]));
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const byLength = new Map();
  for (const name of names) {
    const bucket = byLength.get(name.length) || [];
    bucket.push(name);
    byLength.set(name.length, bucket);
    const near = byLength.get(name.length - 1) || [];
    const far = byLength.get(name.length + 1) || [];
    for (const other of [...bucket, ...near, ...far]) {
      if (other === name) continue;
      if (typoDistance(name, other) === 1) union(name, other);
    }
  }
  const groups = new Map();
  for (const name of names) {
    const root = find(name);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(name);
  }
  return [...groups.values()].filter((g) => g.length > 1).map((g) => g.sort()).sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
}

function build() {
  const families = {};
  for (const ecosystem of Object.keys(SOURCES)) {
    families[ecosystem] = cluster(namesFor(ecosystem));
  }
  return {
    generated: new Date().toISOString().slice(0, 10),
    note: 'Names from the bundled popular lists that sit one edit apart from each other. A family is a fact about the list, not a judgement about any package in it.',
    families
  };
}

function main() {
  const doc = build();
  fs.writeFileSync(FILE, JSON.stringify(doc) + '\n');
  const counts = Object.entries(doc.families).map(([k, v]) => k + ': ' + v.length).join(', ');
  console.log('wrote ' + FILE + ' (' + counts + ')');
}

if (require.main === module) main();
module.exports = { build, FILE };

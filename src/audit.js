'use strict';
// A lockfile can carry a package that nothing in the tree asks for. That is the
// shape of a package injected into a lock, and it is invisible to a scan that
// only asks "is this name real?".
const fs = require('fs');
const path = require('path');
const parents = require('./parents.js');

function lineOf(file, needle) {
  let lines;
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch (e) { return null; }
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(needle)) return i + 1;
  }
  return null;
}

function audit(root) {
  const graph = parents.build(root);
  if (!graph) {
    return { ok: false, reason: 'no package-lock.json or npm-shrinkwrap.json in ' + root };
  }
  const lockFile = path.join(root, graph.file);
  const orphans = graph.orphans().map((entry) => ({
    ...entry,
    line: lineOf(lockFile, '"node_modules/' + entry.name + '"') || lineOf(lockFile, '"' + entry.name + '":')
  }));
  return {
    ok: true,
    root,
    lockfile: graph.file,
    topLevel: [...graph.topLevel].sort(),
    entries: graph.entries.size,
    orphans
  };
}

module.exports = { audit };

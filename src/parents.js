'use strict';
// Why is this name here? A finding in a lockfile is worth more when it names the
// top-level dependency that pulled it in, because that is the line a person can
// actually change.
const fs = require('fs');
const path = require('path');

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}

// npm's v2/v3 lock: a flat map of install paths. A path with a nested
// node_modules names its parent; a hoisted one does not, so the parent is found
// by walking the declared dependencies from the root instead of guessing.
function fromPackagesMap(doc) {
  const entries = doc.packages || {};
  const rootEntry = entries[''] || {};
  const topLevel = new Set([
    ...Object.keys(rootEntry.dependencies || {}),
    ...Object.keys(rootEntry.devDependencies || {}),
    ...Object.keys(rootEntry.optionalDependencies || {})
  ]);
  const children = new Map();
  const entriesByName = new Map();
  const addEdge = (from, to) => {
    if (!children.has(from)) children.set(from, new Set());
    children.get(from).add(to);
  };
  for (const [key, entry] of Object.entries(entries)) {
    if (!key) continue;
    const parts = key.split('node_modules/').filter(Boolean);
    const name = parts[parts.length - 1];
    const parent = parts.length > 1 ? parts[parts.length - 2] : null;
    entriesByName.set(name, {
      name,
      version: (entry && entry.version) || null,
      resolved: (entry && entry.resolved) || null,
      path: key
    });
    if (parent) addEdge(parent, name);
    for (const dep of Object.keys((entry && entry.dependencies) || {})) addEdge(name, dep);
  }
  return { topLevel, children, entriesByName };
}

// npm's v1 lock and yarn/pnpm trees: nested dependency objects already say who
// depends on what, so the walk is the same once the edges are read.
function fromV1(doc) {
  const topLevel = new Set(Object.keys(doc.dependencies || {}));
  const children = new Map();
  const entriesByName = new Map();
  const walk = (deps, parent) => {
    for (const [name, entry] of Object.entries(deps || {})) {
      if (!entriesByName.has(name)) {
        entriesByName.set(name, {
          name,
          version: (entry && entry.version) || null,
          resolved: (entry && entry.resolved) || null,
          path: parent ? parent + '/' + name : name
        });
      }
      if (parent) {
        if (!children.has(parent)) children.set(parent, new Set());
        children.get(parent).add(name);
      }
      if (entry && entry.dependencies) walk(entry.dependencies, name);
    }
  };
  walk(doc.dependencies, null);
  return { topLevel, children, entriesByName };
}

function build(root) {
  for (const name of ['package-lock.json', 'npm-shrinkwrap.json']) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) continue;
    const doc = readJson(file);
    if (!doc) return null;
    const graph = doc.packages ? fromPackagesMap(doc) : fromV1(doc);
    // Breadth first from the top-level names, so the answer is the nearest
    // top-level dependency rather than any ancestor.
    const parents = new Map();
    const queue = [...graph.topLevel].map((name) => ({ name, via: name }));
    const seen = new Set(graph.topLevel);
    while (queue.length) {
      const { name, via } = queue.shift();
      for (const child of graph.children.get(name) || []) {
        if (seen.has(child)) continue;
        seen.add(child);
        parents.set(child, via);
        queue.push({ name: child, via });
      }
    }
    return {
      file: name,
      topLevel: graph.topLevel,
      reachable: seen,
      entries: graph.entriesByName,
      parentsOf: (name) => {
        const via = parents.get(name);
        return via ? [via] : [];
      },
      // A name in the lock that nothing in the tree leads to. That is the shape
      // of a package installed without anyone asking for it.
      orphans: () => [...graph.entriesByName.values()]
        .filter((entry) => !seen.has(entry.name))
        .sort((a, b) => a.name.localeCompare(b.name))
    };
  }
  return null;
}

// The names in one lock file, for comparing a new lock with an older one.
function readNames(file) {
  const doc = readJson(file);
  if (!doc) return null;
  const graph = doc.packages ? fromPackagesMap(doc) : fromV1(doc);
  return new Set(graph.entriesByName.keys());
}

module.exports = { build, readNames };

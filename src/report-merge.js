'use strict';
// `slopcheck report --merge`: several scans, one verdict. A monorepo or a CI
// matrix produces one JSON per job, and the thing a person needs is one answer:
// what did all of this find, and does the build pass.
const fs = require('fs');

// A file can be a single-root document or a multi-root one; both flatten to the
// same list of packages, each carrying the root it came from.
function flatten(doc, file) {
  const packages = [];
  if (Array.isArray(doc.roots)) {
    for (const section of doc.roots) {
      for (const pkg of section.packages || []) packages.push({ ...pkg, root: section.root });
    }
    return packages;
  }
  if (Array.isArray(doc.packages)) {
    const root = doc.root || file;
    for (const pkg of doc.packages) packages.push({ ...pkg, root });
    return packages;
  }
  return null;
}

function mergeDocs(docs) {
  const packages = [];
  const sources = [];
  for (const { file, doc } of docs) {
    const flat = flatten(doc, file);
    if (!flat) return { error: 'not a slopcheck report: ' + file };
    sources.push({ file, root: doc.root || (doc.roots || []).map((r) => r.root).join(', ') || null, packages: flat.length });
    packages.push(...flat);
  }
  // The same name can be found in two roots. It is one finding, with both roots
  // named, because a reader wants the name and where it lives, not two rows.
  const byKey = new Map();
  for (const pkg of packages) {
    const key = pkg.ecosystem + ':' + pkg.name;
    const seen = byKey.get(key);
    if (!seen) { byKey.set(key, { ...pkg, roots: [pkg.root] }); continue; }
    if (!seen.roots.includes(pkg.root)) seen.roots.push(pkg.root);
    // The worse verdict wins, and its reason travels with it.
    const rank = { block: 0, warn: 1, unknown: 2, ok: 3 };
    if (rank[pkg.verdict] < rank[seen.verdict]) Object.assign(seen, { ...pkg, roots: seen.roots });
  }
  const merged = [...byKey.values()].sort((a, b) => {
    const rank = { block: 0, warn: 1, unknown: 2, ok: 3 };
    return rank[a.verdict] - rank[b.verdict] || a.name.localeCompare(b.name);
  });
  const count = (verdict) => merged.filter((p) => p.verdict === verdict && !p.accepted).length;
  const summary = {
    blocked: count('block'),
    warned: count('warn'),
    ok: count('ok'),
    unknown: count('unknown'),
    accepted: merged.filter((p) => p.accepted).length,
    reports: docs.length,
    roots: [...new Set(packages.map((p) => p.root))].length,
    names: merged.length
  };
  return { packages: merged, summary, sources, error: null };
}

function readReports(files) {
  const docs = [];
  for (const file of files) {
    let doc;
    try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (err) { return { error: 'cannot read ' + file + ': ' + (err.code || err.message) }; }
    docs.push({ file, doc });
  }
  return { docs };
}

function renderMerged(result) {
  const lines = [];
  for (const source of result.sources) {
    lines.push('  ' + String(source.packages).padStart(4) + '  ' + source.file + (source.root ? '  (' + source.root + ')' : ''));
  }
  lines.push('');
  for (const pkg of result.packages) {
    if (pkg.verdict === 'ok') continue;
    lines.push('  ' + pkg.verdict.toUpperCase().padEnd(6) + ' ' + pkg.name + '  ' + pkg.ecosystem + '  ' + pkg.reason +
      (pkg.roots && pkg.roots.length > 1 ? '  [' + pkg.roots.length + ' roots]' : ''));
  }
  if (result.packages.some((p) => p.verdict !== 'ok')) lines.push('');
  const s = result.summary;
  lines.push('  ' + s.blocked + ' blocked  ·  ' + s.warned + ' warned  ·  ' + s.ok + ' ok  ·  ' +
    s.unknown + ' unchecked  across ' + s.reports + ' report(s) and ' + s.roots + ' root(s)');
  if (s.accepted) lines.push('  ' + s.accepted + ' name(s) accepted by a baseline');
  return lines.join('\n') + '\n';
}

module.exports = { mergeDocs, readReports, renderMerged, flatten };

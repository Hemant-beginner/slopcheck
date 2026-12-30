'use strict';
// `slopwright scan-diff a.json b.json`: two scans of the same tree, side by side. What a
// person wants after a dependency bump or a policy change is the list of names that
// appeared, the names that went away, and the names whose verdict or reason moved.
const fs = require('fs');
const merge = require('./report-merge.js');

function load(file) {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (err) { return { error: 'cannot read ' + file + ': ' + (err.code || err.message) }; }
  const packages = merge.flatten(doc, file);
  if (!packages) return { error: 'not a slopwright report: ' + file };
  return { packages, doc };
}

function key(pkg) {
  return pkg.ecosystem + ':' + pkg.name;
}

function index(packages) {
  const map = new Map();
  for (const pkg of packages) {
    // The same name twice in one report is one finding; the worse verdict wins, the
    // same rule the merge uses.
    const seen = map.get(key(pkg));
    if (!seen || rank(pkg.verdict) < rank(seen.verdict)) map.set(key(pkg), pkg);
  }
  return map;
}

function rank(verdict) {
  return { block: 0, warn: 1, unknown: 2, ok: 3 }[verdict] === undefined ? 4 : { block: 0, warn: 1, unknown: 2, ok: 3 }[verdict];
}

function diff(aFile, bFile) {
  const a = load(aFile);
  if (a.error) return { error: a.error };
  const b = load(bFile);
  if (b.error) return { error: b.error };
  const before = index(a.packages);
  const after = index(b.packages);
  const appeared = [];
  const wentAway = [];
  const changed = [];
  for (const [id, pkg] of after) {
    const previous = before.get(id);
    if (!previous) {
      // A name that was not there at all, or was there and clean, is an appearance.
      if (pkg.verdict === 'ok') continue;
      appeared.push({ name: pkg.name, ecosystem: pkg.ecosystem, verdict: pkg.verdict, reason: pkg.reason });
      continue;
    }
    if (previous.verdict === pkg.verdict && previous.reason === pkg.reason) continue;
    changed.push({
      name: pkg.name, ecosystem: pkg.ecosystem,
      from: { verdict: previous.verdict, reason: previous.reason },
      to: { verdict: pkg.verdict, reason: pkg.reason }
    });
  }
  for (const [id, pkg] of before) {
    if (after.has(id)) continue;
    if (pkg.verdict === 'ok') continue;
    wentAway.push({ name: pkg.name, ecosystem: pkg.ecosystem, verdict: pkg.verdict, reason: pkg.reason });
  }
  const sort = (list) => list.sort((x, y) => (x.ecosystem + ':' + x.name).localeCompare(y.ecosystem + ':' + y.name));
  sort(appeared); sort(wentAway); sort(changed);
  return {
    from: { file: aFile, names: before.size },
    to: { file: bFile, names: after.size },
    appeared, wentAway, changed,
    summary: { appeared: appeared.length, wentAway: wentAway.length, changed: changed.length }
  };
}

function render(result) {
  const lines = ['slopwright  scan-diff', ''];
  lines.push('  ' + result.from.file + ' (' + result.from.names + ' name(s))');
  lines.push('  ' + result.to.file + ' (' + result.to.names + ' name(s))');
  lines.push('');
  if (!result.summary.appeared && !result.summary.wentAway && !result.summary.changed) {
    lines.push('  no change: the two scans found the same names with the same verdicts');
    return lines.join('\n') + '\n';
  }
  for (const entry of result.appeared) lines.push('  NEW   ' + (entry.ecosystem + ':' + entry.name).padEnd(40) + entry.verdict + '  ' + entry.reason);
  for (const entry of result.wentAway) lines.push('  GONE  ' + (entry.ecosystem + ':' + entry.name).padEnd(40) + entry.verdict + '  ' + entry.reason);
  for (const entry of result.changed) {
    lines.push('  MOVE  ' + (entry.ecosystem + ':' + entry.name).padEnd(40) + entry.from.verdict + ' -> ' + entry.to.verdict);
    if (entry.from.reason !== entry.to.reason) {
      lines.push('        - ' + entry.from.reason);
      lines.push('        + ' + entry.to.reason);
    }
  }
  lines.push('');
  lines.push('  ' + result.summary.appeared + ' appeared  ·  ' + result.summary.wentAway + ' went away  ·  ' +
    result.summary.changed + ' changed');
  return lines.join('\n') + '\n';
}

module.exports = { diff, render, load };

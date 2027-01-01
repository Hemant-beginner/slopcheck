'use strict';
// 21.7.0: the lock gate. The lock is the tree that installs: a manifest says what somebody
// asked for, and the lock says what an install will actually put on the disk. The scan
// already reads the lock's names; this asks the question an install needs answered before
// it runs - does every entry resolve to a name that exists, and does it still carry the
// integrity the lock records? An entry somebody edited by hand answers no to the second,
// and a version that was never published answers no to the first.
const path = require('path');

const KINDS = {
  block: 'not-on-registry',
  bare: 'no-integrity',
  unknown: 'unverified'
};

// npm writes `resolved` and `integrity` together. An entry with one and not the other was
// not written by npm, and an install from it takes whatever the registry serves that day.
function bareNpmEntries(files) {
  const fs = require('fs');
  const out = [];
  for (const file of files || []) {
    if (!/(^|\/)(package-lock|npm-shrinkwrap)\.json$/.test(file)) continue;
    let doc;
    try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { continue; }
    const packages = doc && doc.packages && typeof doc.packages === 'object' ? doc.packages : null;
    if (!packages) continue;
    for (const key of Object.keys(packages)) {
      const entry = packages[key] || {};
      if (!key || entry.link) continue;
      if (entry.integrity) continue;
      const at = key.lastIndexOf('node_modules/');
      const name = at >= 0 ? key.slice(at + 'node_modules/'.length) : '';
      if (!name) continue;
      out.push({
        name,
        ecosystem: 'npm',
        kind: KINDS.bare,
        rule: 'no-integrity',
        reason: 'the lock records no integrity for this entry, so an install would take whatever the registry serves',
        file,
        line: null
      });
    }
  }
  return out;
}

// The versions the lock itself records. The scan judges the manifest's pins; the lock's
// own pins are what an install follows, so they are read here and asked about directly.
function npmVersions(files) {
  const fs = require('fs');
  const out = [];
  for (const file of files || []) {
    if (!/(^|\/)(package-lock|npm-shrinkwrap)\.json$/.test(file)) continue;
    let doc;
    try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { continue; }
    const packages = doc && doc.packages && typeof doc.packages === 'object' ? doc.packages : null;
    if (!packages) continue;
    for (const key of Object.keys(packages)) {
      const entry = packages[key] || {};
      if (!key || entry.link || !entry.version) continue;
      const at = key.lastIndexOf('node_modules/');
      const name = at >= 0 ? key.slice(at + 'node_modules/'.length) : '';
      if (!name) continue;
      out.push({ name, version: String(entry.version), file });
    }
  }
  return out;
}

function collect(results, lockFiles) {
  const entries = [];
  const files = new Set();
  for (const result of results || []) {
    const locks = (result.occurrences || []).filter((o) => o.source === 'lock');
    if (!locks.length) continue;
    for (const occurrence of locks) files.add(occurrence.file);
    const kind = result.noIntegrity ? KINDS.bare : result.verdict === 'block' ? KINDS.block
      : result.verdict === 'unknown' ? KINDS.unknown : null;
    if (!kind) continue;
    entries.push({
      name: result.name,
      ecosystem: result.ecosystem,
      kind,
      rule: result.rule,
      reason: result.reason,
      file: locks[0].file,
      line: locks[0].line || null
    });
  }
  for (const file of lockFiles || []) files.add(file);
  const sorted = [...files].sort();
  // The scan reports an entry that is bare in every way; this adds the entry that kept its
  // `resolved` and lost its `integrity`, which is the shape a hand edit leaves behind.
  for (const bare of bareNpmEntries(sorted)) {
    if (!entries.some((e) => e.name === bare.name && e.kind === bare.kind)) entries.push(bare);
  }
  return { entries, files: sorted };
}

async function run(root, flags, scan, deps) {
  const got = await scan(path.resolve(root || '.'), {
    collect: true, quiet: true, json: false, jsonFile: null, summary: false,
    offline: flags.offline, cache: flags.cache, config: flags.config, noConfig: flags.noConfig,
    failOn: flags.failOn, timeout: Number.isFinite(flags.budget) ? flags.budget : null
  });
  // check() returns the exit code, not a report, when it refuses before it scans.
  if (!got || typeof got !== 'object') return { code: 2, doc: null };
  const { entries, files } = collect(got.results, (got.results || []).flatMap((r) => (r.occurrences || [])
    .filter((o) => o.source === 'lock').map((o) => o.file)));
  // 21.7.0: the lock's own pins. The scan reads a lock as names, which is why a version
  // edited by hand survives a scan; here every entry is asked about as the pin it is.
  if (deps && deps.verify) {
    for (const locked of npmVersions(files)) {
      let answer = null;
      try { answer = await deps.verify(locked.ecosystem || 'npm', locked.name, locked.version); }
      catch (e) { answer = null; }
      if (answer === 'published') continue;
      const entry = {
        name: locked.name,
        ecosystem: 'npm',
        kind: answer === 'missing' ? KINDS.block : KINDS.unknown,
        rule: answer === 'missing' ? 'not-on-registry' : 'unknown',
        reason: answer === 'missing'
          ? 'version ' + locked.version + ' is not published, so this entry cannot resolve'
          : 'version ' + locked.version + ' was not checked (offline or no recorded answer)',
        file: locked.file,
        line: null
      };
      if (entries.some((e) => e.name === entry.name && e.kind === entry.kind)) continue;
      entries.push(entry);
    }
  }
  const refused = entries.filter((e) => e.kind !== KINDS.unknown);
  const unverified = entries.filter((e) => e.kind === KINDS.unknown);
  const verdict = refused.length ? 'refuse' : unverified.length ? 'unknown' : 'pass';
  const doc = {
    root: got.root || path.resolve(root || '.'),
    lock: files.length === 1 ? files[0] : null,
    locks: files,
    entries: (got.results || []).filter((r) => (r.occurrences || []).some((o) => o.source === 'lock')).length,
    refused,
    unverified,
    verdict
  };
  if (!files.length) {
    // A lock gate with no lock in front of it is not a pass: there is nothing to gate.
    doc.verdict = 'none';
    return { code: 2, doc, why: 'no lock file in this tree: nothing to gate' };
  }
  return { code: verdict === 'refuse' ? 1 : verdict === 'unknown' ? 2 : 0, doc };
}

function render(doc) {
  const lines = ['', '  lock gate  ' + (doc.lock || (doc.locks.length ? doc.locks.length + ' lock files' : 'no lock'))];
  lines.push('');
  if (doc.verdict === 'none') {
    lines.push('  nothing to gate: this tree has no lock file, and a lock gate that passes on');
    lines.push('  nothing is a gate that never runs');
    lines.push('');
    return lines.join('\n') + '\n';
  }
  lines.push('  ' + 'entries'.padEnd(9) + '  ' + doc.entries + ' in the lock');
  lines.push('  ' + 'verdict'.padEnd(9) + '  ' + doc.verdict);
  for (const entry of doc.refused) {
    lines.push('  ' + 'refused'.padEnd(9) + '  ' + entry.name + '  ' + entry.kind + '  ' + entry.reason);
    if (entry.file) lines.push('  ' + ''.padEnd(9) + '  ' + entry.file + (entry.line ? ':' + entry.line : ''));
  }
  for (const entry of doc.unverified) {
    lines.push('  ' + 'unchecked'.padEnd(9) + '  ' + entry.name + '  ' + entry.reason);
  }
  if (doc.verdict === 'pass') {
    lines.push('  every entry resolves to a name that exists and carries the integrity the lock records');
  }
  lines.push('');
  return lines.join('\n') + '\n';
}

module.exports = { run, render, collect, npmVersions };

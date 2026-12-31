'use strict';
// 18.3.0: what a run was made from, and what it wrote.
//
// A report on its own is a claim. The file says blocked: 3, and nothing in it says which
// run produced it or whether anyone touched it afterwards. A run manifest records every
// file the run wrote, each with its sha256 and size, together with the inputs the run had:
// the root, the tool version, the rules in force and the snapshot that answered. Checking
// the manifest re-hashes each file, so one byte changed in a report is caught on that file
// by name, and a file that was deleted is caught as missing.
//
// What it does not do is prove who ran the scan. A hash says a file is the one this run
// wrote; it says nothing about who was at the keyboard. Signing is a separate step
// (history --sign), and the two together still only prove the files did not change here.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VERSION = 1;

function hashFile(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// A path inside the manifest's own directory is recorded relative to it, so a directory
// of reports can be copied or unzipped somewhere else and still check. A report written
// outside that directory keeps its absolute path: a relative path climbing out of the
// directory would mean two different files on two machines.
function relativeTo(manifestFile, file) {
  const rel = path.relative(path.dirname(path.resolve(manifestFile)), path.resolve(file));
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return path.resolve(file);
  return rel.split(path.sep).join('/');
}

function build(manifestFile, { root, version, runId, at, artifacts, inputs }) {
  const files = [];
  const notWritten = [];
  for (const artifact of artifacts) {
    const resolved = path.resolve(artifact.file);
    try {
      const stat = fs.statSync(resolved);
      files.push({ kind: artifact.kind, path: relativeTo(manifestFile, resolved), bytes: stat.size, sha256: hashFile(resolved) });
    } catch (err) {
      // A run that asked for an artifact and did not get one is worth recording. Leaving
      // it out would make the manifest agree with a run that never happened.
      notWritten.push({ kind: artifact.kind, path: relativeTo(manifestFile, resolved), why: err.code || err.message });
    }
  }
  files.sort((a, b) => a.kind.localeCompare(b.kind) || a.path.localeCompare(b.path));
  return {
    schemaVersion: 1,
    manifestVersion: VERSION,
    at: at || new Date().toISOString(),
    tool: { name: 'slopwright', version: version || null },
    runId: runId || null,
    root: root || null,
    inputs: inputs || {},
    artifacts: files,
    notWritten
  };
}

function write(file, doc) {
  const resolved = path.resolve(file);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(doc, null, 2) + '\n');
  return resolved;
}

function read(file) {
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return { doc: null, error: 'no run manifest at ' + file };
    return { doc: null, error: 'cannot read the run manifest at ' + file + ' (' + (err.code || err.message) + ')' };
  }
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.artifacts)) {
    return { doc: null, error: file + ' is not a run manifest: it records no artifacts' };
  }
  return { doc, error: null };
}

// Three answers, kept apart: a file that matches, a file that changed, a file that is gone.
function verify(file) {
  const readDoc = read(file);
  if (readDoc.error) return { error: readDoc.error };
  const base = path.dirname(path.resolve(file));
  const rows = (readDoc.doc.artifacts || []).map((artifact) => {
    const target = path.isAbsolute(artifact.path) ? artifact.path : path.join(base, artifact.path);
    let actual = null;
    let state;
    try {
      actual = hashFile(target);
      state = actual === artifact.sha256 ? 'ok' : 'changed';
    } catch (err) {
      state = 'missing';
    }
    return { kind: artifact.kind, path: artifact.path, expected: artifact.sha256, actual, state };
  });
  return {
    doc: readDoc.doc,
    rows,
    ok: rows.filter((r) => r.state === 'ok'),
    changed: rows.filter((r) => r.state === 'changed'),
    missing: rows.filter((r) => r.state === 'missing'),
    error: null
  };
}

module.exports = { VERSION, hashFile, build, write, read, verify };

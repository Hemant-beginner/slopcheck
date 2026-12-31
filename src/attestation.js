'use strict';
// 18.5.0: an attestation statement, in the shape a supply-chain review already reads.
//
// A run manifest says what the run wrote and what it read. An in-toto statement says the
// same thing in the format other tools accept: a list of subjects, each a file with a
// digest, and a predicate holding what the run found. Writing it from the manifest rather
// than from the scan means the two cannot disagree: the subjects are the manifest's
// artifacts, and the statement records the manifest's own hash so a reader can tell which
// record it speaks for.
//
// What this proves: these files are the ones that run wrote, and this is what it found.
// What it does not prove: who ran it, or when to anyone but us. A signature over the
// statement is a separate step, and even then it is a local key, not a witness.
// LIMIT: there is no external timestamping authority and no hosted log behind a statement.
// The times in it are this machine's word, and the statement says so.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STATEMENT_TYPE = 'https://in-toto.io/Statement/v1';
const PREDICATE_TYPE = 'https://slopwright.dev/attestation/v1';
const VERSION = 1;

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function build(manifestFile, doc, opts = {}) {
  const manifestHash = sha256(manifestFile);
  const subject = (doc.artifacts || []).map((artifact) => ({
    name: artifact.path,
    digest: { sha256: artifact.sha256 }
  }));
  return {
    _type: STATEMENT_TYPE,
    subject,
    predicateType: PREDICATE_TYPE,
    predicate: {
      attestationVersion: VERSION,
      at: opts.at || new Date().toISOString(),
      tool: doc.tool || null,
      runId: doc.runId || null,
      root: doc.root || null,
      inputs: doc.inputs || {},
      findings: opts.findings || null,
      manifest: {
        path: path.basename(manifestFile),
        sha256: manifestHash,
        artifacts: (doc.artifacts || []).length
      }
    }
  };
}

function write(file, statement) {
  const resolved = path.resolve(file);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(statement, null, 2) + '\n');
  return resolved;
}

function read(file) {
  let statement;
  try {
    statement = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return { statement: null, error: 'no statement at ' + file };
    return { statement: null, error: 'cannot read the statement at ' + file + ' (' + (err.code || err.message) + ')' };
  }
  if (!statement || typeof statement !== 'object') return { statement: null, error: file + ' is not a statement' };
  if (statement._type !== STATEMENT_TYPE) {
    return { statement: null, error: file + ' is not an in-toto statement: _type is ' + JSON.stringify(statement._type) };
  }
  if (!Array.isArray(statement.subject) || !statement.subject.length) {
    return { statement: null, error: file + ' names no subject, so it attests to nothing' };
  }
  if (!statement.predicate || statement.predicateType !== PREDICATE_TYPE) {
    return { statement: null, error: file + ' is not a slopwright statement: predicateType is ' + JSON.stringify(statement.predicateType) };
  }
  return { statement, error: null };
}

// Each subject is checked three ways: it is in the manifest, the manifest's hash for it is
// the statement's, and - when the file is still there - the file hashes to it. The three
// failures are kept apart, because "the statement was edited" and "the report was edited"
// are different events and a reader needs to know which one happened.
function verify(statementFile, opts = {}) {
  const readStatement = read(statementFile);
  if (readStatement.error) return { error: readStatement.error };
  const statement = readStatement.statement;
  const predicate = statement.predicate || {};
  const manifestPath = opts.manifestPath
    ? path.resolve(opts.manifestPath)
    : path.resolve(path.dirname(path.resolve(statementFile)), (predicate.manifest && predicate.manifest.path) || 'run-manifest.json');

  let manifestDoc = null;
  let manifestError = null;
  try {
    manifestDoc = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    manifestError = err.code === 'ENOENT'
      ? 'the manifest this statement names is not here: ' + manifestPath
      : 'cannot read the manifest this statement names: ' + (err.code || err.message);
  }
  const base = path.dirname(path.resolve(statementFile));
  const byPath = new Map();
  if (manifestDoc && Array.isArray(manifestDoc.artifacts)) {
    for (const artifact of manifestDoc.artifacts) byPath.set(artifact.path, artifact);
  }

  const rows = statement.subject.map((entry) => {
    const name = entry && entry.name;
    const digest = entry && entry.digest && entry.digest.sha256;
    const row = { name, statement: digest || null, manifest: null, file: null, state: 'ok' };
    const artifact = byPath.get(name);
    if (!artifact) {
      row.state = manifestError ? 'unchecked' : 'not in manifest';
      if (manifestError) row.why = manifestError;
      return row;
    }
    row.manifest = artifact.sha256;
    if (artifact.sha256 !== digest) { row.state = 'statement edited'; return row; }
    const target = path.isAbsolute(name) ? name : path.join(base, name);
    try {
      row.file = sha256(target);
    } catch (err) {
      row.state = 'file missing';
      return row;
    }
    if (row.file !== digest) row.state = 'file changed';
    return row;
  });

  const manifestHash = manifestDoc ? sha256(manifestPath) : null;
  const namesManifest = Boolean(predicate.manifest && predicate.manifest.sha256);
  if (namesManifest && manifestHash && predicate.manifest.sha256 !== manifestHash) {
    return { statement, manifestPath, manifestDoc, rows, manifestState: 'manifest changed', manifestHash,
      ok: [], bad: rows, error: null };
  }
  return {
    statement,
    manifestPath,
    manifestDoc,
    rows,
    manifestState: manifestError ? 'unchecked' : (namesManifest ? 'as recorded' : 'not named'),
    manifestHash,
    ok: rows.filter((row) => row.state === 'ok'),
    bad: rows.filter((row) => row.state !== 'ok'),
    error: null
  };
}

module.exports = { STATEMENT_TYPE, PREDICATE_TYPE, VERSION, build, write, read, verify };

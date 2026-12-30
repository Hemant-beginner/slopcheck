'use strict';
// 9.6.0: a scheduled run with a memory of its own. The history entry a scan appends is a
// record of counts and a bounded list of names; a monitor needs something narrower and
// firmer: which findings it has already reported, since when, and nothing else. That lives
// in a state file, written after the run that read it, so the next night knows what this
// one said.
const fs = require('fs');
const path = require('path');

const STATE_NAME = '.slopwright-state.json';
const EMPTY = { schemaVersion: 1, updatedAt: null, runs: 0, known: {} };

// A state nobody can read is not an empty state. Starting over would report every known
// finding as new, or worse, nothing as new; either way the person reading it is misled.
function read(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { state: { ...EMPTY, known: {} }, fresh: true, error: null };
    return { state: null, fresh: false, error: 'cannot read ' + file + ' (' + (err.code || err.message) + ')' };
  }
  let doc;
  try { doc = JSON.parse(text); } catch (err) {
    return { state: null, fresh: false, error: file + ' is not valid JSON (' + err.message + ')' };
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || typeof doc.known !== 'object' || doc.known === null) {
    return { state: null, fresh: false, error: file + ' is not a monitor state file' };
  }
  return { state: { schemaVersion: doc.schemaVersion || 1, updatedAt: doc.updatedAt || null, runs: Number(doc.runs) || 0, known: doc.known }, fresh: false, error: null };
}

// Written whole, through a temporary file: a run that is killed mid-write must leave the
// previous state, not half of a new one.
function write(file, state) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const temp = file + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(temp, file);
}

// What is new, what is gone, and what was already known. `at` is passed in rather than
// read from the clock so the caller decides what "now" means for the record.
function compare(state, findings, at) {
  const fresh = [];
  const known = [];
  const seen = new Set();
  for (const finding of findings) {
    seen.add(finding.id);
    const previous = state.known[finding.id];
    if (previous) known.push({ ...finding, firstSeen: previous.firstSeen || state.updatedAt || at });
    else fresh.push({ ...finding, firstSeen: at });
  }
  const resolved = Object.keys(state.known).filter((id) => !seen.has(id))
    .map((id) => ({ id, verdict: state.known[id].verdict, firstSeen: state.known[id].firstSeen || null }));
  const next = { schemaVersion: 1, updatedAt: at, runs: (state.runs || 0) + 1, known: {} };
  for (const finding of known) next.known[finding.id] = { verdict: finding.verdict, firstSeen: finding.firstSeen };
  for (const finding of fresh) next.known[finding.id] = { verdict: finding.verdict, firstSeen: finding.firstSeen };
  return { fresh, known, resolved, next };
}

module.exports = { read, write, compare, STATE_NAME };

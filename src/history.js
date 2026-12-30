'use strict';
// A history of runs, one JSON object per line, so a scan can say what changed since
// the last one. The file is append-only and small: counts, the date, the root and the
// version, plus the names of the findings when a run records them.
const fs = require('fs');
const path = require('path');

const COUNTS = ['blocked', 'warned', 'ok', 'unknown'];

function read(file) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { entries: [], error: null };
    return { entries: [], error: 'cannot read ' + file + ' (' + (err.code || err.message) + ')' };
  }
  const entries = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    let entry;
    try { entry = JSON.parse(line); } catch (err) {
      // A history nobody can read is not a history: starting fresh would silently
      // forget what the team already knows.
      return { entries, error: 'line ' + (i + 1) + ' of ' + file + ' is not valid JSON' };
    }
    if (!entry || typeof entry !== 'object' || !entry.counts) {
      return { entries, error: 'line ' + (i + 1) + ' of ' + file + ' is not a history entry' };
    }
    entries.push(entry);
  }
  return { entries, error: null };
}

function append(file, entry) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(entry) + '\n');
}

// The change between two entries, count by count, with the sign a person reads.
function delta(previous, now) {
  const out = {};
  for (const key of COUNTS) {
    const before = (previous.counts && previous.counts[key]) || 0;
    const after = (now.counts && now.counts[key]) || 0;
    out[key] = { before, after, change: after - before };
  }
  return out;
}

function describe(deltaCounts) {
  const parts = COUNTS.filter((key) => deltaCounts[key].change !== 0).map((key) => {
    const d = deltaCounts[key];
    return d.after + ' ' + key + ' (' + (d.change > 0 ? '+' : '') + d.change + ')';
  });
  if (!parts.length) return 'no change since the last recorded run';
  return parts.join(', ') + ' since the last recorded run';
}

module.exports = { read, append, delta, describe, COUNTS };

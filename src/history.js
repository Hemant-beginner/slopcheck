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

// The last `limit` entries, oldest first, each with the change since the entry before
// it: a table a person can read down, and the rows a JSON reader gets.
function trend(entries, limit = 10) {
  const rows = [];
  const start = Math.max(0, entries.length - limit);
  for (let i = start; i < entries.length; i++) {
    const entry = entries[i];
    const previous = i > 0 ? entries[i - 1] : null;
    const change = previous ? delta(previous, entry) : null;
    rows.push({
      at: entry.at,
      version: entry.version || null,
      counts: entry.counts,
      change: change ? COUNTS.reduce((acc, key) => { acc[key] = change[key].change; return acc; }, {}) : null
    });
  }
  return rows;
}

function renderTrend(rows, file) {
  if (!rows.length) return '  no recorded runs in ' + file + ' yet\n';
  const cell = (value, change) => {
    const mark = change === null || change === undefined ? '   ' : change > 0 ? '+' + change : String(change);
    return String(value).padStart(6) + mark.padStart(5);
  };
  const lines = [];
  lines.push('slopcheck  trend');
  lines.push('');
  lines.push('  ' + 'when'.padEnd(21) + 'blocked'.padStart(11) + 'warned'.padStart(11) + 'ok'.padStart(10) + 'unchecked'.padStart(14));
  for (const row of rows) {
    const when = String(row.at).replace('T', ' ').slice(0, 19);
    const change = row.change || {};
    lines.push('  ' + when.padEnd(21) +
      cell(row.counts.blocked, change.blocked) +
      cell(row.counts.warned, change.warned) +
      cell(row.counts.ok, change.ok) +
      cell(row.counts.unknown, change.unknown));
  }
  lines.push('');
  lines.push('  ' + rows.length + ' run(s) from ' + file + '; the mark after each count is the change since the run above');
  return lines.join('\n') + '\n';
}

module.exports = { read, append, delta, describe, trend, renderTrend, COUNTS };

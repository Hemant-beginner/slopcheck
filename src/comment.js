'use strict';
// 26.6.0: the comment lifecycle. A bot that appends a comment per push trains everyone to
// ignore it, so this writes one comment body with a marker a CI step can find, and updates it
// in place. A finding that was reported last time and is fixed now is struck through once
// rather than repeated, so the text shrinks as the work is done.
const fs = require('fs');
const path = require('path');

const MARKER = '<!-- slopwright:comment -->';
const STATE_NAME = '.slopwright-comment.json';

function statePath(root, explicit) {
  return explicit ? path.resolve(explicit) : path.join(root, STATE_NAME);
}

function readState(file) {
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      shown: Array.isArray(doc.shown) ? doc.shown.filter((row) => row && row.id) : [],
      updated: doc.updated || null
    };
  } catch (err) {
    // No state is the first run, not an error: the comment is written from what this run saw.
    return { shown: [], updated: null };
  }
}

function findingsOf(results) {
  return results.filter((r) => !r.accepted && (r.verdict === 'block' || r.verdict === 'warn' || r.verdict === 'unknown'));
}

function rel(root, file) {
  const r = path.relative(root, file);
  return r.length < file.length ? r : file;
}

function render({ root, results, previous, today }) {
  const current = findingsOf(results);
  const seen = new Map(current.map((r) => [r.id, r]));
  const before = (previous && previous.shown) || [];
  // Resolved: shown last time, not a finding now. Named once, struck through, then gone.
  const resolved = before.filter((row) => !seen.has(row.id)).slice(0, 20);
  const lines = [];
  lines.push(MARKER);
  lines.push('### Slopwright');
  lines.push('');
  const count = (verdict) => current.filter((r) => r.verdict === verdict).length;
  lines.push('**' + count('block') + ' blocked, ' + count('warn') + ' warned, ' +
    count('unknown') + ' unchecked** across ' + new Set(current.map((r) => (r.occurrences || [])[0] &&
      (r.occurrences || [])[0].file)).size + ' file(s), ' + today + '.');
  if (current.length) {
    lines.push('');
    lines.push('| Finding | Registry | Verdict | Why | Where |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const r of current.slice(0, 50)) {
      const where = (r.occurrences || []).slice(0, 2)
        .map((o) => '`' + rel(root, o.file) + (o.line ? ':' + o.line : '') + '`').join('<br>');
      const verdict = r.verdict === 'block' ? '**BLOCK**' : r.verdict;
      lines.push('| `' + r.id + '` `' + r.name + '` | ' + r.ecosystem + ' | ' + verdict + ' | ' +
        String(r.reason).replace(/\|/g, '\\|') + ' | ' + where + ' |');
    }
    if (current.length > 50) lines.push('');
    if (current.length > 50) lines.push('...and ' + (current.length - 50) + ' more in the report.');
  } else {
    lines.push('');
    lines.push('Nothing to fix: no blocked, warned or unchecked names in this tree.');
  }
  if (resolved.length) {
    lines.push('');
    lines.push('**Resolved since the last run**');
    lines.push('');
    for (const row of resolved) {
      lines.push('- ~~`' + row.id + '` `' + row.name + '`~~ fixed');
    }
  }
  const state = {
    updated: today,
    shown: current.map((r) => ({ id: r.id, name: r.name, ecosystem: r.ecosystem, verdict: r.verdict }))
  };
  return { body: lines.join('\n') + '\n', state, resolved: resolved.length, current: current.length };
}

function write({ root, results, stateFile, today }) {
  const file = statePath(root, stateFile);
  const previous = readState(file);
  const rendered = render({ root, results, previous, today });
  fs.writeFileSync(file, JSON.stringify(rendered.state, null, 2) + '\n');
  return rendered;
}

module.exports = { MARKER, STATE_NAME, statePath, readState, render, write, findingsOf };

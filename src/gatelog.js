'use strict';
// 21.9.0: the gate's own log. A gate that cannot explain itself is a gate people disable
// after the first surprise, so every decision is written down with the evidence that
// decided it: what the name is, what the verdict was, which rule said so, what the budget
// answered from, and whether an acceptance let it through. A week later the question is
// "why was this allowed in", and this is the answer.
const fs = require('fs');
const path = require('path');

const DIR = '.slopwright';
const FILE = 'gate.log';

function file(root) {
  return path.join(path.resolve(root || '.'), DIR, FILE);
}

// One line per decision, appended. A log that cannot be written must not fail the gate:
// the gate's job is the verdict, and the warning says the record is missing rather than
// letting the next person believe it was never decided.
function append(root, entry) {
  const target = file(root);
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.appendFileSync(target, JSON.stringify(entry) + '\n');
    return { file: target, written: true };
  } catch (err) {
    return { file: target, written: false, error: err.code || err.message };
  }
}

function read(root, limit) {
  const target = file(root);
  let text;
  try { text = fs.readFileSync(target, 'utf8'); }
  catch (err) {
    return { file: target, entries: [], missing: err.code === 'ENOENT', error: err.code === 'ENOENT' ? null : (err.code || err.message) };
  }
  const entries = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try { entries.push(JSON.parse(line)); }
    catch (e) { entries.push({ at: null, name: null, broken: true, line: i + 1 }); }
  }
  const wanted = Number.isFinite(limit) && limit > 0 ? entries.slice(-limit) : entries;
  return { file: target, entries: wanted, total: entries.length, missing: false, error: null };
}

function render(readResult, limit) {
  if (readResult.missing) {
    return '\n  no gate log at ' + readResult.file + ': the gate has not run here\n\n';
  }
  if (readResult.error) {
    return '\n  ' + readResult.file + ': ' + readResult.error + '\n\n';
  }
  const lines = ['', '  ' + readResult.file +
    (readResult.total > readResult.entries.length ? '  (last ' + readResult.entries.length + ' of ' + readResult.total + ')' : ''), ''];
  for (const entry of readResult.entries) {
    if (entry.broken) { lines.push('  line ' + entry.line + '  not a decision this tool wrote'); continue; }
    const at = entry.at ? String(entry.at).replace('T', ' ').slice(0, 19) : 'unknown time';
    const code = entry.code === 0 ? 'let in ' : 'refused';
    lines.push('  ' + at + '  ' + String(entry.ecosystem + ':' + entry.name).padEnd(28) + '  ' +
      String(entry.verdict).padEnd(8) + '  ' + code + '  ' + (entry.rule || ''));
    if (entry.reason) lines.push('  ' + ''.padEnd(21) + '  ' + entry.reason);
    if (entry.allow) lines.push('  ' + ''.padEnd(21) + '  accepted by ' + entry.allow.file + ' until ' + entry.allow.until + ': ' + entry.allow.reason);
    if (entry.budget) lines.push('  ' + ''.padEnd(21) + '  answered from the ' + entry.budget.used + ' in ' + entry.budget.elapsedMs + ' ms');
    for (const fact of entry.evidence || []) lines.push('  ' + ''.padEnd(21) + '  ' + fact);
  }
  lines.push('');
  return lines.join('\n') + '\n';
}

module.exports = { append, read, render, file, DIR, FILE };

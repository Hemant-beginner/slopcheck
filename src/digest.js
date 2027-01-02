'use strict';
// 26.7.0: the digest. One paragraph a lead can read: what changed since last time, what needs a
// person, and what was accepted. It is the only part of the output a manager reads, so it is a
// paragraph rather than a table, and it is derived from the same results the report carries.
const fs = require('fs');
const path = require('path');

const STATE_NAME = '.slopwright-digest.json';

function readState(file) {
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { at: doc.at || null, findings: Array.isArray(doc.findings) ? doc.findings.filter((f) => f && f.id) : [] };
  } catch (err) {
    return { at: null, findings: [] };
  }
}

function findingsOf(results) {
  return results.filter((r) => !r.accepted && (r.verdict === 'block' || r.verdict === 'warn' || r.verdict === 'unknown'));
}

function plural(n, one, many) {
  return n + ' ' + (n === 1 ? one : many);
}

// One paragraph, three facts: what moved, who has work, what was decided.
function render({ runs, previous, today, expired = [], live = [] }) {
  const all = [];
  for (const run of runs) {
    for (const result of findingsOf(run.results)) all.push({ root: run.root, result });
  }
  const seen = new Set(all.map((row) => row.result.id));
  const before = new Set((previous.findings || []).map((f) => f.id));
  const fixed = [...before].filter((id) => !seen.has(id));
  const added = [...seen].filter((id) => !before.has(id));
  const blocked = all.filter((row) => row.result.verdict === 'block').length;
  const warned = all.filter((row) => row.result.verdict === 'warn').length;
  const unchecked = all.filter((row) => row.result.verdict === 'unknown').length;
  const accepted = runs.reduce((n, run) => n + (run.summary && run.summary.accepted ? run.summary.accepted : 0), 0);
  const where = runs.length === 1 ? 'this repository' : runs.length + ' repositories';
  const sentences = [];

  if (!previous.at) {
    sentences.push('First digest: across ' + where + ', ' + plural(all.length, 'name needs', 'names need') +
      ' a person (' + blocked + ' blocked, ' + warned + ' warned, ' + unchecked + ' unchecked)' +
      (accepted ? ' and ' + plural(accepted, 'name is', 'names are') + ' accepted with a reason' : '') + '.');
  } else {
    const moved = [];
    if (added.length) moved.push(plural(added.length, 'name is', 'names are') + ' new');
    if (fixed.length) moved.push(plural(fixed.length, 'name was', 'names were') + ' fixed');
    sentences.push('Since the last digest on ' + previous.at + ', ' +
      (moved.length ? moved.join(' and ') : 'nothing changed') + ' across ' + where + '.');
    sentences.push(plural(all.length, 'name needs', 'names need') + ' a person (' + blocked + ' blocked, ' +
      warned + ' warned, ' + unchecked + ' unchecked)' +
      (accepted ? ', and ' + plural(accepted, 'name is', 'names are') + ' accepted with a reason' : '') + '.');
  }

  // 26.8.0: a waiver whose date has passed escalates here instead of quietly lapsing. An expired
  // waiver that silently becomes a block is a red build nobody understands; said out loud, it is
  // a conversation about whether the decision still holds.
  if (expired.length) {
    const named = expired.slice(0, 3).map((row) => row.name + ' (' + (row.owner || 'no owner') +
      ', expired ' + row.until + ')').join(', ');
    sentences.push(plural(expired.length, 'waiver has', 'waivers have') + ' expired and ' +
      (expired.length === 1 ? 'its name is' : 'their names are') + ' blocked again: ' + named +
      (expired.length > 3 ? ', and ' + (expired.length - 3) + ' more' : '') + '.');
  }

  if (live.length) {
    const dates = live.map((row) => row.until).filter(Boolean).sort();
    sentences.push(plural(live.length, 'waiver still stands', 'waivers still stand') +
      (dates.length ? ', the earliest until ' + dates[0] : '') + '.');
  }

  // Who has the work, when the trees say. A lead reads a team name faster than a count.
  const byOwner = new Map();
  for (const row of all) {
    for (const owner of row.result.owners || []) {
      byOwner.set(owner, (byOwner.get(owner) || 0) + 1);
    }
  }
  if (byOwner.size) {
    const parts = [...byOwner.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, 4).map(([owner, count]) => owner + ' ' + count);
    sentences.push('The work sits with ' + parts.join(', ') + '.');
  }
  const state = {
    at: today,
    findings: all.map((row) => ({ id: row.result.id, name: row.result.name, ecosystem: row.result.ecosystem,
      verdict: row.result.verdict, root: row.root }))
  };
  return { paragraph: sentences.join(' '), state, added: added.length, fixed: fixed.length, needs: all.length,
    expired: expired.length };
}

module.exports = { STATE_NAME, readState, render, findingsOf };

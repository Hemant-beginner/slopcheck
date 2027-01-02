'use strict';
// 26.3.0: the review queue. The reviewer's real question is not what fired but what to do,
// so this is a different document from the report: three columns, must fix, accept and ask,
// and every entry carries the evidence that puts it in that column.
const fs = require('fs');
const path = require('path');

const COLUMNS = [
  { key: 'must-fix', heading: 'Must fix' },
  { key: 'accept', heading: 'Accept' },
  { key: 'ask', heading: 'Ask' },
];

// The column follows from what the verdict means, not from a list of rule ids that would
// drift. A block is the tool saying this must not ship, so it is ours to fix. A warning is
// a judgement, so somebody accepts it with a reason and an end date. An unchecked name is a
// question nobody answered, and no amount of reading the report answers it.
// A warning about how this tree asks for a name is ours to fix, not ours to accept: an
// unreadable range is a mistake in the manifest, while an archived package is a fact about
// the package that somebody may legitimately decide to live with.
const OWN_INPUT = new Set(['unparsed-range', 'unsatisfiable-range', 'malformed-range', 'peer-missing']);

function columnFor(result) {
  if (result.accepted) return null;
  // A block nobody can act on is not a must fix: a registry that refused to answer leaves
  // the name unchecked, and the reviewer has to ask, not edit.
  const source = result.evidence && result.evidence.source;
  if (source === 'refused' || source === 'none') return 'ask';
  if (result.verdict === 'block') return 'must-fix';
  if (OWN_INPUT.has(result.rule)) return 'must-fix';
  if (result.verdict === 'warn') return 'accept';
  if (result.verdict === 'unknown') return 'ask';
  return null;
}

function places(result, root) {
  return (result.occurrences || []).slice(0, 3).map((o) => {
    const rel = path.relative(root || process.cwd(), o.file);
    return (rel.length < o.file.length ? rel : o.file) + (o.line ? ':' + o.line : '');
  });
}

function nearest(reason) {
  const m = /did you mean ([^?]+)\?/.exec(String(reason || ''));
  return m ? m[1].trim() : null;
}

function waiverFor(result, today) {
  const until = new Date(new Date(today + 'T00:00:00Z').getTime() + 90 * 24 * 3600 * 1000)
    .toISOString().slice(0, 10);
  return 'slopwright ignore add ' + result.name + ' --reason "<why this is acceptable>" --until ' + until;
}

function entryFor(result, column, { root, today, codeowners }) {
  const entry = {
    id: result.id || null,
    name: result.name,
    ecosystem: result.ecosystem,
    rule: result.rule || result.verdict,
    verdict: result.verdict,
    reason: result.reason,
    note: result.note || null,
    where: places(result, root),
    // 26.5.0: the owners of the files that asked for this name, so every column says who.
    owners: result.owners || null,
  };
  if (column === 'must-fix') {
    const candidate = nearest(result.reason);
    if (result.rule === 'unsatisfiable-range' || result.rule === 'unparsed-range') {
      // The name is real; the range is the problem, and "remove it" would be wrong advice.
      entry.do = 'change the range asked for `' + result.name + '` to one the registry publishes';
    } else {
      entry.do = candidate
        ? 'replace `' + result.name + '` with `' + candidate + '`, or remove it from the tree'
        : 'remove `' + result.name + '`, or replace it with a name the registry publishes';
    }
  } else if (column === 'accept') {
    entry.do = waiverFor(result, today);
  } else {
    entry.do = 'ask somebody who can answer: ' + (result.reason || 'nobody answered for this name');
    const owners = entry.owners || (codeowners ? require('./grouping.js').ownerOfFinding(result, codeowners, root) : null);
    if (owners && owners.length) entry.ask = owners.join(' ');
  }
  return entry;
}

function buildQueue(results, { root, today, codeowners = null } = {}) {
  const columns = COLUMNS.map((c) => ({ key: c.key, heading: c.heading, entries: [] }));
  const index = new Map(columns.map((c) => [c.key, c]));
  let already = 0;
  let clean = 0;
  for (const result of results) {
    const column = columnFor(result);
    if (result.accepted) { already += 1; continue; }
    if (!column) { clean += 1; continue; }
    index.get(column).entries.push(entryFor(result, column, { root, today, codeowners }));
  }
  const order = (entry) => [entry.name.toLowerCase(), entry.ecosystem];
  for (const column of columns) {
    column.entries.sort((a, b) => {
      const [an, ae] = order(a); const [bn, be] = order(b);
      return an < bn ? -1 : an > bn ? 1 : (ae < be ? -1 : ae > be ? 1 : 0);
    });
  }
  return { columns, already, clean, total: columns.reduce((n, c) => n + c.entries.length, 0) };
}

function renderQueue(queue, { root, today, title = 'Review queue' } = {}) {
  const lines = [];
  lines.push('# ' + title);
  lines.push('');
  lines.push('`' + root + '`  ·  ' + today + '  ·  ' + queue.total + ' finding(s) to decide');
  lines.push('');
  lines.push('Three columns, one per thing a reviewer can do: fix it, accept it with a reason,');
  lines.push('or ask somebody who knows. A finding appears in exactly one of them.');
  lines.push('');
  for (const column of queue.columns) {
    lines.push('## ' + column.heading + ' (' + column.entries.length + ')');
    lines.push('');
    if (!column.entries.length) {
      lines.push('Nothing here.');
      lines.push('');
      continue;
    }
    for (const entry of column.entries) {
      const id = entry.id ? '`' + entry.id + '`' : 'no id';
      lines.push('### `' + entry.name + '`  ' + entry.ecosystem + '  ·  ' + id + '  ·  ' + entry.rule);
      lines.push('');
      lines.push('- why: ' + entry.reason);
      if (entry.note) lines.push('- note: ' + entry.note);
      if (entry.where.length) lines.push('- where: ' + entry.where.map((w) => '`' + w + '`').join(', '));
      if (entry.owners && entry.owners.length) lines.push('- owner: ' + entry.owners.join(' '));
      if (column.key === 'accept') lines.push('- accept with: `' + entry.do + '`');
      else if (column.key === 'ask') lines.push('- ask: ' + entry.do + (entry.ask ? '  (' + entry.ask + ')' : ''));
      else lines.push('- do: ' + entry.do);
      lines.push('');
    }
  }
  const left = [];
  if (queue.clean) left.push(queue.clean + ' finding(s) needed no decision');
  if (queue.already) left.push(queue.already + ' already accepted by the policy or the baseline');
  if (left.length) {
    lines.push('---');
    lines.push('');
    lines.push('Not in the queue: ' + left.join(', ') + '.');
    lines.push('');
  }
  return lines.join('\n');
}

module.exports = { COLUMNS, columnFor, buildQueue, renderQueue, waiverFor, nearest };

'use strict';
// 27.0.0: triage. One command that turns a scan into a queue with owners, decisions and a ledger,
// as a single document. The queue is a file, and the file is the integration: no ticket creation,
// no chat, no assignment outside the repository.
const fs = require('fs');
const path = require('path');

const VERSION = 1;

function rel(root, file) {
  const r = path.relative(root, file);
  return r.length < file.length ? r : file;
}

// The document is built from the same pieces the individual commands use, so the queue here and
// `review --queue` cannot disagree, and the ledger is the ledger rather than a second copy of it.
function build({ root, results, queue, decisions, ledger, today, owners = null }) {
  return {
    schemaVersion: null,
    version: null,
    generated: today,
    root,
    owners: owners || [],
    queue: {
      mustFix: queue.columns.find((c) => c.key === 'must-fix').entries.map(entryOf),
      accept: queue.columns.find((c) => c.key === 'accept').entries.map(entryOf),
      ask: queue.columns.find((c) => c.key === 'ask').entries.map(entryOf)
    },
    decisions: (decisions || []).map((d) => ({
      kind: d.kind,
      subject: d.subject,
      owner: d.owner || null,
      decided: d.decided || null,
      until: d.until || null,
      reason: d.reason || null,
      where: d.place ? d.place.file + (d.place.line ? ':' + d.place.line : '') : null
    })),
    ledger: (ledger && ledger.entries ? ledger.entries : []).map((e) => ({
      name: e.name,
      ecosystem: e.ecosystem,
      owner: e.owner || null,
      decided: e.decided || null,
      reason: e.reason || null,
      evidence: e.evidence || null
    })),
    counts: {
      mustFix: 0,
      accept: 0,
      ask: 0,
      decisions: (decisions || []).length,
      ledger: (ledger && ledger.entries ? ledger.entries.length : 0)
    }
  };
}

function entryOf(entry) {
  return {
    id: entry.id || null,
    name: entry.name,
    ecosystem: entry.ecosystem,
    rule: entry.rule,
    verdict: entry.verdict,
    reason: entry.reason,
    owner: entry.owners ? entry.owners.join(' ') : null,
    where: entry.where || [],
    do: entry.do || null
  };
}

function finish(doc, { schemaVersion, version }) {
  doc.schemaVersion = schemaVersion;
  doc.version = version;
  doc.counts.mustFix = doc.queue.mustFix.length;
  doc.counts.accept = doc.queue.accept.length;
  doc.counts.ask = doc.queue.ask.length;
  return doc;
}

function render(doc) {
  const lines = [];
  lines.push('# Triage');
  lines.push('');
  lines.push('`' + doc.root + '`  ·  ' + doc.generated + '  ·  ' + doc.version);
  lines.push('');
  lines.push('**' + doc.counts.mustFix + ' must fix, ' + doc.counts.accept + ' accept, ' +
    doc.counts.ask + ' ask**  ·  ' + doc.counts.decisions + ' decision(s)  ·  ' +
    doc.counts.ledger + ' in the ledger');
  lines.push('');
  if (doc.owners.length) {
    lines.push('## Owners');
    lines.push('');
    for (const row of doc.owners) {
      lines.push('- ' + row.owner + ': ' + row.findings + ' finding(s)' +
        (row.blocked ? ', ' + row.blocked + ' blocked' : ''));
    }
    lines.push('');
  }
  for (const [key, heading] of [['mustFix', 'Must fix'], ['accept', 'Accept'], ['ask', 'Ask']]) {
    lines.push('## ' + heading + ' (' + doc.queue[key].length + ')');
    lines.push('');
    if (!doc.queue[key].length) {
      lines.push('Nothing here.');
      lines.push('');
      continue;
    }
    for (const entry of doc.queue[key]) {
      lines.push('### `' + entry.name + '`  ' + entry.ecosystem + (entry.id ? '  ·  `' + entry.id + '`' : '') +
        (entry.owner ? '  ·  ' + entry.owner : ''));
      lines.push('');
      lines.push('- why: ' + entry.reason);
      if (entry.where.length) lines.push('- where: ' + entry.where.map((w) => '`' + w + '`').join(', '));
      if (entry.do) lines.push('- do: ' + entry.do);
      lines.push('');
    }
  }
  lines.push('## Decisions');
  lines.push('');
  if (!doc.decisions.length) lines.push('None: nothing is accepted and nothing is switched off.');
  for (const d of doc.decisions) {
    lines.push('- ' + d.kind + ' ' + d.subject + (d.owner ? ' by ' + d.owner : '') +
      (d.decided ? ' on ' + d.decided : '') + (d.reason ? ': ' + d.reason : ''));
  }
  lines.push('');
  lines.push('## Ledger');
  lines.push('');
  if (!doc.ledger.length) lines.push('Empty: no acceptance has been recorded yet.');
  for (const e of doc.ledger) {
    lines.push('- ' + e.ecosystem + ':' + e.name + (e.owner ? ' by ' + e.owner : '') +
      (e.decided ? ' on ' + e.decided : '') + (e.reason ? ': ' + e.reason : ''));
  }
  lines.push('');
  return lines.join('\n');
}

module.exports = { VERSION, build, finish, render, entryOf, rel };

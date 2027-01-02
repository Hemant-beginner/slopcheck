'use strict';
// 26.9.0: the accepted ledger. An acceptance is a decision, and a decision that lives only in
// somebody's memory is not reviewable. Every accepted finding is recorded with who accepted it,
// when, why, and the evidence at the time - so a later policy change cannot rewrite what was
// known when the decision was taken.
const fs = require('fs');
const path = require('path');

const NAME = '.slopwright-ledger.json';

function read(file) {
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { entries: Array.isArray(doc.entries) ? doc.entries : [] };
  } catch (err) {
    return { entries: [] };
  }
}

// What the tool knew when the decision was taken. This is the part that must not move later.
function evidenceOf(result) {
  const evidence = result.evidence || {};
  return {
    endpoint: evidence.endpoint || null,
    source: evidence.source || null,
    fetchedAt: evidence.fetchedAt || null,
    latest: evidence.latest || null,
    published: evidence.published || null,
    range: result.range ? { spec: result.range.spec || null, status: result.range.status || null } : null,
    installScript: evidence.installScript ? { status: evidence.installScript.status || null } : null
  };
}

function keyOf(entry) {
  return [entry.ecosystem, entry.name, entry.decided || ''].join('\u0000');
}

// One entry per acceptance: the same name accepted twice on different days is two decisions.
function record({ results, decisions, today, file }) {
  const ledger = read(file);
  const known = new Set(ledger.entries.map(keyOf));
  const waivers = new Map();
  for (const decision of decisions || []) {
    if (decision.kind !== 'waiver' && decision.kind !== 'expired waiver' && decision.kind !== 'baseline') continue;
    waivers.set(decision.subject, decision);
    // A baseline names its entries "ecosystem:name", a waiver names the package. Both are the
    // same decision about the same name, so the lookup accepts either spelling.
    const short = String(decision.subject).includes(':') ? String(decision.subject).split(':').slice(1).join(':') : decision.subject;
    if (!waivers.has(short)) waivers.set(short, decision);
  }
  const added = [];
  // A scan hands back the findings, not the names it accepted, so the waivers are the primary
  // record and the results are where the evidence comes from when the tool saw the name.
  const byName = new Map();
  for (const result of results || []) byName.set(result.ecosystem + ':' + result.name, result);
  const subjects = new Set([...waivers.keys()]);
  for (const result of results || []) if (result.accepted) subjects.add(result.name);
  const subjectsList = [...subjects];
  for (const name of subjectsList) {
    const decision = waivers.get(name) || null;
    const result = byName.get((decision && decision.ecosystem ? decision.ecosystem + ':' : '') + name) ||
      [...byName.values()].find((r) => r.name === name) ||
      { name, ecosystem: (decision && decision.ecosystem) || 'npm', verdict: 'ok', rule: null, evidence: {} };
    const entry = {
      name: result.name,
      ecosystem: result.ecosystem,
      rule: result.rule || null,
      verdict: result.verdict,
      reason: decision ? decision.reason : (result.policy && result.policy.reason) || null,
      owner: decision ? decision.owner : (result.policy && result.policy.owner) || null,
      decided: decision ? decision.decided : today,
      until: decision ? decision.until : null,
      where: decision && decision.place ? decision.place.file + (decision.place.line ? ':' + decision.place.line : '') : null,
      evidence: evidenceOf(result),
      recordedAt: today
    };
    if (!entry.ecosystem) entry.ecosystem = 'npm';
    if (known.has(keyOf(entry))) continue;
    known.add(keyOf(entry));
    added.push(entry);
  }
  if (added.length) {
    const next = { entries: ledger.entries.concat(added) };
    fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  }
  return { added, total: ledger.entries.length + added.length, file };
}

function line(entry) {
  const evidence = entry.evidence || {};
  const bits = [];
  if (entry.rule) bits.push(entry.rule);
  if (entry.reason) bits.push('because ' + entry.reason);
  bits.push('by ' + (entry.owner || 'no owner') + ' on ' + (entry.decided || 'no date'));
  if (entry.until) bits.push('until ' + entry.until);
  if (evidence.latest) bits.push('latest then ' + evidence.latest);
  if (evidence.fetchedAt) bits.push('asked ' + evidence.fetchedAt);
  if (!evidence.endpoint && !evidence.latest && !evidence.fetchedAt) {
    bits.push('no evidence recorded (the name was accepted before this run asked)');
  }
  return entry.ecosystem + ':' + entry.name + '  ' + bits.join('  ');
}

module.exports = { NAME, read, record, line, evidenceOf };

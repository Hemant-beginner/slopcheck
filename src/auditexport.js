'use strict';
// 18.9.0: the export an auditor reads.
//
// A CI report answers "what is broken". An auditor asks a different question: what was
// known, what was accepted, and on whose authority. So this file carries every finding with
// the evidence behind it, the decision that applied to it - a waiver, a baseline, a policy
// silence, or none - the rules that were in force and the version of the tool that judged
// them. It is written once and read months later, so it does not depend on a config file
// still existing: the decisions are copied in, with the file and line they came from.
const fs = require('fs');
const path = require('path');

const VERSION = 1;

function decisionFor(decisions, name) {
  const match = (decisions || []).find((decision) => decision.subject === name &&
    (decision.kind === 'waiver' || decision.kind === 'baseline'));
  if (!match) return { kind: 'none', where: null, reason: null, until: null, owner: null, ticket: null };
  return {
    kind: match.kind,
    where: match.place ? match.place.file + (match.place.line ? ':' + match.place.line : '') : null,
    reason: match.reason || null,
    until: match.until || null,
    owner: match.owner || null,
    ticket: match.ticket || null
  };
}

function build({ root, version, at, findings, decisions, rules, counts, history }) {
  const exported = findings.map((finding) => ({
    name: finding.name,
    ecosystem: finding.ecosystem,
    verdict: finding.verdict,
    rule: finding.rule || null,
    reason: finding.reason || null,
    evidence: finding.evidence || null,
    occurrences: finding.occurrences || [],
    decision: decisionFor(decisions, finding.name)
  }));
  // A name a decision silences never reaches the findings list - the scan drops it before
  // judging - so it is added here from the decision itself. An auditor asking "what was
  // accepted" should not get a file that only lists what was still broken.
  const seen = new Set(exported.map((finding) => finding.name));
  for (const decision of decisions || []) {
    if (decision.kind !== 'waiver' && decision.kind !== 'baseline') continue;
    if (seen.has(decision.subject)) continue;
    seen.add(decision.subject);
    exported.push({
      name: decision.subject,
      ecosystem: null,
      verdict: 'accepted',
      rule: null,
      reason: 'silenced by a decision, and not judged in this run',
      evidence: null,
      occurrences: [],
      decision: decisionFor(decisions, decision.subject)
    });
  }
  return {
    schemaVersion: 1,
    exportVersion: VERSION,
    at: at || new Date().toISOString(),
    tool: { name: 'slopwright', version: version || null },
    root: root || null,
    counts: counts || null,
    // The rules in force, not every rule the tool ships: an auditor is asking what judged
    // this tree, and a rule that was switched off is part of the answer.
    rules: (rules || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id))),
    decisions: decisions || [],
    findings: exported,
    history: history || null
  };
}

function write(file, doc) {
  const resolved = path.resolve(file);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(doc, null, 2) + '\n');
  return resolved;
}

// The check the export is held to: every finding in the report is here, with evidence, and
// with a decision that is either one that applied or an explicit "none".
function audit(doc, report) {
  const problems = [];
  const byName = new Map((doc.findings || []).map((finding) => [finding.ecosystem + ':' + finding.name, finding]));
  for (const pkg of report || []) {
    const key = pkg.ecosystem + ':' + pkg.name;
    const finding = byName.get(key);
    if (!finding) { problems.push('missing from the export: ' + key); continue; }
    if (!finding.evidence) problems.push('no evidence for ' + key);
    if (!finding.decision) problems.push('no decision for ' + key);
  }
  return { ok: problems.length === 0, problems };
}

module.exports = { VERSION, build, write, audit, decisionFor };

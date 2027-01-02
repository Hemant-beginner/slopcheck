'use strict';
// 18.4.0: the decisions a run is standing on.
//
// A scan accepts things all the time: a waiver in the config, an accepted baseline, a
// dev-only rule turned off, a run that fails on blocks only because --fail-on says so.
// Each of those is somebody's decision, and until now none of them appeared anywhere a
// reviewer looks - the report said "2 blocked, 0 warned" and left out the reasons the
// number was not higher. This module collects them with the file and the line each one
// is written on, so review can print them next to the findings they explain.
//
// The line is the first line in that file where the name appears. A JSON file has no
// positions to ask for, and a name listed twice is a policy problem the linter already
// reports, so one line per decision is the honest answer rather than a guess dressed up
// as precision.
const fs = require('fs');
const path = require('path');
const configFile = require('./config.js');

function lineOf(file, needle) {
  if (!file || !needle) return null;
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) { return null; }
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(needle)) return i + 1;
  }
  return null;
}

function where(root, file, needle) {
  if (!file) return null;
  const line = lineOf(file, needle);
  const rel = path.relative(root, file);
  const shown = rel && !rel.startsWith('..') ? rel.split(path.sep).join('/') : file;
  return { file: shown, line };
}

function label(place) {
  if (!place) return 'somewhere unrecorded';
  return place.file + (place.line ? ':' + place.line : '');
}

// One sentence per decision, in the words a reviewer needs: what was accepted, where it
// is written, and why.
function describe(decision) {
  const parts = [decision.kind.toUpperCase(), decision.subject];
  parts.push('at ' + label(decision.place));
  if (decision.reason) parts.push('because ' + decision.reason);
  if (decision.until) parts.push('until ' + decision.until);
  if (decision.owner) parts.push('owner ' + decision.owner);
  if (decision.decided) parts.push('decided ' + decision.decided);
  if (decision.ticket) parts.push('ticket ' + decision.ticket);
  return parts.join('  ');
}

function collect({ root, flags = {}, baselinePath = null }) {
  const decisions = [];
  let loaded;
  try {
    loaded = configFile.loadWithPolicy(root, flags.config || null, flags.policyFile || null);
  } catch (err) {
    // A config that cannot be read is the linter's news to break; this list is about
    // decisions that were taken, and an unreadable file is not one of them.
    return decisions;
  }
  const config = loaded.config || {};
  const sources = [loaded.path, loaded.policyPath].filter(Boolean);

  for (const raw of config.ignore || []) {
    const entry = typeof raw === 'string' ? { name: raw, until: null } : raw;
    const place = sources.map((file) => where(root, file, '"' + entry.name + '"')).find(Boolean) ||
      sources.map((file) => where(root, file, entry.name)).find(Boolean) || null;
    const expired = entry.until && entry.until < new Date().toISOString().slice(0, 10);
    decisions.push({ kind: expired ? 'expired waiver' : 'waiver', subject: entry.name, place,
      reason: entry.reason || null, until: entry.until || null, owner: entry.owner || null,
      decided: entry.decided || null, ticket: entry.ticket || null });
  }

  // A baseline is the same kind of decision as a waiver, taken in a different file: the
  // findings in it are known, and known is not the same as gone.
  if (baselinePath) {
    let doc = null;
    try { doc = JSON.parse(fs.readFileSync(path.resolve(baselinePath), 'utf8')); } catch (err) { doc = null; }
    // 26.9.0: a baseline file lists its names under "names". Reading only "accepted" made every
    // baseline invisible to the decisions report, and the ledger needs it as much as a waiver.
    const listed = doc && (Array.isArray(doc.names) ? doc.names : Array.isArray(doc.accepted) ? doc.accepted : null);
    const names = (listed || []).map((entry) => (typeof entry === 'string' ? { name: entry } : entry));
    for (const entry of names) {
      if (!entry || !entry.name) continue;
      decisions.push({ kind: 'baseline', subject: entry.name,
        place: where(root, path.resolve(baselinePath), entry.name),
        reason: entry.reason || null, until: entry.until || null, owner: entry.owner || null,
        decided: entry.decided || null, ticket: entry.ticket || null });
    }
  }

  // A downgrade: the run was told to fail on something weaker than a block.
  const failOn = flags.failOn || config.failOn || 'block';
  if (failOn === 'warn') {
    decisions.push({ kind: 'downgrade', subject: 'fail-on warn',
      place: flags.failOn ? { file: 'the command line', line: null } : where(root, loaded.path, '"failOn"'),
      reason: 'a warning fails the run, a block no longer stops it', until: null });
  }
  if (config.dev === 'off') {
    decisions.push({ kind: 'off-switch', subject: 'dev findings off', place: where(root, loaded.path, '"dev"'),
      reason: 'a dev-only finding is not reported', until: null });
  }
  if (config.prose === 'off') {
    decisions.push({ kind: 'off-switch', subject: 'prose findings off', place: where(root, loaded.path, '"prose"'),
      reason: 'a name found in prose is not reported', until: null });
  }
  if (config.ignoreDev === true) {
    decisions.push({ kind: 'off-switch', subject: 'dev dependencies skipped', place: where(root, loaded.path, '"ignoreDev"'),
      reason: 'a dev dependency is not judged', until: null });
  }
  if (flags.ignoreDev === false) {
    decisions.push({ kind: 'off-switch', subject: 'dev dependencies judged', place: { file: 'the command line', line: null },
      reason: '--no-ignore-dev turns the dev skip off for this run', until: null });
  }
  if (flags.noConfig) {
    decisions.push({ kind: 'off-switch', subject: 'config ignored', place: { file: 'the command line', line: null },
      reason: '--no-config runs without the project\'s policy', until: null });
  }
  return decisions;
}

function report({ root, flags = {}, baselinePath = null }) {
  const decisions = collect({ root, flags, baselinePath });
  return { decisions, lines: decisions.map(describe) };
}

// 26.4.0: the decisions that carry no record of who made them. A waiver typed into a file by
// hand is a decision with no owner and no date, and a reviewer reading it later cannot tell
// whether somebody took it or merely left it behind. The command that writes one records
// both; this finds the ones that did not go through the command.
function audit(options) {
  const all = collect(options);
  const recordable = all.filter((d) => d.kind === 'waiver' || d.kind === 'expired waiver' || d.kind === 'baseline');
  const unrecorded = recordable.filter((d) => !d.owner || !d.decided);
  return { decisions: all, recordable, unrecorded };
}

module.exports = { collect, report, describe, label, lineOf, where, audit };

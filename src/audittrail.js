'use strict';
// 19.0.0: what was known on a date.
//
// A directory of scans, histories and policies is a pile of files whose meaning depends on
// when you read them. An auditor asks a different question from a CI: not "is this tree
// clean now" but "what did this project know on the fifth of December, and on whose
// authority". This module answers that from the files, and names the file each part of the
// answer came from, so the answer can be checked rather than believed.
//
// A file with no date of its own is dated by its modification time, and the answer says so:
// a file time is a fact about this filesystem, not about when a decision was taken.
const fs = require('fs');
const path = require('path');

const VERSION = 1;

function walk(dir, out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (err) { return out; }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (err) { return null; }
}

function readHistory(file) {
  const entries = [];
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) { return entries; }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const entry = JSON.parse(trimmed);
      if (entry && typeof entry === 'object' && entry.counts) entries.push(entry);
    } catch (err) { /* a line nobody can read is not evidence of anything */ }
  }
  return entries;
}

function mtime(file) {
  try { return fs.statSync(file).mtime.toISOString(); } catch (err) { return null; }
}

// A scan is a report with packages; a policy is a file with decisions in it; a history is
// one JSON object per line. Anything else in the directory is ignored and named as ignored,
// so a stray README does not become evidence.
function classify(dir) {
  const scans = [];
  const policies = [];
  const histories = [];
  const ignored = [];
  for (const file of walk(dir)) {
    const base = path.basename(file);
    if (base.endsWith('.jsonl')) {
      const entries = readHistory(file);
      if (entries.length) histories.push({ file, entries });
      else ignored.push({ file, why: 'no readable history entries' });
      continue;
    }
    if (!base.endsWith('.json')) { ignored.push({ file, why: 'not JSON' }); continue; }
    const doc = readJson(file);
    if (!doc || typeof doc !== 'object') { ignored.push({ file, why: 'not readable JSON' }); continue; }
    if (Array.isArray(doc.packages)) {
      const at = (doc.run && doc.run.at) || doc.at || mtime(file);
      scans.push({ file, at, atFrom: (doc.run && doc.run.at) ? 'record' : (doc.at ? 'scan' : 'file'), doc });
      continue;
    }
    if (Array.isArray(doc.ignore) || doc.policyVersion || doc.rules || doc.failOn) {
      const effective = doc.effective || mtime(file);
      policies.push({ file, effective, effectiveFrom: doc.effective ? 'policy' : 'file', doc });
      continue;
    }
    ignored.push({ file, why: 'neither a scan nor a policy' });
  }
  return { scans, policies, histories, ignored };
}

function onOrBefore(rows, field, date) {
  return rows.filter((row) => row[field] && String(row[field]).slice(0, 10) <= date)
    .sort((a, b) => String(a[field]).localeCompare(String(b[field])));
}

function waiversAt(policy, date) {
  if (!policy) return [];
  return (policy.doc.ignore || []).map((raw) => (typeof raw === 'string' ? { name: raw } : raw))
    .filter((entry) => entry && entry.name)
    .map((entry) => ({ name: entry.name, reason: entry.reason || null, until: entry.until || null,
      owner: entry.owner || null, ticket: entry.ticket || null,
      inForce: !entry.until || entry.until >= date }));
}

function reconstruct(dir, date) {
  const found = classify(dir);
  const scans = onOrBefore(found.scans, 'at', date);
  const policies = onOrBefore(found.policies, 'effective', date);
  const scan = scans.length ? scans[scans.length - 1] : null;
  const policy = policies.length ? policies[policies.length - 1] : null;
  const history = found.histories.map((file) => {
    const entries = onOrBefore(file.entries, 'at', date);
    return { file: file.file, entries, latest: entries.length ? entries[entries.length - 1] : null };
  }).filter((entry) => entry.entries.length);

  const sources = [];
  if (scan) sources.push({ file: scan.file, used: 'the scan in force', at: scan.at, atFrom: scan.atFrom });
  if (policy) sources.push({ file: policy.file, used: 'the policy in force', at: policy.effective, atFrom: policy.effectiveFrom });
  for (const entry of history) sources.push({ file: entry.file, used: 'recorded runs up to this date', runs: entry.entries.length });

  return {
    date,
    scan: scan ? {
      file: scan.file,
      at: scan.at,
      atFrom: scan.atFrom,
      counts: scan.doc.summary ? {
        blocked: scan.doc.summary.blocked, warned: scan.doc.summary.warned,
        ok: scan.doc.summary.ok, unknown: scan.doc.summary.unknown
      } : null,
      findings: (scan.doc.packages || []).filter((pkg) => pkg.verdict === 'block' || pkg.verdict === 'warn')
        .map((pkg) => ({ name: pkg.name, ecosystem: pkg.ecosystem, verdict: pkg.verdict, rule: pkg.rule || null, reason: pkg.reason || null }))
    } : null,
    policy: policy ? {
      file: policy.file,
      effective: policy.effective,
      effectiveFrom: policy.effectiveFrom,
      waivers: waiversAt(policy, date)
    } : null,
    history: history.map((entry) => ({ file: entry.file, runs: entry.entries.length, latest: entry.latest })),
    sources,
    ignored: found.ignored,
    version: VERSION
  };
}

function sentence(result) {
  if (!result.scan && !result.policy && !result.history.length) {
    return 'Nothing was recorded on or before ' + result.date + ': no scan, no policy, no run.';
  }
  const parts = [];
  if (result.scan) {
    const c = result.scan.counts || {};
    parts.push('the scan of ' + String(result.scan.at).slice(0, 10) + ' (' + result.scan.file + ') found ' +
      (c.blocked || 0) + ' blocked, ' + (c.warned || 0) + ' warned, ' + (c.ok || 0) + ' ok');
  } else {
    parts.push('no scan had been recorded');
  }
  if (result.policy) {
    const live = result.policy.waivers.filter((waiver) => waiver.inForce);
    parts.push('the policy in force was ' + result.policy.file + ' (' + String(result.policy.effective).slice(0, 10) + ')' +
      (live.length ? ', waiving ' + live.map((waiver) => waiver.name + (waiver.until ? ' until ' + waiver.until : '')).join(', ') : ', with no waivers in force'));
  } else {
    parts.push('no policy had been recorded');
  }
  if (result.history.length) {
    parts.push(result.history.reduce((sum, file) => sum + file.runs, 0) + ' run(s) recorded by then');
  }
  return 'On ' + result.date + ': ' + parts.join('; ') + '.';
}

module.exports = { VERSION, classify, reconstruct, sentence, waiversAt, onOrBefore };

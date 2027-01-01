'use strict';
// 22.0.0: the gate as one entry point. A package manager, an editor and an agent all want
// the same thing and none of them wants to know how it is made: a tree path in, a verdict
// document out, and three exit codes - 0 pass, 1 refuse, 2 cannot check. Everything the
// block built is behind this: the names the tree declares, the pins its lock records, the
// acceptances the repository has decided, and the fix for every refusal.
const path = require('path');
const refusalDoc = require('./refusal.js');
const allowFile = require('./allow.js');
const lockGate = require('./lockgate.js');

async function run(root, flags, deps) {
  const tree = path.resolve(root || '.');
  const allow = allowFile.load(tree);
  if (allow.error) {
    return { code: 2, doc: { root: tree, verdict: 'unknown', refusals: [], unverified: [], lock: null,
      why: allow.error } };
  }
  const got = await deps.scan(tree, {
    collect: true, quiet: true, json: false, jsonFile: null, summary: false,
    offline: flags.offline, cache: flags.cache, config: flags.config, noConfig: flags.noConfig,
    failOn: flags.failOn, timeout: Number.isFinite(flags.budget) ? flags.budget : null
  });
  if (!got || typeof got !== 'object') return { code: 2, doc: null };
  const results = got.results || [];
  const refusals = [];
  const unverified = [];
  for (const result of results) {
    if (result.verdict === 'ok' || result.verdict === 'warn') continue;
    const decided = allowFile.find(allow.entries, result.ecosystem, result.name);
    if (result.verdict === 'block' && allowFile.state(decided) === 'active') continue;
    const entry = {
      name: result.name,
      ecosystem: result.ecosystem,
      rule: result.rule,
      reason: result.reason,
      files: [...new Set((result.occurrences || []).map((o) => o.file))].slice(0, 5),
      fix: refusalDoc.build({ name: result.name, ecosystem: result.ecosystem, verdict: result.verdict,
        rule: result.rule, reason: result.reason, near: result.near || null, root: tree,
        unverified: result.verdict === 'unknown' }).fix
    };
    if (result.verdict === 'block') refusals.push(entry);
    else unverified.push(entry);
  }
  let lock = null;
  if (deps.lockGate) {
    const locked = await deps.lockGate(tree, flags);
    lock = locked && locked.doc ? { verdict: locked.doc.verdict, refused: locked.doc.refused,
      unverified: locked.doc.unverified, entries: locked.doc.entries, locks: locked.doc.locks } : null;
    if (lock && lock.verdict === 'refuse') {
      for (const entry of lock.refused) {
        refusals.push({ name: entry.name, ecosystem: entry.ecosystem, rule: entry.rule, reason: entry.reason,
          files: entry.file ? [entry.file] : [],
          fix: refusalDoc.build({ name: entry.name, ecosystem: entry.ecosystem, verdict: 'block',
            rule: entry.rule, reason: entry.reason, near: null, root: tree }).fix });
      }
    }
  }
  const verdict = refusals.length ? 'refuse' : unverified.length ? 'unknown' : 'pass';
  const doc = { root: tree, verdict, refusals, unverified, lock,
    counts: { names: results.length, refused: refusals.length, unverified: unverified.length } };
  return { code: verdict === 'refuse' ? 1 : verdict === 'unknown' ? 2 : 0, doc };
}

function render(doc) {
  const lines = ['', '  gate  ' + doc.root, ''];
  lines.push('  ' + 'verdict'.padEnd(9) + '  ' + doc.verdict);
  if (doc.counts) lines.push('  ' + 'names'.padEnd(9) + '  ' + doc.counts.names + ' in the tree, ' +
    doc.counts.refused + ' refused, ' + doc.counts.unverified + ' unchecked');
  if (doc.lock) lines.push('  ' + 'lock'.padEnd(9) + '  ' + doc.lock.verdict + ', ' + doc.lock.entries + ' entr(y/ies)');
  for (const entry of doc.refusals) {
    lines.push('  ' + 'refused'.padEnd(9) + '  ' + entry.ecosystem + ':' + entry.name + '  ' + entry.reason);
    if (entry.fix && entry.fix.kind === 'rename') {
      lines.push('  ' + ''.padEnd(9) + '  fix: ' + entry.fix.command + '   (writes ' + entry.fix.to + ')');
    }
  }
  for (const entry of doc.unverified) {
    lines.push('  ' + 'unchecked'.padEnd(9) + '  ' + entry.ecosystem + ':' + entry.name + '  ' + entry.reason);
  }
  if (doc.why) lines.push('  ' + ''.padEnd(9) + '  ' + doc.why);
  if (doc.verdict === 'pass') lines.push('  ' + ''.padEnd(9) + '  every name resolves and the lock carries its integrity');
  lines.push('');
  return lines.join('\n') + '\n';
}

module.exports = { run, render };

'use strict';
// 23.1.0: a fleet is a list of roots in a file, because the alternative is a list of paths in a
// shell script that nobody can review. One file, one shape, and a root may name the policy it
// runs under - a shared policy with two exceptions is how an organisation actually works.
//
// This module only reads the file. What a scan does with it is the next version's job.

const fs = require('fs');
const path = require('path');

const NAME = '.slopwright-fleet.json';

// A root is either a string (a path) or an object with a path and, optionally, its own policy
// file. Anything else is refused rather than guessed at: a fleet that silently drops a root is
// worse than one that says which line is wrong.
function read(file) {
  const resolved = path.resolve(file);
  let text;
  try {
    text = fs.readFileSync(resolved, 'utf8');
  } catch (e) {
    return { ok: false, reason: 'cannot read ' + resolved + ' (' + (e.code || e.message) + ')' };
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    return { ok: false, reason: resolved + ' is not JSON (' + e.message + ')' };
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return { ok: false, reason: resolved + ' must be an object with a "roots" array' };
  }
  if (!Array.isArray(doc.roots) || !doc.roots.length) {
    return { ok: false, reason: resolved + ' names no roots; a fleet with no roots has nothing to answer' };
  }
  const base = path.dirname(resolved);
  const roots = [];
  const seen = new Set();
  for (const [index, entry] of doc.roots.entries()) {
    const raw = typeof entry === 'string' ? { path: entry } : entry;
    if (!raw || typeof raw !== 'object' || typeof raw.path !== 'string' || !raw.path.trim()) {
      return { ok: false, reason: resolved + ': root ' + (index + 1) + ' has no "path"' };
    }
    const where = path.resolve(base, raw.path);
    if (seen.has(where)) return { ok: false, reason: resolved + ': root ' + raw.path + ' is named twice' };
    seen.add(where);
    if (raw.policy !== undefined && (typeof raw.policy !== 'string' || !raw.policy.trim())) {
      return { ok: false, reason: resolved + ': root ' + raw.path + ' has a "policy" that is not a path' };
    }
    // 23.6.0: a budget per root. A shared budget lets one huge root starve the rest, and the
    // report then blames the wrong repository.
    if (raw.budget !== undefined && (!Number.isInteger(raw.budget) || raw.budget < 1)) {
      return { ok: false, reason: resolved + ': root ' + raw.path + ' has a "budget" that is not a whole number of seconds' };
    }
    if (raw.maxNames !== undefined && (!Number.isInteger(raw.maxNames) || raw.maxNames < 1)) {
      return { ok: false, reason: resolved + ': root ' + raw.path + ' has a "maxNames" that is not a whole number' };
    }
    roots.push({
      path: where,
      label: raw.path,
      // A root that names no policy runs under the fleet's own, which is the file next to this
      // one; a root that names one gets it.
      policy: raw.policy ? path.resolve(base, raw.policy) : (doc.policy ? path.resolve(base, doc.policy) : null),
      ownPolicy: Boolean(raw.policy),
      budget: Number.isInteger(raw.budget) ? raw.budget : null,
      maxNames: Number.isInteger(raw.maxNames) ? raw.maxNames : null,
      exists: fs.existsSync(where)
    });
  }
  return {
    ok: true,
    file: resolved,
    policy: doc.policy ? path.resolve(base, doc.policy) : null,
    roots
  };
}

function render(fleet) {
  if (!fleet.ok) return 'slopwright: ' + fleet.reason + '\n';
  const lines = ['slopwright  fleet', ''];
  lines.push('  ' + fleet.file);
  lines.push('');
  for (const root of fleet.roots) {
    const bits = [root.label.padEnd(28), root.exists ? '' : 'missing'];
    if (root.ownPolicy) bits.push('policy ' + path.relative(path.dirname(fleet.file), root.policy));
    if (root.budget) bits.push(root.budget + 's budget');
    if (root.maxNames) bits.push(root.maxNames + ' names');
    else if (root.policy) bits.push('policy from the fleet');
    lines.push('  ' + bits.filter(Boolean).join('  '));
  }
  lines.push('');
  lines.push('  ' + fleet.roots.length + ' root(s), ' +
    fleet.roots.filter((r) => r.ownPolicy).length + ' with their own policy' +
    (fleet.policy ? ', the fleet policy is ' + path.basename(fleet.policy) : ''));
  return lines.join('\n') + '\n';
}

module.exports = { NAME, read, render };

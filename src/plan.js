'use strict';
// 18.0.0: the fix plan that travels. `--fix --json` already writes the plan as data; this
// adds what makes it a document somebody else can apply: a version, a checksum over the
// plan itself, and the state of every file it touches. A plan applied to a tree that has
// moved is a plan applied to a different tree, and the checksum is how that is refused
// instead of discovered afterwards.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const locks = require('./locks.js');

const PLAN_VERSION = 1;

function sha(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function canonical(doc) {
  // The checksum covers the plan and the tree it was built from, and nothing else: a
  // document that carries the time it was made cannot be checksummed against itself.
  const body = {
    planVersion: doc.planVersion,
    schemaVersion: doc.schemaVersion,
    version: doc.version,
    plan: doc.plan,
    tree: doc.tree
  };
  return sha(JSON.stringify(body));
}

function build({ root, schemaVersion, version, plan }) {
  const files = [...new Set(plan.map((c) => c.file))];
  const tree = files.map((file) => {
    let text = null;
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) { text = null; }
    return { file: path.relative(root, file) || path.basename(file), sha256: text === null ? null : sha(text) };
  });
  const doc = {
    planVersion: PLAN_VERSION,
    schemaVersion,
    version,
    root: path.basename(root),
    plan: plan.map((change) => ({
      file: path.relative(root, change.file) || path.basename(change.file),
      line: change.line,
      kind: change.lock ? 'lock' : change.kind === 'spec' ? 'version' : 'name',
      ecosystem: change.ecosystem || null,
      from: change.from,
      to: change.to,
      before: change.before || null,
      after: change.after || null
    })),
    tree
  };
  doc.checksum = canonical(doc);
  return doc;
}

// What is wrong with applying this plan here, or null when nothing is.
function verify(doc, root) {
  if (!doc || doc.planVersion !== PLAN_VERSION) {
    return 'this is not a plan this version reads (planVersion ' + (doc && doc.planVersion) + ', expected ' + PLAN_VERSION + ')';
  }
  if (!doc.checksum || canonical(doc) !== doc.checksum) {
    return 'the plan does not match its own checksum: it was changed after it was made';
  }
  for (const entry of doc.tree || []) {
    const file = path.join(root, entry.file);
    let text = null;
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) { text = null; }
    if (text === null) return 'the plan touches ' + entry.file + ', which is not here';
    if (entry.sha256 !== sha(text)) {
      return 'the tree has moved since the plan was made: ' + entry.file + ' is not the file the plan read';
    }
  }
  return null;
}

// Applying is the same edit the scan would have made, replayed: the plan carries the name,
// the ecosystem and the line, so nothing has to be judged again.
function apply(doc, root, replaceNameInFile) {
  const touched = [];
  const byFile = new Map();
  for (const change of doc.plan || []) byFile.set(change.file, (byFile.get(change.file) || []).concat([change]));
  for (const [relative, changes] of byFile) {
    const file = path.join(root, relative);
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) { continue; }
    let next = text;
    for (const change of changes) {
      if (change.kind === 'lock') {
        const locked = locks.fixLockJson(next, change.from, change.to);
        if (locked) next = locked;
        continue;
      }
      if (change.kind === 'version') {
        const lines = next.split(/\r?\n/);
        const index = (change.line || 1) - 1;
        if (lines[index] !== undefined && lines[index].includes(change.from)) {
          lines[index] = lines[index].split(change.from).join(change.to);
          next = lines.join('\n');
        }
        continue;
      }
      const replaced = replaceNameInFile(next, change.from, change.to, change.ecosystem, change.line);
      if (replaced && replaced.text !== next) next = replaced.text;
    }
    if (next !== text) {
      fs.writeFileSync(file, next);
      touched.push(relative);
    }
  }
  return touched;
}

module.exports = { build, verify, apply, canonical, sha, PLAN_VERSION };

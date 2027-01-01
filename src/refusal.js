'use strict';
// 21.4.0: the refusal document. An agent handed only an exit code guesses; an agent handed
// the right name fixes the tree. So a refusal is written as a document with the exact fix
// in it: what kind of fix it is, the name it should have been, the command that writes it,
// and the lines in the manifests at the root that name the wrong one - so a consumer can
// act without running a scan of its own and without retrying the same name.
const fs = require('fs');
const path = require('path');

// The manifests a refusal can point into. The search is deliberately shallow: the gate
// answers about a name somebody is adding, and the file they are adding it to is at the
// root of what they are working in.
const MANIFEST = /^(package\.json|pyproject\.toml|Cargo\.toml|go\.mod|Gemfile|composer\.json|Package\.swift|pom\.xml|build\.gradle(\.kts)?|requirements.*\.txt|.*\.csproj)$/;

function occurrences(root, name) {
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); }
  catch (e) { return []; }
  const out = [];
  const needle = String(name);
  for (const entry of entries) {
    if (!entry.isFile() || !MANIFEST.test(entry.name)) continue;
    let text;
    try { text = fs.readFileSync(path.join(root, entry.name), 'utf8'); }
    catch (e) { continue; }
    if (!text.includes(needle)) continue;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].includes(needle)) continue;
      out.push({ file: entry.name, line: i + 1, from: needle });
    }
  }
  return out;
}

// The fix, or the reason there is none. `near` is the name the scan already worked out the
// person probably meant; it is the only rename this document will ever name, because a
// suggestion further away than a keystroke is a guess.
function build({ name, ecosystem, verdict, rule, reason, near, root, unverified }) {
  // A name nobody could check is not a name that passed: when the caller asked for that to
  // be a refusal, it is written as one, with no rename to make and the reason said.
  if (unverified) {
    return {
      name, ecosystem, rule, reason,
      fix: { kind: 'none', why: 'nothing answered for this name, so there is nothing to rename it to: run again when the registry answers' }
    };
  }
  if (verdict !== 'block') return null;
  const to = near && near.distance <= 1 ? near.name : null;
  if (!to) {
    return {
      name, ecosystem, rule, reason,
      fix: { kind: 'none', why: 'nothing popular is close enough to be the intent: this name is not a typo of a real one' }
    };
  }
  const edits = occurrences(root || process.cwd(), name).map((edit) => ({ ...edit, to }));
  return {
    name, ecosystem, rule, reason,
    fix: {
      kind: 'rename',
      from: name,
      to,
      command: 'slopwright add ' + ecosystem + ' ' + to + ' --write',
      edits
    }
  };
}

module.exports = { build, occurrences, MANIFEST };

'use strict';
// The lines a git diff added, per file, so a scan can be limited to what a pull
// request actually introduced. A name that was already there on an unchanged line
// is not this change's problem.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function git(args, cwd) {
  return spawnSync('git', ['-C', cwd].concat(args), { encoding: 'utf8', maxBuffer: 1 << 28 });
}

// Returns { added: Map<absolute file, Set<line>>, error, repoRoot }.
// Lines are 1-based, the same numbering the scanner reports.
function addedLines(root, ref) {
  const top = git(['rev-parse', '--show-toplevel'], root);
  if (top.status !== 0) return { error: 'not a git repository: ' + root };
  const repoRoot = top.stdout.trim();
  const diff = git(['diff', '--unified=0', '--no-color', '--diff-filter=ACMR', ref, '--'], root);
  if (diff.status !== 0) {
    return { error: 'git could not compare against ' + ref + ': ' + String(diff.stderr || '').trim() };
  }
  const added = new Map();
  const bump = (file, line) => {
    if (!added.has(file)) added.set(file, new Set());
    added.get(file).add(line);
  };
  let file = null;
  let line = 0;
  for (const raw of diff.stdout.split('\n')) {
    if (raw.startsWith('+++ ')) {
      const name = raw.slice(4).trim();
      file = name === '/dev/null' ? null : path.resolve(repoRoot, name.replace(/^b\//, ''));
      continue;
    }
    // A hunk header says where the new side starts and how many lines it has.
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(raw);
    if (hunk) { line = Number(hunk[1]); continue; }
    if (!file) continue;
    if (raw.startsWith('+')) { bump(file, line); line++; continue; }
    if (raw.startsWith('-') || raw.startsWith('\\')) continue;
    line++;
  }
  // A file nobody has added yet is entirely new, so every line of it counts.
  const untracked = git(['ls-files', '--others', '--exclude-standard'], root);
  if (untracked.status === 0) {
    for (const name of untracked.stdout.split('\n').map((l) => l.trim()).filter(Boolean)) {
      const file_ = path.resolve(repoRoot, name);
      let text;
      try { text = fs.readFileSync(file_, 'utf8'); } catch (e) { continue; }
      const count = text.split('\n').length;
      for (let n = 1; n <= count; n++) bump(file_, n);
    }
  }
  return { added, repoRoot, error: null };
}

module.exports = { addedLines };

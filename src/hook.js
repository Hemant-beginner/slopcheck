'use strict';
const fs = require('fs');
const path = require('path');

const START = '# >>> slopcheck hook >>>';
const END = '# <<< slopcheck hook <<<';

// Only run when the staged change touches something that can carry a package
// name. A hook that fires on every commit gets deleted by the second day.
function script(cliPath) {
  return [
    START,
    '# Added by `slopcheck hook install`. Remove with `slopcheck hook remove`.',
    'files=$(git diff --cached --name-only --diff-filter=ACM 2>/dev/null)',
    '[ -z "$files" ] && exit 0',
    'if ! printf \'%s\\n\' "$files" | grep -Eq \'(^|/)(package\\.json|package-lock\\.json|npm-shrinkwrap\\.json|yarn\\.lock|pnpm-lock\\.yaml|pyproject\\.toml|Pipfile|requirements.*\\.txt|constraints.*\\.txt)$|\\.(js|mjs|cjs|jsx|ts|tsx|mts|cts|py)$\'; then',
    '  exit 0',
    'fi',
    'if command -v slopcheck >/dev/null 2>&1; then',
    '  exec slopcheck check . --ci $SLOPCHECK_ARGS',
    'fi',
    'CLI="' + cliPath + '"',
    'if [ -f "$CLI" ]; then',
    '  exec node "$CLI" check . --ci $SLOPCHECK_ARGS',
    'fi',
    'echo "slopcheck hook: the tool is not installed any more, skipping this commit" >&2',
    'exit 0',
    END
  ].join('\n');
}

function findGitDir(startDir) {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 64; i++) {
    const candidate = path.join(dir, '.git');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function hookPath(startDir) {
  const git = findGitDir(startDir);
  if (!git) return null;
  // A .git file (worktree or submodule) points at the real directory.
  let dir = git;
  try {
    const stat = fs.statSync(git);
    if (stat.isFile()) {
      const text = fs.readFileSync(git, 'utf8');
      const m = text.match(/^gitdir:\s*(.+)$/m);
      if (m) dir = path.resolve(path.dirname(git), m[1].trim());
    }
  } catch (e) { /* keep the plain path */ }
  return path.join(dir, 'hooks', 'pre-commit');
}

function stripBlock(text) {
  const start = text.indexOf(START);
  if (start < 0) return text;
  const end = text.indexOf(END, start);
  if (end < 0) return text.slice(0, start);
  return (text.slice(0, start) + text.slice(end + END.length)).replace(/\n{3,}/g, '\n\n');
}

function install(startDir, cliPath, { force = false } = {}) {
  const file = hookPath(startDir);
  if (!file) return { ok: false, reason: 'no .git folder here or above' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let existing = '';
  try { existing = fs.readFileSync(file, 'utf8'); } catch (e) { existing = ''; }
  const hadOwnHook = existing.trim().length > 0 && !existing.includes(START);
  if (hadOwnHook && !force) {
    return { ok: false, reason: 'a pre-commit hook already exists', file, needsForce: true };
  }
  const body = existing.includes(START)
    ? stripBlock(existing).replace(/\s+$/, '') + '\n\n' + script(cliPath) + '\n'
    : (existing ? existing.replace(/\s+$/, '') + '\n\n' : '#!/bin/sh\n') + script(cliPath) + '\n';
  fs.writeFileSync(file, body, { mode: 0o755 });
  fs.chmodSync(file, 0o755);
  return { ok: true, file, appended: hadOwnHook, replaced: existing.includes(START) };
}

function remove(startDir) {
  const file = hookPath(startDir);
  if (!file) return { ok: false, reason: 'no .git folder here or above' };
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return { ok: false, reason: 'no pre-commit hook here' }; }
  if (!text.includes(START)) return { ok: false, reason: 'the hook was not added by slopcheck' };
  const rest = stripBlock(text).replace(/\s+$/, '');
  const onlyShebang = rest === '' || rest === '#!/bin/sh' || rest === '#!/usr/bin/env sh';
  if (onlyShebang) {
    fs.unlinkSync(file);
    return { ok: true, file, deleted: true };
  }
  fs.writeFileSync(file, rest + '\n', { mode: 0o755 });
  return { ok: true, file, deleted: false };
}

module.exports = { install, remove, script, hookPath, findGitDir, START, END };

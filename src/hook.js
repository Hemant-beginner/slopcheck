'use strict';
const fs = require('fs');
const path = require('path');

// One block per hook, marked with the hook's own name, so installing a pre-push
// check cannot eat the pre-commit one.
const KINDS = { 'pre-commit': 'pre-commit', 'pre-push': 'pre-push' };
const markers = (kind) => ({
  start: '# >>> slopwright hook (' + kind + ') >>>',
  end: '# <<< slopwright hook (' + kind + ') <<<'
});
const START = markers('pre-commit').start;
const END = markers('pre-commit').end;

// Only run when the staged change touches something that can carry a package
// name. A hook that fires on every commit gets deleted by the second day.
function script(cliPath, kind = 'pre-commit') {
  const { start, end } = markers(kind);
  if (kind === 'pre-push') {
    // A push is worth the whole tree: whatever a commit hook missed is still here.
    return [
      start,
      '# Added by `slopwright hook install --pre-push`. Remove with `slopwright hook remove --pre-push`.',
      'if command -v slopwright >/dev/null 2>&1; then',
      '  exec slopwright check . --ci $SLOPWRIGHT_ARGS',
      'fi',
      'CLI="' + cliPath + '"',
      'if [ -f "$CLI" ]; then',
      '  exec node "$CLI" check . --ci $SLOPWRIGHT_ARGS',
      'fi',
      'echo "slopwright hook: the tool is not installed any more, skipping this push" >&2',
      'exit 0',
      end
    ].join('\n');
  }
  const MANIFESTS = '(^|/)(package\\.json|package-lock\\.json|npm-shrinkwrap\\.json|yarn\\.lock|pnpm-lock\\.yaml|pyproject\\.toml|Pipfile|requirements.*\\.txt|constraints.*\\.txt|Cargo\\.toml|Cargo\\.lock|go\\.mod|go\\.sum|Gemfile|Gemfile\\.lock|composer\\.json|composer\\.lock|pom\\.xml|build\\.gradle)$';
  const SOURCES = '\\.(js|mjs|cjs|jsx|ts|tsx|mts|cts|py)$';
  return [
    start,
    '# Added by `slopwright hook install`. Remove with `slopwright hook remove`.',
    'files=$(git diff --cached --name-only --diff-filter=ACM 2>/dev/null)',
    '[ -z "$files" ] && exit 0',
    'manifests=$(printf \'%s\\n\' "$files" | grep -E \'' + MANIFESTS + '\' | tr \'\\n\' \' \')',
    'sources=$(printf \'%s\\n\' "$files" | grep -E \'' + SOURCES + '\')',
    '# 17.7.0: the fast path. A commit that touches only manifests is checked as those',
    '# files, with no walk of the tree: a hook that takes four seconds is a hook people',
    '# remove, and the commit already knows which files it changed.',
    'if [ -n "$manifests" ] && [ -z "$sources" ]; then',
    '  if command -v slopwright >/dev/null 2>&1; then',
    '    exec slopwright check $manifests --ci $SLOPWRIGHT_ARGS',
    '  fi',
    '  CLI="' + cliPath + '"',
    '  if [ -f "$CLI" ]; then',
    '    exec node "$CLI" check $manifests --ci $SLOPWRIGHT_ARGS',
    '  fi',
    'fi',
    'if [ -z "$manifests" ] && [ -z "$sources" ]; then',
    '  exit 0',
    'fi',
    'if command -v slopwright >/dev/null 2>&1; then',
    '  exec slopwright check . --ci --staged $SLOPWRIGHT_ARGS',
    'fi',
    'CLI="' + cliPath + '"',
    'if [ -f "$CLI" ]; then',
    '  exec node "$CLI" check . --ci --staged $SLOPWRIGHT_ARGS',
    'fi',
    'echo "slopwright hook: the tool is not installed any more, skipping this commit" >&2',
    'exit 0',
    end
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

function hookPath(startDir, kind = 'pre-commit') {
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
  return path.join(dir, 'hooks', kind);
}

function stripBlock(text, kind = 'pre-commit') {
  const { start: START_, end: END_ } = markers(kind);
  const start = text.indexOf(START_);
  if (start < 0) return text;
  const end = text.indexOf(END_, start);
  if (end < 0) return text.slice(0, start);
  return (text.slice(0, start) + text.slice(end + END_.length)).replace(/\n{3,}/g, '\n\n');
}

function install(startDir, cliPath, { force = false, kind = 'pre-commit' } = {}) {
  const file = hookPath(startDir, kind);
  if (!file) return { ok: false, reason: 'no .git folder here or above' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let existing = '';
  try { existing = fs.readFileSync(file, 'utf8'); } catch (e) { existing = ''; }
  const hadOwnHook = existing.trim().length > 0 && !existing.includes(markers(kind).start);
  if (hadOwnHook && !force) {
    return { ok: false, reason: 'a ' + kind + ' hook already exists', file, needsForce: true };
  }
  const body = existing.includes(markers(kind).start)
    ? stripBlock(existing, kind).replace(/\s+$/, '') + '\n\n' + script(cliPath, kind) + '\n'
    : (existing ? existing.replace(/\s+$/, '') + '\n\n' : '#!/bin/sh\n') + script(cliPath, kind) + '\n';
  fs.writeFileSync(file, body, { mode: 0o755 });
  fs.chmodSync(file, 0o755);
  return { ok: true, file, appended: hadOwnHook, replaced: existing.includes(markers(kind).start), kind };
}

function remove(startDir, kind = 'pre-commit') {
  const file = hookPath(startDir, kind);
  if (!file) return { ok: false, reason: 'no .git folder here or above' };
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return { ok: false, reason: 'no ' + kind + ' hook here' }; }
  if (!text.includes(markers(kind).start)) return { ok: false, reason: 'the ' + kind + ' hook was not added by slopwright' };
  const rest = stripBlock(text, kind).replace(/\s+$/, '');
  const onlyShebang = rest === '' || rest === '#!/bin/sh' || rest === '#!/usr/bin/env sh';
  if (onlyShebang) {
    fs.unlinkSync(file);
    return { ok: true, file, deleted: true };
  }
  fs.writeFileSync(file, rest + '\n', { mode: 0o755 });
  return { ok: true, file, deleted: false };
}

module.exports = { install, remove, script, hookPath, findGitDir, markers, START, END };

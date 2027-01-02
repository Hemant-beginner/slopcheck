'use strict';
// 26.2.0: grouping. A flat list of forty findings is read once and abandoned; the same
// forty grouped by the team that owns them are worked. Three ways to group - by rule, by
// file, and by owner - and CODEOWNERS is read as data, never as a convention to assume.
const fs = require('fs');
const path = require('path');

const MODES = ['rule', 'file', 'owner'];
// GitHub looks in these three places, in this order, and uses the first one it finds.
const CODEOWNERS_PATHS = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'];

function globToRegExp(pattern) {
  let p = String(pattern || '');
  let anchored = false;
  if (p.startsWith('/')) { anchored = true; p = p.slice(1); }
  let dirOnly = false;
  if (p.endsWith('/')) { dirOnly = true; p = p.slice(0, -1); }
  let re = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '*') {
      if (p[i + 1] === '*') { re += '.*'; i += 1; if (p[i + 1] === '/') i += 1; }
      else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  // A pattern with no slash in it matches a name at any depth, which is what GitHub does.
  const prefix = anchored || p.includes('/') ? '^' : '(?:^|.*/)';
  const suffix = dirOnly ? '(?:/.*)?$' : '$';
  return new RegExp(prefix + re + suffix);
}

function readCodeowners(root) {
  for (const rel of CODEOWNERS_PATHS) {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) continue;
    const rules = [];
    for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const parts = line.split(/\s+/);
      const pattern = parts.shift();
      const owners = parts.filter((part) => part.startsWith('@'));
      if (!pattern || !owners.length) continue;
      rules.push({ pattern, owners, source: rel, match: globToRegExp(pattern) });
    }
    return { file, source: rel, rules };
  }
  return null;
}

// The last matching rule wins, as it does on GitHub: a specific line after a broad one
// overrides it, and a rule that names no owner does not un-own anything.
function matchIndex(file, codeowners, root) {
  if (!codeowners) return -1;
  const relPath = path.relative(root, file).split(path.sep).join('/');
  let index = -1;
  for (let i = 0; i < codeowners.rules.length; i++) {
    if (codeowners.rules[i].match.test(relPath)) index = i;
  }
  return index;
}

function ownerOf(file, codeowners, root) {
  const index = matchIndex(file, codeowners, root);
  return index < 0 ? null : codeowners.rules[index].owners;
}

// A finding usually has two places: the manifest that declares the name and the file that
// imports it. The owner is the one the more specific rule names, so a name imported in the
// API tree belongs to the API owners even though package.json at the root also mentions it.
// 26.5.0: every owner whose file asked for the name. A name imported in two teams' trees has
// two owners, and both have to fix it; the manifest at the root is the declaration, not the
// work, so it does not add the catch-all owner to everything.
function ownersOf(result, codeowners, root) {
  if (!codeowners) return null;
  const list = result.occurrences || [];
  const firing = list.filter((o) => FIRING.has(o.source));
  const use = firing.length ? firing : list;
  const owners = new Set();
  for (const occurrence of use) {
    const index = matchIndex(occurrence.file, codeowners, root);
    if (index >= 0) for (const owner of codeowners.rules[index].owners) owners.add(owner);
  }
  return owners.size ? [...owners].sort() : null;
}

function ownerOfFinding(result, codeowners, root) {
  if (!codeowners) return null;
  let best = -1;
  let owners = null;
  for (const occurrence of result.occurrences || []) {
    const index = matchIndex(occurrence.file, codeowners, root);
    if (index > best) { best = index; owners = codeowners.rules[index].owners; }
  }
  return best < 0 ? null : owners;
}

function rel(file) {
  const r = path.relative(process.cwd(), file);
  return r.length < file.length ? r : file;
}

const RANK = { block: 0, warn: 1, unknown: 2, ok: 3 };

function worst(results) {
  let rank = 4;
  for (const r of results) {
    const value = r.accepted ? 4 : (RANK[r.verdict] === undefined ? 3 : RANK[r.verdict]);
    if (value < rank) rank = value;
  }
  return rank;
}

// A manifest occurrence is the declaration; an import, workflow, vendored file or lock is
// where the finding fires. The file a person has to open is the second kind, so that is the
// one a file group is named after.
const FIRING = new Set(['import', 'workflow', 'vendored', 'lock']);

function primaryOccurrence(result) {
  const list = result.occurrences || [];
  if (!list.length) return null;
  const firing = list.filter((o) => FIRING.has(o.source));
  return firing.length ? firing[0] : list[0];
}

function keyFor(result, mode, codeowners, root) {
  if (mode === 'rule') return result.rule || result.verdict;
  const first = primaryOccurrence(result);
  if (mode === 'file') return first ? rel(first.file) : '(no file)';
  // owner
  const owners = ownerOfFinding(result, codeowners, root);
  return owners && owners.length ? owners.join(' ') : 'unowned';
}

function groupFindings(results, mode, { root, codeowners = null } = {}) {
  if (!MODES.includes(mode)) throw new Error('group by rule, file or owner, not ' + mode);
  const byKey = new Map();
  for (const result of results) {
    const key = keyFor(result, mode, codeowners, root);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(result);
  }
  const groups = [...byKey.entries()].map(([key, rows]) => ({ key, heading: key, results: rows }));
  groups.sort((a, b) => worst(a.results) - worst(b.results) ||
    b.results.length - a.results.length || a.key.localeCompare(b.key));
  return groups;
}

module.exports = { MODES, CODEOWNERS_PATHS, readCodeowners, ownerOf, ownerOfFinding, ownersOf, matchIndex, primaryOccurrence, groupFindings, globToRegExp };

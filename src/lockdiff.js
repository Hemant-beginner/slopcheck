'use strict';
const semver = require('./semver.js');
// What a lock bump changed. A lock file is the resolved graph, so two of them side
// by side say exactly what an update did: which names arrived, which left, and which
// versions moved. A major jump, a 0.x move and a version that went backwards are the
// ones worth reading before the diff is merged.
const fs = require('fs');
const path = require('path');

function readText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (e) { return null; }
}

function readJson(file) {
  const text = readText(file);
  if (text === null) return null;
  try { return JSON.parse(text); } catch (e) { return null; }
}

// npm: package-lock v2/v3 lists every package under `packages`, v1 nests them under
// `dependencies`. A name is the path's last two segments, so a scoped package keeps
// its scope.
function npmLock(doc) {
  const out = new Map();
  const add = (name, version) => { if (name && version && !out.has(name)) out.set(name, String(version)); };
  if (doc.packages && typeof doc.packages === 'object') {
    for (const [key, value] of Object.entries(doc.packages)) {
      if (!key || !value || !value.version) continue;
      const parts = key.split('node_modules/').pop().split('/');
      const name = parts[0].startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
      add(name, value.version);
    }
    return out;
  }
  const walk = (deps) => {
    if (!deps || typeof deps !== 'object') return;
    for (const [name, value] of Object.entries(deps)) {
      if (!value) continue;
      add(name, value.version);
      walk(value.dependencies);
    }
  };
  walk(doc.dependencies);
  return out;
}

// yarn classic and berry: a block per entry, the version on its own line.
function yarnLock(text) {
  const out = new Map();
  let names = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line) && line.includes(':')) {
      names = line.replace(/:\s*$/, '').split(/,\s*/)
        .map((spec) => spec.trim().replace(/^"|"$/g, ''))
        .map((spec) => {
          const at = spec.lastIndexOf('@');
          return at > 0 ? spec.slice(0, at) : spec;
        })
        .filter(Boolean);
      continue;
    }
    const m = /^\s+version:?\s+"?([^"\s]+)"?/.exec(line);
    if (m && names.length) {
      for (const name of names) if (!out.has(name)) out.set(name, m[1]);
      names = [];
    }
  }
  return out;
}

// pnpm: keys under `packages:` look like `/name@1.2.3` or `/@scope/name@1.2.3`.
function pnpmLock(text) {
  const out = new Map();
  let inPackages = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^packages:\s*$/.test(line)) { inPackages = true; continue; }
    if (inPackages && /^\S/.test(line)) inPackages = false;
    if (!inPackages) continue;
    const m = /^\s{2}'?\/?(@?[^@'\s]+(?:\/[^@'\s]+)?)@([^:'\s(]+)/.exec(line);
    if (m && !out.has(m[1])) out.set(m[1], m[2]);
  }
  return out;
}

// Cargo.lock and poetry.lock are TOML with a [[package]] block per entry.
function tomlLock(text) {
  const out = new Map();
  let name = null;
  for (const line of text.split(/\r?\n/)) {
    const n = /^\s*name\s*=\s*"([^"]+)"/.exec(line);
    if (n) { name = n[1]; continue; }
    const v = /^\s*version\s*=\s*"([^"]+)"/.exec(line);
    if (v && name && !out.has(name)) { out.set(name, v[1]); name = null; }
  }
  return out;
}

// composer.lock, Pipfile.lock and packages.lock.json are JSON with a different shape.
function composerLock(doc) {
  const out = new Map();
  for (const key of ['packages', 'packages-dev']) {
    for (const entry of doc[key] || []) {
      if (entry && entry.name && entry.version) out.set(entry.name, String(entry.version).replace(/^v/, ''));
    }
  }
  return out;
}

function pipfileLock(doc) {
  const out = new Map();
  for (const key of ['default', 'develop']) {
    for (const [name, value] of Object.entries(doc[key] || {})) {
      const version = typeof value === 'string' ? value : value && value.version;
      if (version) out.set(name, String(version).replace(/^==/, ''));
    }
  }
  return out;
}

function packagesLock(doc) {
  const out = new Map();
  for (const group of Object.values(doc.dependencies || {})) {
    for (const [name, meta] of Object.entries(group || {})) {
      if (meta && meta.resolved) out.set(name, String(meta.resolved));
    }
  }
  return out;
}

// Gemfile.lock: the GEM section's spec lines, indented four spaces under a name.
function gemfileLock(text) {
  const out = new Map();
  let inGem = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^GEM\s*$/.test(line)) { inGem = true; continue; }
    if (/^\S/.test(line)) inGem = false;
    if (!inGem) continue;
    const m = /^ {4}([A-Za-z0-9._-]+) \(([^)]+)\)/.exec(line);
    if (m && !out.has(m[1])) out.set(m[1], m[2]);
  }
  return out;
}

const BY_NAME = {
  'package-lock.json': (text, doc) => npmLock(doc),
  'npm-shrinkwrap.json': (text, doc) => npmLock(doc),
  'yarn.lock': (text) => yarnLock(text),
  'pnpm-lock.yaml': (text) => pnpmLock(text),
  'Cargo.lock': (text) => tomlLock(text),
  'poetry.lock': (text) => tomlLock(text),
  'uv.lock': (text) => tomlLock(text),
  'composer.lock': (text, doc) => composerLock(doc),
  'Pipfile.lock': (text, doc) => pipfileLock(doc),
  'packages.lock.json': (text, doc) => packagesLock(doc),
  'Gemfile.lock': (text) => gemfileLock(text)
};

// The file name is the first answer and the content is the second, so a copy called
// lock-before.json still reads as the lock it is.
function detect(base, text) {
  if (BY_NAME[base]) return { format: base, parse: BY_NAME[base] };
  const trimmed = String(text).trim();
  if (trimmed.startsWith('{')) {
    let doc = null;
    try { doc = JSON.parse(trimmed); } catch (e) { return null; }
    if (doc.lockfileVersion || doc.packages || (doc.dependencies && Object.values(doc.dependencies).some((v) => v && v.version && !v.type))) {
      return { format: 'package-lock.json', parse: (t, d) => npmLock(d) };
    }
    if (doc['content-hash'] || doc['packages-dev']) return { format: 'composer.lock', parse: (t, d) => composerLock(d) };
    if (doc.default || doc.develop) return { format: 'Pipfile.lock', parse: (t, d) => pipfileLock(d) };
    if (doc.dependencies && Object.values(doc.dependencies).some((g) => g && Object.values(g).some((m) => m && (m.type || m.resolved)))) {
      return { format: 'packages.lock.json', parse: (t, d) => packagesLock(d) };
    }
    return null;
  }
  if (/^\[\[package\]\]/m.test(text)) return { format: 'Cargo.lock', parse: (t) => tomlLock(t) };
  if (/^GEM\s*$/m.test(text)) return { format: 'Gemfile.lock', parse: (t) => gemfileLock(t) };
  if (/^packages:\s*$/m.test(text)) return { format: 'pnpm-lock.yaml', parse: (t) => pnpmLock(t) };
  if (/^\s+version:?\s+"?\d/m.test(text)) return { format: 'yarn.lock', parse: (t) => yarnLock(t) };
  return null;
}

function read(file) {
  const base = path.basename(file);
  const text = readText(file);
  if (text === null) return { ok: false, reason: 'cannot read ' + file };
  const found = detect(base, text);
  if (!found) return { ok: false, reason: 'not a lock file this reads: ' + base };
  let doc = null;
  if (String(text).trim().startsWith('{')) {
    try { doc = JSON.parse(text); } catch (e) { return { ok: false, reason: 'not valid JSON: ' + base }; }
  }
  const packages = found.parse(text, doc);
  if (!packages.size) return { ok: false, reason: 'no packages read from ' + base };
  return { ok: true, file, format: found.format, packages };
}

function major(version) {
  const m = /^(\d+)/.exec(String(version));
  return m ? Number(m[1]) : null;
}

// A move worth reading: the major changed, a 0.x minor changed (0.x has no promise
// behind it), or the version went backwards.
function worthALook(from, to) {
  const a = String(from).split('.');
  const b = String(to).split('.');
  const majA = major(from);
  const majB = major(to);
  if (majA !== null && majB !== null) {
    if (majB < majA) return 'downgrade';
    if (majB > majA) return 'major';
  }
  if (majA === 0 && majB === 0 && a[1] !== b[1]) return 'pre-1.0 minor';
  return null;
}

// 22.6.0: which way a version moved. `worthALook` only notices a drop across a major, but a
// downgrade is any move down - 1.9.0 to 1.8.0 is the same act as 2.1.0 to 1.9.0, and a lock
// bump that does it is either a rollback or a mistake. This says which way, and leaves the
// judgement alone: the two look identical from here.
function direction(from, to) {
  const a = semver.parse(String(from));
  const b = semver.parse(String(to));
  if (!a || !b) return null;
  const order = semver.compare(a, b);
  if (order === 0) return null;
  return order > 0 ? 'down' : 'up';
}

function diff(fromFile, toFile) {
  const a = read(fromFile);
  if (!a.ok) return { ok: false, reason: a.reason };
  const b = read(toFile);
  if (!b.ok) return { ok: false, reason: b.reason };
  const added = [];
  const removed = [];
  const changed = [];
  for (const [name, version] of b.packages) {
    if (!a.packages.has(name)) { added.push({ name, version }); continue; }
    const before = a.packages.get(name);
    if (before === version) continue;
    const jump = worthALook(before, version);
    const way = direction(before, version);
    changed.push({ name, from: before, to: version, jump, direction: way, downgrade: way === 'down' });
  }
  for (const [name, version] of a.packages) {
    if (!b.packages.has(name)) removed.push({ name, version });
  }
  const sort = (list) => list.sort((x, y) => x.name.localeCompare(y.name));
  sort(added); sort(removed); sort(changed);
  return {
    ok: true,
    from: { file: fromFile, format: a.format, packages: a.packages.size },
    to: { file: toFile, format: b.format, packages: b.packages.size },
    added, removed, changed,
    summary: {
      added: added.length,
      removed: removed.length,
      changed: changed.length,
      jumps: changed.filter((c) => c.jump).length,
      // 22.6.0: how many of the changes went down rather than up.
      downgrades: changed.filter((c) => c.downgrade).length
    }
  };
}

function render(result) {
  if (!result.ok) return 'slopwright: ' + result.reason + '\n';
  const lines = [];
  lines.push('slopwright  diff-lock');
  lines.push('');
  lines.push('  ' + result.from.file + ' (' + result.from.format + ', ' + result.from.packages + ' packages)');
  lines.push('  ' + result.to.file + ' (' + result.to.format + ', ' + result.to.packages + ' packages)');
  lines.push('');
  if (!result.summary.added && !result.summary.removed && !result.summary.changed) {
    lines.push('  no change: the two locks name the same packages at the same versions');
    return lines.join('\n') + '\n';
  }
  for (const entry of result.changed) {
    // 22.6.0: a move down is marked DOWN, and said plainly once below the list.
    const mark = entry.downgrade ? 'DOWN ' : (entry.jump ? 'JUMP ' : '     ');
    lines.push('  ' + mark + entry.name.padEnd(34) + entry.from + ' -> ' + entry.to + (entry.jump ? '  (' + entry.jump + ')' : ''));
  }
  for (const entry of result.added) lines.push('  ADD  ' + entry.name.padEnd(34) + entry.version);
  for (const entry of result.removed) lines.push('  DEL  ' + entry.name.padEnd(34) + entry.version);
  lines.push('');
  lines.push('  ' + result.summary.added + ' added  ·  ' + result.summary.removed + ' removed  ·  ' +
    result.summary.changed + ' changed  ·  ' + result.summary.jumps + ' worth a look');
  if (result.summary.downgrades) {
    lines.push('  ' + result.summary.downgrades + ' downgrade(s): a rollback and a mistake look the same from here, so this names neither');
  }
  return lines.join('\n') + '\n';
}

module.exports = { read, diff, render, worthALook, direction };

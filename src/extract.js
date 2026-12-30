'use strict';
const fs = require('fs');
const path = require('path');
const { builtinModules } = require('module');

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', '.next', '.nuxt',
  'venv', '.venv', 'env', '__pycache__', '.mypy_cache', '.pytest_cache',
  'site-packages', 'vendor', 'coverage', '.slopcheck', 'target', '.tox'
]);

const JS_EXT = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts']);
const PY_EXT = new Set(['.py']);

const NODE_BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map((m) => (m.startsWith('node:') ? m.slice(5) : 'node:' + m))
]);

let PY_STDLIB = new Set();
try {
  PY_STDLIB = new Set(require('../data/py-stdlib.json').modules);
} catch (e) { /* optional */ }

function readLines(file) {
  try { return fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch (e) { return []; }
}

function walk(root, maxFiles = 5000) {
  const out = [];
  const stack = [root];
  while (stack.length && out.length < maxFiles) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.github') {
        if (entry.isDirectory()) continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) stack.push(full);
      } else if (entry.isFile()) {
        out.push(full);
      }
    }
  }
  return out;
}

function packageNameFromSpecifier(spec) {
  if (!spec) return null;
  if (/^(\.|\/|~|#|node:|data:|https?:|file:)/.test(spec)) return null;
  if (spec.includes('*')) return null;
  if (spec.startsWith('@')) {
    const parts = spec.split('/');
    return parts.length >= 2 ? parts[0] + '/' + parts[1] : null;
  }
  return spec.split('/')[0];
}

function fromPackageJson(file) {
  const found = [];
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return found; }
  const lines = readLines(file);
  const lineOf = (name) => {
    const needle = '"' + name + '"';
    for (let i = 0; i < lines.length; i++) if (lines[i].includes(needle)) return i + 1;
    return null;
  };
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    const deps = pkg[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const name of Object.keys(deps)) {
      found.push({ name, ecosystem: 'npm', file, line: lineOf(name), source: field });
    }
  }
  return found;
}

function fromRequirements(file) {
  const found = [];
  const lines = readLines(file);
  lines.forEach((raw, i) => {
    const line = raw.split('#')[0].trim();
    if (!line) return;
    if (/^(-r|-c|-e|--|git\+|https?:|\/)/i.test(line)) return;
    const m = line.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)/);
    if (!m) return;
    found.push({ name: m[1], ecosystem: 'pypi', file, line: i + 1, source: 'requirements' });
  });
  return found;
}

function fromPython(file) {
  const found = [];
  const lines = readLines(file);
  lines.forEach((line, i) => {
    if (/^\s*#/.test(line)) return;
    const m = line.match(/^\s*(?:from|import)\s+([A-Za-z_][A-Za-z0-9_.]*)/);
    if (!m) return;
    const root = m[1].split('.')[0];
    if (!root || PY_STDLIB.has(root)) return;
    found.push({ name: root, ecosystem: 'pypi', file, line: i + 1, source: 'import' });
  });
  return found;
}

// `from 'x'` only counts on a line that starts an import or export statement.
// Otherwise the word "from" inside a sentence would be read as a package.
const JS_PATTERNS = [
  { pattern: /^\s*(?:import|export)\b[^'"]*\bfrom\s*['"]([^'"]+)['"]/g, statement: true },
  { pattern: /^\s*import\s+['"]([^'"]+)['"]/g, statement: true },
  { pattern: /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g, statement: false },
  { pattern: /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g, statement: false }
];

function fromJavaScript(file) {
  const found = [];
  const lines = readLines(file);
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
    for (const { pattern } of JS_PATTERNS) {
      pattern.lastIndex = 0;
      let m;
      while ((m = pattern.exec(line)) !== null) {
        const name = packageNameFromSpecifier(m[1]);
        if (!name || NODE_BUILTINS.has(name)) continue;
        found.push({ name, ecosystem: 'npm', file, line: i + 1, source: 'import' });
      }
    }
  });
  return found;
}


// ---- lockfiles and the other manifests ----
// A lockfile is the install, not the wish: a typo that reached it is the one
// that actually gets downloaded.

function lockLineIndex(lines, name) {
  const needles = ['"node_modules/' + name + '"', "'node_modules/" + name + "'", '"' + name + '"', "'" + name + "'"];
  for (const needle of needles) {
    for (let i = 0; i < lines.length; i++) if (lines[i].includes(needle)) return i + 1;
  }
  return null;
}

function fromPackageLock(file) {
  const found = [];
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return found; }
  const lines = readLines(file);
  const seen = new Set();
  const add = (name) => {
    if (!name || seen.has(name)) return;
    seen.add(name);
    found.push({ name, ecosystem: 'npm', file, line: lockLineIndex(lines, name), source: 'lock' });
  };
  // v2 and v3: a flat map of install paths.
  if (doc.packages && typeof doc.packages === 'object') {
    for (const key of Object.keys(doc.packages)) {
      const at = key.lastIndexOf('node_modules/');
      add(at >= 0 ? key.slice(at + 'node_modules/'.length) : key);
    }
  }
  // v1: a nested dependency tree.
  const walkDeps = (deps) => {
    if (!deps || typeof deps !== 'object') return;
    for (const [name, entry] of Object.entries(deps)) {
      add(name);
      if (entry && entry.dependencies) walkDeps(entry.dependencies);
    }
  };
  walkDeps(doc.dependencies);
  return found;
}

function nameFromYarnSpec(spec) {
  const clean = spec.trim().replace(/^"|"$/g, '');
  if (!clean) return null;
  const at = clean.indexOf('@', clean.startsWith('@') ? 1 : 0);
  const name = at > 0 ? clean.slice(0, at) : clean;
  if (!/^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i.test(name)) return null;
  return name;
}

function fromYarnLock(file) {
  const found = [];
  const lines = readLines(file);
  lines.forEach((line, i) => {
    if (!line || /^\s/.test(line) || !line.trim().endsWith(':')) return;
    for (const spec of line.trim().slice(0, -1).split(',')) {
      const name = nameFromYarnSpec(spec);
      if (name) found.push({ name, ecosystem: 'npm', file, line: i + 1, source: 'lock' });
    }
  });
  return found;
}

function fromPnpmLock(file) {
  const found = [];
  const lines = readLines(file);
  let inPackages = false;
  lines.forEach((line, i) => {
    if (/^[a-z]/i.test(line)) inPackages = /^(packages|snapshots|importers):/.test(line);
    if (!inPackages) return;
    const m = line.match(/^\s+['"]?\/?((?:@[^/\s]+\/)?[^@\s:]+)@[^\s:]+['"]?:?\s*$/);
    if (!m) return;
    const name = m[1];
    if (!/^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i.test(name)) return;
    found.push({ name, ecosystem: 'npm', file, line: i + 1, source: 'lock' });
  });
  return found;
}

function fromPyproject(file) {
  const found = [];
  const lines = readLines(file);
  let section = '';
  let inArray = false;
  lines.forEach((line, i) => {
    const head = line.match(/^\s*\[([^\]]+)\]/);
    if (head) { section = head[1].trim(); inArray = false; return; }
    if (/^\s*(dependencies|[A-Za-z0-9_-]+)\s*=\s*\[/.test(line) &&
        (/dependencies$/.test(section) || section === 'project' || /^tool\.poetry\.(group\.[^.]+\.)?dependencies$/.test(section))) inArray = true;
    const isDepArray = inArray;
    if (isDepArray) {
      const m = line.match(/["']([A-Za-z0-9][A-Za-z0-9._-]*)/);
      if (m) found.push({ name: m[1], ecosystem: 'pypi', file, line: i + 1, source: 'manifest' });
      if (/\]/.test(line)) inArray = false;
      return;
    }
    if (/^tool\.poetry\.(group\.[^.]+\.)?dependencies$/.test(section) || section === 'tool.poetry.dependencies') {
      const m = line.match(/^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/);
      if (m && m[1].toLowerCase() !== 'python') {
        found.push({ name: m[1], ecosystem: 'pypi', file, line: i + 1, source: 'manifest' });
      }
    }
  });
  return found;
}

function fromPipfile(file) {
  const found = [];
  const lines = readLines(file);
  let section = '';
  lines.forEach((line, i) => {
    const head = line.match(/^\s*\[([^\]]+)\]/);
    if (head) { section = head[1].trim(); return; }
    if (section !== 'packages' && section !== 'dev-packages') return;
    const m = line.match(/^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/);
    if (m) found.push({ name: m[1], ecosystem: 'pypi', file, line: i + 1, source: 'manifest' });
  });
  return found;
}

function dedupe(items) {
  const seen = new Map();
  for (const item of items) {
    const key = item.ecosystem + ':' + item.name;
    if (!seen.has(key)) seen.set(key, { ...item, occurrences: [{ file: item.file, line: item.line, source: item.source }] });
    else seen.get(key).occurrences.push({ file: item.file, line: item.line, source: item.source });
  }
  return [...seen.values()];
}

function extract(root) {
  // A path may point at one file. Scanning nothing and reporting success would
  // read as "all clear", so a file root is scanned as itself.
  let files;
  try {
    files = fs.statSync(root).isFile() ? [root] : walk(root);
  } catch (e) {
    files = [];
  }
  const found = [];
  for (const file of files) {
    const base = path.basename(file);
    const ext = path.extname(file).toLowerCase();
    if (base === 'package.json') found.push(...fromPackageJson(file));
    else if (base === 'package-lock.json' || base === 'npm-shrinkwrap.json') found.push(...fromPackageLock(file));
    else if (base === 'yarn.lock') found.push(...fromYarnLock(file));
    else if (base === 'pnpm-lock.yaml') found.push(...fromPnpmLock(file));
    else if (base === 'pyproject.toml') found.push(...fromPyproject(file));
    else if (base === 'Pipfile') found.push(...fromPipfile(file));
    else if (/^requirements.*\.txt$/i.test(base) || /^constraints.*\.txt$/i.test(base)) found.push(...fromRequirements(file));
    else if (PY_EXT.has(ext)) found.push(...fromPython(file));
    else if (JS_EXT.has(ext)) found.push(...fromJavaScript(file));
  }
  return { root, filesScanned: files.length, packages: dedupe(found) };
}

module.exports = {
  extract, walk, packageNameFromSpecifier,
  fromPackageLock, fromYarnLock, fromPnpmLock, fromPyproject, fromPipfile
};

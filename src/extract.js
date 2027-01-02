'use strict';
const fs = require('fs');
const path = require('path');
const { builtinModules } = require('module');
const manifestsLib = require('./manifests.js');

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', '.next', '.nuxt',
  'venv', '.venv', 'env', '__pycache__', '.mypy_cache', '.pytest_cache',
  'site-packages', 'vendor', 'coverage', '.slopwright', 'target', '.tox'
]);

const JS_EXT = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts']);
const PY_EXT = new Set(['.py']);

const NODE_BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map((m) => (m.startsWith('node:') ? m.slice(5) : 'node:' + m))
]);

let PY_STDLIB = new Set();
// 20.2.0: an import name is not a distribution name. The map is shipped with its source and
// date, and a name it does not hold is reported as unknown rather than judged as if the
// import string were the package.
let PY_DISTRIBUTIONS = new Map();
try {
  PY_STDLIB = new Set(require('../data/py-stdlib.json').modules);
  PY_DISTRIBUTIONS = new Map(Object.entries(require('../data/py-distributions.json').map));
} catch (e) { /* optional */ }

function readFile(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (e) { return ''; }
}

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
      // 20.6.0: .devcontainer holds the commands a codespace runs before anybody types
      // anything, so it is read the way .github is.
      if (entry.name.startsWith('.') && entry.name !== '.github' && entry.name !== '.devcontainer') {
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

// ---- exact pins ----
// A range says a set of versions are acceptable; only a single published
// version can be checked against a registry. These pick the exact form out of
// each ecosystem and leave everything else alone.
function exactNpm(spec) {
  if (typeof spec !== 'string') return null;
  const s = spec.trim();
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(s) ? s : null;
}

// PEP 440: ==1.2.3 pins one version, ==1.2 and ==1.2.* do not.
function exactPy(spec) {
  if (typeof spec !== 'string') return null;
  const m = spec.trim().replace(/^\[[^\]]*\]/, '').match(/^===?\s*([0-9][0-9A-Za-z.!+_-]*)$/);
  if (!m) return null;
  return /^\d+\.\d+\.\d+/.test(m[1]) ? m[1] : null;
}

// Poetry and Cargo write a bare version as a requirement. In Cargo "1.2.3"
// means ^1.2.3, so only "=1.2.3" is exact there.
function exactBare(spec) {
  if (typeof spec !== 'string') return null;
  const s = spec.trim();
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.+-]+)?$/.test(s) ? s : null;
}

function exactCargo(spec) {
  if (typeof spec !== 'string') return null;
  const m = spec.trim().match(/^=\s*([0-9][0-9A-Za-z.+-]*)$/);
  return m ? m[1] : null;
}

// 10.2.0: a dependency whose value names a place rather than a published package
// is not a name to look up. A `workspace:*` sent to npm comes back 404, and the
// tool would report a local package as one that does not exist.
const NOT_A_REGISTRY_SPEC = /^(workspace:|file:|link:|portal:|catalog:|git\+|git:|github:|https?:|ssh:|git@|\.{0,2}\/|~\/)/i;

// An npm alias names the package it installs: "npm:@scope/name@^2".
function aliasTarget(spec) {
  const m = String(spec || '').match(/^npm:(@?[^@\s]+)(?:@.+)?$/);
  return m ? m[1] : null;
}

// 10.9.0: a spec that names a place is classified, not just dropped. "not from a
// public registry" is true of a workspace link, a git ref and a folder, and those
// are three different facts to a person reading the summary.
function classifySpec(spec) {
  const value = String(spec || '').trim();
  if (/^workspace:/.test(value)) return 'workspace link';
  if (/^catalog:/.test(value)) return 'catalog entry';
  if (/^(git\+|git:|github:|ssh:|git@)/.test(value)) return 'git source';
  if (/^(file:|link:|portal:|\.{0,2}\/|~\/)/.test(value)) return 'local path';
  if (/^https?:/.test(value)) return 'url';
  return null;
}

function skippedEntry(name, file, line, why) {
  return { name, file, line, why };
}

// 10.5.0: in a pnpm monorepo the version lives in the workspace file, and a
// dependency says `catalog:` to mean "whatever the catalog says". A reader that
// treats that as a range sees every workspace package as unsatisfiable, and one
// that skips it sees nothing at all. The catalog is read, and the name is judged
// against the version the catalog actually pins.
function workspaceCatalogs(files) {
  const catalogs = new Map();
  for (const file of files) {
    if (path.basename(file) !== 'pnpm-workspace.yaml' && path.basename(file) !== 'pnpm-workspace.yml') continue;
    const lines = readLines(file);
    let inCatalog = false;
    for (const line of lines) {
      if (/^\s*#/.test(line)) continue;
      if (/^\s*catalogs?:\s*$/.test(line)) { inCatalog = true; continue; }
      if (!inCatalog) continue;
      // A named catalog ("react17:") is a second level; the default one is flat.
      const named = line.match(/^\s{2}([A-Za-z0-9_-]+):\s*$/);
      if (named) continue;
      const entry = line.match(/^\s+(?:'|")?([^'"\s:]+)(?:'|")?:\s*(?:'|")?([^'"\s#]+)/);
      if (!entry) continue;
      if (/^[a-z]/i.test(line) && !/^\s/.test(line)) { inCatalog = false; continue; }
      catalogs.set(entry[1], entry[2]);
    }
  }
  return catalogs;
}

function fromPackageJson(file, skipped = [], catalogs = new Map()) {
  const found = [];
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return found; }
  const lines = readLines(file);
  const lineOf = (text) => {
    const needle = '"' + text + '"';
    for (let i = 0; i < lines.length; i++) if (lines[i].includes(needle)) return i + 1;
    for (let i = 0; i < lines.length; i++) if (lines[i].includes(text + '"')) return i + 1;
    return null;
  };
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    const deps = pkg[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const rawName of Object.keys(deps)) {
      const spec = typeof deps[rawName] === 'string' ? deps[rawName] : null;
      // A workspace, a folder, a git ref or a tarball is not a registry name.
      if (spec && NOT_A_REGISTRY_SPEC.test(spec.trim())) {
        // `catalog:` is the one exception: the version lives in the workspace
        // file, and the name is a real package the catalog pins.
        const catalog = spec.trim().match(/^catalog:(.*)$/);
        const pinned = catalog ? catalogs.get(rawName) : null;
        if (pinned) {
          found.push({ name: rawName, ecosystem: 'npm', file, line: lineOf(rawName), source: field, kind: field,
            dev: field === 'devDependencies', version: exactNpm(pinned), spec: pinned });
          continue;
        }
        skipped.push(skippedEntry(rawName, file, lineOf(rawName), catalog
          ? 'catalog entry with no version in pnpm-workspace.yaml'
          : (classifySpec(spec) || 'not from a public registry')));
        continue;
      }
      const target = spec ? aliasTarget(spec) : null;
      const name = target || rawName;
      found.push({
        name, ecosystem: 'npm', file, line: lineOf(rawName), source: field, kind: field,
        dev: field === 'devDependencies',
        // 10.4.0: a peer is a requirement on somebody else's tree, so it is
        // judged as a range the project has to satisfy, not as a name to install.
        peer: field === 'peerDependencies',
        version: exactNpm(spec),
        spec: target ? spec.replace(/^npm:[^@]*/, '') : spec
      });
    }
  }
  // The two fields that force a version on something already in the tree.
  if (pkg.overrides && typeof pkg.overrides === 'object') walkOverrides(pkg.overrides, found, file, lineOf, 'overrides');
  if (pkg.resolutions && typeof pkg.resolutions === 'object') walkOverrides(pkg.resolutions, found, file, lineOf, 'resolutions');
  // 10.3.0: pnpm keeps its overrides in package.json too, one level down.
  if (pkg.pnpm && typeof pkg.pnpm === 'object' && pkg.pnpm.overrides && typeof pkg.pnpm.overrides === 'object') {
    walkOverrides(pkg.pnpm.overrides, found, file, lineOf, 'pnpm.overrides');
  }
  return found;
}

// A name forced by `overrides` (npm) or `resolutions` (yarn) is installed like
// any other, and a made-up one is exactly as broken. Both fields can nest, and
// yarn keys carry a selector: "**/lodash" and "parent/@scope/name".
function nameFromOverrideKey(key) {
  const trimmed = String(key).trim();
  if (!trimmed) return null;
  // A selector is everything before the package: "**/", "parent>", "a/b/".
  const parts = trimmed.split('>').pop().trim().split('/');
  const last = parts.pop();
  const name = last === undefined ? '' : (parts.length && parts[parts.length - 1].startsWith('@')
    ? parts[parts.length - 1] + '/' + last
    : last);
  if (!name || name === '*' || name.includes('*')) return null;
  return name;
}

function walkOverrides(node, found, file, lineOf, source) {
  if (!node || typeof node !== 'object') return;
  for (const [key, value] of Object.entries(node)) {
    const name = nameFromOverrideKey(key);
    // The line is the one holding the key as written: "**/prettier" is not "prettier".
    if (name) found.push({ name, ecosystem: 'npm', file, line: lineOf(name) || lineOf(key), source, kind: source, version: null, spec: typeof value === 'string' ? value : null, override: true });
    if (value && typeof value === 'object') walkOverrides(value, found, file, lineOf, source);
  }
}

function fromRequirements(file, skipped = []) {
  const found = [];
  const lines = readLines(file);
  lines.forEach((raw, i) => {
    const line = raw.split('#')[0].trim();
    if (!line) return;
    if (/^(-r|-c|-e|--|git\+|https?:|\/)/i.test(line)) {
      // An editable install or a URL is a place, not a published name.
      if (/^(-e|--editable)/i.test(line)) skipped.push(skippedEntry(line, file, i + 1, 'editable install'));
      else if (/^git\+/i.test(line)) skipped.push(skippedEntry(line, file, i + 1, 'git source'));
      else if (/^https?:/i.test(line)) skipped.push(skippedEntry(line, file, i + 1, 'url'));
      return;
    }
    const m = line.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)/);
    if (!m) return;
    const rest = line.slice(m[0].length);
    found.push({
      name: m[1], ecosystem: 'pypi', file, line: i + 1, source: 'requirements', kind: 'requirements',
      version: exactPy(rest),
      spec: rest.trim() || null
    });
  });
  return found;
}

// A line only counts when it is shaped like an import statement. Prose in a
// docstring that happens to start with "from the ..." is not an import, and
// neither is "import name of your application".
const PY_IMPORT = /^\s*import\s+([A-Za-z_][A-Za-z0-9_.]*(?:\s+as\s+[A-Za-z_][A-Za-z0-9_]*)?(?:\s*,\s*[A-Za-z_][A-Za-z0-9_.]*(?:\s+as\s+[A-Za-z_][A-Za-z0-9_]*)?)*)\s*(?:#.*)?$/;
const PY_FROM = /^\s*from\s+([A-Za-z_][A-Za-z0-9_.]*)\s+import\s+/;

function localModuleNames(files) {
  // A project's own modules are not packages to install. flaskr, tests.helpers,
  // and every other name that lives in the tree are skipped.
  const names = new Set();
  for (const file of files) {
    const base = path.basename(file);
    if (base.endsWith('.py')) names.add(base.slice(0, -3));
    if (base === '__init__.py') names.add(path.basename(path.dirname(file)));
  }
  return names;
}

function fromPython(file, localNames = new Set()) {
  const found = [];
  const lines = readLines(file);
  let inDocstring = false;
  const keep = (raw, i) => {
    const root = raw.split('.')[0];
    if (!root) return;
    // _pytest and _typeshed are internals of other packages, not things to install.
    if (root.startsWith('_')) return;
    if (PY_STDLIB.has(root)) return;
    if (localNames.has(root)) return;
    const distribution = PY_DISTRIBUTIONS.get(root);
    found.push({
      name: distribution || root,
      ecosystem: 'pypi',
      file,
      line: i + 1,
      source: 'import',
      kind: 'import',
      // Kept so a finding can say which import produced this distribution, and so an
      // unmapped import is not silently treated as a package called whatever it is called.
      importedAs: distribution && distribution !== root ? root : (distribution ? null : root),
      mappingUnknown: !distribution
    });
  };
  lines.forEach((line, i) => {
    // A code sample inside a docstring is documentation, and installing what it
    // mentions would be wrong.
    const triples = (line.match(/"""|'''/g) || []).length;
    if (inDocstring) { if (triples % 2 === 1) inDocstring = false; return; }
    if (triples % 2 === 1) { inDocstring = true; return; }
    if (/^\s*#/.test(line)) return;
    const from = line.match(PY_FROM);
    if (from) { keep(from[1], i); return; }
    const single = line.match(PY_IMPORT);
    if (!single) return;
    for (const part of single[1].split(',')) {
      keep(part.trim().split(/\s+as\s+/)[0], i);
    }
  });
  return found;
}

// 20.3.0: a notebook is Python in a JSON envelope. Only code cells are read, and each
// finding carries the cell it came from as well as the line, because a line number in a
// notebook on its own points at nothing a person can find. Outputs are not read at all: a
// word printed by a previous run is not a dependency of this one.
function fromNotebook(file, localNames = new Set()) {
  let doc;
  try { doc = JSON.parse(readFile(file)); } catch (err) { return []; }
  const cells = Array.isArray(doc && doc.cells) ? doc.cells : [];
  const found = [];
  const keep = (raw, index, line) => {
    const root = String(raw).split('.')[0];
    if (!root || root.startsWith('_')) return;
    if (PY_STDLIB.has(root) || localNames.has(root)) return;
    const distribution = PY_DISTRIBUTIONS.get(root);
    found.push({
      name: distribution || root, ecosystem: 'pypi', file, line, cell: index + 1,
      source: 'import', kind: 'import',
      importedAs: distribution && distribution !== root ? root : (distribution ? null : root),
      mappingUnknown: !distribution
    });
  };
  cells.forEach((cell, index) => {
    if (!cell || cell.cell_type !== 'code') return;
    const source = Array.isArray(cell.source) ? cell.source.join('') : String(cell.source || '');
    let inDocstring = false;
    source.split('\n').forEach((line, i) => {
      const triples = (line.match(/"""|'''/g) || []).length;
      if (inDocstring) { if (triples % 2 === 1) inDocstring = false; return; }
      if (triples % 2 === 1) { inDocstring = true; return; }
      if (/^\s*#/.test(line)) return;
      const from = line.match(PY_FROM);
      if (from) { keep(from[1], index, i + 1); return; }
      const single = line.match(PY_IMPORT);
      if (!single) return;
      for (const part of single[1].split(',')) keep(part.trim().split(/\s+as\s+/)[0], index, i + 1);
    });
  });
  return found;
}

// A JSDoc type import is documentation, not a dependency, so comments are
// removed before anything is matched. Strings are respected while doing it.
function stripJsComments(text) {
  let out = '';
  let i = 0;
  let quote = '';
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\') { out += next === undefined ? '' : next; i += 2; continue; }
      if (ch === quote) quote = '';
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; out += ch; i++; continue; }
    if (ch === '/' && next === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

// " + module.id + " is not a package name, even when it sits inside require().
const SPECIFIER_SHAPE = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(\/[^\s'"]*)?$/i;

// `from 'x'` only counts on a line that starts an import or export statement.
// Otherwise the word "from" inside a sentence would be read as a package.
const JS_PATTERNS = [
  { pattern: /^\s*(?:import|export)\b[^'"]*\bfrom\s*['"]([^'"]+)['"]/g, statement: true },
  { pattern: /^\s*import\s+['"]([^'"]+)['"]/g, statement: true },
  { pattern: /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g, statement: false },
  { pattern: /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g, statement: false }
];

// 10.2.0: a specifier that matches a tsconfig `paths` entry is a file in this
// project, not a package. `@components/Header` is the most common false block in
// the most common kind of repository, and it is not a name anybody publishes.
// 10.2.0: the names that travel through prose. The documented incident in this
// niche did not spread through a manifest; it spread through agent skill files
// that hundreds of repositories copied, each carrying an install command. A
// manifest reader sees none of that, so the files people actually copy are read
// too, and a name found there is advisory rather than a gate.
const PROSE_MANAGERS = [
  { re: /\bnpm\s+(?:i|install|add)\s+([^\n`&|;#]+)/g, ecosystem: 'npm' },
  { re: /\bnpx\s+(?:-y\s+|--yes\s+)?([^\n`&|;#]+)/g, ecosystem: 'npm' },
  { re: /\bpnpm\s+(?:add|install|dlx)\s+([^\n`&|;#]+)/g, ecosystem: 'npm' },
  { re: /\byarn\s+add\s+([^\n`&|;#]+)/g, ecosystem: 'npm' },
  { re: /\bbun\s+(?:add|x)\s+([^\n`&|;#]+)/g, ecosystem: 'npm' },
  { re: /\bpip3?\s+install\s+([^\n`&|;#]+)/g, ecosystem: 'pypi' },
  { re: /\buv\s+(?:add|pip\s+install)\s+([^\n`&|;#]+)/g, ecosystem: 'pypi' },
  { re: /\buvx\s+([^\n`&|;#]+)/g, ecosystem: 'pypi' },
  { re: /\bpipx\s+(?:run|install)\s+([^\n`&|;#]+)/g, ecosystem: 'pypi' },
  { re: /\bpoetry\s+add\s+([^\n`&|;#]+)/g, ecosystem: 'pypi' },
  { re: /\bpdm\s+add\s+([^\n`&|;#]+)/g, ecosystem: 'pypi' },
  { re: /\bcargo\s+(?:add|install)\s+([^\n`&|;#]+)/g, ecosystem: 'cargo' },
  { re: /\bgo\s+get\s+([^\n`&|;#]+)/g, ecosystem: 'go' },
  { re: /\bgem\s+install\s+([^\n`&|;#]+)/g, ecosystem: 'rubygems' },
  { re: /\bbundle\s+add\s+([^\n`&|;#]+)/g, ecosystem: 'rubygems' }
];

// A shell word that is not a package name: a flag, a redirect, a variable, a
// path, a URL, or the next command in the same line.
function proseName(token, ecosystem) {
  // A sentence's full stop is punctuation, not part of a name.
  let word = String(token).replace(/^['"`]+|['"`,;).:!?]+$/g, '');
  if (!word || word.startsWith('-') || word.startsWith('$') || word.startsWith('/')) return null;
  if (/^(&&|\|\||\||;|>|<|\.\.?\/)/.test(word)) return null;
  if (/^(https?:|git\+|file:|workspace:)/.test(word)) return null;
  if (word.includes('=') || word.includes('*')) return null;
  if (/[()<>{}[\]"'`|\\]/.test(word)) return null;
  if (/\.(txt|json|lock|toml|cfg|ini|md|yml|yaml|py|js|ts)$/i.test(word)) return null;
  // npm scopes keep their slash; everything else stops at the version marker.
  const at = word.indexOf('@', word.startsWith('@') ? 1 : 0);
  if (at > 0) word = word.slice(0, at);
  if (ecosystem === 'pypi') word = word.replace(/\[[^\]]*\]$/, '');
  if (!word || !/[A-Za-z]/.test(word)) return null;
  if (ecosystem === 'go') return word.includes('.') ? word : null;
  return word;
}

// Only the places a command is written as a command: a fenced block, an inline
// code span, a workflow's `run:` step, or a file that is nothing but commands.
// A changelog's prose says "npm install used to ...", and reading that as a
// dependency is how a checker earns its reputation for noise.
function commandLines(file, text) {
  const base = path.basename(file);
  const ext = path.extname(file).toLowerCase();
  const lines = text.split(/\r?\n/);
  const out = [];
  if (ext === '.md' || ext === '.mdx' || ext === '.mdc') {
    let fenced = false;
    lines.forEach((line, i) => {
      if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return; }
      if (fenced) { out.push({ text: line, line: i + 1 }); return; }
      // An inline code span is a command somebody can copy.
      const spans = line.match(/`[^`]+`/g);
      if (spans) for (const span of spans) out.push({ text: span.slice(1, -1), line: i + 1 });
    });
    return out;
  }
  if (ext === '.yml' || ext === '.yaml') {
    lines.forEach((line, i) => {
      const m = line.match(/^\s*-?\s*run:\s*(.+)$/);
      if (m) out.push({ text: m[1], line: i + 1 });
    });
    return out;
  }
  if (base === 'Dockerfile' || /^Dockerfile\./.test(base)) {
    lines.forEach((line, i) => {
      const m = line.match(/^\s*RUN\s+(.+)$/i);
      if (m) out.push({ text: m[1], line: i + 1 });
    });
    return out;
  }
  // 20.6.0: a shell script and a Makefile are where a build installs something no manifest
  // declares, and a commented-out install is not one of them. The comment is removed before
  // anything is matched, so a line somebody turned off stays off.
  if (ext === '.sh' || ext === '.bash' || ext === '.zsh' || ext === '.fish') {
    lines.forEach((line, i) => {
      if (/^\s*#/.test(line)) return;
      out.push({ text: line, line: i + 1 });
    });
    return out;
  }
  if (/^(?:GNUmakefile|makefile|Makefile)$/.test(base) || ext === '.mk') {
    lines.forEach((line, i) => {
      if (/^\s*#/.test(line)) return;
      // A recipe line starts with a tab; a variable assignment or a rule header is not a
      // command, and neither is a line that only sets a variable.
      if (/^\t/.test(line)) { out.push({ text: line.replace(/^\t+/, ''), line: i + 1 }); return; }
      if (/^\s*[A-Za-z_][A-Za-z0-9_]*\s*[:?+]?=/.test(line)) return;
      out.push({ text: line, line: i + 1 });
    });
    return out;
  }
  lines.forEach((line, i) => out.push({ text: line, line: i + 1 }));
  return out;
}

// 20.6.0: a devcontainer file is JSON, and the install happens in a command string inside
// it. The commands are read as commands, at the line the string is written on, because a
// finding that points at the top of a JSON file points at nothing.
function fromDevcontainer(file) {
  const found = [];
  let text;
  try { text = readFile(file); } catch (err) { return found; }
  let doc;
  try { doc = JSON.parse(text); } catch (err) { return found; }
  const lines = text.split(/\r?\n/);
  const lineOf = (needle) => {
    for (let i = 0; i < lines.length; i++) if (lines[i].includes(needle)) return i + 1;
    return 1;
  };
  const commands = [];
  const collect = (value) => {
    if (typeof value === 'string') { commands.push(value); return; }
    if (Array.isArray(value)) { value.forEach(collect); return; }
    if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) {
        // Only the command fields: an image name or a feature id is not a command.
        if (/command$/i.test(key) || key === 'postCreateCommand' || key === 'postStartCommand') collect(inner);
      }
    }
  };
  collect(doc);
  for (const command of commands) {
    const line = lineOf(command.split('\n')[0]);
    for (const { re, ecosystem } of PROSE_MANAGERS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(command)) !== null) {
        const tokens = m[1].split(/\s+/).filter(Boolean);
        for (let t = 0; t < tokens.length; t++) {
          if (tokens[t].startsWith('-')) continue;
          if (t > 0 && tokens[t - 1].startsWith('-')) continue;
          const name = proseName(tokens[t], ecosystem);
          if (!name || NODE_BUILTINS.has(name)) continue;
          found.push({ name, ecosystem, file, line, source: 'devcontainer' });
        }
      }
    }
  }
  return found;
}

function fromProse(file) {
  const found = [];
  const text = readFile(file);
  if (!text) return found;
  const lines = commandLines(file, text);
  lines.forEach(({ text: line, line: number }) => {
    for (const { re, ecosystem } of PROSE_MANAGERS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(line)) !== null) {
        const tokens = m[1].split(/\s+/).filter(Boolean);
        for (let t = 0; t < tokens.length; t++) {
          // The word after a flag is the flag's argument, not a package.
          if (tokens[t].startsWith('-')) continue;
          const name = proseName(tokens[t], ecosystem);
          if (!name) continue;
          if (NODE_BUILTINS.has(name)) continue;
          if (t > 0 && tokens[t - 1].startsWith('-')) continue;
          found.push({ name, ecosystem, file, line: number, source: 'prose' });
        }
      }
    }
  });
  return found;
}

// 20.4.0: a Dockerfile is where a build pins a name no manifest mentions. An install line in
// a RUN is a location for the same names the rest of the scan judges; a FROM is an image
// reference, which is its own kind and not a package to look up on npm or PyPI; and an apt,
// apk or yum name is left alone, because it belongs to a namespace this tool does not check
// and calling it a typo would be checking the wrong registry.
const DOCKER_SYSTEM_MANAGERS = /\b(?:apt-get|apt|apk|yum|dnf|zypper|pacman|brew|choco|scoop)\s+(?:-\S+\s+)*(?:install|add)\b/;

function fromDockerfile(file) {
  const found = [];
  const images = [];
  const text = readFile(file);
  if (!text) return { found, images };
  const lines = text.split('\n');
  let continued = '';
  let startedAt = 0;
  lines.forEach((raw, i) => {
    const line = continued ? continued + ' ' + raw.trim() : raw;
    if (/\\\s*$/.test(line)) {
      if (!continued) startedAt = i + 1;
      continued = line.replace(/\\\s*$/, '');
      return;
    }
    continued = '';
    const number = startedAt || i + 1;
    startedAt = 0;
    if (/^\s*#/.test(line)) return;
    const from = /^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)/i.exec(line);
    if (from) {
      images.push({ name: from[1], file, line: number });
      return;
    }
    if (!/^\s*RUN\b/i.test(line)) return;
    // A system package manager's arguments are not names this tool can judge.
    const runBody = line.replace(/^\s*RUN\b/i, ' ');
    for (const { re, ecosystem } of PROSE_MANAGERS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(runBody)) !== null) {
        const tokens = m[1].split(/\s+/).filter(Boolean);
        for (let t = 0; t < tokens.length; t++) {
          if (tokens[t].startsWith('-')) continue;
          if (t > 0 && tokens[t - 1].startsWith('-')) continue;
          const name = proseName(tokens[t], ecosystem);
          if (!name || NODE_BUILTINS.has(name)) continue;
          found.push({ name, ecosystem, file, line: number, source: 'dockerfile' });
        }
      }
    }
    if (DOCKER_SYSTEM_MANAGERS.test(runBody)) {
      // Nothing to add: the line was read, and its names are not this tool's to judge. The
      // count is kept so a report can say how many lines were left alone.
      found.systemLines = (found.systemLines || 0) + 1;
    }
  });
  return { found, images };
}

function tsconfigAliases(files) {
  const prefixes = new Set();
  for (const file of files) {
    const base = path.basename(file);
    if (base !== 'tsconfig.json' && base !== 'jsconfig.json') continue;
    let doc;
    try { doc = JSON.parse(readFile(file).replace(/\/\/.*$/gm, '')); } catch (e) { continue; }
    const options = (doc && doc.compilerOptions) || {};
    for (const key of Object.keys(options.paths || {})) {
      const prefix = String(key).replace(/\/\*$/, '').replace(/\*$/, '').replace(/\/$/, '');
      if (prefix) prefixes.add(prefix);
    }
  }
  return prefixes;
}

function isAliasedSpecifier(name, prefixes) {
  for (const prefix of prefixes) {
    if (name === prefix || name.startsWith(prefix + '/')) return true;
    // A one-letter prefix like "@" would swallow every scope, so it only counts
    // when the whole specifier is a file under it.
    if (prefix === '@' || prefix === '~') continue;
  }
  return false;
}

function fromJavaScript(file, prefixes = new Set()) {
  const found = [];
  const lines = stripJsComments(readFile(file)).split(/\r?\n/);
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
    for (const { pattern } of JS_PATTERNS) {
      pattern.lastIndex = 0;
      let m;
      while ((m = pattern.exec(line)) !== null) {
        const name = packageNameFromSpecifier(m[1]);
        if (!name || NODE_BUILTINS.has(name)) continue;
        if (!SPECIFIER_SHAPE.test(name)) continue;
        if (isAliasedSpecifier(name, prefixes)) continue;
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
  const add = (name, entry) => {
    if (!name || seen.has(name)) return;
    seen.add(name);
    // 10.8.0: an entry with no integrity and no resolved was not written by the
    // package manager. It is evidence about the lock file, not proof of anything
    // worse, and the finding says exactly that.
    const bare = entry && typeof entry === 'object' && !entry.link && !entry.integrity && !entry.resolved;
    // 23.0.0: what the lock resolves this name to, kept apart from the manifest's pin. A lock
    // entry is not the version to check - the manifest is - but it is the version that would
    // be installed, and a lock below the manifest is a downgrade worth naming.
    found.push({ name, ecosystem: 'npm', file, line: lockLineIndex(lines, name), source: 'lock',
      lockedVersion: entry && typeof entry === 'object' && entry.version ? String(entry.version) : null,
      noIntegrity: Boolean(bare) });
  };
  // v2 and v3: a flat map of install paths.
  if (doc.packages && typeof doc.packages === 'object') {
    for (const key of Object.keys(doc.packages)) {
      const at = key.lastIndexOf('node_modules/');
      const name = at >= 0 ? key.slice(at + 'node_modules/'.length) : key;
      if (!name) continue;
      add(name, doc.packages[key]);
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

// 10.6.0: bun writes two lockfiles. The text one is a JSON5-ish document that
// names every package it resolved; the binary one is not a lock with no entries,
// and reading it as one would make every name in the project read as unverified
// with no explanation. The binary format is refused by name instead.
function fromBunLock(file) {
  const found = [];
  const text = readFile(file);
  if (!text) return found;
  const lines = text.split(/\r?\n/);
  const seen = new Set();
  lines.forEach((line, i) => {
    // "name": ["name@1.2.3", ...] and the older "name@1.2.3" strings both appear.
    const quoted = line.match(/^\s*"((?:@[^"/]+\/)?[^"]+)":\s*\[/);
    const target = quoted ? quoted[1] : null;
    if (target && !seen.has(target)) {
      seen.add(target);
      found.push({ name: target, ecosystem: 'npm', file, line: i + 1, source: 'lock' });
    }
  });
  return found;
}

function isBinaryLock(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(8);
    const read = fs.readSync(fd, buf, 0, 8, 0);
    fs.closeSync(fd);
    if (read === 0) return false;
    // A text lock starts with "{" or whitespace; a binary one does not, and
    // bun's starts with its own magic.
    return !/^[\s{]/.test(buf.slice(0, read).toString('utf8'));
  } catch (e) { return false; }
}

function fromYarnLock(file) {
  const found = [];
  const lines = readLines(file);
  // A yarn entry is a header line and its indented fields, so the block is read
  // whole: the header names the packages, the fields say whether it was resolved.
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || /^\s/.test(line) || !line.trim().endsWith(':')) continue;
    let end = i + 1;
    const body = [];
    while (end < lines.length && (/^\s/.test(lines[end]) || !lines[end].trim())) { body.push(lines[end]); end++; }
    const resolved = body.some((l) => /^\s+(resolved|integrity):/.test(l));
    for (const spec of line.trim().slice(0, -1).split(',')) {
      const name = nameFromYarnSpec(spec);
      if (name) found.push({ name, ecosystem: 'npm', file, line: i + 1, source: 'lock', noIntegrity: !resolved });
    }
    i = end - 1;
  }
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

function fromPyproject(file, skipped = []) {
  const found = [];
  // A name the source table points somewhere is not a registry name, whatever the
  // dependency list says about its version.
  const sourced = new Map();
  const lines = readLines(file);
  let section = '';
  let inArray = false;
  lines.forEach((line, i) => {
    const head = line.match(/^\s*\[([^\]]+)\]/);
    if (head) { section = head[1].trim(); inArray = false; return; }
    // 10.9.0: [tool.uv.sources] says where a package comes from. A git or path
    // source is not a registry name, and looking it up is a 404 for a package
    // that resolves perfectly well.
    if (section === 'tool.uv.sources') {
      const source = line.match(/^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/);
      if (source) {
        const kind = /git\s*=/.test(line) ? 'git source' : /path\s*=/.test(line) ? 'local path'
          : /url\s*=/.test(line) ? 'url' : null;
        if (kind) { sourced.set(source[1], kind); skipped.push(skippedEntry(source[1], file, i + 1, kind)); }
      }
      return;
    }
    // Only dependency lists. A classifier such as "Programming Language :: Python"
    // is not a package, and this is the line that used to read it as one.
    const poetry = /^tool\.poetry\.(group\.[^.]+\.)?(dev-)?dependencies$/.test(section);
    const depSection = poetry || section === 'project' || section === 'project.optional-dependencies';
    // In [project] only the dependencies array counts; the classifiers array is
    // full of prose. In the other dependency sections, any array counts.
    const opensArray = section === 'project'
      ? /^\s*dependencies\s*=\s*\[/.test(line)
      : /^\s*[A-Za-z0-9_-]+\s*=\s*\[/.test(line);
    if (depSection && opensArray) inArray = true;
    const isDepArray = inArray && depSection;
    if (isDepArray) {
      const m = line.match(/["']([A-Za-z0-9][A-Za-z0-9._-]*)([^"']*)["']/);
      if (m) {
        found.push({
          name: m[1], ecosystem: 'pypi', file, line: i + 1, source: 'manifest',
          version: exactPy(m[2]),
          spec: m[2].trim() || null
        });
      }
      if (/\]/.test(line)) inArray = false;
      return;
    }
    if (/^tool\.poetry\.(group\.[^.]+\.)?dependencies$/.test(section) || section === 'tool.poetry.dependencies') {
      const m = line.match(/^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=\s*(.+)$/);
      if (m && m[1].toLowerCase() !== 'python') {
        // { git = "...", path = "..." } is a source, not a version.
        if (/\b(git|path|url)\s*=/.test(m[2])) {
          skipped.push(skippedEntry(m[1], file, i + 1, /git\s*=/.test(m[2]) ? 'git source' : /path\s*=/.test(m[2]) ? 'local path' : 'url'));
          return;
        }
        const quoted = m[2].trim().match(/^["']([^"']+)["']/);
        found.push({
          name: m[1], ecosystem: 'pypi', file, line: i + 1, source: 'manifest',
          version: quoted ? exactBare(quoted[1]) : null,
          spec: quoted ? quoted[1] : null
        });
      }
    }
  });
  // The dependency list is read before the source table, so the filter runs last.
  return found.filter((item) => !sourced.has(item.name));
}

function fromPipfile(file) {
  const found = [];
  const lines = readLines(file);
  let section = '';
  lines.forEach((line, i) => {
    const head = line.match(/^\s*\[([^\]]+)\]/);
    if (head) { section = head[1].trim(); return; }
    if (section !== 'packages' && section !== 'dev-packages') return;
    const m = line.match(/^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=\s*(.+)$/);
    if (!m) return;
    const quoted = m[2].trim().match(/^["']([^"']+)["']/);
    found.push({
      name: m[1], ecosystem: 'pypi', file, line: i + 1, source: 'manifest',
      version: quoted ? exactPy(quoted[1]) : null,
      spec: quoted ? quoted[1] : null
    });
  });
  return found;
}


// ---- Cargo and Go ----

// setup.cfg and setup.py are how a lot of Python is still packaged. The names
// there are installed exactly like a requirement line, so they are read the same
// way. setup.py is read as text and never executed: a name built in a loop or
// from a variable is not something a text scan can honestly claim to see.
function fromSetupCfg(file) {
  const found = [];
  const lines = readLines(file);
  let section = '';
  let collecting = false;
  lines.forEach((line, i) => {
    const head = line.match(/^\[([^\]]+)\]/);
    if (head) { section = head[1].trim(); collecting = false; return; }
    if (section !== 'options' && section !== 'options.extras_require') return;
    const inline = line.match(/^install_requires\s*=\s*(.*)$/);
    if (inline) { collecting = true; if (inline[1].trim()) addReq(inline[1]); return; }
    if (section === 'options.extras_require') {
      // Every key in this section is a list of requirements.
      const keyed = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.*)$/);
      if (keyed) { collecting = true; if (keyed[2].trim()) addReq(keyed[2]); return; }
    }
    if (collecting) {
      if (/^\s*$/.test(line)) { collecting = false; return; }
      if (/^[A-Za-z0-9_.-]+\s*=/.test(line) && !/^\s/.test(line)) { collecting = false; return; }
      addReq(line);
    }
  });
  function addReq(text) {
    for (const piece of String(text).split(',')) {
      const m = piece.trim().match(/^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*(.*)$/);
      if (!m) continue;
      if (/^(python|python_version)$/i.test(m[1])) continue;
      const spec = (m[3] || '').trim();
      const line = lines.findIndex((l) => l.includes(m[1])) + 1;
      found.push({
        name: m[1], ecosystem: 'pypi', file, line: line || null, source: 'setup.cfg',
        version: exactPy(spec), spec: spec || null
      });
    }
  }
  return found;
}

function fromSetupPy(file) {
  const found = [];
  const lines = readLines(file);
  const text = lines.join('\n');
  // Only the quoted requirement strings inside install_requires and
  // extras_require, so a description or a URL in the same file is not a package.
  const blocks = [];
  for (const field of ['install_requires', 'extras_require', 'tests_require']) {
    let from = text.indexOf(field);
    while (from !== -1) {
      const open = text.indexOf('[', from);
      const openBrace = text.indexOf('{', from);
      const start = open === -1 ? openBrace : (openBrace === -1 ? open : Math.min(open, openBrace));
      if (start === -1) break;
      const closeChar = text[start] === '[' ? ']' : '}';
      let depth = 0;
      let end = start;
      for (; end < text.length; end++) {
        if (text[end] === text[start]) depth++;
        else if (text[end] === closeChar) { depth--; if (!depth) break; }
      }
      blocks.push({ body: text.slice(start, end + 1), offset: start });
      from = text.indexOf(field, from + field.length);
    }
  }
  for (const block of blocks) {
    const re = /["']([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*([^"']*)["'](\s*:)?/g;
    let m;
    while ((m = re.exec(block.body)) !== null) {
      const spec = (m[3] || '').trim();
      // A quoted key in extras_require is not a package, and a sentence in the
      // same file is not one either: only a requirement shape counts.
      if (m[4]) continue;
      if (spec && !/^[<>=!~^]/.test(spec)) continue;
      const absolute = block.offset + m.index;
      const line = text.slice(0, absolute).split('\n').length;
      found.push({
        name: m[1], ecosystem: 'pypi', file, line, source: 'setup.py',
        version: exactPy(spec), spec: spec || null
      });
    }
  }
  return found;
}


// NuGet. A project file names packages in <PackageReference Include="Name" Version="x" />
// (the version as an attribute or a child element), an old packages.config names them
// as <package id="Name" version="x" />, and central package management moves every
// version into Directory.Packages.props, where the reference carries no version at
// all. A reference marked PrivateAssets="all" is build-time only, the same as a dev
// dependency. NuGet ids are case-insensitive, so a name is lowercased for lookup and
// kept as written for the report.
const NUGET_DEV_ASSETS = /^(all|compile;\s*runtime|runtime;\s*compile)$/i;

function nugetId(raw) {
  const id = String(raw || '').trim();
  if (!id || id.includes('$(') || id.includes('@') || id.includes('*')) return null;
  return id;
}

// 11.1.0: Dart and Flutter. pubspec.yaml names its dependencies under a few
// keys, and pubspec.lock records what was actually resolved. Both are read with
// the same small YAML reader the rest of this file uses: line by line, key by
// key, and a line it does not understand is skipped rather than guessed at.
// 11.2.0: Elixir. mix.lock is Erlang term syntax, which is not JSON and not YAML,
// so the reader takes the documented subset it needs: a map of name => {:hex,
// :name, "version", ...}. An entry whose source is :git or :path is a place and is
// classified as one. A lock with no recognisable entries at all is refused rather
// than read as empty, because an empty lock makes every name look unverified.
// 11.3.0: Swift Package Manager. Package.resolved pins a package by repository,
// not by a name a registry holds, so the URL travels with the finding: it is what
// the lookup asks about. Two shapes exist, and both are read.
// 11.4.0: CocoaPods. Podfile.lock lists what was installed under PODS:, one
// indented entry per pod, sometimes with a subspec (`Firebase/Core`) and sometimes
// with a version in brackets. The name before the slash is the pod.
// 11.5.0: Hackage and Stack. stack.yaml.lock records what was resolved, in YAML
// with the name on its own line and the version beside it. The reader takes the
// name and the version and ignores the rest of the entry, which is what the
// blueprint asked for: the lock is not a manifest and nothing here is guessed.
// 11.6.0: Julia. Manifest.toml keys a package by its UUID as well as its name,
// and the UUID is what actually identifies the package. Both travel with the
// finding so the two ways a package can be wrong stay apart.
// 11.7.0: conda. environment.yml lists conda packages, and a `pip:` sub-list names
// PyPI packages. The two are read as what they are: a conda name is checked
// against anaconda.org, a pip name against PyPI, and neither is ever compared with
// the other.
// 11.8.0: R. renv.lock records where each package came from. Only the ones that
// came from a repository are CRAN names; a GitHub, Bioconductor or local source is
// a different place and is classified as one.
function fromRenvLock(file) {
  const found = [];
  const skipped = [];
  let doc;
  try { doc = JSON.parse(readFile(file)); } catch (e) { return found; }
  const packages = doc && doc.Packages && typeof doc.Packages === 'object' ? doc.Packages : {};
  const lines = readLines(file);
  const lineOf = (needle) => {
    for (let i = 0; i < lines.length; i++) if (lines[i].includes('"' + needle + '"')) return i + 1;
    return null;
  };
  for (const [key, entry] of Object.entries(packages)) {
    const name = (entry && entry.Package) || key;
    const source = String((entry && entry.Source) || 'Repository');
    if (!/^(Repository|CRAN)$/i.test(source)) {
      skipped.push({ name, file, line: lineOf(key), why: source.toLowerCase() + ' source' });
      continue;
    }
    found.push({ name, ecosystem: 'cran', file, line: lineOf(key), source: 'lock', kind: 'lock',
      version: (entry && entry.Version) || null });
  }
  return { found, skipped };
}

function fromEnvironmentYml(file) {
  const found = [];
  const lines = readLines(file);
  let inDeps = false;
  let inPip = false;
  lines.forEach((line, i) => {
    if (/^dependencies:\s*$/.test(line)) { inDeps = true; return; }
    if (/^[A-Za-z]/.test(line) && !/^dependencies:/.test(line)) { inDeps = false; inPip = false; return; }
    if (!inDeps) return;
    if (/^\s*-\s*pip:\s*$/.test(line)) { inPip = true; return; }
    const item = line.match(/^\s*-\s*([A-Za-z0-9][A-Za-z0-9._-]*)(?:[=<>!~\s]([^#]*))?/);
    if (!item) return;
    const name = item[1];
    // `- conda-forge::numpy` and `- pip` are not names in either namespace.
    if (name === 'pip' || name === 'python') return;
    if (inPip || /^\s{4,}-\s/.test(line)) {
      found.push({ name, ecosystem: 'pypi', file, line: i + 1, source: 'manifest', kind: 'pip', version: null, spec: null });
      return;
    }
    const version = item[2] ? item[2].trim().replace(/^=\s*/, '') : null;
    found.push({ name, ecosystem: 'conda', file, line: i + 1, source: 'manifest', kind: 'dependencies',
      version: version && /^[0-9]/.test(version) ? version : null, spec: version });
  });
  return found;
}

function fromJuliaManifest(file) {
  const found = [];
  const lines = readLines(file);
  let current = null;
  lines.forEach((line, i) => {
    const head = line.match(/^\[\[deps\.([A-Za-z0-9_]+)\]\]\s*$/);
    if (head) {
      current = { name: head[1], uuid: null, version: null, line: i + 1 };
      found.push(current);
      return;
    }
    if (/^\[/.test(line)) { current = null; return; }
    if (!current) return;
    const uuid = line.match(/^\s*uuid\s*=\s*"([^"]+)"/);
    if (uuid) { current.uuid = uuid[1]; return; }
    const version = line.match(/^\s*version\s*=\s*"([^"]+)"/);
    if (version) current.version = version[1];
  });
  return found.map((entry) => ({
    name: entry.name, ecosystem: 'julia', file, line: entry.line, source: 'lock', kind: 'lock',
    uuid: entry.uuid, version: entry.version, spec: null
  }));
}

function fromStackLock(file) {
  const found = [];
  const lines = readLines(file);
  let pending = null;
  lines.forEach((line, i) => {
    // `hackage: aeson-2.1.2.1@sha256:...` or a `name:` / `version:` pair: both
    // shapes appear, and both name the same thing.
    const inline = line.match(/hackage:\s*"?([A-Za-z][A-Za-z0-9-]*)-([0-9][0-9A-Za-z.+-]*?)["@,\s]*$/);
    if (inline) {
      found.push({ name: inline[1], ecosystem: 'hackage', file, line: i + 1, source: 'lock', kind: 'lock', version: inline[2] });
      return;
    }
    const named = line.match(/^\s*-?\s*name:\s*"?([A-Za-z0-9_.-]+)"?/);
    if (named) { pending = named[1]; return; }
    const version = line.match(/^\s*version:\s*"?([0-9][^"\s]*)"?/);
    if (version && pending) {
      found.push({ name: pending, ecosystem: 'hackage', file, line: i + 1, source: 'lock', kind: 'lock', version: version[1] });
      pending = null;
    }
  });
  return found;
}

// The packages a stack.yaml or a cabal file asks for, so a name that never reached
// a lock is still read.
function fromCabalDeps(file) {
  const found = [];
  const lines = readLines(file);
  lines.forEach((line, i) => {
    const m = line.match(/^\s*(?:-\s*)?([a-z][a-z0-9-]*)\s*(?:>=|==|\^>=|>|<)?\s*[0-9]/);
    if (!m) return;
    found.push({ name: m[1], ecosystem: 'hackage', file, line: i + 1, source: 'manifest', kind: 'dependencies', version: null, spec: null });
  });
  return found;
}

function fromPodfileLock(file) {
  const found = [];
  const lines = readLines(file);
  let inPods = false;
  lines.forEach((line, i) => {
    if (/^PODS:\s*$/.test(line)) { inPods = true; return; }
    if (inPods && /^[A-Z]/.test(line) && !/^PODS:/.test(line)) { inPods = false; return; }
    if (!inPods) return;
    const entry = line.match(/^\s+-\s+"?([A-Za-z0-9_.+-]+)(?:\/[^"\s]+)?"?(?:\s+\(([^)]+)\))?/);
    if (!entry) return;
    const name = entry[1];
    const version = entry[2] && /^[0-9]/.test(entry[2]) ? entry[2].split(' ')[0] : null;
    found.push({ name, ecosystem: 'cocoapods', file, line: i + 1, source: 'lock', kind: 'lock', version, spec: null });
  });
  return found;
}

function fromPackageResolved(file) {
  const found = [];
  let doc;
  try { doc = JSON.parse(readFile(file)); } catch (e) { return found; }
  const pins = Array.isArray(doc.pins) ? doc.pins
    : doc.object && Array.isArray(doc.object.pins) ? doc.object.pins
    : [];
  const lines = readLines(file);
  const lineOf = (needle) => {
    for (let i = 0; i < lines.length; i++) if (lines[i].includes(needle)) return i + 1;
    return null;
  };
  for (const pin of pins) {
    const location = pin.location || pin.repositoryURL || null;
    const identity = pin.identity || pin.package || (location ? location.split('/').pop().replace(/\.git$/, '') : null);
    if (!identity) continue;
    const state = pin.state || {};
    found.push({
      name: identity, ecosystem: 'swift', file, line: lineOf(identity), source: 'lock', kind: 'lock',
      location, version: state.version || null, spec: state.version || null
    });
  }
  return found;
}

function fromMixLock(file) {
  const found = [];
  const text = readFile(file);
  if (!text) return found;
  const lines = text.split(/\r?\n/);
  let entries = 0;
  let recognised = 0;
  lines.forEach((line, i) => {
    const entry = line.match(/^\s*"([A-Za-z0-9_]+)"\s*=>\s*\{:(\w+)/);
    if (!entry) return;
    entries++;
    const [, name, source] = entry;
    if (source !== 'hex') return;             // a git or path dependency
    recognised++;
    const version = line.match(/\{:(?:hex|git|path),\s*:[A-Za-z0-9_]+,\s*"([^"]+)"/);
    found.push({ name, ecosystem: 'hex', file, line: i + 1, source: 'lock', kind: 'lock',
      version: version ? version[1] : null });
  });
  return { found, entries, recognised };
}

// The dependencies a mix.exs declares, in the shape `{:name, "~> 1.15"}` or
// `{:name, "~> 1.15", only: :test}`.
function fromMixExs(file) {
  const found = [];
  const lines = readLines(file);
  lines.forEach((line, i) => {
    const m = line.match(/\{:([A-Za-z0-9_]+),\s*"([^"]+)"/);
    if (!m) return;
    found.push({ name: m[1], ecosystem: 'hex', file, line: i + 1, source: 'manifest', kind: 'dependencies',
      dev: /only:\s*:test/.test(line), version: null, spec: m[2] });
  });
  return found;
}

function fromPubspec(file) {
  const found = [];
  const lines = readLines(file);
  let section = null;
  let inDev = false;
  lines.forEach((line, i) => {
    if (/^\s*#/.test(line) || !line.trim()) return;
    const head = line.match(/^([A-Za-z_][A-Za-z0-9_]*):\s*$/);
    if (head) { section = head[1]; inDev = false; return; }
    // `dev_dependencies:` is Dart's devDependencies.
    if (/^dev_dependencies:\s*$/.test(line)) { section = 'dependencies'; inDev = true; return; }
    if (section !== 'dependencies' && section !== 'dependencies_dev') return;
    const dep = line.match(/^  ([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/);
    if (!dep) return;
    const name = dep[1];
    if (name === 'flutter' || name === 'sdk') return;
    const rest = (dep[2] || '').trim();
    // A path, git or hosted-elsewhere dependency is a place, not a pub.dev name.
    if (/^(path|git|hosted):/.test(rest)) return;
    // The long form puts the source on the lines under the name:
    //   local_thing:
    //     path: ../local
    if (!rest) {
      for (let j = i + 1; j < lines.length; j++) {
        if (/^  [A-Za-z_]/.test(lines[j])) break;         // the next dependency
        if (/^\s+(path|git|hosted|sdk):/.test(lines[j])) return;
      }
    }
    const version = rest.match(/^["']?\^?([0-9][^"']*)["']?$/);
    found.push({ name, ecosystem: 'pub', file, line: i + 1, source: 'manifest', kind: inDev ? 'dev_dependencies' : 'dependencies',
      dev: inDev, version: version ? version[1] : null, spec: rest || null });
  });
  return found;
}

function fromPubspecLock(file) {
  const found = [];
  const lines = readLines(file);
  let inPackages = false;
  let current = null;
  lines.forEach((line, i) => {
    if (/^packages:\s*$/.test(line)) { inPackages = true; return; }
    if (!inPackages) return;
    if (/^\S/.test(line) && !/^packages:/.test(line)) { inPackages = false; return; }
    const name = line.match(/^  ([A-Za-z_][A-Za-z0-9_]*):\s*$/);
    if (name) {
      current = { name: name[1], ecosystem: 'pub', file, line: i + 1, source: 'lock', kind: 'lock' };
      found.push(current);
      return;
    }
    const version = line.match(/^    version:\s*["']?([^"'\s]+)["']?/);
    if (version && current && !current.version) current.version = version[1];
  });
  return found;
}

function fromCsproj(file) {
  const found = [];
  const text = (() => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { return ''; } })();
  if (!text) return found;
  const lines = text.split('\n');
  const lineOf = (needle) => {
    const idx = lines.findIndex((l) => l.includes(needle));
    return idx === -1 ? null : idx + 1;
  };
  for (const block of text.split(/<PackageReference\b/i).slice(1)) {
    const head = block.split('>')[0];
    const body = block.split(/<\/PackageReference>/i)[0];
    const id = nugetId((/\bInclude\s*=\s*"([^"]+)"/i.exec(head) || [])[1]);
    if (!id) continue;
    const version = (/\bVersion\s*=\s*"([^"]+)"/i.exec(head) || [])[1] ||
      (/<Version>([^<]+)<\/Version>/i.exec(body) || [])[1] || null;
    const privateAssets = (/\bPrivateAssets\s*=\s*"([^"]+)"/i.exec(head) || [])[1] || null;
    found.push({
      name: id, ecosystem: 'nuget', file, line: lineOf(id), source: 'csproj',
      dev: Boolean(privateAssets && NUGET_DEV_ASSETS.test(privateAssets.trim())),
      version: version && !version.includes('$') ? version.trim() : null, spec: null
    });
  }
  return found;
}

// packages.lock.json is the resolved graph: every package the build will restore,
// direct and transitive. A "Project" entry is a local project reference, not a
// package. The resolved version is not claimed as a pin: it came from the registry
// by definition, so the name is the question the lock file answers.
function fromPackagesLock(file) {
  const found = [];
  let doc = null;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return found; }
  const deps = doc && doc.dependencies;
  if (!deps || typeof deps !== 'object' || Array.isArray(deps)) return found;
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split('\n'); } catch (e) { lines = []; }
  const seen = new Set();
  for (const framework of Object.keys(deps)) {
    const group = deps[framework];
    if (!group || typeof group !== 'object') continue;
    for (const [name, meta] of Object.entries(group)) {
      const id = nugetId(name);
      if (!id || seen.has(id.toLowerCase())) continue;
      const type = String((meta && meta.type) || '').toLowerCase();
      if (type === 'project') continue;
      seen.add(id.toLowerCase());
      const line = lines.findIndex((l) => l.includes('"' + name + '"'));
      found.push({ name: id, ecosystem: 'nuget', file, line: line === -1 ? null : line + 1,
        source: 'packages.lock', dev: false, version: null, spec: null });
    }
  }
  return found;
}

// packages.config is the old form: one <package> per line, id and version as
// attributes. There is no dev flag and no condition on it.
function fromPackagesConfig(file) {
  const found = [];
  const text = (() => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { return ''; } })();
  if (!text) return found;
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    if (!/<package\b/i.test(line)) return;
    const id = nugetId((/\bid\s*=\s*"([^"]+)"/i.exec(line) || [])[1]);
    if (!id) return;
    const version = (/\bversion\s*=\s*"([^"]+)"/i.exec(line) || [])[1] || null;
    found.push({ name: id, ecosystem: 'nuget', file, line: i + 1, source: 'packages.config',
      dev: false, version: version && !version.includes('$') ? version : null, spec: null });
  });
  return found;
}

// Ruby. A Gemfile names gems, a Gemfile.lock lists what was resolved, and a
// gemspec declares what the gem itself needs. A gem with a path: or git: is not
// on rubygems.org by design, so it is not a name to check.
const GEM_SPEC_LOCAL = /\b(path|git|github|branch|ref|tag)\s*:/;


// PHP. A composer.json names vendor/package pairs; a composer.lock lists what was
// resolved. Platform requirements - php, ext-*, lib-*, composer-* - are not
// packages on packagist, so they are not names to check.
// The whole name must be a platform requirement: "php" is one, "phpunit/phpunit"
// is a package, and a prefix match would have swallowed it.
const COMPOSER_PLATFORM = /^(php|hhvm|composer|composer-plugin-api|composer-runtime-api|ext-[a-z0-9_-]+|lib-[a-z0-9_-]+)$/i;


// Maven. A pom names dependencies as groupId/artifactId pairs, and the same pair
// can appear in dependencyManagement (a version pin, not an install) and in the
// parent block (a real artifact this build inherits from). A dependency in the
// system scope is a jar on the machine, not an artifact from a repository.
function mavenCoordinate(groupId, artifactId) {
  if (!groupId || !artifactId) return null;
  const g = String(groupId).trim();
  const a = String(artifactId).trim();
  if (!g || !a || g.includes('${') || a.includes('${')) return null;
  return g + ':' + a;
}

function fromPom(file) {
  const found = [];
  const text = (() => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { return ''; } })();
  if (!text) return found;
  const lines = text.split('\n');
  const lineOf = (needle) => {
    const idx = lines.findIndex((l) => l.includes(needle));
    return idx === -1 ? null : idx + 1;
  };
  // Each <dependency> block is read on its own, so a groupId from one block can
  // never be paired with an artifactId from the next.
  const blocks = text.split(/<dependency>/).slice(1);
  for (const block of blocks) {
    const body = block.split('</dependency>')[0];
    const group = (/<groupId>([^<]+)<\/groupId>/.exec(body) || [])[1];
    const artifact = (/<artifactId>([^<]+)<\/artifactId>/.exec(body) || [])[1];
    const scope = (/<scope>([^<]+)<\/scope>/.exec(body) || [])[1];
    const version = (/<version>([^<]+)<\/version>/.exec(body) || [])[1];
    if (scope && scope.trim() === 'system') continue;
    const name = mavenCoordinate(group, artifact);
    if (!name) continue;
    const line = lineOf(artifact.trim());
    found.push({ name, ecosystem: 'maven', file, line, source: 'pom',
      dev: Boolean(scope && /^(test|provided)$/.test(scope.trim())),
      version: version && !version.includes('${') ? version.trim() : null, spec: null });
  }
  // The parent is an artifact too: a made-up parent breaks the build before any
  // dependency is resolved.
  const parent = (/<parent>([\s\S]*?)<\/parent>/.exec(text) || [])[1];
  if (parent) {
    const group = (/<groupId>([^<]+)<\/groupId>/.exec(parent) || [])[1];
    const artifact = (/<artifactId>([^<]+)<\/artifactId>/.exec(parent) || [])[1];
    const name = mavenCoordinate(group, artifact);
    if (name) found.push({ name, ecosystem: 'maven', file, line: lineOf(artifact.trim()), source: 'parent', version: null, spec: null });
  }
  return found;
}


// Gradle. A build file names coordinates as "group:artifact:version" strings, in
// Groovy's space form and Kotlin's call form. A version catalog does the same from
// a TOML file. A coordinate with a variable in it is not a name this tool can read,
// and it is not guessed at.
const GRADLE_CONFIGS = new Set(['implementation', 'api', 'compileOnly', 'compileOnlyApi', 'runtimeOnly',
  'testImplementation', 'testCompileOnly', 'testRuntimeOnly', 'annotationProcessor', 'kapt', 'ksp',
  'classpath', 'developmentOnly', 'implementationOnly']);

function gradleCoordinate(text) {
  const parts = String(text).trim().split(':');
  if (parts.length < 2) return null;
  const [group, artifact] = parts;
  if (!group || !artifact || group.includes('$') || artifact.includes('$')) return null;
  return { name: group + ':' + artifact, version: parts[2] && !parts[2].includes('$') ? parts[2] : null };
}

function fromGradle(file) {
  const found = [];
  const lines = readLines(file);
  lines.forEach((raw, i) => {
    const line = raw.split('//')[0];
    // implementation "g:a:v"  |  implementation("g:a:v")  |  kapt("g:a:v") { ... }
    const m = /\b([A-Za-z][A-Za-z0-9]*)\s*\(?\s*['"]([^'"\s]+)['"]/.exec(line);
    if (m && GRADLE_CONFIGS.has(m[1])) {
      const coord = gradleCoordinate(m[2]);
      if (coord) {
        found.push({ name: coord.name, ecosystem: 'maven', file, line: i + 1, source: 'gradle',
          dev: /^(test|kapt|ksp|annotationProcessor)/.test(m[1]), version: coord.version, spec: null });
        return;
      }
    }
    // Groovy's map form: implementation group: 'g', name: 'a', version: 'v'
    const map = /\b([A-Za-z][A-Za-z0-9]*)\s+group\s*:\s*['"]([^'"]+)['"]\s*,\s*name\s*:\s*['"]([^'"]+)['"]/.exec(line);
    if (!map || !GRADLE_CONFIGS.has(map[1])) return;
    const version = /version\s*:\s*['"]([^'"]+)['"]/.exec(line);
    found.push({ name: map[2] + ':' + map[3], ecosystem: 'maven', file, line: i + 1, source: 'gradle',
      dev: /^(test|kapt|ksp|annotationProcessor)/.test(map[1]),
      version: version && !version[1].includes('$') ? version[1] : null, spec: null });
  });
  return found;
}

// gradle/libs.versions.toml: "module = group:artifact" with the version by
// reference, or the whole coordinate in one string.
function fromVersionCatalog(file) {
  const found = [];
  const lines = readLines(file);
  let inLibraries = false;
  lines.forEach((raw, i) => {
    const line = raw.split('#')[0].trim();
    if (/^\[/.test(line)) { inLibraries = line === '[libraries]'; return; }
    if (!inLibraries || !line) return;
    const module = /module\s*=\s*['"]([^'"]+)['"]/.exec(line);
    const whole = /=\s*['"]([A-Za-z0-9._-]+:[A-Za-z0-9._-]+(?::[^'"]+)?)['"]/.exec(line);
    const coord = gradleCoordinate((module || whole || [])[1] || '');
    if (!coord) return;
    found.push({ name: coord.name, ecosystem: 'maven', file, line: i + 1, source: 'catalog',
      dev: false, version: coord.version, spec: null });
  });
  return found;
}

function fromComposerJson(file) {
  const found = [];
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return found; }
  const lines = readLines(file);
  const lineOf = (name) => {
    const needle = '"' + name + '"';
    const idx = lines.findIndex((l) => l.includes(needle));
    return idx === -1 ? null : idx + 1;
  };
  for (const field of ['require', 'require-dev']) {
    const deps = doc[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const [name, spec] of Object.entries(deps)) {
      if (COMPOSER_PLATFORM.test(name)) continue;
      found.push({ name, ecosystem: 'packagist', file, line: lineOf(name), source: 'manifest', kind: field,
        dev: field === 'require-dev', version: null, spec: typeof spec === 'string' ? spec : null });
    }
  }
  // 10.3.0: composer's `replace` is an override in everything but name: it says
  // this project provides that package, so nothing by that name is downloaded.
  if (doc.replace && typeof doc.replace === 'object') {
    for (const [name, spec] of Object.entries(doc.replace)) {
      found.push({ name, ecosystem: 'packagist', file, line: lineOf(name), source: 'replace', kind: 'replace',
        version: null, spec: typeof spec === 'string' ? spec : null, override: true });
    }
  }
  return found;
}

function fromComposerLock(file) {
  const found = [];
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return found; }
  const lines = readLines(file);
  for (const field of ['packages', 'packages-dev']) {
    for (const pkg of doc[field] || []) {
      if (!pkg || typeof pkg.name !== 'string') continue;
      const needle = '"name": "' + pkg.name + '"';
      const idx = lines.findIndex((l) => l.includes(needle));
      found.push({ name: pkg.name, ecosystem: 'packagist', file, line: idx === -1 ? null : idx + 1,
        source: 'lock', dev: field === 'packages-dev',
        version: pkg.version ? String(pkg.version).replace(/^v/, '') : null, spec: null });
    }
  }
  return found;
}

function fromGemfile(file) {
  const found = [];
  const lines = readLines(file);
  lines.forEach((raw, i) => {
    const line = raw.split('#')[0].trim();
    if (!line || !/^gem\s/.test(line)) return;
    const m = line.match(/^gem\s+['"]([^'"]+)['"](.*)$/);
    if (!m) return;
    const rest = m[2] || '';
    if (GEM_SPEC_LOCAL.test(rest)) return;
    // The first quoted string after the name is the version requirement, in
    // whatever shape Ruby wrote it: "~> 7.1", ">= 4.0", "1.2.3".
    const quoted = rest.match(/['"]([^'"]+)['"]/);
    const requirement = quoted ? quoted[1].trim() : null;
    const exact = requirement && /^\d+(\.\d+)*$/.test(requirement) ? requirement : null;
    found.push({ name: m[1], ecosystem: 'rubygems', file, line: i + 1, source: 'manifest',
      version: exact, spec: exact ? null : requirement });
  });
  return found;
}

// Gemfile.lock: only the GEM section's specs are registry gems. PATH and GIT
// sections are local or remote checkouts, and their names are not on rubygems.org.
function fromGemfileLock(file) {
  const found = [];
  const lines = readLines(file);
  let section = null;
  let inSpecs = false;
  lines.forEach((raw, i) => {
    if (/^[A-Z]+\s*$/.test(raw.trim())) { section = raw.trim(); inSpecs = false; return; }
    if (section !== 'GEM') return;
    if (/^\s{2}specs:\s*$/.test(raw)) { inSpecs = true; return; }
    if (!inSpecs) return;
    const m = raw.match(/^ {4}([A-Za-z0-9._-]+) \(([^)]+)\)\s*$/);
    if (!m) { if (/^ {4}\S/.test(raw)) return; inSpecs = raw.startsWith('    ') ? inSpecs : false; return; }
    found.push({ name: m[1], ecosystem: 'rubygems', file, line: i + 1, source: 'lock',
      version: m[2].split('-')[0] || null, spec: null });
  });
  return found;
}

function fromGemspec(file) {
  const found = [];
  const lines = readLines(file);
  lines.forEach((raw, i) => {
    const line = raw.split('#')[0];
    const m = line.match(/add_(runtime_|development_)?dependency\s*\(?\s*['"]([^'"]+)['"]/);
    if (!m) return;
    found.push({ name: m[2], ecosystem: 'rubygems', file, line: i + 1, source: 'gemspec',
      dev: m[1] === 'development_', version: null, spec: null });
  });
  return found;
}

function fromCargoToml(file) {
  const found = [];
  const lines = readLines(file);
  let section = '';
  lines.forEach((line, i) => {
    const head = line.match(/^\s*\[([^\]]+)\]/);
    if (head) {
      section = head[1].trim();
      // [dependencies.serde] is a dependency written as its own table.
      const table = section.match(/^(?:workspace\.|target\.[^.]+\.)?(?:dev-|build-)?dependencies\.([A-Za-z0-9_-]+)$/);
      if (table) found.push({ name: table[1], ecosystem: 'cargo', file, line: i + 1, source: 'manifest' });
      return;
    }
    const depSection = /^(workspace\.)?(dev-|build-)?dependencies$/.test(section) ||
      /^target\.[^.]+\.(dev-|build-)?dependencies$/.test(section);
    if (!depSection) return;
    const m = line.match(/^\s*([A-Za-z0-9_-]+)\s*=\s*(.+)$/);
    if (!m) return;
    // `serde = { package = "real-name" }` means the crate is real-name.
    const renamed = m[2].match(/package\s*=\s*["']([A-Za-z0-9_-]+)["']/);
    const inline = m[2].match(/version\s*=\s*["']([^"']+)["']/);
    const bare = m[2].trim().match(/^["']([^"']+)["']/);
    found.push({
      name: renamed ? renamed[1] : m[1], ecosystem: 'cargo', file, line: i + 1, source: 'manifest',
      version: inline ? exactCargo(inline[1]) : (bare ? exactCargo(bare[1]) : null),
      spec: inline ? inline[1] : (bare ? bare[1] : null)
    });
  });
  return found;
}

// The lockfiles that were still ignored. A locked version already came from a
// registry, so it is a name question only, exactly like the npm lockfiles.
function fromTomlLock(file, ecosystem) {
  // poetry.lock, uv.lock and Cargo.lock are all [[package]] blocks with a name
  // and a version. A block that points at a folder or at git is the project's own
  // code or someone's fork, not a name on a registry, so it is skipped; a Cargo
  // block counts only when it came from a registry.
  const found = [];
  const lines = readLines(file);
  let block = null;
  const flush = () => {
    if (!block) return;
    const body = block.lines.join('\n');
    const local = /(^|\s)(path|editable|directory|git)\s*=/.test(body) ||
      /type\s*=\s*["'](directory|path|file|git)["']/.test(body);
    const fromRegistry = /source\s*=\s*["']registry\+/.test(body);
    const usable = ecosystem === 'cargo' ? fromRegistry : !local;
    if (usable && block.name) {
      found.push({ name: block.name, ecosystem, file, line: block.line, source: 'lock' });
    }
    block = null;
  };
  lines.forEach((raw, i) => {
    const text = raw.trim();
    if (/^\[\[package\]\]$/.test(text)) { flush(); block = { name: null, line: null, lines: [] }; return; }
    if (!block) return;
    // [package.source] belongs to the block above it; any other table ends it.
    if (/^\[package\./.test(text)) return;
    if (/^\[/.test(text)) { flush(); return; }
    block.lines.push(text);
    const m = text.match(/^name\s*=\s*["']([^"']+)["']/);
    if (m) { block.name = m[1]; block.line = i + 1; }
  });
  flush();
  return found;
}

function fromPipfileLock(file) {
  const found = [];
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return found; }
  const lines = readLines(file);
  for (const section of ['default', 'develop']) {
    const deps = doc[section];
    if (!deps || typeof deps !== 'object') continue;
    for (const name of Object.keys(deps)) {
      const idx = lines.findIndex((l) => l.includes('"' + name + '"'));
      found.push({ name, ecosystem: 'pypi', file, line: idx === -1 ? null : idx + 1, source: 'lock' });
    }
  }
  return found;
}

function fromGoSum(file) {
  // One module, two lines: the module zip hash and the go.mod hash. The module
  // path is what gets fetched, so it is the name to check.
  const found = [];
  const seen = new Set();
  readLines(file).forEach((raw, i) => {
    const m = raw.trim().match(/^(\S+)\s+v\S+\s+(?:h1:|\/go\.mod)/);
    if (!m || seen.has(m[1])) return;
    seen.add(m[1]);
    found.push({ name: m[1], ecosystem: 'go', file, line: i + 1, source: 'lock' });
  });
  return found;
}

function fromGoMod(file) {
  const found = [];
  const lines = readLines(file);
  let inRequire = false;
  let inReplace = false;
  let mainModule = null;
  const replaced = new Set();
  // `replace old => new` means old is never fetched. A replacement that names a
  // module path is what gets downloaded, so that is the name worth checking; a
  // replacement that names a folder is the project's own code.
  const addReplace = (text, line) => {
    const m = text.match(/^replace\s+(\S+)(?:\s+v\S+)?\s*=>\s*(\S+)(?:\s+(v\S+))?/);
    if (!m) return;
    const target = m[2];
    replaced.add(m[1]);
    if (/^(\.\.?\/|\/|[A-Za-z]:)/.test(target)) return;  // a folder, not a module
    if (!target.split('/')[0].includes('.')) return;         // not a module path
    found.push({ name: target, ecosystem: 'go', version: m[3] || null, file, line, source: 'replace' });
  };
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) return;
    const single = trimmed.match(/^module\s+(\S+)/);
    if (single) { mainModule = single[1]; return; }
    if (/^require\s*\($/.test(trimmed)) { inRequire = true; return; }
    if (/^replace\s*\($/.test(trimmed)) { inReplace = true; return; }
    if (inRequire && trimmed === ')') { inRequire = false; return; }
    if (inReplace && trimmed === ')') { inReplace = false; return; }
    if (inReplace) { addReplace('replace ' + trimmed, i + 1); return; }
    if (/^replace\s/.test(trimmed)) { addReplace(trimmed, i + 1); return; }
    let path_;
    const inline = trimmed.match(/^require\s+(\S+)\s+v\S+/);
    if (inline) path_ = inline[1];
    else if (inRequire) {
      const m = trimmed.match(/^(\S+)\s+v\S+/);
      if (m) path_ = m[1];
    }
    if (!path_) return;
    if (path_ === mainModule) return;
    // The standard library has no dot in its first segment: fmt, net/http.
    if (!path_.split('/')[0].includes('.')) return;
    const version = (trimmed.match(/\s(v\S+)/) || [])[1] || null;
    found.push({ name: path_, ecosystem: 'go', version, file, line: i + 1, source: 'manifest' });
  });
  // A required module that is replaced is not downloaded from the proxy, so it is
  // not a name to check; the replacement is, and it is already in the list.
  return found.filter((item) => item.source === 'replace' || !replaced.has(item.name));
}

function dedupe(items) {
  const seen = new Map();
  for (const item of items) {
    const key = item.ecosystem + ':' + item.name;
    if (!seen.has(key)) {
      seen.set(key, { ...item, occurrences: [{ file: item.file, line: item.line, cell: item.cell || null, source: item.source, kind: item.kind || null, version: item.version || null, spec: item.spec || null, lockedVersion: item.lockedVersion || null }] });
      continue;
    }
    const prev = seen.get(key);
    // 22.8.0: the occurrence keeps the version this file asked for, not just the one the
    // merged record settled on. Two versions of one name in one tree is the most common cause
    // of a bug that only happens in one directory, and it was being thrown away here.
    prev.occurrences.push({ file: item.file, line: item.line, cell: item.cell || null, source: item.source, kind: item.kind || null, version: item.version || null, spec: item.spec || null, lockedVersion: item.lockedVersion || null });
    // A manifest pin is the version to check; a lock entry only says what was
    // installed, and an installed version came from the registry by definition.
    if (!prev.version && item.version) {
      prev.version = item.version;
      prev.line = item.line;
      prev.file = item.file;
    }
    if (!prev.spec && item.spec) prev.spec = item.spec;
    if (item.noIntegrity) prev.noIntegrity = true;
  }
  return [...seen.values()];
}

// Files people copy commands out of. A workflow only counts under .github,
// because every other YAML is data rather than instructions.
// 20.7.0: a snippet is an example, not a dependency. Markdown is read only when the caller
// asks for it; the other prose files are read because they are commands people run.
const MARKDOWN_EXT = new Set(['.md', '.mdx', '.mdc']);
const PROSE_EXT = new Set(['.md', '.mdx', '.mdc', '.sh']);
const PROSE_NAMES = new Set(['AGENTS.md', 'CLAUDE.md', 'SKILL.md', '.cursorrules', 'Dockerfile', 'Makefile']);

// 20.8.0: a vendored tree is a package that installs anyway and that no check can see. The
// directories are skipped by the walk on purpose - reading every file in node_modules is a
// different program - but the names inside them are not invisible to a person reading the
// tree, so they are named, and a name the lock does not mention is evidence that somebody
// copied it in by hand.
const VENDORED_DIRS = ['node_modules', 'vendor', 'third_party', 'bower_components', 'jspm_packages'];

function vendoredPackages(root) {
  const found = [];
  for (const dirName of VENDORED_DIRS) {
    const dir = path.join(root, dirName);
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (err) { continue; }
    const visit = (base, name) => {
      const manifest = path.join(base, 'package.json');
      let declared = null;
      try { declared = JSON.parse(fs.readFileSync(manifest, 'utf8')).name; } catch (err) { declared = null; }
      if (!declared && !name) return;
      found.push({ name: declared || name, dir: path.relative(root, base).split(path.sep).join('/'), file: manifest });
    };
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('@')) {
        let scoped;
        try { scoped = fs.readdirSync(path.join(dir, entry.name), { withFileTypes: true }); } catch (err) { continue; }
        for (const inner of scoped) {
          if (!inner.isDirectory()) continue;
          visit(path.join(dir, entry.name, inner.name), entry.name + '/' + inner.name);
        }
        continue;
      }
      if (entry.name.startsWith('.')) continue;
      visit(path.join(dir, entry.name), entry.name);
    }
  }
  return found;
}

// 20.9.0: the coverage ledger. Every kind of file this tool knows how to read, and how many
// it read and how many it left alone. A clean verdict over a tree whose notebook was skipped
// is a false comfort, and the ledger is what turns that into a sentence somebody can read.
const READABLE_KINDS = {
  'npm-manifest': /^package\.json$/,
  'npm-lock': /^(?:package-lock\.json|npm-shrinkwrap\.json)$/,
  'yarn-lock': /^yarn\.lock$/,
  'pnpm-lock': /^pnpm-lock\.yaml$/,
  'pnpm-workspace': /^pnpm-workspace\.ya?ml$/,
  'python-requirements': /^(?:requirements|constraints).*\.txt$/i,
  'pyproject': /^pyproject\.toml$/,
  'pipfile': /^Pipfile$/,
  'pipfile-lock': /^Pipfile\.lock$/,
  'cargo': /^Cargo\.(?:toml|lock)$/,
  'go': /^(?:go\.mod|go\.sum)$/,
  'rubygems': /^(?:Gemfile|Gemfile\.lock)$/,
  'gemspec': /\.gemspec$/,
  'composer': /^(?:composer\.json|composer\.lock)$/,
  'maven': /^pom\.xml$/,
  'gradle': /^(?:build\.gradle(?:\.kts)?|libs\.versions\.toml)$/,
  'nuget': /^(?:packages\.config|packages\.lock\.json|Directory\.Packages\.props)$/,
  'csproj': /\.(?:cs|fs|vb)proj$/,
  'pubspec': /^pubspec\.(?:yaml|lock)$/,
  'dockerfile': /^(?:Dockerfile|Dockerfile\..+)$/,
  'devcontainer': /^devcontainer\.json$/,
  'workflow': /\.ya?ml$/,
  'javascript': /\.(?:[cm]?jsx?|tsx?)$/,
  'python': /\.py$/,
  'notebook': /\.ipynb$/,
  'shell': /\.(?:sh|bash|zsh|fish)$/,
  'make': /^(?:GNUmakefile|[Mm]akefile)$/,
  'markdown': /\.(?:md|mdx|mdc)$/,
  'tsconfig': /^(?:tsconfig|jsconfig)\.json$/
};

function kindOf(file) {
  const base = path.basename(file);
  const ext = path.extname(file).toLowerCase();
  for (const [kind, pattern] of Object.entries(READABLE_KINDS)) {
    if (kind === 'workflow') {
      if (!/[\\/]\.github[\\/]workflows[\\/]/.test(file)) continue;
      if (!pattern.test(ext)) continue;
      return kind;
    }
    if (kind === 'javascript' || kind === 'python' || kind === 'notebook' || kind === 'shell' ||
        kind === 'markdown' || kind === 'make' || kind === 'tsconfig') {
      if (pattern.test(ext) || pattern.test(base)) return kind;
      continue;
    }
    if (pattern.test(base)) return kind;
  }
  return null;
}

// A kind the tool knows and did not read on this run: markdown without --include-docs is the
// one that happens by default, and the ledger says so rather than counting it as covered.
function coverage(files, { includeDocs = false } = {}) {
  const byKind = new Map();
  for (const file of files) {
    const kind = kindOf(file);
    if (!kind) continue;
    if (!byKind.has(kind)) byKind.set(kind, { kind, read: 0, skipped: 0 });
    const row = byKind.get(kind);
    if (kind === 'markdown' && !includeDocs) row.skipped++;
    else row.read++;
  }
  return [...byKind.values()].sort((a, b) => a.kind.localeCompare(b.kind));
}

function extract(root, { only = null, manifests = null, includeDocs = false } = {}) {
  // A path may point at one file. Scanning nothing and reporting success would
  // read as "all clear", so a file root is scanned as itself.
  let files;
  try {
    files = fs.statSync(root).isFile() ? [root] : walk(root);
  } catch (e) {
    files = [];
  }
  // Local module names come from the whole tree; only the chosen files are read.
  const localNames = localModuleNames(files);
  const prefixes = tsconfigAliases(files);
  const catalogs = workspaceCatalogs(files);
  const scanFiles = only ? files.filter((file) => only.has(path.resolve(file))) : files;

  // 15.2.0: three readers take facts from the rest of the tree, so their answers
  // are only reusable while those facts are the same. The hash covers both.
  const contextHash = (base, ext) => {
    if (!manifests) return null;
    if (base === 'package.json') {
      return manifestsLib.sha([...catalogs].map(([key, value]) => key + '=' + JSON.stringify(value)).sort().join('\n'));
    }
    if (PY_EXT.has(ext)) return manifestsLib.sha([...localNames].sort().join('\n'));
    if (JS_EXT.has(ext)) return manifestsLib.sha([...prefixes].sort().join('\n'));
    return null;
  };

  // One file, read through the reader that knows its shape. The result is what
  // the manifest record stores, so a later scan can take it without parsing.
  const parseOne = (file, base, ext) => {
    const found = [];
    const skipped = [];
    // A lock this tool cannot read is reported, never silently treated as empty.
    const refusedLocks = [];
    if (base === 'package.json') found.push(...fromPackageJson(file, skipped, catalogs));
    else if (base === 'package-lock.json' || base === 'npm-shrinkwrap.json') found.push(...fromPackageLock(file));
    else if (base === 'yarn.lock') found.push(...fromYarnLock(file));
    else if (base === 'bun.lock') found.push(...fromBunLock(file));
    else if (base === 'bun.lockb') {
      refusedLocks.push({
        file,
        why: isBinaryLock(file)
          ? 'bun.lockb is bun\'s binary lock format and this tool does not read it: run `bun install --save-text-lockfile` to write bun.lock, or remove bun.lockb from the scan'
          : 'bun.lockb is not readable as a lock: run `bun install --save-text-lockfile` to write bun.lock'
      });
    }
    else if (base === 'pnpm-lock.yaml') found.push(...fromPnpmLock(file));
    else if (base === 'pyproject.toml') found.push(...fromPyproject(file, skipped));
    else if (base === 'Pipfile') found.push(...fromPipfile(file));
    else if (base === 'setup.cfg') found.push(...fromSetupCfg(file));
    else if (base === 'setup.py') found.push(...fromSetupPy(file));
    else if (base === 'Cargo.toml') found.push(...fromCargoToml(file));
    else if (base === 'pom.xml') found.push(...fromPom(file));
    else if (base === 'build.gradle' || base === 'build.gradle.kts') found.push(...fromGradle(file));
    else if (base === 'libs.versions.toml') found.push(...fromVersionCatalog(file));
    else if (base === 'renv.lock') {
      const renv = fromRenvLock(file);
      found.push(...renv.found);
      skipped.push(...renv.skipped);
    }
    else if (base === 'environment.yml' || base === 'environment.yaml') found.push(...fromEnvironmentYml(file));
    else if (base === 'Manifest.toml') found.push(...fromJuliaManifest(file));
    else if (base === 'stack.yaml.lock') found.push(...fromStackLock(file));
    else if (/\.cabal$/.test(base)) found.push(...fromCabalDeps(file));
    else if (base === 'Podfile.lock') found.push(...fromPodfileLock(file));
    else if (base === 'Package.resolved') found.push(...fromPackageResolved(file));
    else if (base === 'mix.lock') {
      const mix = fromMixLock(file);
      if (mix.entries && !mix.recognised) {
        refusedLocks.push({ file, why: 'mix.lock has no entry this tool recognises: it is Erlang term syntax, and the reader takes only the {:hex, :name, "version"} form' });
      }
      found.push(...mix.found);
    }
    else if (base === 'mix.exs') found.push(...fromMixExs(file));
    else if (base === 'pubspec.yaml' || base === 'pubspec.yml') found.push(...fromPubspec(file));
    else if (base === 'pubspec.lock') found.push(...fromPubspecLock(file));
    else if (base === 'composer.json') found.push(...fromComposerJson(file));
    else if (base === 'composer.lock') found.push(...fromComposerLock(file));
    else if (/\.(cs|fs|vb)proj$/i.test(base)) found.push(...fromCsproj(file));
    else if (base === 'packages.config') found.push(...fromPackagesConfig(file));
    else if (base === 'packages.lock.json') found.push(...fromPackagesLock(file));
    else if (base === 'Directory.Packages.props') found.push(...fromCsproj(file));
    else if (base === 'Gemfile') found.push(...fromGemfile(file));
    else if (base === 'Gemfile.lock') found.push(...fromGemfileLock(file));
    else if (/\.gemspec$/.test(base)) found.push(...fromGemspec(file));
    else if (base === 'poetry.lock' || base === 'uv.lock') found.push(...fromTomlLock(file, 'pypi'));
    else if (base === 'Cargo.lock') found.push(...fromTomlLock(file, 'cargo'));
    else if (base === 'Pipfile.lock') found.push(...fromPipfileLock(file));
    else if (base === 'go.sum') found.push(...fromGoSum(file));
    else if (base === 'go.mod') found.push(...fromGoMod(file));
    else if (/^requirements.*\.txt$/i.test(base) || /^constraints.*\.txt$/i.test(base)) found.push(...fromRequirements(file, skipped));
    else if (PY_EXT.has(ext)) found.push(...fromPython(file, localNames));
    else if (ext === '.ipynb') found.push(...fromNotebook(file, localNames));
    else if (JS_EXT.has(ext)) found.push(...fromJavaScript(file, prefixes));
    else if (MARKDOWN_EXT.has(ext)) {
      // Off by default: a README example is written before the code exists, which makes it a
      // good early signal and a bad gate. --include-docs turns it on.
      if (includeDocs) found.push(...fromProse(file));
      else skippedKinds.add('markdown');
    }
    else if (PROSE_EXT.has(ext)) found.push(...fromProse(file));
    else if (base === 'Dockerfile' || /^Dockerfile\./.test(base)) found.push(...fromDockerfile(file).found);
    else if (base === 'devcontainer.json') found.push(...fromDevcontainer(file));
    else if (PROSE_NAMES.has(base)) found.push(...fromProse(file));
    else if ((ext === '.yml' || ext === '.yaml') && /[\\/]\.github[\\/]workflows[\\/]/.test(file)) found.push(...fromProse(file));
    return { found, skipped, refusedLocks };
  };

  const found = [];
  const skipped = [];
  const refusedLocks = [];
  const skippedKinds = new Set();
  for (const file of scanFiles) {
    const base = path.basename(file);
    const ext = path.extname(file).toLowerCase();
    let plan = null;
    if (manifests) {
      if (manifests.owns(file)) continue;
      plan = manifests.lookup(file, contextHash(base, ext));
      if (plan.state === 'unchanged' || plan.state === 'identical') {
        const reused = manifests.reuse(file, plan);
        found.push(...reused.found);
        skipped.push(...reused.skipped);
        refusedLocks.push(...reused.refusedLocks);
        continue;
      }
    }
    const parsed = parseOne(file, base, ext);
    found.push(...parsed.found);
    skipped.push(...parsed.skipped);
    refusedLocks.push(...parsed.refusedLocks);
    // Only a file that contributed something is recorded. A file with no reader,
    // or one whose reader found nothing, has no answer worth keeping, and keeping
    // it would put a hash in the report for a file the tool did not judge.
    if (manifests && (parsed.found.length || parsed.skipped.length || parsed.refusedLocks.length)) {
      manifests.store(file, plan, parsed);
    }
  }
  // 20.4.0: the image references are read on every run, not through the manifest cache. A
  // Dockerfile that was skipped as unchanged still pins the images the report names, and a
  // report that names them only on a cold cache would be a report nobody can trust.
  const images = [];
  for (const file of scanFiles) {
    const base = path.basename(file);
    if (base !== 'Dockerfile' && !/^Dockerfile\./.test(base)) continue;
    images.push(...fromDockerfile(file).images);
  }
  return { root, files: scanFiles, filesScanned: scanFiles.length, packages: dedupe(found), notFromRegistry: skipped, refusedLocks, images, skippedKinds: [...skippedKinds], vendored: vendoredPackages(root), coverage: coverage(scanFiles, { includeDocs }) };
}

module.exports = {
  extract, walk, packageNameFromSpecifier, coverage, kindOf, READABLE_KINDS, stripJsComments, tsconfigAliases, isAliasedSpecifier, JS_PATTERNS, SPECIFIER_SHAPE, fromPom, mavenCoordinate, fromGradle, fromVersionCatalog, fromComposerJson, fromComposerLock, fromGemfile, fromGemfileLock, fromGemspec,
  fromPackageLock, fromYarnLock, fromPnpmLock, fromPyproject, fromPipfile,
  fromCargoToml, fromGoMod, fromPubspec, fromPubspecLock, fromCsproj, fromPackagesConfig, fromPackagesLock
};

'use strict';
// 20.1.0: the import that never got declared.
//
// A scan reads manifests. The name is usually written in the import first, and the manifest
// entry comes later - except when it never comes, and the build fails on a name that was
// never installed. This reads the imports and says which of them name a package the
// manifest does not carry.
//
// It is a lexer, not a parser: a tolerant pass over the text that removes comments, keeps
// strings, and matches the four shapes a specifier appears in. A parser would refuse the
// file that a human is still editing, and the point is to answer on the tree as it is.
const fs = require('fs');
const path = require('path');
const { builtinModules } = require('module');
const { walk, stripJsComments, tsconfigAliases, isAliasedSpecifier, JS_PATTERNS, SPECIFIER_SHAPE } = require('./extract.js');

const JS_FILE = /\.(?:[cm]?jsx?|tsx?)$/i;
const BUILTINS = new Set(builtinModules.concat(builtinModules.map((name) => 'node:' + name)));

// Relative, builtin, alias or package. Only a package can be undeclared: the other three
// are about this tree or about the runtime, and neither is something a manifest declares.
function classify(specifier, aliases = new Set()) {
  if (!specifier) return 'other';
  if (specifier.startsWith('./') || specifier.startsWith('../') || specifier === '.' || specifier === '..') return 'relative';
  if (specifier.startsWith('/')) return 'relative';
  if (BUILTINS.has(specifier)) return 'builtin';
  if (specifier.startsWith('node:')) return 'builtin';
  if (specifier.startsWith('@/') || specifier.startsWith('~/')) return 'alias';
  if (isAliasedSpecifier(specifier, aliases)) return 'alias';
  if (specifier.includes('${') || specifier.includes('\\')) return 'other';
  if (!SPECIFIER_SHAPE.test(specifier)) return 'other';
  return 'package';
}

// The package a specifier names: `@scope/name/deep/path` is `@scope/name`, and
// `name/deep/path` is `name`.
function packageOf(specifier) {
  const parts = String(specifier).split('/');
  if (specifier.startsWith('@')) return parts.slice(0, 2).join('/');
  return parts[0];
}

function specifiersIn(text) {
  const code = stripJsComments(text);
  const found = [];
  const lines = code.split('\n');
  lines.forEach((line, index) => {
    for (const { pattern, statement } of JS_PATTERNS) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(line)) !== null) {
        const specifier = match[1];
        if (!specifier) continue;
        // A statement-shaped pattern is anchored to the start of a line, so a `from 'x'`
        // inside a sentence is not read as an import; the call-shaped ones are not anchored
        // and need no such check.
        found.push({ specifier, line: index + 1, statement });
      }
    }
  });
  return found;
}

// Every package specifier in the tree, with where it was written. Files that are not
// JavaScript or TypeScript are not read: this is one question about one language, and a
// wider net would need its own answers.
function scan(root) {
  let files;
  try { files = walk(root); } catch (err) { files = []; }
  const aliases = tsconfigAliases(files);
  const byName = new Map();
  const other = [];
  for (const file of files) {
    if (!JS_FILE.test(file)) continue;
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch (err) { continue; }
    for (const found of specifiersIn(text)) {
      const kind = classify(found.specifier, aliases);
      if (kind !== 'package') { other.push({ ...found, kind, file }); continue; }
      const name = packageOf(found.specifier);
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push({ file, line: found.line, specifier: found.specifier });
    }
  }
  return { byName, other, aliases };
}

// What the manifest never declared. `declared` is the set of names this project asks for;
// anything imported that is not in it and is not builtin, relative or an alias is the
// finding.
function undeclared(root, { declared = new Set(), includeDev = true } = {}) {
  const found = scan(root);
  const rows = [];
  for (const [name, occurrences] of found.byName) {
    if (declared.has(name)) continue;
    rows.push({ name, occurrences });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return { rows, aliases: found.aliases, devSkipped: includeDev ? 0 : 0 };
}

module.exports = { classify, packageOf, specifiersIn, scan, undeclared, JS_FILE, BUILTINS };

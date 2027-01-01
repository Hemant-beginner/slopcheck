'use strict';
// 22.3.0: where a tree says which runtime it needs. A manifest that names a minimum runtime
// is making a claim about the machine the project runs on, and that claim can be checked
// against the date the runtime's maintainers published.
//
// Only a floor is read, never a range: the question this answers is "what is the oldest
// runtime this tree says it will run on", and that is the number that decides whether the
// project is asking for a branch that no longer receives fixes. A range that also excludes
// the newest runtime is a different question, and it is not answered here.

const fs = require('fs');
const path = require('path');
const { walk } = require('./extract');

// The manifest kinds that carry a runtime floor, and the runtime each one names.
const BY_FILE = new Map([
  ['package.json', 'node'],
  ['pyproject.toml', 'python'],
  ['setup.py', 'python'],
  ['composer.json', 'php'],
  ['Gemfile', 'ruby'],
  ['go.mod', 'go']
]);

// ">=18", "^20.10.0", "~> 3.1", "3.9.*", ">=3.9,<4": the floor is the first version written,
// because every one of these forms is a lower bound first.
function floorOf(spec) {
  const m = String(spec == null ? '' : spec).match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return null;
  return [m[1], m[2], m[3]].filter((part) => part != null).join('.');
}

function lineOf(text, needle) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) if (lines[i].includes(needle)) return i + 1;
  return null;
}

function json(file, text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

// One reader per manifest shape, each returning a spec string or null. A file that cannot be
// read is skipped: an unreadable manifest is already reported by the scan, and guessing a
// floor from it here would be a second, quieter answer to the same question.
function specIn(base, text) {
  if (base === 'package.json') {
    const doc = json(null, text);
    const node = doc && doc.engines && doc.engines.node;
    return typeof node === 'string' ? { spec: node, key: '"node"' } : null;
  }
  if (base === 'pyproject.toml') {
    const m = text.match(/^[ \t]*requires-python[ \t]*=[ \t]*["']([^"']+)["']/m);
    return m ? { spec: m[1], key: 'requires-python' } : null;
  }
  if (base === 'setup.py') {
    const m = text.match(/python_requires[ \t]*=[ \t]*["']([^"']+)["']/);
    return m ? { spec: m[1], key: 'python_requires' } : null;
  }
  if (base === 'composer.json') {
    const doc = json(null, text);
    const php = doc && doc.require && doc.require.php;
    return typeof php === 'string' ? { spec: php, key: '"php"' } : null;
  }
  if (base === 'Gemfile') {
    const m = text.match(/^[ \t]*ruby[ \t]+["']([^"']+)["']/m);
    return m ? { spec: m[1], key: 'ruby' } : null;
  }
  if (base === 'go.mod') {
    const m = text.match(/^go[ \t]+(\d+\.\d+(?:\.\d+)?)/m);
    return m ? { spec: m[1], key: 'go ' } : null;
  }
  return null;
}

// Every floor the tree declares, one entry per manifest that declares one. Two manifests in
// two packages can declare different floors, and both are reported: the tree's answer is not
// a single number.
function floors(root, files = null) {
  const list = files || walk(root);
  const found = [];
  for (const file of list) {
    const base = path.basename(file);
    const runtime = BY_FILE.get(base);
    if (!runtime) continue;
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      continue;
    }
    const hit = specIn(base, text);
    if (!hit) continue;
    const floor = floorOf(hit.spec);
    if (!floor) continue;
    found.push({
      runtime,
      floor,
      spec: hit.spec,
      file: path.relative(root, file).split(path.sep).join('/') || base,
      line: lineOf(text, hit.key),
      manifest: base
    });
  }
  return found.sort((a, b) => a.file.localeCompare(b.file) || a.runtime.localeCompare(b.runtime));
}

module.exports = { floors, floorOf, specIn, BY_FILE };

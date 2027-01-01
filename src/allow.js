'use strict';
// 21.3.0: the allow file. `.slopwright/allow` names what a repository has decided to
// accept, with a reason and an expiry. Two audiences want two answers from it: a reviewer
// wants to see every acceptance, so the scan still reports the name; an install needs to
// proceed past the ones already decided, so the gate reads this file and check does not.
// An acceptance without a reason is not a decision, and a line this cannot read is an
// error rather than a silence: a gate that drops an entry quietly is a gate nobody can
// reason about.
const fs = require('fs');
const path = require('path');

const REL = path.join('.slopwright', 'allow');
const ECOSYSTEMS = ['npm', 'pypi', 'cargo', 'rubygems', 'packagist', 'maven', 'nuget', 'pub',
  'hex', 'swift', 'cocoapods', 'hackage', 'julia', 'conda', 'cran', 'go'];

// The nearest allow file at or above a directory, so a command run in a subdirectory still
// finds the decision the repository made at its root.
function findFile(root) {
  let dir = path.resolve(root || '.');
  for (;;) {
    const candidate = path.join(dir, REL);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function parse(text, file) {
  const entries = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    const where = file + ':' + (i + 1);
    const parts = line.split(/\s+/);
    if (parts.length < 3) {
      return { error: where + ': an acceptance is `ecosystem:name expiry reason`, and this one is missing ' +
        (parts.length < 2 ? 'its expiry and its reason' : 'its reason') };
    }
    const target = parts[0];
    const until = parts[1];
    const at = target.indexOf(':');
    if (at < 1 || at === target.length - 1) {
      return { error: where + ': a name is written ecosystem:name, like npm:left-pad' };
    }
    const ecosystem = target.slice(0, at);
    const name = target.slice(at + 1);
    if (!ECOSYSTEMS.includes(ecosystem)) {
      return { error: where + ': ' + ecosystem + ' is not an ecosystem this tool knows (' + ECOSYSTEMS.join(', ') + ')' };
    }
    if (until !== 'never' && !/^\d{4}-\d{2}-\d{2}$/.test(until)) {
      return { error: where + ': the expiry is a date (YYYY-MM-DD) or never, and "' + until + '" is neither' };
    }
    entries.push({ ecosystem, name, until, reason: parts.slice(2).join(' '), line: i + 1 });
  }
  return { entries };
}

function load(root) {
  const file = findFile(root);
  if (!file) return { file: null, entries: [], error: null };
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch (err) { return { file, entries: [], error: 'cannot read ' + file + ' (' + (err.code || err.message) + ')' }; }
  const parsed = parse(text, file);
  if (parsed.error) return { file, entries: [], error: parsed.error };
  return { file, entries: parsed.entries, error: null };
}

// A date-only comparison, so an expiry means the whole of that day.
function state(entry, today) {
  if (!entry) return null;
  if (entry.until === 'never') return 'active';
  return entry.until < (today || new Date().toISOString().slice(0, 10)) ? 'expired' : 'active';
}

function find(entries, ecosystem, name) {
  const want = String(name).toLowerCase();
  return (entries || []).find((e) => e.ecosystem === ecosystem && String(e.name).toLowerCase() === want) || null;
}

module.exports = { load, parse, state, find, findFile, REL, ECOSYSTEMS };

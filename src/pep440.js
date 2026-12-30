'use strict';
// PEP 440, as far as a dependency specifier needs it: read a version, compare
// two releases, and decide whether any published release falls inside a
// specifier set.
//
// Same safety rule as src/semver.js: a shape this file does not read returns
// null, and the caller reports the specifier as not checked. Pre, post and dev
// releases are read but never judged, because ordering them correctly is where
// a hand-written comparison goes wrong.

const VERSION = /^v?(\d+(?:\.\d+)*)((?:[._-]?(?:a|b|c|rc|alpha|beta|pre|preview)[._-]?\d*)?)((?:[._-]?(?:post|rev|r)[._-]?\d*)?)((?:[._-]?dev[._-]?\d*)?)(?:\+[0-9A-Za-z.]+)?$/i;

function parse(text) {
  if (typeof text !== 'string') return null;
  const m = text.trim().match(VERSION);
  if (!m) return null;
  return {
    text: text.trim(),
    release: m[1].split('.').map(Number),
    plain: !m[2] && !m[3] && !m[4]
  };
}

function compareRelease(a, b) {
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const x = a[i] === undefined ? 0 : a[i];
    const y = b[i] === undefined ? 0 : b[i];
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

function hasPrefix(release, prefix) {
  if (release.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) if (release[i] !== prefix[i]) return false;
  return true;
}

// One clause: ==, !=, >=, <=, >, <, ~=, and the ==1.2.* wildcard form.
function parseClause(text) {
  const m = text.trim().match(/^(===|==|!=|~=|>=|<=|>|<)\s*(.+)$/);
  if (!m) return null;
  const op = m[1];
  const raw = m[2].trim();
  if (op === '===') return null;  // arbitrary equality: a string compare, not a version

  const wildcard = raw.match(/^(\d+(?:\.\d+)*)\.\*$/);
  if (wildcard) {
    if (op !== '==') return null;  // != with a wildcard is legal but rare; not judged
    return { op: 'prefix', prefix: wildcard[1].split('.').map(Number) };
  }
  const version = parse(raw);
  if (!version) return null;
  if (!version.plain) return null;  // a pre/post/dev bound is not judged
  if (op === '~=') {
    if (version.release.length < 2) return null;
    const floor = { op: '>=', release: version.release };
    const prefix = { op: 'prefix', prefix: version.release.slice(0, version.release.length - 1) };
    return [floor, prefix];
  }
  return { op, release: version.release };
}

// A specifier set is comma separated, and every clause must hold.
function parseSpec(spec) {
  if (typeof spec !== 'string') return null;
  // An environment marker is not part of the version question.
  const text = spec.split(';')[0].trim();
  if (!text) return null;
  const clauses = [];
  for (const part of text.split(',')) {
    if (!part.trim()) return null;
    const parsed = parseClause(part);
    if (!parsed) return null;
    if (Array.isArray(parsed)) clauses.push(...parsed);
    else clauses.push(parsed);
  }
  return clauses.length ? clauses : null;
}

function test(version, clause) {
  if (clause.op === 'prefix') return hasPrefix(version.release, clause.prefix);
  const c = compareRelease(version.release, clause.release);
  switch (clause.op) {
    case '==': return c === 0;
    case '!=': return c !== 0;
    case '>': return c > 0;
    case '>=': return c >= 0;
    case '<': return c < 0;
    case '<=': return c <= 0;
    default: return false;
  }
}

function highest(versions) {
  let best = null;
  for (const text of versions) {
    const parsed = parse(text);
    if (!parsed) continue;
    if (!best || compareRelease(parsed.release, best.parsed.release) > 0) best = { text, parsed };
  }
  return best ? best.text : null;
}

function pick(versions, spec) {
  const clauses = parseSpec(spec);
  if (!clauses) return { status: 'unchecked', spec };
  const published = (versions || []).map(parse).filter((v) => v && v.plain);
  if (!published.length) return { status: 'unchecked', spec };
  const hits = published.filter((v) => clauses.every((clause) => test(v, clause)));
  if (!hits.length) return { status: 'unsatisfied', spec, latest: highest(versions) };
  return { status: 'satisfied', spec, satisfiedBy: highest(hits.map((h) => h.text)) };
}

module.exports = { parse, compareRelease, parseSpec, test, pick, highest };

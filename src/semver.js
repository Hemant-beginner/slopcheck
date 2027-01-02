'use strict';
// A small semver, limited to what a dependency range needs: read a version,
// compare two, and decide whether a published version falls inside a range.
//
// Anything it does not fully understand returns null, and the caller reports the
// range as not checked. That is the whole safety rule here: a shape this file
// cannot read is never called wrong.

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parse(text) {
  if (typeof text !== 'string') return null;
  const m = text.trim().match(VERSION);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split('.') : []
  };
}

function comparePre(a, b) {
  if (!a.length && !b.length) return 0;
  if (!a.length) return 1;  // a release outranks any prerelease of it
  if (!b.length) return -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) {
      if (Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1;
      continue;
    }
    if (nx) return -1;  // numeric identifiers sort below alphanumeric ones
    if (ny) return 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

function compare(a, b) {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  return comparePre(a.pre, b.pre);
}

function v(major, minor, patch, pre) {
  return { major, minor, patch, pre: pre || [] };
}

// A version as it is written in a range: 1.2.3, 1.2, 1, 1.2.x, *, 1.2.3-beta.
function parsePartial(text) {
  const t = String(text).trim().replace(/^v/, '');
  if (t === '' || t === '*' || t === 'x' || t === 'X') return { any: true };
  const m = t.match(/^(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!m) return null;
  const num = (s) => (s === undefined || s === 'x' || s === 'X' || s === '*') ? null : Number(s);
  const major = num(m[1]);
  if (major === null) return { any: true };
  const minor = num(m[2]);
  const patch = num(m[3]);
  const pre = m[4] ? m[4].split('.') : [];
  if (minor === null && patch !== null) return null;  // 1.x.3 means nothing
  if (minor === null && pre.length) return null;
  return { major, minor, patch, pre };
}

// The lowest version a partial names, with the holes filled in as zero.
function low(p) {
  return v(p.major, p.minor === null ? 0 : p.minor, p.patch === null ? 0 : p.patch, p.pre);
}

// Every operator turned into a list of comparators, or null when the shape is
// not one this file understands.
function tokenToComparators(operator, partial) {
  if (!partial) return null;
  const op = operator || '';
  if (partial.any) return op === '' || op === '=' ? [] : null;
  const base = low(partial);
  const wildcardMinor = partial.minor === null;
  const wildcardPatch = partial.patch === null;

  if (op === '' || op === '=') {
    if (wildcardMinor) return [{ op: '>=', v: v(base.major, 0, 0) }, { op: '<', v: v(base.major + 1, 0, 0) }];
    if (wildcardPatch) return [{ op: '>=', v: v(base.major, base.minor, 0) }, { op: '<', v: v(base.major, base.minor + 1, 0) }];
    return [{ op: '=', v: base }];
  }
  if (op === '^') {
    if (base.major > 0 || wildcardMinor) {
      return [{ op: '>=', v: base }, { op: '<', v: v(base.major + 1, 0, 0) }];
    }
    if (base.minor > 0 || wildcardPatch) {
      return [{ op: '>=', v: base }, { op: '<', v: v(0, base.minor + 1, 0) }];
    }
    return [{ op: '>=', v: base }, { op: '<', v: v(0, 0, base.patch + 1) }];
  }
  if (op === '~' || op === '~>') {
    if (wildcardMinor) return [{ op: '>=', v: v(base.major, 0, 0) }, { op: '<', v: v(base.major + 1, 0, 0) }];
    return [{ op: '>=', v: base }, { op: '<', v: v(base.major, base.minor + 1, 0) }];
  }
  if (op === '>=') return [{ op: '>=', v: base }];
  if (op === '<') return [{ op: '<', v: base }];
  if (op === '>') {
    // >1.2 means "after everything 1.2.x", which is >=1.3.0.
    if (wildcardMinor) return [{ op: '>=', v: v(base.major + 1, 0, 0) }];
    if (wildcardPatch) return [{ op: '>=', v: v(base.major, base.minor + 1, 0) }];
    return [{ op: '>', v: base }];
  }
  if (op === '<=') {
    // <=1.2 includes everything 1.2.x, which is <1.3.0.
    if (wildcardMinor) return [{ op: '<', v: v(base.major + 1, 0, 0) }];
    if (wildcardPatch) return [{ op: '<', v: v(base.major, base.minor + 1, 0) }];
    return [{ op: '<=', v: base }];
  }
  return null;
}

// Returns an array of comparator sets (all of one set must hold), or null.
function parseRange(spec, options) {
  if (typeof spec !== 'string') return null;
  const bareIsCaret = Boolean(options && options.bareIsCaret);
  // Cargo separates the clauses of one requirement with a comma; npm uses a space.
  const text = spec.trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
  if (!text) return null;
  // Unions, aliases, tags, tarballs and workspace links are read and skipped.
  if (/\|\||npm:|git\+|git:|file:|link:|workspace:|https?:|\.tgz|\.tar\.gz|^[a-zA-Z]/.test(text)) return null;

  const hyphen = text.match(/^(\S+)\s+-\s+(\S+)$/);
  if (hyphen) {
    const from = parsePartial(hyphen[1]);
    const to = parsePartial(hyphen[2]);
    if (!from || !to || from.any || to.any) return null;
    return [[{ op: '>=', v: low(from) }, { op: '<=', v: low(to) }]];
  }

  const tokens = text.split(/\s+/).filter(Boolean);
  const set = [];
  for (const token of tokens) {
    const m = token.match(/^(>=|<=|>|<|=|\^|~>|~)?\s*(.+)$/);
    if (!m) return null;
    // A bare version means different things: npm reads 1.2 as 1.2.x, Cargo as ^1.2.
    const operator = m[1] || (bareIsCaret ? '^' : '');
    const comparators = tokenToComparators(operator, parsePartial(m[2]));
    if (!comparators) return null;
    set.push(...comparators);
  }
  return [set];
}

function testOne(version, comparator) {
  const c = compare(version, comparator.v);
  switch (comparator.op) {
    case '=': return c === 0;
    case '>': return c > 0;
    case '>=': return c >= 0;
    case '<': return c < 0;
    case '<=': return c <= 0;
    default: return false;
  }
}

function satisfies(versionText, sets) {
  const version = parse(versionText);
  if (!version || !sets) return false;
  for (const set of sets) {
    if (!set.every((comparator) => testOne(version, comparator))) continue;
    // npm's rule: a prerelease only matches when the range names a prerelease of
    // the same major.minor.patch, so ^4.17.0 does not pull in 5.0.0-beta.1.
    if (version.pre.length) {
      const anchored = set.some((comparator) => comparator.v.pre.length &&
        comparator.v.major === version.major &&
        comparator.v.minor === version.minor &&
        comparator.v.patch === version.patch);
      if (!anchored) continue;
    }
    return true;
  }
  return false;
}

// 22.7.0: the same comparators without npm's anchoring rule, so a range that names no
// prerelease can still be asked "would a prerelease satisfy this if you let it?".
function satisfiesPrerelease(versionText, sets) {
  const version = parse(versionText);
  if (!version || !sets) return false;
  return sets.some((set) => set.every((comparator) => testOne(version, comparator)));
}

function highest(versions) {
  let best = null;
  for (const text of versions) {
    const parsed = parse(text);
    if (!parsed) continue;
    if (!best || compare(parsed, best.parsed) > 0) best = { text, parsed };
  }
  return best ? best.text : null;
}

// The one question the checker asks: does any published version fall in here?
// status is satisfied, unsatisfied, or unchecked when the shape is not readable.
function pick(versions, spec, options) {
  const sets = parseRange(spec, options);
  if (!sets) return { status: 'unchecked', spec };
  const published = (versions || []).filter((text) => parse(text));
  if (!published.length) return { status: 'unchecked', spec };
  const hits = published.filter((text) => satisfies(text, sets));
  if (!hits.length) {
    // 22.7.0: nothing stable satisfies it. If a prerelease would, that is the fact worth
    // reporting - the install cannot succeed as written, but the reason is more useful than
    // a bare "no published version satisfies this".
    const pre = published.filter((text) => {
      const parsed = parse(text);
      return parsed && parsed.pre && parsed.pre.length && satisfiesPrerelease(text, sets);
    });
    if (pre.length) {
      return { status: 'prerelease-only', spec, prerelease: highest(pre), latest: highest(published) };
    }
    return { status: 'unsatisfied', spec, latest: highest(published) };
  }
  return { status: 'satisfied', spec, satisfiedBy: highest(hits) };
}

module.exports = { parse, compare, parseRange, satisfies, satisfiesPrerelease, pick, highest };

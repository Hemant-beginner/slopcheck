'use strict';
// 24.3.0: a name is not a string, it is a name in a scheme.
//
// npm has scopes, NuGet has dotted ids, Maven has groupId:artifactId and a Go module is a
// path. Measuring one string against another across schemes is how a tool ends up
// suggesting a Maven artifact for a Go module: the letters are close and the identity is
// not. Each scheme is parsed here, compared only with its own kind, and measured on the
// part of the name a person actually mistypes.

function parseName(name) {
  const s = String(name == null ? '' : name).trim();
  if (s.startsWith('@') && s.includes('/')) {
    const at = s.indexOf('/');
    return { scheme: 'scoped', namespace: s.slice(0, at), local: s.slice(at + 1), text: s };
  }
  if (/^[^\s:/]+:[^\s:/]+$/.test(s)) {
    const at = s.indexOf(':');
    return { scheme: 'coordinate', namespace: s.slice(0, at), local: s.slice(at + 1), text: s };
  }
  // A Go module path starts with a host: a dot in the first segment, then a path.
  const parts = s.split('/');
  if (parts.length > 1 && /\.[a-z]{2,}$/i.test(parts[0])) {
    return { scheme: 'module-path', namespace: parts[0], local: parts.slice(1).join('/'), text: s };
  }
  if (s.includes('.')) {
    const segs = s.split('.');
    return { scheme: 'dotted', namespace: segs.slice(0, -1).join('.'), local: segs[segs.length - 1], text: s };
  }
  return { scheme: 'plain', namespace: null, local: s, text: s };
}

// Two names are compared only when they are the same kind of name in the same namespace:
// the same npm scope, the same Maven groupId, the same NuGet prefix, the same Go host.
// Anything else is a different identity, however close the letters are.
function comparable(a, b) {
  const left = typeof a === 'string' ? parseName(a) : a;
  const right = typeof b === 'string' ? parseName(b) : b;
  // A dotted id and a plain name are the same kind of thing in different spellings: npm
  // carries lodash.debounce as an ordinary name and somebody types lodashdebounce, so the
  // dot is a difference a suggestion may cross. A scope, a groupId and a host are
  // identities, and nothing crosses those.
  const mixedDots = (left.scheme === 'dotted' && right.scheme === 'plain') ||
    (left.scheme === 'plain' && right.scheme === 'dotted');
  if (left.scheme !== right.scheme && !mixedDots) return false;
  // The namespace is compared without case: NuGet ids are case-insensitive, npm scopes are
  // lowercased by the registry, and a Go host is a host. The name it belongs to keeps its
  // own spelling, which is what a suggestion prints.
  if (mixedDots) return true;
  const norm = (ns) => (ns == null ? null : String(ns).toLowerCase());
  return norm(left.namespace) === norm(right.namespace);
}

// The part of the name a typo lands in. A scope, a groupId and a host are identities, not
// words, so they are never the thing being misspelled.
function measureOf(name) {
  const parsed = typeof name === 'string' ? parseName(name) : name;
  return parsed.local;
}

module.exports = { parseName, comparable, measureOf };

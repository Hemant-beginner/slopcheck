'use strict';
// 26.1.0: a quotable finding id. Fingerprints are long by design - a machine compares them - and
// a reviewer needs something they can paste into a comment. Seven characters of the fingerprint
// is enough to be unique in a tree and short enough to say out loud, and because it is derived
// from the fingerprint it stays the same across runs and machines.
const { fingerprint } = require('./gitlab.js');

function shortId(result) {
  if (!result) return null;
  return String(fingerprint(result)).slice(0, 7);
}

module.exports = { shortId };

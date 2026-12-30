'use strict';
// 12.9.0: the evidence budget.
//
// Every finding says where it came from: which source answered, at which endpoint,
// and when. A finding that cannot say that is an opinion, and the difference between
// the two is structural rather than a matter of care: the answer is attached in one
// place, and a finding that reaches the report without one is an error rather than a
// line with a blank in it.
const SOURCES = new Set(['registry', 'cache', 'snapshot', 'bundled', 'manifest', 'lockfile', 'feed', 'local']);

// The endpoint a registry key belongs to, for the answers that came from the public
// registry rather than from a mirror or a feed: a key only carries its endpoint when
// it is not the default one.
const KEY_ENDPOINT = {
  npm: 'npm', npmv: 'npm', 'npm-public': 'npm', 'npm-keys': 'npm', dl: 'npmDownloads',
  pypi: 'pypi', pypiv: 'pypi', 'pypi-attest': 'pypi',
  cargo: 'cargo', cargov: 'cargo', 'cargo-owners': 'cargo',
  rubygems: 'rubygems', rubygemsv: 'rubygemsVersions',
  packagist: 'packagist', maven: 'maven', nuget: 'nuget', go: 'go', pub: 'pub', hex: 'hex',
  swift: 'swift', cocoapods: 'cocoapods', hackage: 'hackage', julia: 'julia', conda: 'conda', cran: 'cran',
  'cran:index': 'cran', 'cran:archive': 'cran'
};

// What the answer itself says about where it came from, when the registry layer
// attached it.
function fromAnswer(info, fallbackAt) {
  if (!info) return null;
  const source = info.fromSnapshot ? 'snapshot' : info.fromCache ? 'cache' : 'registry';
  const fetchedAt = info.fetchedAt || (source === 'snapshot' ? info.snapshotDate || null : null) || fallbackAt;
  return { source, endpoint: info.endpoint || null, fetchedAt };
}

// The one place a result learns its evidence. `ctx.at` is the run's start, which is
// what a finding built from the project's own files can honestly claim: the scan read
// that file then.
function attach(result, ctx) {
  const info = result.info || null;
  const answer = fromAnswer(info, ctx.at);
  if (answer) {
    result.source = answer.source;
    result.endpoint = answer.endpoint;
    result.fetchedAt = answer.fetchedAt;
    return result;
  }
  // No registry answer: the name is on the bundled list, or the finding came from the
  // manifest or the lockfile itself. Both are sources, and both are named.
  result.source = result.knownPopular ? 'bundled' : (result.fromLock ? 'lockfile' : 'manifest');
  result.endpoint = null;
  result.fetchedAt = ctx.at;
  return result;
}

function attachAll(results, ctx) {
  for (const result of results) attach(result, ctx);
  return results;
}

// The budget itself. Called before anything is printed, so a rule that forgot to say
// where it came from fails the run instead of shipping a finding nobody can trace.
function assertAll(results) {
  const missing = [];
  for (const result of results) {
    if (!SOURCES.has(result.source)) missing.push((result.ecosystem || '?') + ':' + (result.name || '?') + ' has no source');
    else if (!result.fetchedAt || Number.isNaN(Date.parse(result.fetchedAt))) missing.push((result.ecosystem || '?') + ':' + (result.name || '?') + ' has no fetchedAt');
    else if (result.source === 'registry' && result.endpoint !== null && typeof result.endpoint !== 'string') missing.push((result.ecosystem || '?') + ':' + (result.name || '?') + ' has a bad endpoint');
  }
  return missing;
}

module.exports = { SOURCES, KEY_ENDPOINT, fromAnswer, attach, attachAll, assertAll };

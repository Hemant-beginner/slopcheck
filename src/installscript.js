'use strict';
// 12.6.0: install scripts.
//
// An install script is where a package runs code on the machine that installs it,
// before anything imports it. That is worth knowing. It is not the same as being
// wrong: native modules and build steps are ordinary, and a report that called every
// one of them a finding would be noise nobody reads.
//
// So this never changes a verdict. It answers one question per package, in three
// states, and it says "unknown" where the registry publishes nothing rather than
// filling the gap with a guess.
const LABEL = { npm: 'npm', pypi: 'PyPI', cargo: 'crates.io', go: 'the Go proxy', rubygems: 'rubygems.org',
  packagist: 'packagist.org', maven: 'Maven Central', nuget: 'nuget.org', pub: 'pub.dev', hex: 'hex.pm',
  swift: 'the Swift package index', cocoapods: 'CocoaPods', hackage: 'Hackage', julia: 'the Julia registry',
  conda: 'conda-forge', cran: 'CRAN' };

// The two registries that publish an answer. Everything else is reported as unknown
// with the reason, because a check nobody made is not a clean result.
const PUBLISHES = new Set(['npm', 'cargo']);

function answer(result) {
  const info = result.info || null;
  if (!PUBLISHES.has(result.ecosystem)) {
    return { status: 'unknown', why: (LABEL[result.ecosystem] || result.ecosystem) + ' publishes no install-script flag' };
  }
  if (!info) return { status: 'unknown', why: 'not checked', detail: 'offline or no cache entry' };
  if (info.status === 404) return { status: 'unknown', why: 'not on the registry', detail: null };
  if (info.status !== 200 || !info.body) return { status: 'unknown', why: 'the registry did not answer', detail: null };
  if (result.ecosystem === 'npm') {
    return info.body.hasInstallScript
      ? { status: 'present', where: 'preinstall, install or postinstall' }
      : { status: 'none', where: 'no preinstall, install or postinstall script' };
  }
  if (info.body.hasBuildScript === null || info.body.hasBuildScript === undefined) {
    return { status: 'unknown', why: 'crates.io did not publish the file list for this version', detail: null };
  }
  return info.body.hasBuildScript
    ? { status: 'present', where: 'build.rs' }
    : { status: 'none', where: 'no build.rs' };
}

function counts(results) {
  const out = { present: 0, none: 0, unknown: 0 };
  for (const result of results) {
    const state = result.installScript && result.installScript.status;
    if (state === 'present') out.present++;
    else if (state === 'none') out.none++;
    else out.unknown++;
  }
  return out;
}

module.exports = { answer, counts, PUBLISHES, LABEL };

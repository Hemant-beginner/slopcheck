'use strict';
// The module surface. `require('slopwright')` gives a program the same scan the command
// line runs, without the command line: no printing, no process.exitCode, one object back.
// The shape here is pinned by test/module-api.js, so a change to it is a decision rather
// than an accident.
const { check } = require('./cli.js');
const { extract } = require('./extract.js');
const { RULES, catalogue } = require('./rules.js');
const { VERSION } = require('./cli.js');

// The API's own version. It moves when the shape below changes, and not before: a caller
// can pin it and know what it is pinning.
const API_VERSION = 1;

// `check(root, options)` returns a promise of:
//   { root, results, summary, filesScanned, ignored, skipped, cfg, exitCode }
// options: offline, cache, failOn, ignoreDev, minAge, rules, scopes, config, policyFile,
//          registryMap, feeds, tokens, jobs, timeout, history, sbom, provenance.
// It writes nothing to stdout or stderr and never sets process.exitCode.
async function scan(root, options = {}) {
  return check(root, { collect: true, json: false, ...options });
}

module.exports = { scan, check: scan, extract, RULES, catalogue, VERSION, API_VERSION };

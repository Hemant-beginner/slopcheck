'use strict';
// 19.2.0: the conformance suite. A specification nobody can test is a description, so the
// cases live as data - a command, its arguments, and what the exit code and the JSON must
// say - and any binary can be held to them, this one or another.
//
// The cases are deliberately small and factual: an exit code, a count, the presence of a
// field. They are not a second test suite for this implementation; they are the part of the
// contract another implementation has to match.
// LIMIT: the cases cover the contract - exit codes, counts, fields that must be there. They
// say nothing about the wording of a reason, which is not part of the contract.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const VERSION = 1;

function load(file) {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (err) {
    return { cases: [], error: err.code === 'ENOENT' ? 'no cases at ' + file : 'cannot read the cases at ' + file + ' (' + (err.code || err.message) + ')' };
  }
  if (!doc || !Array.isArray(doc.cases)) return { cases: [], error: file + ' carries no cases' };
  return { cases: doc.cases, error: null };
}

// A dotted path with `*` for every element, so one case can say "every package has
// evidence" without listing packages that a different implementation may order differently.
function valuesAt(value, segments) {
  let current = [value];
  for (const segment of segments) {
    const next = [];
    for (const item of current) {
      if (item === null || item === undefined) continue;
      if (segment === '*') {
        if (Array.isArray(item)) next.push(...item);
        else if (typeof item === 'object') next.push(...Object.values(item));
        continue;
      }
      if (Array.isArray(item)) {
        for (const element of item) if (element && typeof element === 'object' && segment in element) next.push(element[segment]);
      } else if (typeof item === 'object' && segment in item) {
        next.push(item[segment]);
      }
    }
    current = next;
  }
  return current;
}

function same(actual, expected) {
  if (typeof expected === 'object' && expected !== null) return JSON.stringify(actual) === JSON.stringify(expected);
  return actual === expected;
}

function runCase(binary, testCase, opts = {}) {
  const cwd = opts.cwd || process.cwd();
  const args = (testCase.args || []).map((arg) => String(arg).split('<CACHE>').join(opts.cache || ''));
  const result = spawnSync(binary, args, { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  const failures = [];
  if (result.error) {
    failures.push('could not run the binary: ' + result.error.message);
    return { id: testCase.id, ok: false, failures, exit: null };
  }
  const expected = testCase.expect || {};
  if (expected.exit !== undefined && result.status !== expected.exit) {
    failures.push('exit ' + result.status + ', expected ' + expected.exit);
  }
  let doc = null;
  if (expected.json || expected.present) {
    try { doc = JSON.parse(result.stdout); } catch (err) {
      failures.push('stdout is not JSON: ' + String(result.stdout).slice(0, 120));
    }
    if (doc && expected.json) {
      for (const [dotted, want] of Object.entries(expected.json)) {
        const found = valuesAt(doc, dotted.split('.'));
        if (!found.length) { failures.push('no value at ' + dotted); continue; }
        const good = found.every((value) => same(value, want));
        if (!good) failures.push(dotted + ' is ' + JSON.stringify(found.length === 1 ? found[0] : found) + ', expected ' + JSON.stringify(want));
      }
    }
  }
  // A field that must be there, without saying what it contains: "every package carries
  // evidence" is a promise about presence, and the shape of the evidence is the
  // implementation's to choose.
  for (const dotted of expected.present || []) {
    const found = valuesAt(doc, dotted.split('.'));
    if (!found.length || found.some((value) => value === null || value === undefined)) {
      failures.push('nothing at ' + dotted);
    }
  }
  if (expected.stderrIncludes && !String(result.stderr).includes(expected.stderrIncludes)) {
    failures.push('stderr does not say ' + JSON.stringify(expected.stderrIncludes));
  }
  return { id: testCase.id, ok: failures.length === 0, failures, exit: result.status };
}

function run(binary, cases, opts = {}) {
  const results = cases.map((testCase) => runCase(binary, testCase, opts));
  return { results, passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
}

module.exports = { VERSION, load, run, runCase, valuesAt };

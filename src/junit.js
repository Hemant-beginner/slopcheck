'use strict';
// JUnit XML, because most CI already knows how to read it: one test case per
// finding, one suite per root, and the same verdicts the text report shows.
const path = require('path');

// XML has five characters that mean something else, and a package name is
// allowed to contain none of them but a reason line can contain all of them.
function esc(value) {
  return String(value === null || value === undefined ? '' : value)
    // A control character is not legal XML at all, so it is dropped rather than
    // escaped: an invalid document makes the whole report unreadable.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function where(occ, root) {
  const file = path.relative(root, occ.file) || path.basename(occ.file);
  return file + (occ.line ? ':' + occ.line : '');
}

// A finding is a failing test case, because that is what a CI reader does with
// one: it fails the build and points at the line. A warning is a failure with
// type="warning", so it is visible without pretending it blocks.
function caseFor(result, root) {
  const occs = (result.occurrences && result.occurrences.length) ? result.occurrences : [{ file: root, line: null }];
  return occs.map((occ) => {
    const name = result.name + ' (' + where(occ, root) + ')';
    const body = esc(result.reason + (result.parents && result.parents.length ? ' (via ' + result.parents.join(', ') + ')' : ''));
    let inner;
    if (result.verdict === 'unknown') {
      inner = '      <error type="unchecked" message="' + esc(result.reason) + '">' + body + '</error>\n';
    } else {
      inner = '      <failure type="' + esc(result.verdict) + '" message="' + esc(result.reason) + '">' + body + '</failure>\n';
    }
    return '    <testcase classname="' + esc('slopwright.' + result.ecosystem) + '" name="' + esc(name) + '" time="0">\n' +
      inner + '    </testcase>\n';
  });
}

// Counts are per test case, because that is what a CI reader adds up: one
// finding in two files is two failing cases, and the totals have to agree.
function counts(findings) {
  let cases = 0;
  let failures = 0;
  let errors = 0;
  for (const r of findings) {
    const n = (r.occurrences && r.occurrences.length) || 1;
    cases += n;
    if (r.verdict === 'unknown') errors += n;
    else failures += n;
  }
  return { cases, failures, errors };
}

function suiteFor({ root, results, filesScanned }) {
  const findings = (results || []).filter((r) => r.verdict !== 'ok' && !r.accepted);
  const cases = findings.map((r) => caseFor(r, root)).flat();
  const { failures, errors } = counts(findings);
  return '  <testsuite name="' + esc('slopwright ' + root) + '" tests="' + cases.length +
    '" failures="' + failures + '" errors="' + errors + '" skipped="0"' +
    ' files="' + (filesScanned || 0) + '" time="0">\n' + cases.join('') + '  </testsuite>\n';
}

// sections: one per root, so a multi-root run reads as one job with several
// suites rather than several unrelated documents.
function buildJunit({ sections, version }) {
  const body = sections.map(suiteFor).join('');
  const all = sections.flatMap((s) => (s.results || []).filter((r) => r.verdict !== 'ok' && !r.accepted));
  const { cases, failures, errors } = counts(all);
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<testsuites name="slopwright" version="' + esc(version) + '" tests="' + cases +
    '" failures="' + failures + '" errors="' + errors + '">\n' + body + '</testsuites>\n';
}

module.exports = { buildJunit, esc, counts };

'use strict';
// 14.3.0: Bitbucket Code Insights.
//
// Bitbucket reads a report and a set of annotations posted against a commit. The tool
// writes the files and stops: uploading is the pipeline step's job, and a tool that
// needs a token to say what it found is a tool half the projects cannot run.
//
// The API takes at most 100 annotations in one request, so a tree with more findings
// than that becomes more than one document, and the split is named rather than silent.
const crypto = require('crypto');
const path = require('path');

const ANNOTATIONS_PER_REQUEST = 100;

const SEVERITY = { block: 'HIGH', warn: 'MEDIUM', unknown: 'LOW' };
const ANNOTATION_TYPE = { block: 'BUG', warn: 'CODE_SMELL', unknown: 'CODE_SMELL' };

// A stable external id, so Bitbucket updates an annotation instead of adding a second
// copy of it on every pipeline.
function externalId(result) {
  return 'slopwright-' + crypto.createHash('sha256')
    .update([result.ecosystem || '', result.name || '', result.rule || ''].join(':'), 'utf8')
    .digest('hex').slice(0, 32);
}

function annotation(result, root) {
  const where = (result.occurrences || [])[0] || null;
  return {
    external_id: externalId(result),
    title: result.name + ' (' + result.ecosystem + ')',
    annotation_type: ANNOTATION_TYPE[result.verdict] || 'CODE_SMELL',
    severity: SEVERITY[result.verdict] || 'LOW',
    path: where ? path.relative(root, where.file) || path.basename(where.file) : '.',
    line: where && where.line ? where.line : 1,
    summary: result.reason
  };
}

function build(results, { root = process.cwd(), version = null } = {}) {
  const findings = results.filter((r) => !r.accepted && ['block', 'warn', 'unknown'].includes(r.verdict));
  const annotations = findings.map((r) => annotation(r, root));
  const blocked = findings.filter((r) => r.verdict === 'block').length;
  const report = {
    title: 'slopwright',
    details: 'Package name check: ' + findings.length + ' finding(s), ' + blocked + ' blocked.',
    report_type: 'BUG',
    reporter: 'slopwright' + (version ? ' ' + version : ''),
    result: blocked ? 'FAILED' : findings.length ? 'PASSED' : 'PASSED',
    data: [
      { title: 'blocked', type: 'NUMBER', value: blocked },
      { title: 'warned', type: 'NUMBER', value: findings.filter((r) => r.verdict === 'warn').length },
      { title: 'unchecked', type: 'NUMBER', value: findings.filter((r) => r.verdict === 'unknown').length }
    ],
    annotations
  };
  return { report, annotations, pages: paginate(annotations) };
}

// The split the API forces. Each page is a document a pipeline step can post in one
// request, and the count is returned so the caller can say how many there are.
function paginate(annotations, size = ANNOTATIONS_PER_REQUEST) {
  const pages = [];
  for (let i = 0; i < annotations.length; i += size) pages.push(annotations.slice(i, i + size));
  return pages;
}

module.exports = { build, paginate, externalId, annotation, ANNOTATIONS_PER_REQUEST, SEVERITY, ANNOTATION_TYPE };

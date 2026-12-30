'use strict';
// 14.2.0: Azure DevOps.
//
// Azure reads logging commands out of the job log: `##vso[task.logissue ...]message`.
// A blocked name that only exists in a log nobody opens is not a finding anybody acts
// on, so it is also written in the shape the task UI shows on the build page.
//
// The escaping is the whole difficulty. Azure splits a command on `;` and closes it on
// `]`, so any of those characters in a package name or a reason would end the command
// early or split it in the wrong place. Every value is escaped, and `%` first.
const path = require('path');

// The order matters: `%` first, or the escapes below would be escaped again.
function escape(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A')
    .replace(/]/g, '%5D')
    .replace(/;/g, '%3B');
}

const TYPE = { block: 'error', warn: 'warning', unknown: 'warning' };

function buildLogging(results, { root = process.cwd() } = {}) {
  const lines = [];
  for (const result of results) {
    if (result.accepted) continue;
    const type = TYPE[result.verdict];
    if (!type) continue;
    const where = (result.occurrences || [])[0] || null;
    const file = where ? path.relative(root, where.file) || path.basename(where.file) : '';
    const parts = ['type=' + type];
    if (file) parts.push('sourcepath=' + escape(file));
    if (where && where.line) parts.push('linenumber=' + where.line);
    parts.push('code=' + escape(result.rule));
    lines.push('##vso[task.logissue ' + parts.join(';') + ';]' +
      escape(result.name + ' (' + result.ecosystem + '): ' + result.reason));
  }
  return lines;
}

// The pipeline summary: the counts and the blocked names first, because that is what a
// person reads on the build page, and the rest below it.
function buildSummary(results, { root = process.cwd() } = {}) {
  const live = results.filter((r) => !r.accepted);
  const blocked = live.filter((r) => r.verdict === 'block');
  const warned = live.filter((r) => r.verdict === 'warn');
  const unknown = live.filter((r) => r.verdict === 'unknown');
  const lines = [];
  lines.push('## slopwright');
  lines.push('');
  lines.push('| | count |');
  lines.push('| --- | --- |');
  lines.push('| blocked | ' + blocked.length + ' |');
  lines.push('| warned | ' + warned.length + ' |');
  lines.push('| unchecked | ' + unknown.length + ' |');
  lines.push('');
  if (blocked.length) {
    lines.push('**Blocked names**');
    lines.push('');
    for (const result of blocked) {
      const where = (result.occurrences || [])[0];
      lines.push('- `' + result.name + '` (' + result.ecosystem + ') ' + result.reason +
        (where ? ' - ' + (path.relative(root, where.file) || path.basename(where.file)) + (where.line ? ':' + where.line : '') : ''));
    }
    lines.push('');
  }
  return lines.join('\n');
}

module.exports = { escape, buildLogging, buildSummary, TYPE };

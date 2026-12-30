'use strict';
const path = require('path');

const COLORS = {
  block: '\x1b[31m', warn: '\x1b[33m', ok: '\x1b[32m', unknown: '\x1b[90m',
  dim: '\x1b[2m', bold: '\x1b[1m', reset: '\x1b[0m'
};

const LABEL = { block: 'BLOCK', warn: 'WARN ', ok: 'ok   ', unknown: '?    ' };

function makePaint(enabled) {
  return (color, text) => (enabled ? COLORS[color] + text + COLORS.reset : text);
}

function rel(root, file) {
  const r = path.relative(process.cwd(), file);
  return r.length < file.length ? r : file;
}

function printReport({ root, results, summary, colour, stream = process.stdout, configPath = null, changed = null }) {
  const p = makePaint(colour);
  const out = [];
  out.push('');
  const label = rel(process.cwd(), root) || path.basename(root) || '.';
  const where = configPath ? p('dim', '  ·  config ' + rel(process.cwd(), configPath)) : '';
  out.push(p('bold', 'slopcheck') + p('dim', '  ' + label) + where);
  if (changed) out.push(p('dim', '  changed since ' + changed.ref + ': ' + changed.files + ' file(s)'));
  out.push('');
  if (!results.length) out.push('  no package names found');
  const width = results.reduce((w, r) => Math.max(w, r.name.length), 0);
  for (const r of results) {
    const pad = ' '.repeat(Math.max(0, width - r.name.length));
    const label = r.accepted ? 'ACCEPT' : LABEL[r.verdict];
    out.push('  ' + p(r.accepted ? 'dim' : r.verdict, label) + '  ' + r.name + pad + '  ' +
      p('dim', r.ecosystem.padEnd(5)) + '  ' + r.reason);
    const where = (r.occurrences || []).slice(0, 3)
      .map((o) => rel(process.cwd(), o.file) + (o.line ? ':' + o.line : '') + (o.source === 'lock' ? ' (lock)' : ''))
      .join('  ');
    if (where) out.push('         ' + p('dim', where));
    if (r.parents && r.parents.length) out.push('         ' + p('dim', 'via ' + r.parents.join(', ')));
  }
  out.push('');
  // Accepted names are counted separately, so the numbers match the exit code.
  const live = results.filter((r) => !r.accepted);
  const count = (verdict) => live.filter((r) => r.verdict === verdict).length;
  out.push('  ' + count('block') + ' blocked  ·  ' + count('warn') + ' warned  ·  ' +
    count('ok') + ' ok  ·  ' + count('unknown') + ' unchecked');
  if (summary.baselineExpired > 0) {
    out.push('  ' + p('warn', summary.baselineExpired + ' baseline acceptance(s) expired and no longer apply'));
  }
  if (summary.accepted > 0) {
    out.push('  ' + p('dim', summary.accepted + ' name(s) accepted by the baseline'));
  }
  if (summary.snapshotHits > 0) {
    out.push('  ' + p('dim', summary.snapshotHits + ' answer(s) from the bundled snapshot of ' + (summary.snapshotDate || 'unknown date') + ', no network'));
  }
  if (summary.rangesChecked > 0) {
    out.push('  ' + p('dim', summary.rangesChecked + ' range(s) checked against the versions the registry publishes'));
  }
  if (summary.rangesUnchecked > 0) {
    out.push('  ' + p('dim', summary.rangesUnchecked + ' range(s) not checked: a shape this tool does not read, or no recorded version list'));
  }
  if (summary.diffSkipped > 0) {
    out.push('  ' + p('dim', summary.diffSkipped + ' name(s) not added by this diff, not re-checked'));
  }
  if (summary.sinceSkipped > 0) {
    out.push('  ' + p('dim', summary.sinceSkipped + ' name(s) unchanged since the older lock, not re-checked'));
  }
  if (summary.ageJudged > 0) {
    out.push('  ' + p('dim', summary.ageJudged + ' name(s) judged against the ' + summary.minAgeDays + '-day minimum age'));
  }
  if (summary.ageUnchecked > 0) {
    out.push('  ' + p('dim', summary.ageUnchecked + ' name(s) had no publish date, so the age policy could not judge them'));
  }
  if (summary.skipped > 0) {
    out.push('  ' + p('dim', summary.skipped + ' lockfile name(s) not checked (raise --max-lock)'));
  }
  if (summary.silencedByPolicy > 0) {
    out.push('  ' + p('dim', summary.silencedByPolicy + ' finding(s) turned off by the rule policy'));
  }
  if (summary.expiredIgnores > 0) {
    out.push('  ' + p('warn', summary.expiredIgnores + ' ignore(s) expired and no longer apply'));
  }
  if (summary.devSkipped > 0) {
    out.push('  ' + p('dim', summary.devSkipped + ' dev dependency(ies) not checked (--ignore-dev)'));
  }
  if (summary.privateScoped > 0) {
    out.push('  ' + p('dim', summary.privateScoped + ' name(s) in your private scopes, not checked'));
  }
  if (summary.ignored > 0) {
    out.push('  ' + p('dim', summary.ignored + ' name(s) ignored by config'));
  }
  if (summary.unknown > 0 && summary.failOnUnknown === 'report') {
    out.push('  ' + p('dim', 'unchecked names are reported, not failed: --no-fail-on-unknown'));
  }
  if (summary.unknown > 0) {
    out.push('  ' + p('warn', summary.unknown + ' name(s) could not be checked: offline with a cold cache, or the registry refused'));
  }
  if (count('block') > 0) out.push('  ' + p('block', 'do not install until these are fixed'));
  out.push('');
  stream.write(out.join('\n') + '\n');
}

// The GitHub job summary: the same table as --summary, plus the lines a reader
// needs to know what was and was not checked. Appended, never overwritten, so a
// job with several scans shows all of them.
function renderJobSummary({ results, summary, root, version }) {
  const lines = [];
  lines.push('## slopcheck ' + version);
  lines.push('');
  lines.push('`' + root + '`');
  lines.push('');
  lines.push(renderMarkdown({ results, summary }).replace(/^### Slopcheck\n\n/, '').replace(/\n$/, ''));
  if (summary.unknown > 0) {
    lines.push('');
    lines.push('> ' + summary.unknown + ' name(s) could not be checked. An unchecked name is not a clean one.');
  }
  if (summary.privateScoped > 0) lines.push('> ' + summary.privateScoped + ' name(s) in your private scopes, not checked.');
  if (summary.sinceSkipped > 0) lines.push('> ' + summary.sinceSkipped + ' name(s) unchanged since the older lock, not re-checked.');
  if (summary.diffSkipped > 0) lines.push('> ' + summary.diffSkipped + ' name(s) not added by this diff, not re-checked.');
  return lines.join('\n') + '\n';
}

function renderMarkdown({ results, summary }) {
  const lines = [];
  lines.push('### Slopcheck');
  lines.push('');
  if (!results.length) {
    lines.push('No package names found.');
    return lines.join('\n') + '\n';
  }
  lines.push('| Package | Registry | Verdict | Why | Where |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const r of results) {
    const where = (r.occurrences || []).slice(0, 2)
      .map((o) => '`' + rel(process.cwd(), o.file) + (o.line ? ':' + o.line : '') + '`')
      .join('<br>');
    const verdict = r.verdict === 'block' ? '**BLOCK**' : r.verdict === 'warn' ? 'warn' : r.verdict;
    lines.push('| `' + r.name + '` | ' + r.ecosystem + ' | ' + verdict + ' | ' + String(r.reason).replace(/\|/g, '\\|') + ' | ' + where + ' |');
  }
  lines.push('');
  lines.push('**' + summary.blocked + ' blocked, ' + summary.warned + ' warned, ' + summary.ok +
    ' ok, ' + summary.unknown + ' unchecked** across ' + summary.scanned + ' files.');
  if (summary.ignored) lines.push('');
  if (summary.skipped) lines.push(summary.skipped + ' lockfile name(s) not checked (raise `--max-lock`).');
  if (summary.ignored) lines.push(summary.ignored + ' name(s) ignored by config.');
  if (summary.blocked > 0) lines.push('');
  if (summary.blocked > 0) lines.push('Do not install until these are fixed.');
  return lines.join('\n') + '\n';
}

module.exports = { printReport, renderMarkdown, renderJobSummary, COLORS };

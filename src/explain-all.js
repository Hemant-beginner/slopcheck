'use strict';
// `slopwright explain --all`: the evidence for every finding in one page, so a
// reviewer reads the reasoning rather than a list of verdicts. It never asks the
// registry anything: the scan already did, and this reads what the scan found.
const path = require('path');
const { RULES } = require('./rules.js');

function collect(results, root) {
  const findings = results.filter((r) => r.verdict !== 'ok');
  return findings.map((r) => {
    const body = (r.info && r.info.body) || {};
    return {
      name: r.name,
      ecosystem: r.ecosystem,
      verdict: r.verdict,
      rule: r.rule || 'unknown',
      meaning: RULES[r.rule] || null,
      reason: r.reason,
      accepted: Boolean(r.accepted),
      dev: Boolean(r.dev),
      age: r.age || null,
      policy: r.policy || null,
      baselineExpired: r.baselineExpired || null,
      evidence: {
        registry: r.ecosystem,
        name: r.info ? (r.info.refused ? 'refused' : r.info.status === 200 ? 'found' : r.info.status === 404 ? 'missing' : 'not-checked')
          : (r.knownPopular ? 'bundled' : 'not-checked'),
        latest: body.latest || body.maxVersion || null,
        downloads: body.downloads && typeof body.downloads === 'object' ? body.downloads.weekly : (typeof body.downloads === 'number' ? body.downloads : null),
        published: body.latestPublished || null,
        versions: Array.isArray(body.versions) ? body.versions.length : null,
        range: r.range ? { spec: r.range.spec, status: r.range.status, satisfiedBy: r.range.satisfiedBy || null } : null
      },
      where: (r.occurrences || []).map((o) => ({
        file: path.relative(root, o.file) || path.basename(o.file),
        line: o.line || null,
        source: o.source || 'source'
      }))
    };
  });
}

function renderText(entries, { root, version }) {
  if (!entries.length) return '  nothing to explain: every name that was checked is real\n';
  const lines = [];
  lines.push('  ' + entries.length + ' finding(s) in ' + root + '  ·  slopwright ' + version);
  for (const e of entries) {
    lines.push('');
    lines.push('  ' + e.verdict.toUpperCase() + '  ' + e.name + '  (' + e.ecosystem + ')');
    lines.push('    why      ' + e.reason);
    if (e.meaning) lines.push('    rule     ' + e.rule + ' - ' + e.meaning);
    const ev = e.evidence;
    const bits = ['registry ' + ev.registry, 'name ' + ev.name];
    if (ev.latest) bits.push('latest ' + ev.latest);
    if (ev.downloads !== null && ev.downloads !== undefined) bits.push('downloads ' + ev.downloads);
    if (ev.published) bits.push('published ' + String(ev.published).slice(0, 10));
    if (ev.versions !== null) bits.push(ev.versions + ' versions');
    lines.push('    evidence ' + bits.join(', '));
    if (ev.range) lines.push('    range    ' + ev.range.spec + ' -> ' + ev.range.status + (ev.range.satisfiedBy ? ' (' + ev.range.satisfiedBy + ')' : ''));
    if (e.age) lines.push('    age      ' + e.age.days + ' day(s), minimum ' + e.age.min);
    if (e.policy) lines.push('    policy   ' + e.policy);
    if (e.baselineExpired) lines.push('    baseline acceptance lapsed ' + e.baselineExpired.until);
    if (e.accepted) lines.push('    baseline accepted');
    if (e.dev) lines.push('    dev      yes');
    for (const w of e.where) lines.push('    where    ' + w.file + (w.line ? ':' + w.line : '') + (w.source === 'lock' ? ' (lock)' : ''));
  }
  return lines.join('\n') + '\n';
}

// Markdown, for a pull request comment: the same evidence, in a table a reader can
// scan, with the reasoning under it.
function renderMarkdown(entries, { root, version }) {
  if (!entries.length) return 'Nothing to explain: every name that was checked is real.\n';
  const lines = [];
  lines.push('### slopwright: ' + entries.length + ' finding(s)');
  lines.push('');
  lines.push('| Name | Registry | Verdict | Evidence | Why |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const e of entries) {
    const ev = e.evidence;
    const bits = [ev.name];
    if (ev.latest) bits.push('latest ' + ev.latest);
    if (ev.downloads !== null && ev.downloads !== undefined) bits.push(String(ev.downloads) + ' downloads');
    if (ev.versions !== null) bits.push(ev.versions + ' versions');
    lines.push('| `' + e.name + '` | ' + e.ecosystem + ' | ' + e.verdict + ' | ' + bits.join(', ') +
      ' | ' + String(e.reason).replace(/\|/g, '\\|') + ' |');
  }
  lines.push('');
  lines.push('_Rule meanings and file positions are in `slopwright explain --all`._');
  return lines.join('\n') + '\n';
}

module.exports = { collect, renderText, renderMarkdown };

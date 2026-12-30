'use strict';
const path = require('path');
const { RULES, fmtCount } = require('./rules.js');

function esc(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const LEVEL = { block: 'block', warn: 'warn', ok: 'ok', unknown: 'unknown' };

// One file, no assets, no scripts, no network: a report you can open from a
// download folder, attach to an issue, or show someone without a terminal.
function renderHtml({ root, results, summary, version, configPath = null }) {
  const counts = [
    ['blocked', summary.blocked], ['warned', summary.warned],
    ['ok', summary.ok], ['unchecked', summary.unknown]
  ];
  const rows = results.map((r) => {
    const where = (r.occurrences || []).map((o) => {
      const file = path.relative(process.cwd(), o.file) || path.basename(o.file);
      return esc(file) + (o.line ? ':' + o.line : '') + (o.source === 'lock' ? ' (lock)' : '');
    }).join('  ');
    // The range is the evidence behind a version verdict, so it is printed under
    // the reason rather than folded away.
    let range = '';
    if (r.range) {
      const label = r.range.tag ? 'tag ' + r.range.tag : r.range.spec;
      const detail = r.range.status === 'satisfied'
        ? esc(label) + ' &rarr; ' + esc(r.range.satisfiedBy)
        : r.range.status === 'unsatisfied'
          ? esc(label) + ' &rarr; nothing published'
          : esc(label) + ' &rarr; not checked';
      range = `<div class="range ${esc(r.range.status)}">${detail}</div>`;
    }
    const policy = r.policy ? `<div class="policy">policy: ${esc(r.policy)}</div>` : '';
    const via = r.parents && r.parents.length ? `<div class="via">via ${esc(r.parents.join(', '))}</div>` : '';
    // The columns a reader needs to know why a line says what it says: the
    // version's age, the policy that moved the verdict, and whether a baseline
    // accepted it or a baseline acceptance lapsed.
    const age = r.age
      ? `<span class="${r.age.days < r.age.min ? 'age young' : 'age'}">${r.age.days}d</span>`
      : '<span class="none">-</span>';
    const policyCell = r.policy ? esc(r.policy) : '<span class="none">-</span>';
    const baseline = r.baselineExpired
      ? `<span class="base expired">lapsed ${esc(r.baselineExpired.until)}</span>`
      : r.accepted ? '<span class="base accepted">accepted</span>' : '<span class="none">-</span>';
    return `      <tr class="row ${LEVEL[r.verdict]}">
        <td><span class="tag">${esc(r.verdict === 'block' ? 'BLOCK' : r.verdict === 'warn' ? 'WARN' : r.verdict)}</span></td>
        <td class="name">${esc(r.name)}</td>
        <td class="eco">${esc(r.ecosystem)}</td>
        <td>${esc(r.reason)}${range}${via}${policy}</td>
        <td class="agecell">${age}</td>
        <td class="policycell">${policyCell}</td>
        <td class="basecell">${baseline}</td>
        <td class="where">${where}</td>
      </tr>`;
  }).join('\n');

  const notes = [];
  if (configPath) notes.push('config: ' + esc(path.relative(process.cwd(), configPath)));
  if (summary.ignored) notes.push(summary.ignored + ' name(s) ignored by config');
  if (summary.skipped) notes.push(summary.skipped + ' lockfile name(s) not checked');
  if (summary.snapshotHits) notes.push(summary.snapshotHits + ' answer(s) from the snapshot of ' + esc(summary.snapshotDate));
  if (summary.rangesChecked) notes.push(summary.rangesChecked + ' range(s) checked against the published versions');
  if (summary.rangesUnchecked) notes.push(summary.rangesUnchecked + ' range(s) not checked');
  if (summary.silencedByPolicy) notes.push(summary.silencedByPolicy + ' finding(s) turned off by the rule policy');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>slopwright - ${esc(path.basename(root))}</title>
<style>
  :root { --ink:#10192b; --muted:#5a6b84; --line:#e1e6ec; --lime:#c9f24d; --red:#b3261e; --amber:#8a5a00; }
  * { box-sizing: border-box; }
  body { margin:0; padding:40px 32px 64px; font-family: -apple-system, "Segoe UI", Roboto, sans-serif; color:var(--ink); background:#fbfcfd; }
  header { max-width:1100px; margin:0 auto 28px; }
  h1 { font-size:26px; margin:0 0 6px; letter-spacing:-.01em; }
  .sub { color:var(--muted); font-size:14px; }
  .counts { display:flex; gap:28px; margin:22px 0 0; }
  .count { font-size:28px; font-weight:700; line-height:1; }
  .count span { display:block; font-size:12px; font-weight:600; letter-spacing:.1em; text-transform:uppercase; color:var(--muted); margin-top:6px; }
  .count.blocked { color:var(--red); } .count.warned { color:var(--amber); }
  table { width:100%; max-width:1100px; margin:0 auto; border-collapse:collapse; background:#fff;
          border:1px solid var(--line); border-radius:10px; overflow:hidden; table-layout:fixed; }
  th:nth-child(1), td:nth-child(1) { width:84px; }
  th:nth-child(2), td:nth-child(2) { width:16%; }
  th:nth-child(3), td:nth-child(3) { width:68px; }
  th:nth-child(4), td:nth-child(4) { width:25%; }
  th:nth-child(5), td:nth-child(5) { width:5%; }
  th:nth-child(6), td:nth-child(6) { width:7%; }
  th:nth-child(7), td:nth-child(7) { width:8%; }
  th:nth-child(8), td:nth-child(8) { width:22%; }
  td.name { word-break:break-word; }
  td.where { word-break:break-all; }
  th { text-align:left; font-size:11px; letter-spacing:.1em; text-transform:uppercase; color:var(--muted);
       padding:12px 14px; border-bottom:1px solid var(--line); background:#f4f7fa; }
  td { padding:12px 14px; border-bottom:1px solid var(--line); font-size:14px; vertical-align:top; }
  tr:last-child td { border-bottom:none; }
  .name { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-weight:600; }
  .eco { color:var(--muted); font-family: ui-monospace, monospace; font-size:12px; }
  .where { color:var(--muted); font-family: ui-monospace, monospace; font-size:12px; }
  .tag { display:inline-block; font-size:11px; font-weight:700; letter-spacing:.06em; padding:3px 7px; border-radius:4px; }
  .row.block .tag { background:#ffe3dc; color:#a32b12; }
  .row.warn .tag { background:#fff1cc; color:#7a5300; }
  .row.ok .tag { background:#e6f5c8; color:#3c5a00; }
  .row.unknown .tag { background:#eceff3; color:#5a6b84; }
  .row.ok td { color:#4a5a70; }
  .range { margin-top:6px; font-family: ui-monospace, monospace; font-size:12px; color:var(--muted); }
  .range.unsatisfied { color:var(--red); }
  .range.satisfied { color:#3c5a00; }
  .via { margin-top:4px; font-size:12px; color:var(--muted); }
  .policy { margin-top:4px; font-size:11px; letter-spacing:.06em; text-transform:uppercase; color:var(--muted); }
  .agecell, .policycell { font-size:12px; color:var(--muted); white-space:nowrap; }
  /* A lapsed date is longer than the column, so it wraps rather than running
     into the file path beside it. */
  .basecell { font-size:11px; color:var(--muted); overflow-wrap:anywhere; }
  .age.young { color:var(--amber); font-weight:600; }
  .base.accepted { color:#3c5a00; }
  .base.expired { color:var(--red); font-weight:600; }
  .none { color:#b6c0cf; }
  footer { max-width:1100px; margin:26px auto 0; color:var(--muted); font-size:12px; }
  .bar { height:6px; border-radius:3px; background:var(--line); max-width:1100px; margin:26px auto 0; overflow:hidden; display:flex; }
  .bar i { display:block; height:100%; }
</style>
</head>
<body>
<header>
  <h1>slopwright ${esc(version)}</h1>
  <div class="sub">${esc(path.basename(root))} &middot; ${summary.scanned} files scanned &middot; ${results.length} package name(s)</div>
  <div class="counts">
    ${counts.map(([label, n]) => `<div class="count ${label}">${n}<span>${label}</span></div>`).join('\n    ')}
  </div>
  <div class="bar">
    <i style="width:${results.length ? (summary.blocked / results.length) * 100 : 0}%;background:var(--red)"></i>
    <i style="width:${results.length ? (summary.warned / results.length) * 100 : 0}%;background:#e9b949"></i>
    <i style="width:${results.length ? (summary.ok / results.length) * 100 : 0}%;background:var(--lime)"></i>
  </div>
</header>
<table>
  <tr><th>Verdict</th><th>Package</th><th>Registry</th><th>Why</th><th>Age</th><th>Policy</th><th>Baseline</th><th>Where</th></tr>
${rows || '  <tr><td colspan="8">No package names found.</td></tr>'}
</table>
<footer>
  ${summary.blocked ? 'Do not install until these are fixed.' : 'Every name checked is real.'}
  ${notes.length ? '<br>' + notes.join(' &middot; ') : ''}
  <br>Rules: <code>docs/RULES.md</code>. Generated by slopwright, offline, no scripts and no external assets.
</footer>
</body>
</html>
`;
}

module.exports = { renderHtml };

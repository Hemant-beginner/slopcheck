'use strict';
// `slopwright report --merge`: several scans, one verdict. A monorepo or a CI
// matrix produces one JSON per job, and the thing a person needs is one answer:
// what did all of this find, and does the build pass.
const fs = require('fs');

// A file can be a single-root document or a multi-root one; both flatten to the
// same list of packages, each carrying the root it came from.
function flatten(doc, file) {
  const packages = [];
  if (Array.isArray(doc.roots)) {
    for (const section of doc.roots) {
      for (const pkg of section.packages || []) packages.push({ ...pkg, root: section.root });
    }
    return packages;
  }
  if (Array.isArray(doc.packages)) {
    const root = doc.root || file;
    for (const pkg of doc.packages) packages.push({ ...pkg, root });
    return packages;
  }
  return null;
}

function mergeDocs(docs) {
  const packages = [];
  const sources = [];
  for (const { file, doc, format, packages: ready } of docs) {
    // A caller that already normalised a format hands over packages; a JSON report is
    // flattened here, because that is the shape it already has.
    const flat = ready || flatten(doc, file);
    if (!flat) return { error: 'not a slopwright report: ' + file };
    const root = ready ? null : (doc.root || (doc.roots || []).map((r) => r.root).join(', ') || null);
    sources.push({ file, format: format || 'json', root, packages: flat.length });
    packages.push(...flat);
  }
  // The same name can be found in two roots. It is one finding, with both roots
  // named, because a reader wants the name and where it lives, not two rows.
  const byKey = new Map();
  for (const pkg of packages) {
    const key = pkg.ecosystem + ':' + pkg.name;
    const seen = byKey.get(key);
    if (!seen) { byKey.set(key, { ...pkg, roots: [pkg.root] }); continue; }
    if (!seen.roots.includes(pkg.root)) seen.roots.push(pkg.root);
    // The worse verdict wins, and its reason travels with it.
    const rank = { block: 0, warn: 1, unknown: 2, ok: 3 };
    if (rank[pkg.verdict] < rank[seen.verdict]) Object.assign(seen, { ...pkg, roots: seen.roots });
  }
  const merged = [...byKey.values()].sort((a, b) => {
    const rank = { block: 0, warn: 1, unknown: 2, ok: 3 };
    return rank[a.verdict] - rank[b.verdict] || a.name.localeCompare(b.name);
  });
  const count = (verdict) => merged.filter((p) => p.verdict === verdict && !p.accepted).length;
  const summary = {
    blocked: count('block'),
    warned: count('warn'),
    ok: count('ok'),
    unknown: count('unknown'),
    accepted: merged.filter((p) => p.accepted).length,
    reports: docs.length,
    roots: [...new Set(packages.map((p) => p.root))].length,
    names: merged.length
  };
  return { packages: merged, summary, sources, error: null };
}

// 15.0.0: a CI matrix does not produce one format. Three jobs write three different
// files, and the person reading the result needs one answer. Each reader below turns a
// document into the same package shape the JSON report already uses, and says what its
// format could not carry, so nothing is lost silently.
const LEVEL_TO_VERDICT = { error: 'block', warning: 'warn', note: 'unknown' };
const GITLAB_TO_VERDICT = { blocker: 'block', critical: 'block', major: 'block', minor: 'warn', info: 'unknown' };

function sarifPackages(doc, file) {
  const packages = [];
  for (const run of doc.runs || []) {
    for (const result of run.results || []) {
      const props = result.properties || {};
      const text = (result.message && result.message.text) || '';
      const at = text.indexOf(': ');
      const name = at > -1 ? text.slice(0, at) : text;
      const where = ((result.locations || [])[0] || {}).physicalLocation || null;
      const uri = where && where.artifactLocation ? where.artifactLocation.uri : null;
      packages.push({
        name,
        ecosystem: props.ecosystem || (result.ruleId === 'not-on-registry' ? 'unknown' : 'unknown'),
        verdict: props.verdict || LEVEL_TO_VERDICT[result.level] || 'unknown',
        rule: result.ruleId || null,
        reason: at > -1 ? text.slice(at + 2) : text,
        occurrences: uri ? [{ file: uri, line: (where.region && where.region.startLine) || null, source: 'source' }] : [],
        accepted: Boolean(result.suppressions && result.suppressions.length),
        root: file
      });
    }
  }
  return packages;
}

function gitlabPackages(doc, file) {
  return doc.map((entry) => {
    const description = String(entry.description || '');
    const open = description.indexOf(' (');
    const close = description.indexOf('): ');
    return {
      name: open > -1 ? description.slice(0, open) : description,
      ecosystem: open > -1 && close > open ? description.slice(open + 2, close) : 'unknown',
      verdict: GITLAB_TO_VERDICT[entry.severity] || 'unknown',
      rule: entry.check_name || null,
      reason: close > -1 ? description.slice(close + 3) : description,
      occurrences: entry.location ? [{ file: entry.location.path, line: (entry.location.lines || {}).begin || null, source: 'source' }] : [],
      accepted: false,
      root: file
    };
  });
}

function junitPackages(text, file) {
  const packages = [];
  for (const match of text.matchAll(/<testcase classname="([^"]*)" name="([^"]*)"[^>]*>([\s\S]*?)<\/testcase>|<testcase classname="([^"]*)" name="([^"]*)"[^>]*\/>/g)) {
    const classname = match[1] || match[4] || '';
    const name = match[2] || match[5] || '';
    const inner = match[3] || '';
    const ecosystem = classname.startsWith('slopwright.') ? classname.slice('slopwright.'.length) : 'unknown';
    if (ecosystem === 'rules') continue; // the per-rule view is a summary of the per-finding one
    const failure = /<(failure|error) type="([^"]*)" message="([^"]*)"/.exec(inner);
    const bare = name.replace(/ \(.*\)$/, '');
    packages.push({
      name: bare,
      ecosystem,
      verdict: !failure ? 'ok' : failure[1] === 'error' ? 'unknown' : (failure[2] === 'warn' ? 'warn' : 'block'),
      rule: null,
      reason: failure ? unescapeXml(failure[3]) : 'passed',
      occurrences: [],
      accepted: false,
      root: file
    });
  }
  return packages;
}

function unescapeXml(value) {
  return String(value).replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

// What each format is, read from the document rather than from its file extension: a
// report saved as .txt is still a report, and a file named .json that is not JSON is
// still refused.
function detect(raw) {
  const text = String(raw).trim();
  if (text.startsWith('<')) {
    if (/<testsuites|<testsuite/.test(text)) return { format: 'junit' };
    return { error: 'not a report this reads: XML that is not a JUnit document' };
  }
  let doc;
  try { doc = JSON.parse(text); }
  catch (err) { return { error: 'not a report this reads: ' + err.message }; }
  if (doc && Array.isArray(doc.runs)) return { format: 'sarif', doc };
  if (Array.isArray(doc)) {
    if (doc.every((entry) => entry && (entry.fingerprint || entry.check_name))) return { format: 'gitlab', doc };
    return { error: 'not a report this reads: a JSON list that is neither a GitLab report nor a scan' };
  }
  if (doc && (Array.isArray(doc.packages) || Array.isArray(doc.roots))) return { format: 'json', doc };
  return { error: 'not a report this reads: JSON without packages or runs' };
}

function readReports(files) {
  const docs = [];
  for (const file of files) {
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); }
    catch (err) { return { error: 'cannot read ' + file + ': ' + (err.code || err.message) }; }
    const seen = detect(raw);
    if (seen.error) return { error: file + ': ' + seen.error };
    docs.push({ file, format: seen.format, doc: seen.doc, raw });
  }
  return { docs };
}

function renderMerged(result) {
  const lines = [];
  for (const source of result.sources) {
    lines.push('  ' + String(source.packages).padStart(4) + '  ' + source.file + (source.root ? '  (' + source.root + ')' : ''));
  }
  lines.push('');
  for (const pkg of result.packages) {
    if (pkg.verdict === 'ok') continue;
    lines.push('  ' + pkg.verdict.toUpperCase().padEnd(6) + ' ' + pkg.name + '  ' + pkg.ecosystem + '  ' + pkg.reason +
      (pkg.roots && pkg.roots.length > 1 ? '  [' + pkg.roots.length + ' roots]' : ''));
  }
  if (result.packages.some((p) => p.verdict !== 'ok')) lines.push('');
  const s = result.summary;
  lines.push('  ' + s.blocked + ' blocked  ·  ' + s.warned + ' warned  ·  ' + s.ok + ' ok  ·  ' +
    s.unknown + ' unchecked  across ' + s.reports + ' report(s) and ' + s.roots + ' root(s)');
  if (s.accepted) lines.push('  ' + s.accepted + ' name(s) accepted by a baseline');
  return lines.join('\n') + '\n';
}

// The merged answer as one page: a monorepo's CI matrix produces one JSON per job,
// and the thing a person needs to read is one document. Same look as the single-scan
// page, and the same rule: one file, no assets, no scripts, no network.
function esc(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderMergedHtml(result, { version = null } = {}) {
  const s = result.summary;
  const findings = result.packages.filter((p) => p.verdict !== 'ok');
  const rows = findings.map((pkg) => {
    const roots = (pkg.roots || []).map(esc).join(', ');
    const where = (pkg.occurrences || []).map((o) => esc(o.file) + (o.line ? ':' + o.line : '')).join('  ');
    return `      <tr class="row ${esc(pkg.verdict)}">
        <td><span class="tag">${esc(pkg.verdict === 'block' ? 'BLOCK' : pkg.verdict === 'warn' ? 'WARN' : 'UNCHECKED')}</span></td>
        <td class="name">${esc(pkg.name)}</td>
        <td class="eco">${esc(pkg.ecosystem)}</td>
        <td>${esc(pkg.reason)}${pkg.accepted ? ' <span class="base">accepted</span>' : ''}</td>
        <td class="where">${where || roots}</td>
      </tr>`;
  }).join('\n');
  const sources = result.sources.map((source) =>
    `      <li><span class="n">${source.packages}</span> ${esc(source.file)}${source.root ? ' <span class="sub">(' + esc(source.root) + ')</span>' : ''}</li>`).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>slopwright - merged report</title>
<style>
  :root { --ink:#10192b; --muted:#5a6b84; --line:#e1e6ec; --lime:#c9f24d; --red:#b3261e; --amber:#8a5a00; }
  * { box-sizing: border-box; }
  body { margin:0; padding:40px 32px 64px; font-family: -apple-system, "Segoe UI", Roboto, sans-serif; color:var(--ink); background:#fbfcfd; }
  header, section { max-width:1100px; margin:0 auto 28px; }
  h1 { font-size:26px; margin:0 0 6px; letter-spacing:-.01em; }
  h2 { font-size:13px; letter-spacing:.1em; text-transform:uppercase; color:var(--muted); margin:0 0 12px; }
  .sub { color:var(--muted); font-size:14px; }
  .counts { display:flex; gap:28px; margin:22px 0 0; }
  .count { font-size:28px; font-weight:700; line-height:1; }
  .count span { display:block; font-size:12px; font-weight:600; letter-spacing:.1em; text-transform:uppercase; color:var(--muted); margin-top:6px; }
  .count.blocked { color:var(--red); } .count.warned { color:var(--amber); }
  ul { list-style:none; padding:0; margin:0; }
  li { font-size:14px; padding:6px 0; border-bottom:1px solid var(--line); }
  li .n { display:inline-block; min-width:34px; font-weight:700; }
  table { width:100%; border-collapse:collapse; background:#fff; border:1px solid var(--line); border-radius:10px; overflow:hidden; table-layout:fixed; }
  th:nth-child(1), td:nth-child(1) { width:104px; }
  th:nth-child(2), td:nth-child(2) { width:22%; }
  th:nth-child(3), td:nth-child(3) { width:120px; }
  th:nth-child(5), td:nth-child(5) { width:26%; }
  th { text-align:left; font-size:11px; letter-spacing:.1em; text-transform:uppercase; color:var(--muted); padding:10px 14px; background:#f4f6f9; }
  td { padding:12px 14px; font-size:14px; vertical-align:top; border-top:1px solid var(--line); }
  .row.block .tag { background:var(--red); color:#fff; }
  .row.warn .tag { background:var(--amber); color:#fff; }
  .row.unknown .tag { background:var(--muted); color:#fff; }
  .tag { display:inline-block; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:700; letter-spacing:.06em; }
  .name { font-family: ui-monospace, "SF Mono", Menlo, monospace; word-break:break-all; }
  .eco { color:var(--muted); font-size:13px; }
  .where { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size:12px; color:var(--muted); word-break:break-all; }
  .base { color:var(--muted); font-size:12px; }
  footer { max-width:1100px; margin:32px auto 0; color:var(--muted); font-size:12px; }
</style>
</head>
<body>
<header>
  <h1>Merged report</h1>
  <div class="sub">${esc(s.reports)} report(s) &middot; ${esc(s.roots)} root(s) &middot; ${esc(s.names)} distinct name(s)${version ? ' &middot; slopwright ' + esc(version) : ''}</div>
  <div class="counts">
    <div class="count blocked">${esc(s.blocked)}<span>blocked</span></div>
    <div class="count warned">${esc(s.warned)}<span>warned</span></div>
    <div class="count">${esc(s.ok)}<span>ok</span></div>
    <div class="count">${esc(s.unknown)}<span>unchecked</span></div>
  </div>
</header>
<section>
  <h2>Sources</h2>
  <ul>
${sources}
  </ul>
</section>
<section>
  <h2>${findings.length ? 'Findings' : 'No findings'}</h2>
  ${findings.length ? `<table>
    <thead><tr><th>Verdict</th><th>Name</th><th>Ecosystem</th><th>Why</th><th>Where</th></tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>` : '<div class="sub">Every name across every report is clean or accepted by a baseline.</div>'}
</section>
<footer>Generated by slopwright. One file, no assets, no network.</footer>
</body>
</html>
`;
}

module.exports = { detect, sarifPackages, gitlabPackages, junitPackages, unescapeXml, mergeDocs, readReports, renderMerged, renderMergedHtml, flatten };

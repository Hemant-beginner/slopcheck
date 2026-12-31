'use strict';
// A history of runs, one JSON object per line, so a scan can say what changed since
// the last one. The file is append-only and small: counts, the date, the root and the
// version, plus the names of the findings when a run records them.
// LIMIT: a signature made with a local key proves the file did not change here. It does not
// prove who was at the keyboard, and nothing in this tool claims it does.
const fs = require('fs');
const path = require('path');

const COUNTS = ['blocked', 'warned', 'ok', 'unknown'];

function read(file) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { entries: [], error: null };
    return { entries: [], error: 'cannot read ' + file + ' (' + (err.code || err.message) + ')' };
  }
  const entries = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    let entry;
    try { entry = JSON.parse(line); } catch (err) {
      // A history nobody can read is not a history: starting fresh would silently
      // forget what the team already knows.
      return { entries, error: 'line ' + (i + 1) + ' of ' + file + ' is not valid JSON' };
    }
    if (!entry || typeof entry !== 'object' || !entry.counts) {
      return { entries, error: 'line ' + (i + 1) + ' of ' + file + ' is not a history entry' };
    }
    entries.push(entry);
  }
  return { entries, error: null };
}

function append(file, entry) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(entry) + '\n');
}

// The change between two entries, count by count, with the sign a person reads.
function delta(previous, now) {
  const out = {};
  for (const key of COUNTS) {
    const before = (previous.counts && previous.counts[key]) || 0;
    const after = (now.counts && now.counts[key]) || 0;
    out[key] = { before, after, change: after - before };
  }
  return out;
}

function describe(deltaCounts) {
  const parts = COUNTS.filter((key) => deltaCounts[key].change !== 0).map((key) => {
    const d = deltaCounts[key];
    return d.after + ' ' + key + ' (' + (d.change > 0 ? '+' : '') + d.change + ')';
  });
  if (!parts.length) return 'no change since the last recorded run';
  return parts.join(', ') + ' since the last recorded run';
}

// The last `limit` entries, oldest first, each with the change since the entry before
// it: a table a person can read down, and the rows a JSON reader gets.
function trend(entries, limit = 10) {
  const rows = [];
  const start = Math.max(0, entries.length - limit);
  for (let i = start; i < entries.length; i++) {
    const entry = entries[i];
    const previous = i > 0 ? entries[i - 1] : null;
    const change = previous ? delta(previous, entry) : null;
    rows.push({
      at: entry.at,
      version: entry.version || null,
      runId: entry.runId || null,
      counts: entry.counts,
      change: change ? COUNTS.reduce((acc, key) => { acc[key] = change[key].change; return acc; }, {}) : null
    });
  }
  return rows;
}

function renderTrend(rows, file) {
  if (!rows.length) return '  no recorded runs in ' + file + ' yet\n';
  const cell = (value, change) => {
    const mark = change === null || change === undefined ? '   ' : change > 0 ? '+' + change : String(change);
    return String(value).padStart(6) + mark.padStart(5);
  };
  const lines = [];
  lines.push('slopwright  trend');
  lines.push('');
  lines.push('  ' + 'when'.padEnd(21) + 'blocked'.padStart(11) + 'warned'.padStart(11) + 'ok'.padStart(10) + 'unchecked'.padStart(14));
  for (const row of rows) {
    const when = String(row.at).replace('T', ' ').slice(0, 19);
    const change = row.change || {};
    lines.push('  ' + when.padEnd(21) +
      cell(row.counts.blocked, change.blocked) +
      cell(row.counts.warned, change.warned) +
      cell(row.counts.ok, change.ok) +
      cell(row.counts.unknown, change.unknown));
  }
  lines.push('');
  lines.push('  ' + rows.length + ' run(s) from ' + file + '; the mark after each count is the change since the run above');
  return lines.join('\n') + '\n';
}

// --- 8.9.0: the history page ----------------------------------------------------
// The trend is a table in a terminal. A page is what a person can open a month later
// and still read: every recorded run, and the names that appeared or went away
// between one run and the next.
function esc(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// What one run added and what it settled, from the names each entry recorded. An
// entry with no recorded names says so rather than reporting "nothing changed": the
// difference between "no new names" and "nobody wrote the names down" is the whole
// point of a record.
function transitions(entries, limit = 20) {
  const out = [];
  const start = Math.max(1, entries.length - limit);
  for (let i = start; i < entries.length; i++) {
    const before = entries[i - 1];
    const after = entries[i];
    const had = Array.isArray(before.findings) ? new Set(before.findings) : null;
    const now = Array.isArray(after.findings) ? new Set(after.findings) : null;
    const added = had && now ? [...now].filter((n) => !had.has(n)).sort() : null;
    const resolved = had && now ? [...had].filter((n) => !now.has(n)).sort() : null;
    out.push({
      from: before.at,
      to: after.at,
      version: after.version || null,
      runId: after.runId || null,
      added,
      resolved,
      recorded: Boolean(had && now),
      truncated: Boolean(before.findingsTruncated || after.findingsTruncated)
    });
  }
  return out;
}

// --- 18.1.0: compaction ------------------------------------------------------------
// A nightly monitor writes a run a day and most of them say nothing, which makes the file
// unreadable within a quarter. Compaction folds runs that record exactly the same thing
// into one entry that keeps the first and last time and the number folded: every change
// stays, and the quiet nights become one line that says how many they were.
function signature(entry) {
  return JSON.stringify({
    counts: entry.counts || null,
    findings: Array.isArray(entry.findings) ? entry.findings.slice().sort() : null,
    version: entry.version || null,
    root: entry.root || null
  });
}

function compact(entries) {
  const kept = [];
  let folded = 0;
  for (const entry of entries) {
    const last = kept[kept.length - 1];
    if (last && signature(last) === signature(entry)) {
      last.lastAt = entry.at;
      last.repeat = (last.repeat || 1) + 1;
      folded++;
      continue;
    }
    kept.push({ ...entry });
  }
  return { entries: kept, folded };
}

// The changes a history records, as pairs of added and resolved names. Compaction must
// leave this list exactly as it was: that is what "keeping every change" means.
function changes(entries) {
  const out = [];
  for (let i = 1; i < entries.length; i++) {
    const before = entries[i - 1];
    const after = entries[i];
    if (!Array.isArray(before.findings) || !Array.isArray(after.findings)) continue;
    const had = new Set(before.findings);
    const now = new Set(after.findings);
    const added = [...now].filter((n) => !had.has(n)).sort();
    const resolved = [...had].filter((n) => !now.has(n)).sort();
    if (added.length || resolved.length) out.push({ added, resolved });
  }
  return out;
}

// --- 18.2.0: signed entries --------------------------------------------------------
// An entry may carry a signature over its canonical JSON, made with a key on this machine.
// An entry nobody signed is not evidence that anything is wrong; it is evidence of
// nothing, and the report says which of the three it is.
const crypto = require('crypto');

function canonicalEntry(entry) {
  const body = {};
  for (const key of Object.keys(entry).sort()) {
    if (key === 'sig') continue;
    body[key] = entry[key];
  }
  return JSON.stringify(body);
}

function fingerprint(publicKeyPem) {
  return crypto.createHash('sha256').update(String(publicKeyPem)).digest('hex').slice(0, 16);
}

function signEntry(entry, privateKeyPem) {
  const value = crypto.sign(null, Buffer.from(canonicalEntry(entry), 'utf8'), privateKeyPem);
  const publicKeyPem = crypto.createPublicKey(privateKeyPem).export({ type: 'spki', format: 'pem' });
  return { ...entry, sig: { alg: 'ed25519', key: fingerprint(publicKeyPem), value: value.toString('base64') } };
}

// 'valid', 'invalid', or 'unsigned' - and the last is not a failure.
function verifyEntry(entry, publicKeyPem) {
  if (!entry || !entry.sig || !entry.sig.value) return 'unsigned';
  if (entry.sig.alg !== 'ed25519') return 'invalid';
  try {
    const ok = crypto.verify(null, Buffer.from(canonicalEntry(entry), 'utf8'), publicKeyPem,
      Buffer.from(entry.sig.value, 'base64'));
    return ok ? 'valid' : 'invalid';
  } catch (e) {
    return 'invalid';
  }
}

function verifyAll(entries, publicKeyPem) {
  const out = { valid: 0, invalid: 0, unsigned: 0, rows: [] };
  for (const entry of entries) {
    const state = verifyEntry(entry, publicKeyPem);
    out[state]++;
    if (state !== 'valid') out.rows.push({ at: entry.at || null, state });
  }
  return out;
}

const NAME_SHOWN = 12;

function listNames(names) {
  if (names === null) return '<span class="none">no names recorded for this run</span>';
  if (!names.length) return '<span class="none">none</span>';
  const shown = names.slice(0, NAME_SHOWN).map((n) => '<code>' + esc(n) + '</code>').join(' ');
  const rest = names.length - Math.min(names.length, NAME_SHOWN);
  return shown + (rest > 0 ? ' <span class="none">and ' + rest + ' more</span>' : '');
}

function renderPage({ file, entries, rows, changes, version, generatedAt }) {
  const first = entries.length ? String(entries[0].at).replace('T', ' ').slice(0, 19) : '';
  const last = entries.length ? String(entries[entries.length - 1].at).replace('T', ' ').slice(0, 19) : '';
  const peak = Math.max(1, ...entries.map((e) => (e.counts.blocked || 0) + (e.counts.warned || 0)));
  // One bar per run: its height is what a person has to deal with (blocked plus
  // warned), and the red part at the bottom is the blocked share of it.
  const bars = rows.map((row) => {
    const blocked = row.counts.blocked || 0;
    const warned = row.counts.warned || 0;
    const total = blocked + warned;
    const height = Math.max(2, Math.round((total / peak) * 40));
    const red = total ? Math.max(blocked ? 3 : 0, Math.round((blocked / total) * height)) : 0;
    const title = esc(String(row.at).replace('T', ' ').slice(0, 19) + ': ' + blocked + ' blocked, ' + warned + ' warned');
    return '<i title="' + title + '"><b style="height:' + height + 'px">' +
      (red ? '<u style="height:' + red + 'px"></u>' : '') + '</b></i>';
  }).join('');
  const table = rows.map((row) => {
    const c = row.change || {};
    const mark = (key) => (c[key] ? (c[key] > 0 ? '+' + c[key] : String(c[key])) : '');
    return `      <tr>
        <td class="when">${esc(String(row.at).replace('T', ' ').slice(0, 19))}</td>
        <td class="num blocked">${row.counts.blocked}${mark('blocked') ? '<em>' + mark('blocked') + '</em>' : ''}</td>
        <td class="num warned">${row.counts.warned}${mark('warned') ? '<em>' + mark('warned') + '</em>' : ''}</td>
        <td class="num ok">${row.counts.ok}${mark('ok') ? '<em>' + mark('ok') + '</em>' : ''}</td>
        <td class="num unknown">${row.counts.unknown}${mark('unknown') ? '<em>' + mark('unknown') + '</em>' : ''}</td>
        <td class="ver">${esc(row.version || '-')}</td>
      </tr>`;
  }).join('\n');
  const changed = changes.slice().reverse().map((t) => `    <section class="change">
      <h2>${esc(String(t.to).replace('T', ' ').slice(0, 19))}${t.runId ? ' <code class="runid">' + esc(t.runId) + '</code>' : ''} <span class="none">after ${esc(String(t.from).replace('T', ' ').slice(0, 19))}</span></h2>
      ${t.added && !t.added.length && t.resolved && !t.resolved.length
        ? '<div class="line quiet">No name was added or removed.</div>'
        : `<div class="line"><span class="label">new</span> ${listNames(t.added)}</div>
      <div class="line"><span class="label">gone</span> ${listNames(t.resolved)}</div>`}
      ${t.truncated ? '<div class="note">This run recorded only the first 500 finding names, so a name outside that list cannot appear here.</div>' : ''}
    </section>`).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>slopwright history - ${esc(file.split('/').pop())}</title>
<style>
  :root { --ink:#10192b; --muted:#5a6b84; --line:#e1e6ec; --lime:#c9f24d; --red:#b3261e; --amber:#8a5a00; }
  * { box-sizing: border-box; }
  body { margin:0; padding:40px 32px 64px; font-family: -apple-system, "Segoe UI", Roboto, sans-serif; color:var(--ink); background:#fbfcfd; }
  header, main, footer { max-width:960px; margin:0 auto; }
  h1 { font-size:26px; margin:0 0 6px; letter-spacing:-.01em; }
  .sub { color:var(--muted); font-size:14px; }
  .spark { display:flex; align-items:flex-end; gap:3px; height:40px; margin:26px 0 0; }
  .spark i { display:flex; align-items:flex-end; gap:1px; }
  .spark b { display:flex; align-items:flex-end; width:9px; background:#e9b949; border-radius:2px 2px 0 0; }
  .spark u { display:block; width:100%; background:#b3261e; border-radius:2px 2px 0 0; }
  .caption { color:var(--muted); font-size:12px; margin:8px 0 0; }
  table { width:100%; margin:22px 0 0; border-collapse:collapse; background:#fff; border:1px solid var(--line); border-radius:10px; overflow:hidden; }
  th { text-align:left; font-size:11px; letter-spacing:.1em; text-transform:uppercase; color:var(--muted); padding:12px 14px; border-bottom:1px solid var(--line); background:#f4f7fa; }
  td { padding:10px 14px; border-bottom:1px solid var(--line); font-size:14px; }
  tr:last-child td { border-bottom:none; }
  td.when { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size:12px; color:var(--muted); white-space:nowrap; }
  td.num { font-weight:600; }
  td.num em { font-style:normal; font-weight:400; font-size:11px; color:var(--muted); margin-left:6px; }
  td.num.blocked { color:var(--red); } td.num.warned { color:var(--amber); }
  td.ver { color:var(--muted); font-family: ui-monospace, monospace; font-size:12px; }
  h2 { font-size:15px; margin:0 0 10px; font-weight:600; }
  section.change { background:#fff; border:1px solid var(--line); border-radius:10px; padding:16px 18px; margin:0 0 12px; }
  .line { font-size:13px; margin:6px 0; line-height:1.9; }
  .line.quiet { color:var(--muted); font-size:12px; }
  .label { display:inline-block; min-width:52px; font-size:11px; letter-spacing:.1em; text-transform:uppercase; color:var(--muted); }
  code { font-family: ui-monospace, monospace; font-size:12px; background:#f4f7fa; padding:2px 6px; border-radius:4px; }
  .none { color:#8b98a8; font-size:12px; }
  .note { margin-top:10px; font-size:12px; color:var(--muted); }
  code.runid { font-size:11px; color:var(--muted); background:#f4f7fa; }
  h3 { font-size:12px; letter-spacing:.1em; text-transform:uppercase; color:var(--muted); margin:34px 0 12px; }
  footer { margin-top:26px; color:var(--muted); font-size:12px; }
</style>
</head>
<body>
<header>
  <h1>slopwright history</h1>
  <div class="sub">${entries.length} recorded run(s) &middot; ${esc(first)} to ${esc(last)} &middot; ${esc(file.split('/').pop())}</div>
  <div class="spark">${bars}</div>
  <div class="caption">One bar per run: height is blocked plus warned, the red part is the blocked share.</div>
</header>
<main>
<table>
  <tr><th>Run</th><th>Blocked</th><th>Warned</th><th>OK</th><th>Unchecked</th><th>Version</th></tr>
${table}
</table>
<h3>What changed</h3>
${changed || '    <div class="none">One run recorded, so there is nothing to compare it with yet.</div>'}
</main>
<footer>
  Counts are as recorded; the number after each count is the change since the run above.
  Generated by slopwright ${esc(version)} on ${esc(generatedAt)}, from a file this tool appended to.
  No scripts, no external assets.
</footer>
</body>
</html>
`;
}

// 18.7.0: retention. A history that grows forever is a file people stop committing, so
// old entries can be dropped - but not an entry a live waiver cites: that entry is the
// evidence the decision was taken against, and deleting it leaves the waiver referring to
// nothing. The three groups are kept apart so the caller can say which is which.
function retention(entries, days, now = new Date()) {
  const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
  const keep = [];
  const drop = [];
  for (const entry of entries) {
    if (entry.at && entry.at < cutoff) drop.push(entry);
    else keep.push(entry);
  }
  return { cutoff, keep, drop };
}

module.exports = { retention, signEntry, verifyEntry, verifyAll, canonicalEntry, compact, changes, signature, read, append, delta, describe, trend, renderTrend, transitions, renderPage, COUNTS };


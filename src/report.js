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

function printReport({ root, results, summary, colour, stream = process.stdout, configPath = null, changed = null, provenance = null, manifests = null, outages = null, throttle = null, answerAges = null, groupBy = null, codeowners = null }) {
  const p = makePaint(colour);
  const out = [];
  out.push('');
  const label = rel(process.cwd(), root) || path.basename(root) || '.';
  const where = configPath ? p('dim', '  ·  config ' + rel(process.cwd(), configPath)) : '';
  out.push(p('bold', 'slopwright') + p('dim', '  ' + label) + where);
  if (changed) out.push(p('dim', '  changed since ' + changed.ref + ': ' + changed.files + ' file(s)'));
  // 24.5.0: an outage is the first thing a reader needs, because it explains every
  // unchecked name below it. A run in an outage never reads as clean: the names stay
  // unchecked, the count says so, and the exit is 2.
  if (outages && outages.length) {
    for (const outage of outages) {
      out.push('  ' + p('block', 'registry outage') + '  ' + (outage.endpoint || outage.ecosystem) +
        (outage.httpStatus ? ' answered HTTP ' + outage.httpStatus : ' did not answer') +
        ' on ' + outage.date + ' - ' + outage.names + ' name(s) were not checked');
    }
  }
  // 24.6.0: what the throttle cost, as one fact, right after any outage line. A person
  // reading a run full of unchecked names needs to know whether the registry said no or the
  // limiter stopped asking.
  // 25.8.0: answers that came from the archive say how old they are, per ecosystem.
  if (answerAges && answerAges.length) {
    for (const age of answerAges) {
      const newest = age.newestDays === null ? 'undated' : age.newestDays + ' day(s)';
      const oldest = age.oldestDays === null ? 'undated' : age.oldestDays + ' day(s)';
      out.push('  ' + p('dim', 'answers') + '  ' + age.ecosystem + ': ' + age.count + ' from the archive, newest ' +
        newest + ', oldest ' + oldest);
    }
  }
  if (throttle) {
    const window = (throttle.windows || [])[0] || null;
    const where = window ? window.host + ' spaced requests ' + window.gapMs + 'ms apart' : 'the limiter slowed the run';
    const cost = throttle.declined + ' retr' + (throttle.declined === 1 ? 'y' : 'ies') + ' not sent, ' +
      throttle.unchecked + ' name(s) not checked';
    out.push('  ' + p('warn', 'throttled') + '  ' + where + ' - ' + cost);
  }
  out.push('');
  if (!results.length) out.push('  no package names found');
  const width = results.reduce((w, r) => Math.max(w, r.name.length), 0);
  const findingLines = (r) => {
    const lines = [];
    const pad = ' '.repeat(Math.max(0, width - r.name.length));
    const label = r.accepted ? 'ACCEPT' : LABEL[r.verdict];
    // 10.7.0: where the name was asked for is part of the finding. A dev-only
    // typo and one that ships are the same rule and a different problem.
    const kinds = (r.kinds || []).filter((k) => k !== 'dependencies' && k !== 'requirements' && k !== 'import' && k !== 'manifest');
    const kindTag = kinds.length ? '  [' + kinds.join(', ') + ']' : '';
    lines.push('  ' + p(r.accepted ? 'dim' : r.verdict, label) + '  ' + (r.id ? p('dim', r.id) + '  ' : '') + r.name + pad + '  ' +
      p('dim', r.ecosystem.padEnd(5)) + '  ' + r.reason + p('dim', kindTag) +
      // 16.5.0: a note rides beside the reason and never changes the verdict.
      (r.note ? p('dim', ' [' + r.note + ']') : ''));
    const where = (r.occurrences || []).slice(0, 3)
      .map((o) => rel(process.cwd(), o.file) + (o.cell ? ':' + o.cell : '') + (o.line ? ':' + o.line : '') + (o.source === 'lock' ? ' (lock)' : ''))
      .join('  ');
    if (where) lines.push('         ' + p('dim', where));
    if (r.parents && r.parents.length) lines.push('         ' + p('dim', 'via ' + r.parents.join(', ')));
    return lines;
  };
  // 26.2.0: grouped, the same findings are read as work rather than as a list. The heading
  // carries what the group is and how bad it is; the findings underneath are unchanged, so
  // nothing a person already reads moves except where it sits.
  if (groupBy && results.length) {
    const grouping = require('./grouping.js');
    const groups = grouping.groupFindings(results, groupBy, { root, codeowners });
    for (const group of groups) {
      const live = group.results.filter((r) => !r.accepted);
      const parts = [];
      const count = (verdict) => live.filter((r) => r.verdict === verdict).length;
      for (const [verdict, word] of [['block', 'blocked'], ['warn', 'warned'], ['unknown', 'unchecked'], ['ok', 'ok']]) {
        if (count(verdict)) parts.push(count(verdict) + ' ' + word);
      }
      if (group.results.length - live.length) parts.push((group.results.length - live.length) + ' accepted');
      out.push('  ' + p('bold', group.heading) + p('dim', '  ' + parts.join(', ')));
      for (const r of group.results) out.push(...findingLines(r));
      out.push('');
    }
  } else {
    for (const r of results) out.push(...findingLines(r));
  }
  out.push('');
  // Accepted names are counted separately, so the numbers match the exit code.
  const live = results.filter((r) => !r.accepted);
  const count = (verdict) => live.filter((r) => r.verdict === verdict).length;
  out.push('  ' + count('block') + ' blocked  ·  ' + count('warn') + ' warned  ·  ' +
    count('ok') + ' ok  ·  ' + count('unknown') + ' unchecked');
  // 26.5.0: who owns the work, from CODEOWNERS. A count per team is the sentence a large
  // repository actually acts on; without CODEOWNERS there is nothing to say and nothing is said.
  if (summary.owners && summary.owners.length) {
    const parts = summary.owners.slice(0, 6).map((row) =>
      row.owner + ' ' + row.findings + (row.blocked ? ' (' + row.blocked + ' blocked)' : ''));
    out.push('  ' + p('dim', 'owners: ' + parts.join(', ') +
      (summary.owners.length > 6 ? ', and ' + (summary.owners.length - 6) + ' more' : '')));
  }
  if (summary.baselineExpired > 0) {
    out.push('  ' + p('warn', summary.baselineExpired + ' baseline acceptance(s) expired and no longer apply'));
  }
  if (summary.accepted > 0) {
    out.push('  ' + p('dim', summary.accepted + ' name(s) accepted by the baseline'));
  }
  // 9.8.0: where the answers came from, in one line. A scan that says how much of it was
  // fresh is a scan a person can audit; one that only says "green" is not.
  if (provenance && (provenance.live || provenance.cache || provenance.snapshot || provenance.refused)) {
    const parts = [];
    if (provenance.live) parts.push(provenance.live + ' live');
    if (provenance.cache) parts.push(provenance.cache + ' from cache');
    if (provenance.snapshot) parts.push(provenance.snapshot + ' from the snapshot' + (provenance.snapshotDate ? ' of ' + provenance.snapshotDate : ''));
    if (provenance.refused) parts.push(provenance.refused + ' refused');
    out.push('  ' + p('dim', 'answers: ' + parts.join(', ')));
  }
  // 15.5.0: names split across mirrors, and whether any of them stopped answering.
  if (summary.mirrors && summary.mirrors.length) {
    const parts = summary.mirrors.map((entry) => entry.endpoint + ' ' + entry.mirrors + ' mirrors' +
      (entry.down ? ', ' + entry.down + ' down (its share moved)' : ''));
    out.push('  ' + p('dim', 'mirrors: ' + parts.join(', ')));
  }
  // 15.4.0: the window each host settled on. A scan of a hundred thousand names is
  // slow for a reason, and the reason is usually one registry.
  if (summary.concurrency && summary.concurrency.length) {
    const parts = summary.concurrency.map((host) => host.host + ' ' + host.gapMs + 'ms (' +
      host.requests + ' request' + (host.requests === 1 ? '' : 's') +
      (host.throttled ? ', ' + host.throttled + ' refused' : '') + ')');
    out.push('  ' + p('dim', 'request spacing: ' + parts.join(', ')));
  }
  // 15.2.0: which manifests were read and which were taken from the record, with
  // the hash of each, so "skipped" is something a person can check.
  if (manifests && manifests.files && manifests.files.length) {
    const rows = manifests.files.map((row) => Object.assign({}, row, { file: path.resolve(root, row.file) }));
    for (const line of require('./manifests.js').render(
      { read: manifests.read, skipped: manifests.skipped, files: rows }, { root })) {
      out.push(p('dim', line));
    }
  }
  if (summary.snapshotHits > 0) {
    const which = summary.snapshotSource === 'supplied'
      ? 'the snapshot supplied to this run, dated ' + (summary.snapshotDate || 'unknown date')
      : 'the bundled snapshot of ' + (summary.snapshotDate || 'unknown date');
    out.push('  ' + p('dim', summary.snapshotHits + ' answer(s) from ' + which + ', no network'));
  }
  if (summary.rangesChecked > 0) {
    out.push('  ' + p('dim', summary.rangesChecked + ' range(s) checked against the versions the registry publishes'));
  }
  if (summary.rangesUnchecked > 0) {
    out.push('  ' + p('dim', summary.rangesUnchecked + ' range(s) not checked: a shape this tool does not read, or no recorded version list'));
  }
  // 12.6.0: an install script runs code on the machine that installs the package.
  // That is information, so it is printed as information: a line naming the
  // packages, and a line saying how many could not be answered at all.
  const scripts = summary.installScripts;
  if (scripts && scripts.present > 0) {
    const named = results.filter((r) => r.installScript && r.installScript.status === 'present')
      .map((r) => r.name + (r.installScript.where ? ' (' + r.installScript.where + ')' : ''));
    const shown = named.slice(0, 8).join(', ') + (named.length > 8 ? ', and ' + (named.length - 8) + ' more' : '');
    out.push('  ' + p('dim', scripts.present + ' package(s) run code at install time: ' + shown));
  }
  if (scripts && scripts.unknown > 0) {
    out.push('  ' + p('dim', scripts.unknown + ' name(s): whether they run code at install time is unknown, because that registry publishes no flag for it'));
  }
  // 12.8.0: a signature that verifies, and one that does not. Unsigned is the normal
  // state of most of the registry, so it is counted in the summary and not printed as
  // a line of its own.
  const sigs = summary.signatures;
  if (sigs && sigs.invalid > 0) {
    out.push('  ' + p('block', sigs.invalid + ' release(s) failed their registry signature'));
  }
  if (sigs && sigs.verified > 0) {
    out.push('  ' + p('dim', sigs.verified + ' release(s) carry a signature that verifies against the registry key'));
  }
  if (summary.diffSkipped > 0) {
    out.push('  ' + p('dim', summary.diffSkipped + ' name(s) not added by this diff, not re-checked'));
  }
  if (summary.sinceSkipped > 0) {
    out.push('  ' + p('dim', summary.sinceSkipped + ' name(s) unchanged since the older lock, not re-checked'));
  }
  if (summary.ageJudged > 0) {
    // 22.4.0: the window can differ by kind and by scope, so the line names one only when
    // there is one number to name.
    const window = summary.minAgeDays > 0
      ? 'the ' + summary.minAgeDays + '-day minimum age'
      : 'the minimum age its policy sets';
    out.push('  ' + p('dim', summary.ageJudged + ' name(s) judged against ' + window));
  }
  if (summary.ageUnchecked > 0) {
    out.push('  ' + p('dim', summary.ageUnchecked + ' name(s) had no publish date, so the age policy could not judge them'));
  }
  if (summary.skipped > 0) {
    out.push('  ' + p('dim', summary.skipped + ' lockfile name(s) not checked (raise --max-lock)'));
  }
  if (summary.notFromRegistry > 0) {
    const byKind = summary.notFromRegistryKinds || null;
    const detail = byKind && Object.keys(byKind).length
      ? Object.entries(byKind).sort().map(([kind, n]) => n + ' ' + kind).join(', ')
      : 'workspace, file, git, url, editable';
    out.push('  ' + p('dim', summary.notFromRegistry + ' spec(s) skipped, not from a public registry: ' + detail));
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
  lines.push('## slopwright ' + version);
  lines.push('');
  lines.push('`' + root + '`');
  lines.push('');
  lines.push(renderMarkdown({ results, summary }).replace(/^### Slopwright\n\n/, '').replace(/\n$/, ''));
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
  lines.push('### Slopwright');
  lines.push('');
  if (!results.length) {
    lines.push('No package names found.');
    return lines.join('\n') + '\n';
  }
  // 14.4.0: a pull request is read on a first screen. The counts and the blocked names
  // come first, because those are the names somebody has to fix; everything else is one
  // click away inside a details block, because a two-hundred-row table is a table
  // nobody reads.
  const blocked = results.filter((r) => r.verdict === 'block' && !r.accepted);
  const row = (r) => {
    const where = (r.occurrences || []).slice(0, 2)
      .map((o) => '`' + rel(process.cwd(), o.file) + (o.line ? ':' + o.line : '') + '`')
      .join('<br>');
    const verdict = r.verdict === 'block' ? '**BLOCK**' : r.verdict === 'warn' ? 'warn' : r.verdict;
    return '| `' + r.name + '` | ' + r.ecosystem + ' | ' + verdict + ' | ' + String(r.reason).replace(/\|/g, '\\|') + ' | ' + where + ' |';
  };
  lines.push('**' + summary.blocked + ' blocked, ' + summary.warned + ' warned, ' + summary.ok +
    ' ok, ' + summary.unknown + ' unchecked** across ' + summary.scanned + ' files.');
  if (blocked.length) {
    lines.push('');
    lines.push('**Blocked names**');
    lines.push('');
    lines.push('| Package | Registry | Verdict | Why | Where |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const r of blocked) lines.push(row(r));
  }
  const rest = results.filter((r) => !(r.verdict === 'block' && !r.accepted));
  if (rest.length) {
    lines.push('');
    lines.push('<details><summary>All ' + results.length + ' name(s) checked</summary>');
    lines.push('');
    lines.push('| Package | Registry | Verdict | Why | Where |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const r of rest) lines.push(row(r));
    lines.push('');
    lines.push('</details>');
  }
  lines.push('');
  if (summary.skipped) lines.push(summary.skipped + ' lockfile name(s) not checked (raise `--max-lock`).');
  if (summary.notFromRegistry) lines.push(summary.notFromRegistry + ' spec(s) skipped: not from a public registry.');
  if (summary.ignored) lines.push(summary.ignored + ' name(s) ignored by config.');
  if (summary.blocked > 0) {
    lines.push('');
    lines.push('Do not install until these are fixed.');
  }
  return lines.join('\n') + '\n';
}

// --- 9.1.0: findings on the line ---------------------------------------------------
// A table is for a person reading a report. An editor and a CI log want the line the
// name is on, in the shape every compiler has printed since forever:
//   path:line:col: severity: message (rule)
// One line per place a finding appears, because an editor puts a squiggle on a line and
// a finding that appears in three files belongs on three lines.
const SEVERITY = { block: 'error', warn: 'warning', unknown: 'information' };

function renderVscode({ results, root }) {
  const lines = [];
  for (const result of results) {
    const severity = SEVERITY[result.verdict];
    if (!severity) continue;
    const rule = result.rule ? ' (' + result.rule + ')' : '';
    // 17.5.0: the fix is the thing a person acts on, so the line an editor reads carries
    // it too: [fix: lodash] after the rule.
    const fix = result.near && result.near.name && result.verdict === 'block' ? ' [fix: ' + result.near.name + ']' : '';
    const message = severity + ': ' + result.ecosystem + ':' + result.name + ' - ' + result.reason + rule + fix;
    const where = (result.occurrences && result.occurrences.length)
      ? result.occurrences
      : [{ file: path.join(root, 'package.json'), line: 1 }];
    for (const occurrence of where) {
      const file = path.relative(process.cwd(), occurrence.file) || path.basename(occurrence.file);
      lines.push(file + ':' + (occurrence.line || 1) + ':1: ' + message);
    }
  }
  return lines.length ? lines.join('\n') + '\n' : '';
}

// --- 17.5.0: the same finding as a language-server diagnostic ----------------------
// The vscode line exists for a CI log, where a line is all the room there is. An editor
// can show more: the rule as the code, a link to what the rule means, and the fix in the
// data the client reads. This is the shape LSP defines, and nothing here needs a server.
const LSP_SEVERITY = { block: 1, warn: 2, unknown: 3 };
const RULE_DOC = 'https://github.com/Hemant-beginner/slopwright/blob/main/docs/RULES.md#';

function renderLsp({ results, root }) {
  const out = [];
  for (const result of results) {
    const severity = LSP_SEVERITY[result.verdict];
    if (!severity) continue;
    const where = (result.occurrences && result.occurrences.length)
      ? result.occurrences
      : [{ file: path.join(root, 'package.json'), line: 1 }];
    for (const occurrence of where) {
      const line = Math.max(0, (occurrence.line || 1) - 1);
      const diagnostic = {
        range: { start: { line, character: 0 }, end: { line, character: 1000 } },
        severity,
        code: result.rule || null,
        source: 'slopwright',
        message: result.ecosystem + ':' + result.name + ' - ' + result.reason,
        data: { name: result.name, ecosystem: result.ecosystem, verdict: result.verdict }
      };
      if (result.rule) diagnostic.codeDescription = { href: RULE_DOC + result.rule };
      if (result.near && result.near.name && result.verdict === 'block') {
        diagnostic.data.fix = { name: result.near.name, newText: result.near.name };
      }
      out.push({
        uri: 'file://' + path.resolve(occurrence.file),
        diagnostic
      });
    }
  }
  return JSON.stringify(out, null, 2) + '\n';
}

module.exports = { printReport, renderMarkdown, renderJobSummary, renderVscode, renderLsp, COLORS };


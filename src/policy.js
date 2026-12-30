'use strict';
// `slopcheck policy lint`: everything the tool will believe about a project, read
// and judged without scanning a single file and without touching the network.
// A policy nobody can read is worse than no policy, because it looks like one.
const fs = require('fs');
const path = require('path');
const configFile = require('./config.js');

const today = () => new Date().toISOString().slice(0, 10);

// One reader for baseline entries, used by the scan and by the linter, so the
// two can never disagree about what a baseline says.
function parseBaseline(doc, file) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return { error: 'bad baseline ' + file + ': the file must contain one JSON object' };
  }
  if (!Array.isArray(doc.names)) return { error: 'bad baseline ' + file + ': "names" must be a list' };
  const entries = new Map();
  const duplicates = [];
  for (let i = 0; i < doc.names.length; i++) {
    const entry = doc.names[i];
    const bad = (why) => ({ error: 'bad baseline ' + file + ': names[' + i + '] ' + why });
    let parsed;
    if (typeof entry === 'string') parsed = { name: entry, reason: null, until: null };
    else if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return bad('must be a name or an object');
    else if (typeof entry.name !== 'string' || !entry.name) return bad('needs a "name"');
    else if ('reason' in entry && typeof entry.reason !== 'string') return bad('"reason" must be text');
    else if ('until' in entry && !/^\d{4}-\d{2}-\d{2}$/.test(String(entry.until))) return bad('"until" must be a date, YYYY-MM-DD');
    else parsed = { name: entry.name, reason: entry.reason || null, until: entry.until || null };
    if (entries.has(parsed.name)) duplicates.push(parsed.name);
    entries.set(parsed.name, parsed);
  }
  return { entries, duplicates, saved: doc.saved || null, error: null };
}

function check(id, status, detail) { return { id, status, detail }; }

function lint({ root, flags }) {
  const checks = [];
  const warnings = [];
  const errors = [];

  // The config, as the scan would read it.
  let loaded;
  try {
    loaded = flags.config ? configFile.load(root, flags.config) : configFile.load(root);
  } catch (err) {
    return { checks: [check('config', 'fail', err.message)], errors: [err.message], warnings: [], exitCode: 2 };
  }
  const config = loaded.config || {};
  const ignores = (config.ignore || []).map((e) => (typeof e === 'string' ? { name: e, until: null } : e));
  const expiredIgnores = ignores.filter((e) => e.until && e.until < today());
  const ignoreNames = new Set();
  const duplicateIgnores = [];
  for (const e of ignores) {
    if (ignoreNames.has(e.name)) duplicateIgnores.push(e.name);
    ignoreNames.add(e.name);
  }
  checks.push(check('config', 'ok', (loaded.path || 'no config; defaults apply') +
    ' (' + ignores.length + ' ignore(s), ' + ((config.scopes || []).length) + ' scope(s), minAgeDays ' +
    (Number.isInteger(config.minAgeDays) ? config.minAgeDays : 0) + ')'));
  if (expiredIgnores.length) {
    const detail = expiredIgnores.length + ' ignore(s) expired and no longer apply: ' +
      expiredIgnores.map((e) => e.name + ' (until ' + e.until + ')').join(', ');
    checks.push(check('ignores', 'warn', detail));
    warnings.push(detail);
  } else {
    checks.push(check('ignores', 'ok', ignores.length ? 'none expired' : 'none to expire'));
  }
  if (duplicateIgnores.length) {
    const detail = 'listed twice: ' + duplicateIgnores.join(', ');
    checks.push(check('ignores', 'warn', detail));
    warnings.push(detail);
  }

  // The rule policy: known rules, known severities. The parser already refuses
  // both, so this line is the proof that it did.
  const rules = config.rules || {};
  checks.push(check('rules', 'ok', Object.keys(rules).length
    ? Object.entries(rules).map(([id, sev]) => id + '=' + sev).join(', ')
    : 'no rule overrides'));

  // The baseline.
  if (!flags.baseline) {
    checks.push(check('baseline', 'ok', 'no baseline named (--baseline)'));
  } else {
    const file = path.resolve(flags.baseline);
    let doc;
    try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (err) {
      const detail = 'cannot read the baseline at ' + file + ': ' + (err.code || err.message);
      return { checks: checks.concat([check('baseline', 'fail', detail)]), errors: [detail], warnings, exitCode: 2 };
    }
    const parsed = parseBaseline(doc, file);
    if (parsed.error) {
      return { checks: checks.concat([check('baseline', 'fail', parsed.error)]), errors: [parsed.error], warnings, exitCode: 2 };
    }
    const entries = [...parsed.entries.values()];
    const expired = entries.filter((e) => e.until && e.until < today());
    checks.push(check('baseline', 'ok', entries.length + ' entr' + (entries.length === 1 ? 'y' : 'ies') + ' in ' + file +
      (parsed.saved ? ', saved ' + parsed.saved : '')));
    if (expired.length) {
      const detail = expired.length + ' acceptance(s) expired and no longer apply: ' +
        expired.map((e) => e.name + ' (until ' + e.until + ')').join(', ');
      checks.push(check('baseline', 'warn', detail));
      warnings.push(detail);
    }
    if (parsed.duplicates.length) {
      const detail = 'listed twice in the baseline: ' + parsed.duplicates.join(', ');
      checks.push(check('baseline', 'warn', detail));
      warnings.push(detail);
    }
  }

  const sentence = errors.length
    ? 'The policy is broken: ' + errors[0]
    : warnings.length
      ? 'The policy reads, with ' + warnings.length + ' thing(s) to fix: ' + warnings[0]
      : 'The policy reads: nothing is expired, duplicated, or unknown.';
  return { checks, errors, warnings, sentence, exitCode: errors.length ? 2 : warnings.length ? 1 : 0 };
}

const MARK = { ok: 'ok  ', warn: 'warn', fail: 'FAIL' };

function renderLint(result) {
  const lines = [];
  for (const c of result.checks) lines.push('  ' + MARK[c.status] + '  ' + c.id.padEnd(10) + ' ' + c.detail);
  lines.push('');
  lines.push('  ' + result.sentence);
  lines.push('  nothing was scanned, and no registry was asked.');
  return lines.join('\n') + '\n';
}

module.exports = { lint, renderLint, parseBaseline };

'use strict';
// `slopwright policy lint`: everything the tool will believe about a project, read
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

// 13.4.0: how many waivers a policy tolerates. Counted from the resolved policy, so a
// chain that spreads its silences across three files is counted as the one list it
// becomes. Over the cap is a refusal: a policy everybody waives is not a policy.
function budgetReport(ignores, budget) {
  const counts = { total: (ignores || []).length };
  for (const entry of ignores || []) {
    const at = String(entry.name || '').indexOf(':');
    if (at < 1) continue;
    const ecosystem = String(entry.name).slice(0, at).toLowerCase();
    counts[ecosystem] = (counts[ecosystem] || 0) + 1;
  }
  const over = [];
  for (const [key, cap] of Object.entries(budget || {})) {
    const used = counts[key] || 0;
    if (used > cap) over.push(used + ' ' + (key === 'total' ? 'waiver(s) in total' : key + ' waiver(s)') + ', cap ' + cap);
  }
  const detail = over.length
    ? 'over the waiver budget: ' + over.join('; ') + ' - a policy everyone waives is not a policy'
    : Object.entries(budget || {}).map(([key, cap]) => key + ' ' + (counts[key] || 0) + '/' + cap).join(', ');
  return { ok: over.length === 0, detail, counts };
}

// 13.3.0: what a waiver must carry to be one. Used by the linter and by a policy
// linted on its own, so the two cannot disagree about what a complete waiver is. An
// expiry that has passed is reported where dates are read, once.
function waiverReport(ignores, opts = {}) {
  const waivers = (ignores || []).map((entry) => ({
    name: entry.name,
    reason: entry.reason || null,
    until: entry.until || null,
    owner: entry.owner || null,
    ticket: entry.ticket || null
  }));
  const problems = [];
  const noReason = waivers.filter((w) => !w.reason);
  const noExpiry = waivers.filter((w) => !w.until);
  const noOwner = waivers.filter((w) => !w.owner);
  if (noReason.length) problems.push(noReason.length + ' with no reason: ' + noReason.map((w) => w.name).join(', '));
  if (noExpiry.length) problems.push(noExpiry.length + ' with no expiry: ' + noExpiry.map((w) => w.name).join(', '));
  if (noOwner.length) problems.push(noOwner.length + ' with no owner: ' + noOwner.map((w) => w.name).join(', '));
  // The linter reports an expired waiver in its own date check, so it asks for this
  // one to stay quiet; a policy linted on its own has no other line to say it.
  if (opts.expired) {
    const past = waivers.filter((w) => w.until && w.until < today());
    if (past.length) problems.push(past.length + ' whose expiry has passed: ' + past.map((w) => w.name + ' (until ' + w.until + ')').join(', '));
  }
  return { count: waivers.length, problems, waivers };
}

// 22.4.0: the age policy can be one number or a table of them. A reviewer reads what the
// scan would follow, so the table is written out rather than summarised as "[object Object]".
function minAgeText(value) {
  if (Number.isInteger(value)) return String(value);
  if (!value || typeof value !== 'object') return '0';
  const parts = [];
  if (Number.isInteger(value.default)) parts.push('default ' + value.default);
  if (Number.isInteger(value.prod)) parts.push('shipped ' + value.prod);
  if (Number.isInteger(value.dev)) parts.push('dev ' + value.dev);
  for (const [scope, days] of Object.entries(value.scopes || {})) parts.push(scope + ' ' + days);
  return parts.length ? parts.join(', ') : '0';
}

function check(id, status, detail) { return { id, status, detail }; }

// 13.6.0: a rule may be marked deprecated in the catalogue with a replacement. A
// policy naming one is told which rule to use instead, because a rule removed without
// a path leaves a policy referring to nothing, which reads as a rule that stopped
// firing. The catalogue is a parameter so the warning can be proved without inventing
// a deprecated rule in the shipped list.
function lint({ root, flags }, catalogue = null) {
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
  let config = loaded.config || {};
  // 13.1.0: the policy, and everything it extends. The chain is resolved before
  // anything below reads the policy, so a cycle or a missing parent is the first
  // thing a reader hears about rather than a mystery further down. What the checks
  // below read is the flattened result, which is what a scan would read.
  const policyFile = flags.policyFile || config.policyFile || null;
  if (policyFile) {
    let loadedPolicy;
    try {
      loadedPolicy = configFile.loadPolicyChain(policyFile, loaded.path || path.join(root, 'slopwright.json'));
    } catch (err) {
      const detail = err.message;
      return { checks: checks.concat([check('extends', 'fail', detail)]), errors: [detail], warnings: [], exitCode: 2 };
    }
    const short = (file) => path.relative(process.cwd(), file) || path.basename(file);
    // 13.2.0: which shape the document says it is. A file that says nothing is read as
    // the only version this tool knows, and this line says so in those words.
    checks.push(check('version', 'ok', 'policyVersion' in loadedPolicy.policy
      ? 'policyVersion ' + loadedPolicy.policy.policyVersion + ' (as written)'
      : 'no policyVersion: read as version ' + configFile.POLICY_VERSION + ', the only shape this tool knows'));
    const chain = loadedPolicy.chain;
    checks.push(check('extends', 'ok', chain.length === 1
      ? short(chain[0]) + ' (no extends: one file)'
      : chain.map(short).join(' -> ') + ' (' + chain.length + ' files, flattened; a child wins on every key it sets)'));
    config = { ...config, ...loadedPolicy.policy };
    // The flattened result, in the words of the keys it sets: this is what a scan
    // would follow, printed so a reviewer reads one line instead of three files.
    const rules = config.rules || {};
    checks.push(check('flattened', 'ok',
      'minAgeDays ' + minAgeText(config.minAgeDays) +
      ', failOn ' + (config.failOn || 'block') +
      ', ' + ((config.ignore || []).length) + ' ignore(s)' +
      ', ' + ((config.scopes || []).length) + ' scope(s)' +
      (Object.keys(rules).length ? ', rules ' + Object.entries(rules).map(([id, sev]) => id + '=' + sev).join(' ') : ', no rule overrides')));
  }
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
    minAgeText(config.minAgeDays) + ')'));
  if (expiredIgnores.length) {
    const detail = expiredIgnores.length + ' ignore(s) expired and no longer apply: ' +
      expiredIgnores.map((e) => e.name + ' (until ' + e.until + ')').join(', ');
    checks.push(check('ignores', 'warn', detail));
    warnings.push(detail);
  } else {
    checks.push(check('ignores', 'ok', ignores.length ? 'none expired' : 'none to expire'));
  }
  // 13.3.0: a waiver is somebody's decision, so it says who, why and until when. Each
  // of the three failures is named with the name it applies to: a silence with no
  // reason is a trap, one with no expiry is permanent by accident, and one whose date
  // has passed is not a waiver at all any more.
  // 13.4.0: the budget. Counted from the resolved policy - the ignores this file ends
  // up with after every extends - rather than from the files it came from, because the
  // question is how many silences this project has, not how they are spread.
  const budget = config.waiverBudget || null;
  if (budget) {
    const counted = budgetReport(ignores, budget);
    if (!counted.ok) {
      checks.push(check('budget', 'fail', counted.detail));
      errors.push(counted.detail);
      const sentence = 'The policy is broken: ' + errors[0];
      return { checks, errors, warnings, sentence, exitCode: 2 };
    }
    checks.push(check('budget', 'ok', counted.detail));
  }

  // 13.8.0: who wrote this policy. An invalid signature is a refusal: a policy that
  // does not match the signature beside it must not be applied to a build.
  if (policyFile) {
    const state = signatureState({ policyPath: policyFile, keyPath: flags.policyKey || null, parsed: config });
    if (state.status === 'invalid') {
      checks.push(check('signature', 'fail', state.why));
      errors.push(state.why);
      return { checks, errors, warnings, sentence: 'The policy is broken: ' + state.why, exitCode: 2 };
    }
    checks.push(check('signature', state.status === 'verified' ? 'ok' : state.status === 'unsigned' ? 'ok' : 'warn', state.why));
  }

  const report = waiverReport(ignores);
  if (!report.count) {
    checks.push(check('waivers', 'ok', 'none: nothing is silenced'));
  } else if (report.problems.length) {
    const detail = report.problems.join('; ');
    checks.push(check('waivers', 'warn', detail));
    warnings.push(detail);
  } else {
    checks.push(check('waivers', 'ok', report.count + ' complete: each has a reason, an owner and a date'));
  }
  if (duplicateIgnores.length) {
    const detail = 'listed twice: ' + duplicateIgnores.join(', ');
    checks.push(check('ignores', 'warn', detail));
    warnings.push(detail);
  }

  // The rule policy: known rules, known severities. The parser already refuses
  // both, so this line is the proof that it did.
  const rules = config.rules || {};
  const shipped = catalogue || require('./rules.js').catalogue();
  const deprecatedNamed = Object.keys(rules).filter((id) => {
    const entry = shipped.find((r) => r.id === id);
    return Boolean(entry && entry.deprecated);
  });
  if (deprecatedNamed.length) {
    const detail = deprecatedNamed.map((id) => {
      const entry = shipped.find((r) => r.id === id);
      return id + ' is deprecated: use ' + entry.deprecated.replacement + ' instead';
    }).join('; ');
    checks.push(check('rules', 'warn', detail));
    warnings.push(detail);
  } else {
    checks.push(check('rules', 'ok', Object.keys(rules).length
      ? Object.entries(rules).map(([id, sev]) => id + '=' + sev).join(', ')
      : 'no rule overrides'));
  }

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

// --- 8.8.0: `policy init` -------------------------------------------------------
// A blank template is a form to fill in. This writes a first draft instead: it reads
// the repository, says which ecosystems it found and which names are the project's
// own, and sets only the keys that mean something here. Everything it writes is
// validated against schema/policy.schema.json before the file exists, so the policy
// it hands back always lints clean.
const POLICY_NAME = 'slopwright.policy.json';

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}

// package.json "workspaces" is a list of globs. Only the plain forms are expanded: a
// directory, or a directory with a trailing /*. Anything cleverer is left alone
// rather than half-read, because a scope this file invents would silence real names.
function workspaceDirs(root, manifest) {
  const raw = manifest && manifest.workspaces;
  const patterns = Array.isArray(raw) ? raw : raw && Array.isArray(raw.packages) ? raw.packages : [];
  const dirs = [];
  for (const pattern of patterns) {
    if (typeof pattern !== 'string' || !pattern) continue;
    if (pattern.indexOf('*') === -1) { dirs.push(pattern); continue; }
    const base = pattern.slice(0, pattern.indexOf('*')).replace(/\/$/, '');
    if (!base || pattern.slice(pattern.indexOf('*')).replace(/^\*/, '').replace(/\/$/, '')) continue;
    let entries = [];
    try { entries = fs.readdirSync(path.join(root, base), { withFileTypes: true }); } catch (e) { continue; }
    for (const entry of entries) if (entry.isDirectory()) dirs.push(path.join(base, entry.name));
  }
  return dirs;
}

function detect(root) {
  const extract = require('./extract.js');
  const scan = extract.extract(root, {});
  const ecosystems = [...new Set(scan.packages.map((p) => p.ecosystem))].sort();
  const scopes = [];
  const seen = new Set();
  const add = (name, why) => {
    if (typeof name !== 'string' || !name.startsWith('@')) return;
    const scope = name.split('/')[0].toLowerCase();
    if (!/^@[a-z0-9][a-z0-9._-]*$/.test(scope) || seen.has(scope)) return;
    seen.add(scope);
    scopes.push({ scope, why });
  };
  const manifest = readJson(path.join(root, 'package.json'));
  if (manifest) {
    add(manifest.name, 'package.json');
    for (const dir of workspaceDirs(root, manifest)) {
      const inner = readJson(path.join(root, dir, 'package.json'));
      if (inner) add(inner.name, path.join(dir, 'package.json'));
    }
  }
  return { ecosystems, scopes, filesScanned: scan.filesScanned, names: scan.packages.length };
}

function renderPolicy({ root, date, settings, found, skipped, localPath }) {
  const lines = [];
  lines.push('// ' + POLICY_NAME + ' - drafted by `slopwright policy init` on ' + date + '.');
  lines.push('// One policy for every repository that points at this file:');
  lines.push('//   slopwright check --policy-file ' + POLICY_NAME);
  lines.push('// Every key here wins over a repository\'s own .slopwrightrc.json, so this file');
  lines.push('// sets only what should be the same everywhere.');
  lines.push('//');
  lines.push('// Found here: ' + (found.ecosystems.length ? found.ecosystems.join(', ') : 'no manifests') +
    ' - ' + found.names + ' name(s) in ' + found.filesScanned + ' file(s).');
  for (const entry of found.scopes) lines.push('// Owned scope ' + entry.scope + ', from ' + entry.why + '.');
  for (const entry of skipped) lines.push('// Left out ' + entry.key + ': ' + entry.why + '.');
  lines.push('{');
  const body = [];
  if (settings.scopes) {
    body.push('  // The names this project publishes. A name inside an owned scope is yours, so it is');
    body.push('  // never reported as a typo and never looked up on a public registry.');
    body.push('  "scopes": ' + JSON.stringify(settings.scopes) + ',');
    body.push('');
  }
  body.push('  // Names to leave alone. Keep the list short, say why, and give it a date so a');
  body.push('  // silence can expire:');
  body.push('  //   { "name": "npm:lodahs", "reason": "test fixture", "until": "2026-12-31" }');
  body.push('  "ignore": [],');
  body.push('');
  body.push('  // "block" stops on a blocked name; "warn" also stops on a warning.');
  body.push('  "failOn": "block",');
  body.push('');
  body.push('  // A name nobody could verify is not a pass. The scan already exits 2; this makes');
  body.push('  // it fail a build as well, which is what a shared policy is for.');
  body.push('  "failOnUnknown": true,');
  body.push('');
  body.push('  // Per rule: "block", "warn" or "off". "off" still counts the finding and says so.');
  body.push('  "rules": {}');
  lines.push(body.join('\n'));
  lines.push('}');
  return lines.join('\n') + '\n';
}

function init({ root, out = null, force = false, configPath = null }) {
  const file = path.resolve(root, out || POLICY_NAME);
  const result = { path: file, wrote: false, settings: null, found: null, skipped: [], warnings: [], errors: [], exitCode: 0 };
  let stat = null;
  try { stat = fs.statSync(root); } catch (e) { stat = null; }
  if (!stat || !stat.isDirectory()) {
    result.errors.push('no directory at ' + root);
    result.exitCode = 2;
    return result;
  }
  if (fs.existsSync(file) && !force) {
    result.errors.push(file + ' already exists; --force overwrites it');
    result.exitCode = 2;
    return result;
  }

  const found = detect(root);
  result.found = found;

  // A policy file wins over the repository's own file, so a key the local config
  // already sets is left out rather than silently overridden from here.
  let local = null;
  try {
    local = configPath ? configFile.load(root, configPath) : configFile.load(root);
  } catch (err) {
    result.warnings.push('the local config could not be read (' + err.message + '), so no key was checked against it');
  }
  const localConfig = (local && local.config) || {};
  const localPath = local && local.path ? local.path : null;
  const settings = {};
  const claim = (key, value) => {
    if (key in localConfig) {
      result.skipped.push({ key, why: (localPath ? path.relative(root, localPath) || localPath : 'the local config') + ' already sets it' });
      return;
    }
    settings[key] = value;
  };
  if (found.scopes.length) claim('scopes', found.scopes.map((s) => s.scope));
  claim('ignore', []);
  claim('failOn', 'block');
  claim('failOnUnknown', true);
  claim('rules', {});

  const text = renderPolicy({ root, date: today(), settings, found, skipped: result.skipped, localPath });
  // Validate what will be written, not what was meant: a policy file the tool
  // would refuse to read is worse than no file at all.
  const schema = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'schema', 'policy.schema.json'), 'utf8'));
  const parsed = configFile.parse(text, file);
  const problems = require('./schema.js').validate(schema, parsed);
  if (problems.length) {
    for (const problem of problems) result.errors.push(file + ': ' + problem);
    result.exitCode = 2;
    return result;
  }
  fs.writeFileSync(file, text);
  result.settings = parsed;
  result.wrote = true;
  result.sentence = 'wrote ' + file + ': ' + Object.keys(parsed).length + ' setting(s) (' + Object.keys(parsed).join(', ') + ')' +
    (found.ecosystems.length ? ', ecosystems ' + found.ecosystems.join(', ') : ', no manifests found') +
    (result.skipped.length ? ', ' + result.skipped.length + ' key(s) left to the local config' : '');
  return result;
}

// 13.5.0: a baseline is how a project gets started, and it becomes a set of permanent
// silences when nothing converts it. This turns one into dated waivers with reasons
// and an owner: the names stay the same, and every one of them now has somebody's
// name on it and a date it lapses.
const BASELINE_DAYS = 90;

function addDays(date, days) {
  const at = new Date(date + 'T00:00:00Z');
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

function initFromBaseline({ root, baseline, owner, until = null, out = null, force = false }) {
  const file = path.resolve(root, out || POLICY_NAME);
  const result = { path: file, wrote: false, settings: null, findings: [], skipped: [], warnings: [], errors: [], exitCode: 0 };
  if (!owner || !String(owner).trim()) {
    result.errors.push('give --owner <name>: a waiver with no owner is nobody\'s decision, which is the thing this command exists to fix');
    result.exitCode = 2;
    return result;
  }
  const baselinePath = path.resolve(root, baseline);
  let doc;
  try { doc = JSON.parse(fs.readFileSync(baselinePath, 'utf8')); }
  catch (err) {
    result.errors.push('cannot read the baseline at ' + baselinePath + ': ' + (err.code || err.message));
    result.exitCode = 2;
    return result;
  }
  const parsed = parseBaseline(doc, baselinePath);
  if (parsed.error) {
    result.errors.push(parsed.error);
    result.exitCode = 2;
    return result;
  }
  if (fs.existsSync(file) && !force) {
    result.errors.push(file + ' already exists; --force overwrites it');
    result.exitCode = 2;
    return result;
  }
  const fallbackUntil = until || addDays(today(), BASELINE_DAYS);
  const ignores = [];
  for (const entry of parsed.entries.values()) {
    const reason = entry.reason || 'accepted in the baseline saved ' + (parsed.saved || 'at an unknown date') +
      '; converted to a waiver by policy init --from-baseline';
    ignores.push({
      name: entry.name,
      reason,
      // The baseline's own date wins: a date somebody chose is not replaced by ours.
      until: entry.until || fallbackUntil,
      owner: String(owner).trim()
    });
    result.findings.push(entry.name);
  }
  const settings = { policyVersion: 1, ignore: ignores, failOn: 'block' };
  const header = '// ' + POLICY_NAME + ' - drafted by `slopwright policy init --from-baseline` from\n' +
    '// ' + path.relative(root, baselinePath) + (parsed.saved ? ' (saved ' + parsed.saved + ')' : '') + '.\n' +
    '// Every name below was accepted by that baseline. Each one now has a reason, an\n' +
    '// owner and a date, so a silence is a decision that lapses rather than a default.\n';
  const text = header + JSON.stringify(settings, null, 2) + '\n';
  const schema = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'schema', 'policy.schema.json'), 'utf8'));
  let validated;
  try { validated = configFile.parse(text, file); }
  catch (err) { result.errors.push(err.message); result.exitCode = 2; return result; }
  const problems = require('./schema.js').validate(schema, validated);
  if (problems.length) {
    for (const problem of problems) result.errors.push(file + ': ' + problem);
    result.exitCode = 2;
    return result;
  }
  try { fs.writeFileSync(file, text); }
  catch (err) { result.errors.push('cannot write ' + file + ': ' + (err.code || err.message)); result.exitCode = 2; return result; }
  result.wrote = true;
  result.settings = validated;
  result.sentence = 'wrote ' + file + ': ' + ignores.length + ' waiver(s) from ' + path.relative(root, baselinePath) +
    ', owner ' + String(owner).trim() + ', ' + (until ? 'until ' + until : 'lapsing within ' + BASELINE_DAYS + ' days');
  return result;
}

function renderInit(result) {
  if (!result.wrote) return result.errors.map((e) => 'slopwright: ' + e + '\n').join('');
  const lines = [];
  lines.push(result.sentence);
  for (const entry of result.found.scopes) lines.push('  owned scope ' + entry.scope + ' (from ' + entry.why + ')');
  for (const entry of result.skipped) lines.push('  left out ' + entry.key + ': ' + entry.why);
  for (const warning of result.warnings) lines.push('  note: ' + warning);
  lines.push('  next: slopwright policy lint --policy-file ' + path.relative(process.cwd(), result.path));
  return lines.join('\n') + '\n';
}

// --- 9.4.0: policy diff -----------------------------------------------------------
// A policy change lands on everyone's build at once. This says what it does, rule by
// rule, before it does it: which findings it turns on, which it turns off, which names
// it silences, and which settings moved.
const SEVERITY_RANK = { off: 0, warn: 1, block: 2 };

function flat(value) {
  if (Array.isArray(value)) return value.map((entry) => (typeof entry === 'string' ? entry : entry.name || JSON.stringify(entry))).sort();
  return value;
}

function diffPolicies(before, after) {
  const changes = [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of [...keys].sort()) {
    const a = before[key];
    const b = after[key];
    if (key === 'rules') {
      const rules = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
      for (const rule of [...rules].sort()) {
        const from = (a && a[rule]) || null;
        const to = (b && b[rule]) || null;
        if (from === to) continue;
        const direction = from === null ? 'added'
          : to === null ? 'removed'
          : SEVERITY_RANK[to] > SEVERITY_RANK[from] ? 'stricter'
          : SEVERITY_RANK[to] < SEVERITY_RANK[from] ? 'looser'
          : 'changed';
        changes.push({ key: 'rules', rule, from, to, direction });
      }
      continue;
    }
    const same = JSON.stringify(flat(a) === undefined ? a : flat(a)) === JSON.stringify(flat(b) === undefined ? b : flat(b));
    if (a === undefined && b !== undefined) { changes.push({ key, from: null, to: b, direction: 'added' }); continue; }
    if (a !== undefined && b === undefined) { changes.push({ key, from: a, to: null, direction: 'removed' }); continue; }
    if (same) continue;
    // A list is compared as a list of entries, so a reader sees which name moved rather
    // than the whole array twice.
    if (Array.isArray(a) || Array.isArray(b)) {
      const listA = flat(a) || [];
      const listB = flat(b) || [];
      for (const entry of listB) if (!listA.includes(entry)) changes.push({ key, entry, from: null, to: entry, direction: 'added' });
      for (const entry of listA) if (!listB.includes(entry)) changes.push({ key, entry, from: entry, to: null, direction: 'removed' });
      continue;
    }
    changes.push({ key, from: a, to: b, direction: 'changed' });
  }
  const strict = changes.filter((c) => c.direction === 'stricter').length;
  const loose = changes.filter((c) => c.direction === 'looser').length;
  const silenced = changes.filter((c) => c.key === 'ignore' && c.direction === 'added').length;
  const unsilenced = changes.filter((c) => c.key === 'ignore' && c.direction === 'removed').length;
  let sentence;
  if (!changes.length) sentence = 'the two policies say the same thing';
  else {
    const parts = [];
    if (strict) parts.push(strict + ' rule(s) made stricter');
    if (loose) parts.push(loose + ' rule(s) made looser');
    if (silenced) parts.push(silenced + ' name(s) newly ignored');
    if (unsilenced) parts.push(unsilenced + ' name(s) no longer ignored');
    const other = changes.length - strict - loose - silenced - unsilenced;
    if (other) parts.push(other + ' other change(s)');
    sentence = parts.join(', ');
  }
  return { changes, sentence, counts: { changes: changes.length, stricter: strict, looser: loose, silenced, unsilenced } };
}

// 13.9.0: an example is a name and the verdict the policy should give it. The rules map
// is applied the way a scan applies it, so the answer here is the answer a build gets:
// a rule set to "off" stops being a finding, "warn" and "block" move the verdict, and
// anything else leaves it alone.
function applySeverity(rules, judged) {
  const severity = rules && rules[judged.rule] ? rules[judged.rule] : null;
  if (!severity) return { verdict: judged.verdict, rule: judged.rule, policy: null };
  if (severity === 'off') return { verdict: 'ok', rule: judged.rule, policy: 'off' };
  if (severity === 'warn' && judged.verdict === 'block') return { verdict: 'warn', rule: judged.rule, policy: 'warn' };
  if (severity === 'block' && judged.verdict === 'warn') return { verdict: 'block', rule: judged.rule, policy: 'block' };
  return { verdict: judged.verdict, rule: judged.rule, policy: severity };
}

function renderExamples(results) {
  const lines = [];
  lines.push('');
  for (const r of results) {
    lines.push('  ' + (r.pass ? 'ok  ' : 'FAIL') + '  ' + r.name.padEnd(24) + '  expected ' + r.expect.padEnd(6) +
      '  got ' + r.got + (r.rule ? ' (' + r.rule + ')' : '') + (r.policy ? ', ' + r.policy + ' by policy' : ''));
    if (!r.pass && r.reason) lines.push('        ' + r.reason);
  }
  const failed = results.filter((r) => !r.pass).length;
  lines.push('');
  lines.push('  ' + (results.length - failed) + ' of ' + results.length + ' example(s) hold' +
    (failed ? ', ' + failed + ' no longer do' : '') + '.');
  lines.push('  no registry was asked, and no network was used.');
  lines.push('');
  return lines.join('\n') + '\n';
}

// 13.8.0: signed policies. A policy is an instruction to a build, so who wrote it
// matters as much as what it says. The signature is detached and covers the canonical
// JSON - sorted keys, no whitespace - so the same policy file gives the same bytes to
// sign whatever an editor does to the formatting.
//
// Unsigned is reported as unsigned and never as invalid: a policy that predates
// signing, or that a team has not signed yet, is not a forgery.
function canonicalise(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalise).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + canonicalise(value[key])).join(',') + '}';
  }
  return JSON.stringify(value === undefined ? null : value);
}

function signaturePath(policyPath) {
  return policyPath + '.sig';
}

// One policy, one key, one answer. The key file is a public key in PEM or DER form, so
// the same reader works for ed25519, RSA and ECDSA.
function signatureState({ policyPath, keyPath, parsed }) {
  const crypto = require('crypto');
  const fs2 = require('fs');
  const sigFile = signaturePath(policyPath);
  const hasSig = fs2.existsSync(sigFile);
  if (!hasSig) return { status: 'unsigned', why: 'no detached signature beside the policy (' + path.basename(sigFile) + ' is not there)' };
  if (!keyPath) return { status: 'unknown', why: 'signed, and no --policy-key was given to check it with' };
  let key;
  try { key = crypto.createPublicKey(fs2.readFileSync(path.resolve(keyPath))); }
  catch (err) { return { status: 'unknown', why: 'the key at ' + keyPath + ' could not be read: ' + err.message }; }
  const raw = fs2.readFileSync(sigFile);
  // A signature file is base64 text, with or without a trailing newline.
  let sig = raw;
  const text = raw.toString('utf8').trim();
  if (/^[A-Za-z0-9+/=\s]+$/.test(text)) sig = Buffer.from(text, 'base64');
  let ok = false;
  try { ok = crypto.verify(null, Buffer.from(canonicalise(parsed), 'utf8'), key, sig); }
  catch (err) { return { status: 'unknown', why: 'the signature could not be checked: ' + err.message }; }
  return ok
    ? { status: 'verified', why: 'the signature matches the canonical policy JSON' }
    : { status: 'invalid', why: 'the policy does not match its signature: the file was edited after it was signed, or signed with another key' };
}

// 13.7.0: what a policy change does to the names a reviewer already signed off. The
// rule table is the smaller half of that question: the half that matters is whether the
// names somebody accepted last month are still accepted after this change, and a diff
// of two files does not answer it.
function acceptedUnder(policy, name, day) {
  const ignores = policy && Array.isArray(policy.ignore) ? policy.ignore : [];
  for (const entry of ignores) {
    const value = typeof entry === 'string' ? entry : entry && entry.name;
    if (!value) continue;
    const bare = String(value).includes(':') ? String(value).slice(String(value).indexOf(':') + 1) : String(value);
    if (value !== name && bare !== name && value !== name.split(':').slice(1).join(':')) continue;
    const until = typeof entry === 'string' ? null : entry.until || null;
    if (until && until < day) continue; // a waiver whose date has passed is not an acceptance
    return true;
  }
  return false;
}

function diffAgainstBaseline(before, after, baseline, day = today()) {
  const names = baseline.map((entry) => entry.name);
  const unaccepted = [];
  const stillAccepted = [];
  const newlyAccepted = [];
  for (const name of names) {
    const was = acceptedUnder(before, name, day);
    const now = acceptedUnder(after, name, day);
    if (was && !now) unaccepted.push(name);
    else if (was && now) stillAccepted.push(name);
    else if (!was && now) newlyAccepted.push(name);
  }
  const sentence = !names.length
    ? 'the baseline accepts nothing, so a policy change cannot un-accept anything'
    : unaccepted.length
      ? unaccepted.length + ' of the ' + names.length + ' accepted name(s) would no longer be accepted: ' + unaccepted.join(', ')
      : 'all ' + stillAccepted.length + ' accepted name(s) stay accepted';
  return { baselineSize: names.length, unaccepted, stillAccepted, newlyAccepted, sentence, counts: {
    accepted: names.length, unaccepted: unaccepted.length, stillAccepted: stillAccepted.length, newlyAccepted: newlyAccepted.length
  } };
}

function renderAgainstBaseline(result, beforePath, afterPath, baselinePath) {
  const lines = [];
  lines.push('');
  lines.push('  policy diff  ' + beforePath + ' -> ' + afterPath);
  lines.push('  against the accepted set in ' + baselinePath);
  lines.push('');
  if (result.unaccepted.length) {
    lines.push('  ' + result.unaccepted.length + ' accepted name(s) would no longer be accepted:');
    for (const name of result.unaccepted) lines.push('    ' + name);
  } else {
    lines.push('  every accepted name stays accepted');
  }
  if (result.newlyAccepted.length) {
    lines.push('');
    lines.push('  ' + result.newlyAccepted.length + ' name(s) would become accepted by this change:');
    for (const name of result.newlyAccepted) lines.push('    ' + name);
  }
  lines.push('');
  lines.push('  ' + result.sentence);
  lines.push('');
  return lines.join('\n') + '\n';
}

function renderDiff(result, beforePath, afterPath) {
  const lines = [];
  lines.push('slopwright policy diff');
  lines.push('');
  lines.push('  ' + beforePath);
  lines.push('  ' + afterPath);
  lines.push('');
  if (!result.changes.length) {
    lines.push('  the two policies say the same thing');
    return lines.join('\n') + '\n';
  }
  for (const change of result.changes) {
    const where = change.rule ? 'rules.' + change.rule : change.key;
    const from = change.from === null || change.from === undefined ? '(unset)' : JSON.stringify(change.from);
    const to = change.to === null || change.to === undefined ? '(unset)' : JSON.stringify(change.to);
    lines.push('  ' + change.direction.toUpperCase().padEnd(9) + where.padEnd(24) + from + ' -> ' + to);
  }
  lines.push('');
  lines.push('  ' + result.sentence);
  return lines.join('\n') + '\n';
}

module.exports = { lint, renderLint, waiverReport, budgetReport, initFromBaseline, applySeverity, renderExamples, canonicalise, signatureState, signaturePath, diffAgainstBaseline, renderAgainstBaseline, acceptedUnder, parseBaseline, init, renderInit, detect, diffPolicies, renderDiff, POLICY_NAME };

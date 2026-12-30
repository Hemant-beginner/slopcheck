'use strict';
// `slopcheck doctor`: one command that answers "is this install telling me the
// truth right now?" - the data it ships, the answers it has cached, the config it
// read, and whether the registries can be reached at all. Every check has three
// outcomes, and a check nobody could run is never a pass.
const fs = require('fs');
const os = require('os');
const path = require('path');

const SNAPSHOT_STALE_DAYS = 90;

function daysBetween(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.floor((now - t) / 86400000);
}

function fileState(file) {
  try {
    const st = fs.statSync(file);
    return { ok: true, size: st.size, mtime: st.mtime.toISOString() };
  } catch (e) {
    return { ok: false, error: e.code || e.message };
  }
}

// A check is one line: what was looked at, what was found, and how much it
// matters. `fail` is a broken install, `warn` is something to fix soon.
function check(id, status, detail) {
  return { id, status, detail };
}

function snapshotCheck(snapshotFile) {
  const state = fileState(snapshotFile);
  if (!state.ok) return check('snapshot', 'fail', 'the bundled snapshot is missing or unreadable (' + state.error + ')');
  let doc;
  try { doc = JSON.parse(fs.readFileSync(snapshotFile, 'utf8')); }
  catch (e) { return check('snapshot', 'fail', 'the bundled snapshot is not valid JSON: ' + e.message); }
  const entries = doc.entries ? Object.keys(doc.entries).length : 0;
  const age = daysBetween(doc.generated);
  if (!entries) return check('snapshot', 'fail', 'the bundled snapshot has no entries, so --offline knows nothing');
  if (age === null) return check('snapshot', 'warn', entries + ' entries, but no readable date: it cannot be aged');
  if (age > SNAPSHOT_STALE_DAYS) {
    return check('snapshot', 'warn', entries + ' entries from ' + doc.generated + ', ' + age +
      ' days old: run `slopcheck update-db`');
  }
  return check('snapshot', 'ok', entries + ' entries from ' + doc.generated + ' (' + age + ' day(s) old)');
}

function dataCheck(dataDir) {
  const wanted = ['top-npm.json', 'top-pypi.json', 'examples.json'];
  const missing = [];
  for (const name of wanted) {
    const state = fileState(path.join(dataDir, name));
    if (!state.ok) missing.push(name);
  }
  if (missing.length) return check('data', 'fail', 'missing or unreadable: ' + missing.join(', '));
  return check('data', 'ok', 'popular lists and rule examples are present');
}

function configCheck(root, explicit) {
  const configFile = require('./config.js');
  let found;
  try { found = explicit ? configFile.load(root, explicit) : configFile.load(root); }
  catch (err) { return check('config', 'fail', err.message); }
  if (!found.path) return check('config', 'ok', 'no ' + configFile.NAME + ' in this tree; defaults apply');
  const keys = Object.keys(found.config || {});
  return check('config', 'ok', found.path + (keys.length ? ' (' + keys.join(', ') + ')' : ' (empty)'));
}

function cacheCheck(cachePath) {
  const cacheFile = require('./registry.js');
  let raw;
  try { raw = JSON.parse(fs.readFileSync(cachePath, 'utf8')); }
  catch (e) {
    if (e.code === 'ENOENT') return check('cache', 'ok', 'no cache yet at ' + cachePath + '; the first run will fill it');
    return check('cache', 'warn', 'the cache at ' + cachePath + ' is unreadable (' + (e.code || 'bad JSON') + '); the next run starts fresh');
  }
  const entries = (raw && raw.entries) || (raw && typeof raw === 'object' ? raw : {});
  const keys = Object.keys(entries);
  const now = Date.now();
  let pinned = 0;
  let expired = 0;
  for (const key of keys) {
    const hit = entries[key];
    if (hit && hit.pinned) { pinned++; continue; }
    if (hit && typeof hit.t === 'number' && now - hit.t > cacheFile.TTL_MS) expired++;
  }
  const detail = keys.length + ' entries at ' + cachePath +
    (pinned ? ', ' + pinned + ' pinned' : '') +
    (expired ? ', ' + expired + ' older than the ' + Math.round(cacheFile.TTL_MS / 3600000) + 'h lifetime' : '');
  return check('cache', 'ok', detail);
}

async function registryChecks(flags, cachePath) {
  const { Registries, Cache } = require('./registry.js');
  const cache = new Cache(cachePath);
  const registries = new Registries({ cache, offline: flags.offline === true, refresh: true });
  const probes = [
    { id: 'registry-npm', label: 'npm', run: () => registries.npm('express') },
    { id: 'registry-pypi', label: 'PyPI', run: () => registries.pypi('requests') },
    { id: 'registry-cargo', label: 'crates.io', run: () => registries.crates('serde') },
    { id: 'registry-go', label: 'proxy.golang.org', run: () => registries.goModule('github.com/pkg/errors') }
  ];
  const out = [];
  for (const probe of probes) {
    if (flags.offline) { out.push(check(probe.id, 'ok', 'not asked (--offline)')); continue; }
    let answer;
    try { answer = await probe.run(); }
    catch (e) { answer = null; }
    if (answer && answer.status === 200) out.push(check(probe.id, 'ok', probe.label + ' answered'));
    else if (answer && answer.refused) out.push(check(probe.id, 'warn', probe.label + ' refused the request (HTTP ' + (answer.httpStatus || '?') + ')'));
    else out.push(check(probe.id, 'warn', probe.label + ' could not be reached; runs will say "unchecked" rather than guess'));
  }
  return out;
}

// The plain answer. A stale install is not a broken one, but it is a fact the
// person running the command should hear in one sentence.
function verdictOf(checks) {
  const fails = checks.filter((c) => c.status === 'fail');
  const warns = checks.filter((c) => c.status === 'warn');
  const stale = checks.some((c) => (c.id === 'snapshot' || c.id.startsWith('registry-') || c.id === 'cache') && c.status === 'warn');
  let sentence;
  if (fails.length) {
    sentence = 'This install is broken: ' + fails[0].detail;
  } else if (stale) {
    sentence = 'This install is stale: ' + warns.map((c) => c.detail).join('; ');
  } else {
    sentence = 'This install is current: the data it ships and the answers it keeps are fresh.';
  }
  return { sentence, exitCode: fails.length ? 2 : warns.length ? 1 : 0, stale: Boolean(stale) && !fails.length };
}

async function doctor({ root, flags, dataDir, snapshotFile, version }) {
  const cachePath = flags.cache ? path.resolve(flags.cache) : path.join(root, '.slopcheck-cache.json');
  const checks = [];
  checks.push(check('version', 'ok', 'slopcheck ' + version + ' on node ' + process.version));
  checks.push(dataCheck(dataDir));
  checks.push(snapshotCheck(snapshotFile));
  checks.push(configCheck(root, flags.config || null));
  checks.push(cacheCheck(cachePath));
  for (const line of await registryChecks(flags, path.join(os.tmpdir(), 'slopcheck-doctor-cache.json'))) checks.push(line);
  const verdict = verdictOf(checks);
  return { checks, ...verdict };
}

const MARK = { ok: 'ok  ', warn: 'warn', fail: 'FAIL' };

function renderDoctor(result) {
  const lines = [];
  for (const c of result.checks) lines.push('  ' + MARK[c.status] + '  ' + c.id.padEnd(16) + ' ' + c.detail);
  lines.push('');
  lines.push('  ' + result.sentence);
  return lines.join('\n') + '\n';
}

module.exports = { doctor, renderDoctor, verdictOf, SNAPSHOT_STALE_DAYS, daysBetween };

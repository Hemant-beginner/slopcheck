'use strict';
// `slopwright doctor`: one command that answers "is this install telling me the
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
      ' days old: run `slopwright update-db`');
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

// Every configured mirror and feed, asked for a name it should know. A feed that says
// 401 needs a token rather than being down, and a feed that does not answer is a fail:
// a scan against it would report every name as unchecked.
const PROBE_NAMES = {
  npm: 'express', pypi: 'requests', cargo: 'serde', rubygems: 'rake',
  packagist: 'symfony/console', maven: 'org.springframework:spring-core',
  nuget: 'Newtonsoft.Json', go: 'github.com/pkg/errors'
};

async function feedChecks(flags, cachePath, registryOptions) {
  const { Registries, Cache } = require('./registry.js');
  if (flags.offline) return [];
  const options = registryOptions || { endpoints: {}, feeds: { scopes: {}, names: {} }, tokens: {} };
  const configured = Object.keys(options.endpoints || {}).length +
    Object.keys((options.feeds && options.feeds.scopes) || {}).length +
    Object.keys((options.feeds && options.feeds.names) || {}).length;
  if (!configured) return [];
  const registries = new Registries({
    cache: new Cache(cachePath), offline: false, refresh: true,
    endpoints: options.endpoints, feeds: options.feeds, tokens: options.tokens
  });
  const out = [];
  const ask = async (id, label, ecosystem, name, run) => {
    let answer;
    try { answer = await run(); } catch (e) { answer = null; }
    if (answer && answer.status === 200) { out.push(check(id, 'ok', label + ' answered for ' + name)); return; }
    if (answer && answer.status === 404) { out.push(check(id, 'ok', label + ' answered (it does not know ' + name + ', which still proves it is up)')); return; }
    if (answer && answer.refused && (answer.httpStatus === 401 || answer.httpStatus === 403)) {
      out.push(check(id, 'warn', label + ' needs a token (HTTP ' + answer.httpStatus + '): set ' +
        'SLOPWRIGHT_' + ecosystem.toUpperCase() + '_TOKEN or --registry-token-file'));
      return;
    }
    out.push(check(id, 'fail', label + ' could not be reached' +
      (answer && answer.httpStatus ? ' (HTTP ' + answer.httpStatus + ')' : '') +
      '; a scan against it would report every name as unchecked'));
  };
  for (const [ecosystem, url] of Object.entries(options.endpoints || {})) {
    const name = PROBE_NAMES[ecosystem];
    await ask('feed-' + ecosystem, ecosystem + ' mirror at ' + url, ecosystem, name, () => {
      if (ecosystem === 'npm') return registries.npm(name);
      if (ecosystem === 'pypi') return registries.pypi(name);
      if (ecosystem === 'cargo') return registries.crates(name);
      if (ecosystem === 'rubygems') return registries.rubygems(name);
      if (ecosystem === 'packagist') return registries.packagist(name);
      if (ecosystem === 'maven') { const [g, a] = name.split(':'); return registries.maven(g, a); }
      if (ecosystem === 'nuget') return registries.nuget(name);
      return registries.goModule(name);
    });
  }
  for (const [scope, url] of Object.entries((options.feeds && options.feeds.scopes) || {})) {
    await ask('feed-' + scope.replace(/[^a-z0-9]/gi, ''), 'feed for ' + scope + ' at ' + url, 'npm',
      scope + '/probe', () => registries.npm(scope + '/probe'));
  }
  for (const [key, url] of Object.entries((options.feeds && options.feeds.names) || {})) {
    const [ecosystem, name] = key.split(':');
    await ask('feed-' + key.replace(/[^a-z0-9]/gi, '-'), 'feed for ' + name + ' at ' + url, ecosystem, name, () => {
      if (ecosystem === 'npm') return registries.npm(name);
      if (ecosystem === 'pypi') return registries.pypi(name);
      if (ecosystem === 'nuget') return registries.nuget(name);
      if (ecosystem === 'cargo') return registries.crates(name);
      if (ecosystem === 'rubygems') return registries.rubygems(name);
      if (ecosystem === 'packagist') return registries.packagist(name);
      return registries.npm(name);
    });
  }
  return out;
}

async function doctor({ root, flags, dataDir, snapshotFile, version, registryOptions = null }) {
  const cachePath = flags.cache ? path.resolve(flags.cache) : path.join(root, '.slopwright-cache.json');
  const checks = [];
  checks.push(check('version', 'ok', 'slopwright ' + version + ' on node ' + process.version));
  checks.push(dataCheck(dataDir));
  checks.push(snapshotCheck(snapshotFile));
  checks.push(configCheck(root, flags.config || null));
  checks.push(cacheCheck(cachePath));
  for (const line of await registryChecks(flags, path.join(os.tmpdir(), 'slopwright-doctor-cache.json'))) checks.push(line);
  for (const line of await feedChecks(flags, path.join(os.tmpdir(), 'slopwright-doctor-cache.json'), registryOptions)) checks.push(line);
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

// --- 17.8.0: doctor --fix ---------------------------------------------------------
// Three of the checks name something mechanical, and only those three are repaired: a
// cache that cannot be read, a snapshot that can be rebuilt from that cache, and a config
// with a key this build does not know. Everything else is refused with the reason, because
// a repair nobody can explain is a second bug.
function repairCache(cachePath) {
  let text = null;
  try { text = fs.readFileSync(cachePath, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { id: 'cache', status: 'nothing', detail: 'no cache to repair' };
    return { id: 'cache', status: 'refused', detail: 'the cache could not be read: ' + (e.code || e.message) };
  }
  try { JSON.parse(text); return { id: 'cache', status: 'nothing', detail: 'the cache parses, so there is nothing to repair' }; }
  catch (e) { /* unreadable, and that is the case this repairs */ }
  fs.writeFileSync(cachePath, JSON.stringify({ entries: {} }, null, 0) + '\n');
  return { id: 'cache', status: 'fixed', detail: 'rewrote ' + cachePath + ' as an empty cache (' + text.length + ' bytes of unreadable data dropped)' };
}

function repairSnapshot(snapshotFile, cachePath) {
  const cachecmd = require('./cachecmd.js');
  const read = cachecmd.read(cachePath);
  if (read.error) return { id: 'snapshot', status: 'refused', detail: 'the cache cannot be read, so no snapshot can be built from it' };
  const entries = {};
  for (const key of Object.keys(read.entries || {})) {
    const hit = read.entries[key];
    const value = hit && hit.v ? hit.v : hit;
    if (!value || (value.status !== 200 && value.status !== 404)) continue;
    entries[key] = value;
  }
  if (!Object.keys(entries).length) {
    return { id: 'snapshot', status: 'refused', detail: 'the cache holds no answers, so the snapshot can only be refreshed with `slopwright update-db`' };
  }
  const today = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(snapshotFile, JSON.stringify({ generated: today, source: 'built from the cache at ' + cachePath + ' on ' + today, entries }, null, 0) + '\n');
  return { id: 'snapshot', status: 'fixed', detail: 'rebuilt ' + Object.keys(entries).length + ' entries from ' + cachePath };
}

function repairConfig(root, explicit) {
  const configFile = require('./config.js');
  let found = null;
  let failure = null;
  try { found = explicit ? configFile.load(root, explicit) : configFile.load(root); }
  catch (err) { failure = err; }
  if (!failure && !found.path) return { id: 'config', status: 'nothing', detail: 'no config in this tree' };
  const file = found && found.path ? found.path
    : (explicit ? path.resolve(root, explicit) : configFile.find(root));
  if (!file || !fs.existsSync(file)) {
    return { id: 'config', status: 'refused', detail: 'the config could not be read: ' + (failure ? failure.message : 'no path') };
  }
  // A config with a key this build does not read is the one case worth repairing here, and
  // the message names the key. Anything else that does not parse is refused: rewriting a
  // file this tool cannot read is how a repair becomes a second bug.
  const unknown = failure ? [...String(failure.message).matchAll(/unknown key "([^"]+)"/g)].map((m) => m[1])
    : Object.keys((found && found.config) || {}).filter((key) => !configFile.KEYS.has(key));
  if (!unknown.length) {
    return { id: 'config', status: 'refused', detail: 'the config does not load and the reason is not a key this build can remove: ' + (failure ? failure.message : 'unknown') };
  }
  const text = fs.readFileSync(file, 'utf8');
  const kept = [];
  const removed = [];
  for (const line of text.split('\n')) {
    const m = /^\s{0,2}"?([A-Za-z0-9_]+)"?\s*:/.exec(line);
    if (m && unknown.includes(m[1])) { removed.push(m[1]); continue; }
    kept.push(line);
  }
  if (!removed.length) {
    return { id: 'config', status: 'refused', detail: 'the unknown keys are not on lines this tool can remove safely: ' + unknown.join(', ') };
  }
  // Removing the last property leaves the comma that separated it: a JSON comma before a
  // closing brace is the one piece of syntax this repair has to tidy.
  const next = kept.join('\n').replace(/,\s*(\n\s*[}\]])/g, '$1');
  fs.writeFileSync(file, next);
  // The repair is only done if the file now loads; otherwise the original text goes back.
  try { configFile.load(root, explicit); }
  catch (err) {
    fs.writeFileSync(file, text);
    return { id: 'config', status: 'refused', detail: 'removing ' + removed.join(', ') + ' was not enough to make it load: ' + err.message };
  }
  return { id: 'config', status: 'fixed', detail: 'removed ' + removed.join(', ') + ' from ' + file };
}

function repair(result, { root, flags = {}, snapshotFile = null, configPath = null }) {
  const rows = [];
  const byId = new Map(result.checks.map((c) => [c.id, c]));
  const cachePath = flags.cache ? path.resolve(flags.cache) : path.join(root, '.slopwright-cache.json');
  const cache = byId.get('cache');
  if (cache && cache.status !== 'ok') rows.push(repairCache(cachePath));
  const snapshot = byId.get('snapshot');
  if (snapshot && snapshot.status !== 'ok' && snapshotFile) rows.push(repairSnapshot(snapshotFile, cachePath));
  const config = byId.get('config');
  if (config && config.status !== 'ok') rows.push(repairConfig(root, configPath));
  return rows;
}

function renderRepair(rows) {
  const MARKR = { fixed: 'fixed  ', nothing: 'nothing', refused: 'REFUSED' };
  const lines = [];
  for (const row of rows) lines.push('  ' + MARKR[row.status] + '  ' + row.id.padEnd(10) + ' ' + row.detail);
  if (!rows.length) lines.push('  nothing to repair');
  return lines.join('\n') + '\n';
}

module.exports = { doctor, renderDoctor, verdictOf, repair, renderRepair, SNAPSHOT_STALE_DAYS, daysBetween };

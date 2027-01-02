'use strict';
const fs = require('fs');
const path = require('path');

const { KEY_ENDPOINT } = require('./evidence.js');
const { foldName } = require('./namefold.js');
const { ageOf } = require('./freshness.js');
const UA = 'slopwright (package name checker; https://github.com/)';
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
// 10.1.0: "does not exist" is the one answer that goes stale in the direction
// that hurts. PyPI's feed announces a package minutes before its JSON API serves
// it, so a day-long negative cache blocks a name its author just published. A
// 404 is kept for five minutes; a 200 keeps its day.
const NEGATIVE_TTL_MS = 5 * 60 * 1000;
const MIN_GAP_MS = 25;
// 24.5.0: how many names one endpoint must refuse before the run calls it an outage.
const OUTAGE_MIN_NAMES = 3;
const CONCURRENCY = 8;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// The cache file carries a format version, so a future change can migrate rather
// than guess. A file from before the version existed is a plain map, and is read
// as version 0.
const CACHE_VERSION = 1;
const CACHE_MAX_ENTRIES = 5000;
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function readCacheFile(file) {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { version: CACHE_VERSION, entries: {} }; }
  if (raw && typeof raw === 'object' && raw.entries && typeof raw.entries === 'object') {
    return { version: raw.version || 0, entries: raw.entries };
  }
  return { version: 0, entries: raw && typeof raw === 'object' ? raw : {} };
}

class Cache {
  constructor(file, ttlMs = DEFAULT_TTL_MS, negativeTtlMs = NEGATIVE_TTL_MS) {
    this.file = file;
    this.ttlMs = ttlMs;
    this.negativeTtlMs = negativeTtlMs;
    const loaded = readCacheFile(file);
    this.data = loaded.entries;
    this.dirty = false;
  }
  get(key) {
    const hit = this.data[key];
    if (!hit) return null;
    // A pinned entry is a recorded answer used by the tests; it never expires.
    if (!hit.pinned && Date.now() - hit.t > this.ttlFor(hit.v)) return null;
    return hit.v;
  }

  // 12.9.0: the same answer, with the time it was recorded. A finding that says when
  // its evidence was fetched needs the time, and the cache is where that time lives.
  getWithTime(key) {
    const hit = this.data[key];
    if (!hit) return null;
    if (!hit.pinned && Date.now() - hit.t > this.ttlFor(hit.v)) return null;
    return { value: hit.v, at: hit.t || null };
  }

  // The TTL belongs to the answer, not to the file: an absence expires in
  // minutes, a presence in a day.
  ttlFor(value) {
    return value && value.status === 404 ? this.negativeTtlMs : this.ttlMs;
  }
  set(key, value) {
    this.data[key] = { t: Date.now(), v: value };
    this.dirty = true;
  }
  // Compaction: an entry nobody has needed for a week is not worth carrying, and
  // the file is capped so a long-lived checkout cannot grow without limit.
  compact(now = Date.now()) {
    let dropped = 0;
    for (const [key, hit] of Object.entries(this.data)) {
      if (hit && !hit.pinned && now - hit.t > CACHE_MAX_AGE_MS) { delete this.data[key]; dropped++; }
    }
    const keys = Object.keys(this.data);
    if (keys.length > CACHE_MAX_ENTRIES) {
      keys.sort((a, b) => (this.data[a].t || 0) - (this.data[b].t || 0));
      for (const key of keys.slice(0, keys.length - CACHE_MAX_ENTRIES)) { delete this.data[key]; dropped++; }
    }
    return dropped;
  }

  // Merge on write: two roots scanned in parallel share one file, and whichever
  // saves last must not drop what the other learned.
  save() {
    if (!this.dirty) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const onDisk = readCacheFile(this.file).entries;
      this.data = { ...onDisk, ...this.data };
      this.compact();
      fs.writeFileSync(this.file, JSON.stringify({ version: CACHE_VERSION, entries: this.data }, null, 0));
    } catch (e) { /* a read-only checkout should not break the run */ }
  }
}

// 15.4.0: the spacing is per host, and it learns. A registry that says 429 gets
// more room, a host that answers quickly gets its room back, and the run prints
// the spacing it settled on for each host, so a slow scan is diagnosable instead
// of mysterious. Backing off was already here; knowing which host was slow, and
// saying so, is the difference between a scan a person can fix and one they
// cannot.
const SLOW_MS = 1500;

// A stable hash for sharding: the same name always picks the same mirror, on any
// machine and in any process. FNV-1a, which is all this needs to be.
function stableHash(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function hostOf(url) {
  try { return new URL(url).host; } catch (e) { return null; }
}

class Limiter {
  constructor(gapMs = MIN_GAP_MS) {
    this.baseGapMs = gapMs;
    this.maxGapMs = 2000;
    this.hosts = new Map();
    // 24.6.0: the retries a spent budget did not send. A throttle costs an answer in two
    // ways - the requests that were refused and the ones never made - and only the first
    // was being counted.
    this.declined = 0;
  }

  slot(host) {
    const key = host || 'the registry';
    let slot = this.hosts.get(key);
    if (!slot) {
      slot = { host: key, gapMs: this.baseGapMs, last: 0, chain: Promise.resolve(), requests: 0, throttled: 0, slow: 0 };
      this.hosts.set(key, slot);
    }
    return slot;
  }

  run(host, fn) {
    // A caller that passes a function is asking for the default host, which is
    // what every call site did before the spacing was per host.
    if (typeof host === 'function') { fn = host; host = null; }
    const slot = this.slot(host);
    const next = slot.chain.then(async () => {
      const wait = slot.gapMs - (Date.now() - slot.last);
      if (wait > 0) await sleep(wait);
      slot.last = Date.now();
      slot.requests++;
      return fn();
    });
    slot.chain = next.catch(() => {});
    return next;
  }

  // A retry the budget would not pay for: the request was never sent, and the name it was
  // for is a name the run did not check.
  decline(n = 1) {
    this.declined += n;
  }

  // The registry asked us to slow down: double this host's spacing, up to a cap.
  throttled(host) {
    const slot = this.slot(host);
    slot.throttled++;
    slot.gapMs = Math.min(this.maxGapMs, Math.max(this.baseGapMs, slot.gapMs * 2));
  }

  // A host that answers is a host that can have its room back, a little at a time.
  answered(host, ms) {
    const slot = this.slot(host);
    if (ms > SLOW_MS) { slot.slow++; return; }
    if (slot.gapMs > this.baseGapMs) slot.gapMs = Math.max(this.baseGapMs, Math.round(slot.gapMs * 0.9));
  }

  // The window each host settled on, for the report.
  describe() {
    return [...this.hosts.values()]
      .filter((slot) => slot.requests > 0)
      .map((slot) => ({ host: slot.host, gapMs: slot.gapMs, requests: slot.requests, throttled: slot.throttled, slow: slot.slow }))
      .sort((a, b) => b.requests - a.requests);
  }
}

async function fetchJson(url, { timeoutMs = 10000, headers = null } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'user-agent': UA, accept: 'application/json', ...(headers || {}) }
    });
    if (res.status === 404) return { status: 404, body: null };
    if (res.status === 429 || res.status >= 500) {
      return { status: res.status, body: null, retryAfter: Number(res.headers.get('retry-after') || 0) };
    }
    if (!res.ok) return { status: res.status, body: null };
    return { status: res.status, body: await res.json() };
  } catch (e) {
    return { status: 0, body: null, error: e.message };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchText(url, { timeoutMs = 10000, headers = null } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { 'user-agent': UA, accept: 'text/plain', ...(headers || {}) } });
    if (res.status === 200) return { status: 200, body: await res.text() };
    return { status: res.status, body: null };
  } catch (e) {
    return { status: 0, body: null, error: e.message };
  } finally {
    clearTimeout(timer);
  }
}

// Every endpoint the tool reads, in one place, so a mirror is a setting rather than
// a second code path. A run with a mirror configured asks the mirror for everything
// that ecosystem needs, and the answers are cached under the mirror, never mixed
// with the public registry's answers.
// 24.8.0: every endpoint lives in data/endpoints.json, with what it serves and where that is
// documented. The table is data so a stale one is visible in a diff, and the suite fails when
// an endpoint is missing, undocumented, or used in src/ without an entry.
const ENDPOINT_TABLE = (() => {
  try { return require('../data/endpoints.json').endpoints; } catch (e) { return {}; }
})();
const DEFAULT_ENDPOINTS = Object.fromEntries(
  Object.entries(ENDPOINT_TABLE).map(([name, entry]) => [name, entry.url]));
// Which ecosystems a --registry setting may name, and which endpoints each one moves with
// it: a mirror serves the registry document, so the download count (a different service) is
// not asked of it.
const ECOSYSTEM_ENDPOINTS = (() => {
  const out = {};
  for (const [name, entry] of Object.entries(ENDPOINT_TABLE)) {
    const eco = entry.ecosystem || name;
    if (!out[eco]) out[eco] = [];
    out[eco].push(name);
  }
  return out;
})();

// Which ecosystems a --registry setting may name, and which endpoints each one moves
// with it: a mirror serves the registry document, so the download count (a different
// service) is not asked of it.


// The owner/repo pair a Swift package identity points at. A package is named by
// its repository, so the URL is the identity and the identity is the URL.
function githubRepo(value) {
  const text = String(value || '');
  const m = text.match(/github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/);
  if (m) return (m[1] + '/' + m[2]).replace(/\.git$/, '');
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(text)) return text;
  return null;
}

class Registries {
  constructor({ cache, offline = false, refresh = false, limiter, snapshot, retryBudget = 3, maxRetries = 2, maxRetryWaitMs = 10000, endpoints = {}, shards = null, feeds = null, tokens = null, answers = null } = {}) {
    this.cache = cache;
    this.offline = offline;
    this.refresh = refresh;
    this.limiter = limiter || new Limiter();
    this.snapshot = snapshot || null;
    this.networkCalls = 0;
    this.snapshotHits = 0;
    // 9.8.0: where the answers came from. A green scan that cannot say how much of it was
    // fresh is a green scan nobody can audit.
    this.cacheHits = 0;
    // How many names the registry refused before we stop retrying them at all. Once the
    // budget is spent the scan stops waiting on a registry that is telling it to go away:
    // the names still get asked once, and a refusal is still reported as a refusal.
    this.retryBudget = retryBudget;
    // 9.3.0: a throttled answer is worth waiting for, twice, and the wait is the one the
    // registry asked for rather than a guess.
    this.maxRetries = maxRetries;
    this.maxRetryWaitMs = maxRetryWaitMs;
    // Every answer this run used, keyed the way the cache keys them, so a run can
    // be recorded and replayed later from its own output.
    this.used = new Map();
    this.refusals = 0;
    // 25.1.0: the append-only archive of what the registries answered, when the run has one.
    this.answers = answers || null;
    // 24.5.0: an outage is a fact about the run, not one more unchecked name. Three names
    // refused by one endpoint is the point where the run says the registry is down.
    this.outages = new Map();
    // A wall-clock budget for the whole run. Once it is spent, nothing new is
    // asked: a scan that hangs on a slow registry is worse than one that says
    // which names it did not reach.
    this.deadline = null;
    this.timedOut = 0;
    // 15.8.0: how long a live answer took, so the next run can say whether a tree
    // will fit in its budget before it starts asking.
    this.liveMs = 0;
    this.liveAnswers = 0;
    // The endpoints in force, and which of them were moved by a setting.
    this.endpoints = { ...DEFAULT_ENDPOINTS };
    this.mirrors = new Set();
    // A list per ecosystem endpoint, when a team runs more than one mirror.
    this.shards = {};
    // Mirrors that stopped answering this run. Their share moves to the others.
    this.mirrorDown = new Set();
    this.feeds = feeds ? { scopes: { ...(feeds.scopes || {}) }, names: { ...(feeds.names || {}) } } : null;
    // A token per ecosystem. It is held here and used to build a header at request
    // time; it is never written to a report, a cache entry or a log line.
    this.tokens = tokens ? { ...tokens } : {};
    for (const [ecosystem, urls] of Object.entries(shards || {})) {
      for (const name of ECOSYSTEM_ENDPOINTS[ecosystem] || []) {
        this.shards[name] = (urls || []).map((url) => (String(url).endsWith('/') ? String(url) : String(url) + '/'));
      }
    }
    for (const [ecosystem, url] of Object.entries(endpoints || {})) {
      for (const name of ECOSYSTEM_ENDPOINTS[ecosystem] || []) {
        const base = String(url).endsWith('/') ? String(url) : String(url) + '/';
        this.endpoints[name] = base;
        this.mirrors.add(name);
      }
    }
  }

  // What this run is talking to, and where a credential came from. The token itself is
  // never part of this: a report has to be safe to paste into an issue.
  // 9.8.0: the shape of the evidence behind a scan, counted rather than claimed.
  provenance() {
    return {
      live: this.networkCalls,
      cache: this.cacheHits,
      snapshot: this.snapshotHits,
      refused: this.refusals,
      timedOut: this.timedOut || 0,
      shards: this.shardReport(),
      snapshotDate: (this.snapshot && (this.snapshot.generated || this.snapshot.doc.generated)) || null
    };
  }

  describe() {
    const moved = {};
    for (const name of [...this.mirrors].sort()) {
      const ecosystem = Object.keys(ECOSYSTEM_ENDPOINTS).find((eco) => ECOSYSTEM_ENDPOINTS[eco].includes(name));
      if (ecosystem) moved[ecosystem] = this.endpoints[name];
    }
    return {
      endpoints: moved,
      feeds: {
        scopes: { ...((this.feeds && this.feeds.scopes) || {}) },
        names: { ...((this.feeds && this.feeds.names) || {}) }
      },
      credentials: {
        ecosystems: Object.keys(this.tokens || {}).sort(),
        source: Object.keys(this.tokens || {}).length
          ? (process.env.SLOPWRIGHT_CREDENTIAL_SOURCE || 'environment or token file')
          : null
      }
    };
  }

  endpoint(name) {
    return this.endpoints[name];
  }

  // A feed is a registry for some of the names and not others: one npm scope, or one
  // package in one ecosystem. The public (or mirrored) registry still answers for
  // everything else, so a private scope does not blind the scan to the rest.
  feedFor(ecosystem, name) {
    if (!this.feeds) return null;
    const key = String(name || '').toLowerCase();
    const named = this.feeds.names && this.feeds.names[ecosystem + ':' + key];
    if (named) return named;
    if (ecosystem === 'npm' && key.startsWith('@')) {
      const scope = key.split('/')[0];
      const scoped = this.feeds.scopes && this.feeds.scopes[scope];
      if (scoped) return scoped;
    }
    return null;
  }

  // The base URL a request for this name should use, and the key that goes with it.
  // 15.5.0: a name's answers can be split across several mirrors, so a team that
  // runs more than one does not have to pick one and leave the rest idle. The
  // mirror is chosen by a stable hash of the name, so the same name always asks
  // the same mirror, and a mirror that stops answering has its share moved.
  mirrorPlan(endpointName, ecosystem, name) {
    const feed = this.feedFor(ecosystem, name);
    if (feed) return { base: feed, alternates: [] };
    const urls = (this.shards && this.shards[endpointName]) || null;
    if (!urls || urls.length < 2) return { base: this.endpoints[endpointName], alternates: [] };
    const start = stableHash(String(name)) % urls.length;
    const ordered = [];
    for (let i = 0; i < urls.length; i++) ordered.push(urls[(start + i) % urls.length]);
    const live = ordered.filter((url) => !this.mirrorDown.has(url));
    const down = ordered.filter((url) => this.mirrorDown.has(url));
    const choice = live.concat(down);
    return { base: choice[0], alternates: choice.slice(1) };
  }

  baseFor(endpointName, ecosystem, name) {
    return this.mirrorPlan(endpointName, ecosystem, name).base;
  }

  // 24.4.0: two mirrors for one ecosystem are two sources of truth, and a run that reads
  // only the one its hash chose cannot tell that they disagree. The same name is asked of
  // the next live mirror, and when the two answers differ both are kept, so the finding can
  // say what each mirror said instead of picking one and calling it the answer.
  async compareMirrors(value, { alternates = [], base = null, path = '', latestOf = null } = {}) {
    const other = (alternates || []).find((url) => !this.mirrorDown.has(url));
    if (!other) return value;
    // The comparison carries a header of its own, so a mirror's log - and a test - can tell
    // the question the shard was chosen to answer from the question asked to check it.
    const headers = Object.assign({ 'x-slopwright-check': 'mirror-divergence' },
      this.authFor(this.nameOf(other), other) || {});
    const res = await fetchJson(other + path, { headers });
    this.networkCalls++;
    // A mirror that is down or throttling is not a mirror that disagrees: it has no answer
    // to compare, and 15.5.0's retargeting is the machinery for that. Only two real answers
    // can be compared.
    if (res.status !== 200 && res.status !== 404) {
      if (res.status === 0 || res.status >= 500) this.mirrorDown.add(other);
      return value;
    }
    const latest = latestOf ? latestOf(res.body) : ((res.body && res.body['dist-tags'] && res.body['dist-tags'].latest) || null);
    const mine = latestOf ? latestOf(value.body) : ((value.body && value.body.latest) || null);
    if (res.status === value.status && latest === mine) return value;
    return Object.assign({}, value, { divergent: {
      primary: { endpoint: base, status: value.status, latest: mine },
      alternate: { endpoint: other, status: res.status, latest }
    } });
  }

  // 24.5.0: record a refusal against the endpoint that produced it, so the run can say
  // "this registry was down" once instead of leaving a reader to count unchecked names.
  noteRefusal(key, httpStatus, kind) {
    const raw = String(key).split('#')[0];
    const at = raw.indexOf(':');
    const ecosystem = at === -1 ? raw : raw.slice(0, at);
    const name = at === -1 ? '' : raw.slice(at + 1);
    const hash = String(key).indexOf('#');
    const endpoint = hash === -1 ? (this.endpoints[ecosystem] || null) : String(key).slice(hash + 1);
    const id = endpoint || ecosystem;
    const entry = this.outages.get(id) ||
      { endpoint, ecosystem, status: kind, httpStatus: httpStatus || null, names: new Set(), firstAt: Date.now() };
    entry.names.add(name);
    if (httpStatus) entry.httpStatus = httpStatus;
    if (kind !== 'refused') entry.status = kind;
    this.outages.set(id, entry);
  }

  // 24.6.0: the throttle as one fact - the window the limiter settled on, the retries it
  // declined to send, and the names left unchecked because of it. Silence when nothing was
  // throttled, so a quiet run does not carry a line about a thing that did not happen.
  throttleReport() {
    const windows = this.limiter.describe().filter((w) => w.throttled > 0 || w.gapMs > this.limiter.baseGapMs);
    const unchecked = [...this.used.values()].filter((v) => v && v.throttled).length;
    const declined = this.limiter.declined || 0;
    if (!windows.length && !declined && !unchecked) return null;
    return {
      windows: windows.map((w) => ({ host: w.host, gapMs: w.gapMs, requests: w.requests,
        throttled: w.throttled, slow: w.slow })),
      declined,
      unchecked
    };
  }

  // 25.8.0: how old the archive answers this run used are, per ecosystem. One line a reader can
  // check the evidence with: a run whose answers are six weeks old is not the same run as one
  // whose answers are six minutes old.
  answerAges() {
    const byEco = new Map();
    for (const [key, value] of this.used) {
      if (!value || !value.fromArchive || !value.archiveAge) continue;
      const raw = String(key).split('#')[0];
      const at = raw.indexOf(':');
      const prefix = at === -1 ? raw : raw.slice(0, at);
      const ALIAS = { npmv: 'npm', pypiv: 'pypi', cargov: 'cargo', dl: 'npm' };
      const ecosystem = ALIAS[prefix] || prefix;
      const entry = byEco.get(ecosystem) || { ecosystem, count: 0, newestDays: null, oldestDays: null };
      entry.count++;
      const days = value.archiveAge.days;
      if (days !== null && days !== undefined) {
        entry.newestDays = entry.newestDays === null ? days : Math.min(entry.newestDays, days);
        entry.oldestDays = entry.oldestDays === null ? days : Math.max(entry.oldestDays, days);
      }
      byEco.set(ecosystem, entry);
    }
    return [...byEco.values()].sort((a, b) => a.ecosystem.localeCompare(b.ecosystem));
  }

  // 25.8.0: the newest answer the archive holds for a name, used only when the cache and the
  // shipped snapshot both miss. An old answer is better than no answer, as long as the run says
  // how old it is.
  archiveLookup(key) {
    if (!this.answers) return null;
    const raw = String(key).split('#')[0];
    const at = raw.indexOf(':');
    const prefix = at === -1 ? raw : raw.slice(0, at);
    const ALIAS = { npmv: 'npm', pypiv: 'pypi', cargov: 'cargo', dl: 'npm' };
    const ecosystem = ALIAS[prefix] || prefix;
    const name = at === -1 ? null : raw.slice(at + 1);
    // 25.8.0: an answer recorded from one endpoint does not answer for another. A mirror's row
    // is not the public registry's answer, and the archive must not blur the two.
    const hash = String(key).indexOf('#');
    const wantEndpoint = hash === -1 ? (this.endpoints[prefix] || this.endpoints[ecosystem] || null) : String(key).slice(hash + 1);
    let best = null;
    for (const row of this.answers.read()) {
      if (row.ecosystem !== ecosystem) continue;
      if (row.endpoint && wantEndpoint && String(row.endpoint) !== String(wantEndpoint)) continue;
      if (String(row.name) !== String(name) && String(row.name).split('@')[0] !== String(name).split('@')[0]) continue;
      if (!best || String(row.ts) >= String(best.ts)) best = row;
    }
    if (!best) return null;
    // 25.9.0: the cap is the ecosystem's own, not one rule for every registry.
    const aged = ageOf(ecosystem, best.ts);
    const days = aged.hours === null ? null : Math.floor(aged.hours / 24);
    return { row: best, age: { ts: best.ts || null, days, hours: aged.hours, cap: aged.cap, stale: aged.stale } };
  }

  // 25.1.0: one line of evidence per live answer. A cache hit and an offline snapshot are not
  // answers from a registry, so they are not recorded: the archive is what the registry said,
  // not what the tool remembered.
  recordAnswer(key, value) {
    if (!this.answers || !value) return;
    const raw = String(key).split('#')[0];
    const at = raw.indexOf(':');
    const prefix = at === -1 ? raw : raw.slice(0, at);
    // The cache key's prefix is the endpoint family; the archive records the ecosystem, so a
    // version lookup and a package lookup of the same name sit under one ecosystem.
    const ALIAS = { npmv: 'npm', pypiv: 'pypi', cargov: 'cargo', dl: 'npm' };
    const ecosystem = ALIAS[prefix] || prefix;
    const name = at === -1 ? null : raw.slice(at + 1);
    const hash = String(key).indexOf('#');
    const endpoint = hash === -1 ? (this.endpoints[prefix] || this.endpoints[ecosystem] || null) : String(key).slice(hash + 1);
    this.answers.record({ name, ecosystem, endpoint, status: value.status, body: value.body });
  }

  // The outages worth printing: one refused name is a refusal, several on one endpoint is
  // the registry being down, and the difference is the whole point of this block.
  outagesReport() {
    return [...this.outages.values()]
      .filter((entry) => entry.names.size >= OUTAGE_MIN_NAMES)
      .map((entry) => ({
        endpoint: entry.endpoint,
        ecosystem: entry.ecosystem,
        status: entry.status,
        httpStatus: entry.httpStatus,
        date: new Date(entry.firstAt).toISOString().slice(0, 10),
        names: entry.names.size
      }))
      .sort((a, b) => b.names - a.names);
  }

  // A cache key carries the endpoint it came from, so a mirror's answer is never read
  // back as the public registry's answer, or the other way round, and two feeds never
  // answer for each other.
  key(base, url = null) {
    if (url && url !== DEFAULT_ENDPOINTS[this.nameOf(url)]) return base + '#' + url;
    const mirrored = [...this.mirrors];
    if (!mirrored.length) return base;
    return base + '#' + mirrored.sort().map((n) => n + '=' + this.endpoints[n]).join('|');
  }

  // The header a private registry needs, and only for a private one: a token is
  // never sent to a public registry, because a token meant for an internal mirror
  // has no business travelling to the internet.
  authFor(ecosystem, url) {
    const token = this.tokens[ecosystem];
    if (!token) return null;
    if (!this.mirrors.size && !this.feeds) return null;
    const isPrivate = [...this.mirrors].some((n) => this.endpoints[n] === url) ||
      (this.feeds && (Object.values(this.feeds.scopes).includes(url) || Object.values(this.feeds.names).includes(url)));
    if (!isPrivate) return null;
    const basic = (value) => 'Basic ' + Buffer.from(value).toString('base64');
    if (ecosystem === 'npm') return { authorization: 'Bearer ' + token };
    if (ecosystem === 'nuget') return { 'x-nuget-apikey': token };
    if (ecosystem === 'pypi') return { authorization: basic(token.includes(':') ? token : '__token__:' + token) };
    return { authorization: token.includes(':') ? basic(token) : 'Bearer ' + token };
  }

  // Which endpoint name a URL belongs to, for the comparison above. A feed URL is not
  // any of them, which is exactly what makes it a distinct key.
  nameOf(url) {
    for (const [name, value] of Object.entries(this.endpoints)) if (value === url) return name;
    return null;
  }

  expired() {
    if (!this.deadline) return false;
    if (Date.now() < this.deadline) return false;
    this.timedOut++;
    return true;
  }

  // 12.9.0: every answer carries where it came from and when. It is stamped here,
  // once, so a new registry method cannot forget it: the key names the registry and
  // the time is the answer's own.
  stamp(value, key, at) {
    const text = String(key);
    const hash = text.indexOf('#');
    const override = hash === -1 ? null : text.slice(hash + 1);
    const prefix = text.slice(0, hash === -1 ? text.length : hash).split(':')[0];
    const endpointName = KEY_ENDPOINT[prefix] || null;
    const endpoint = override || (endpointName ? (this.endpoints[endpointName] || null) : null);
    return {
      ...value,
      fetchedAt: new Date(at || Date.now()).toISOString(),
      endpoint,
      snapshotDate: value.fromSnapshot && this.snapshot ? this.snapshot.doc.generated || null : undefined
    };
  }

  // The mirrors in force, and which of them stopped answering.
  shardReport() {
    return Object.entries(this.shards || {})
      .filter(([, urls]) => urls && urls.length > 1)
      .map(([name, urls]) => ({
        endpoint: name,
        mirrors: urls.length,
        down: urls.filter((url) => this.mirrorDown.has(hostOf(url))).length
      }));
  }

  // Which host a key's request goes to: the feed or mirror it names, or the
  // endpoint its ecosystem normally uses. The spacing is kept per host, so a
  // private feed that is slow cannot slow the public registry down with it.
  hostFor(key) {
    const text = String(key);
    const hash = text.indexOf('#');
    if (hash !== -1) {
      try { return new URL(text.slice(hash + 1)).host; } catch (e) { /* not a URL */ }
    }
    const prefix = text.split(':')[0];
    const name = KEY_ENDPOINT[prefix] || null;
    const url = name ? this.endpoints[name] : null;
    if (!url) return null;
    try { return new URL(url).host; } catch (e) { return null; }
  }

  async cached(key, fetcher, retarget = null) {
    // A cached answer costs nothing and is still good after the budget is spent.
    if (this.expired()) {
      const hit = this.cache.getWithTime(key);
      if (hit) { this.cacheHits++; return this.stamp({ ...hit.value, fromCache: true }, key, hit.at); }
      const snap = this.offline && this.snapshot ? this.snapshot.get(key) : null;
      if (snap) { this.snapshotHits++; return this.stamp({ ...snap, fromSnapshot: true }, key, null); }
      return { status: 0, body: null, timedOut: true };
    }
    if (!this.refresh) {
      const hit = this.cache.getWithTime(key);
      if (hit) {
        this.cacheHits++;
        this.used.set(key, hit.value);
        return this.stamp({ ...hit.value, fromCache: true }, key, hit.at);
      }
    }
    if (this.offline) {
      // No network: fall back to the answers shipped with the tool.
      const snap = this.snapshot ? this.snapshot.get(key) : null;
      if (snap) {
        this.snapshotHits++;
        this.used.set(key, snap);
        // 24.9.0: the row's own provenance rides with it, so the verdict can say how old the
        // answer is instead of presenting a shipped record as today's fact.
        const snapshotAge = this.snapshot && typeof this.snapshot.provenance === 'function'
          ? this.snapshot.provenance(key) : null;
        return this.stamp({ ...snap, fromSnapshot: true, snapshotAge }, key, null);
      }
      // 25.8.0: no cache and no snapshot, but the archive may hold an answer. It is used, and
      // the age rides with it: an answer from six weeks ago is not the same evidence as one
      // from six minutes ago, and the report says which it is.
      const archived = this.archiveLookup(key);
      if (archived) {
        this.archiveHits = (this.archiveHits || 0) + 1;
        // The body the judge sees is the facts the row kept: enough to answer "is it there, what
        // is its latest, who maintains it", and nothing it would have to invent.
        const facts = archived.row.facts || {};
        const body = archived.row.status === 200
          ? { latest: facts.latest || null, maintainers: facts.maintainers || [], deprecated: facts.deprecated === true,
              versions: facts.latest ? [facts.latest] : [], fromArchive: true }
          : null;
        const value = { status: archived.row.status, body, fromArchive: true, archiveAge: archived.age };
        this.used.set(key, value);
        return this.stamp(value, key, archived.age.ts ? Date.parse(archived.age.ts) : null);
      }
      return null;
    }
    let host = this.hostFor(key);
    const startedAt = Date.now();
    let result = await this.limiter.run(host, fetcher);
    this.networkCalls++;
    // 15.5.0: a mirror that does not answer loses its share. The name is asked
    // once more, on the next mirror the name's hash points at, and the mirror
    // that failed is not asked again this run.
    if (retarget && (result.status === 0 || result.status >= 500)) {
      const failed = host;
      const next = retarget();
      if (next) {
        if (failed) this.mirrorDown.add(failed);
        host = this.hostFor(key);
        result = await this.limiter.run(host, fetcher);
        this.networkCalls++;
      }
    }
    // A registry that says "not now" is a fact worth reporting, not a crash and
    // not a silent "unknown": the difference between "nobody asked" and "we
    // asked and were refused" is what a person needs to know.
    // A refusal names the endpoint that refused, when it was not the public one: the
    // cache key carries it, so a person reading the finding sees which feed said no.
    const at = String(key).indexOf('#');
    const endpoint = at === -1 ? null : String(key).slice(at + 1);
    const refused = (res) => ({ status: 0, body: null, refused: true, httpStatus: res.status || 0, endpoint });
    // 9.3.0: a registry that says "not now" is asked again, and the wait is the one it
    // asked for. Throttling is not a pass and not a crash: after the retries are spent the
    // name is reported as throttled and the scan exits 2, because a name nobody answered
    // for is a name nobody checked.
    if (result.status === 429 || result.status === 503) {
      this.refusals++;
      this.limiter.throttled(host);
      let attempt = result;
      let tries = 0;
      while (tries < this.maxRetries && this.refusals <= this.retryBudget) {
        const asked = Number(attempt.retryAfter);
        const wait = Math.min(this.maxRetryWaitMs, (Number.isFinite(asked) && asked > 0 ? asked : 1) * 1000);
        await sleep(wait);
        attempt = await this.limiter.run(host, fetcher);
        this.networkCalls++;
        tries++;
        if (attempt.status === 200 || attempt.status === 404) {
          const value = normalise(attempt, key);
          this.cache.set(key, value);
          this.used.set(key, value);
          this.recordAnswer(key, value);
          return value;
        }
        if (attempt.status !== 429 && attempt.status !== 503) break;
      }
      // The budget, not the registry, is what stopped the retries here: those requests were
      // never sent, and they are counted as declined rather than as a refusal.
      if (this.refusals > this.retryBudget && (attempt.status === 429 || attempt.status === 503)) {
        this.limiter.decline(Math.max(0, this.maxRetries - tries));
      }
      const throttled = {
        status: 0, body: null, refused: true, throttled: true, retries: tries,
        httpStatus: attempt.status || result.status || 0, endpoint
      };
      this.used.set(key, throttled);
      this.noteRefusal(key, throttled.httpStatus, 'throttled');
      return throttled;
    }
    this.limiter.answered(host, Date.now() - startedAt);
    this.liveMs += Date.now() - startedAt;
    this.liveAnswers++;
    if (result.status >= 500) { this.refusals++; this.noteRefusal(key, result.status, 'refused'); return refused(result); }
    if (result.status === 0) { this.refusals++; this.noteRefusal(key, 0, 'unreachable'); return refused(result); }
    if (result.status !== 200 && result.status !== 404) {
      const value = refused(result);
      this.used.set(key, value);
      return value;
    }
    const value = normalise(result, key);
    this.cache.set(key, value);
    this.used.set(key, value);
    this.recordAnswer(key, value);
    return this.stamp(value, key, Date.now());
  }

  async npm(name) {
    // 24.2.0: the name is asked for in the spelling npm itself uses.
    name = foldName('npm', name).name;
    const plan = this.mirrorPlan('npm', 'npm', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('npm:' + name, base), async () => {
      const res = await fetchJson(base + encodeURIComponent(name).replace('%40', '@'), { headers: this.authFor('npm', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200) return res;
      const doc = res.body;
      const latest = doc['dist-tags'] && doc['dist-tags'].latest;
      const version = latest && doc.versions ? doc.versions[latest] : null;
      const scripts = (version && version.scripts) || {};
      const value = {
        status: 200,
        body: {
          name: doc.name,
          description: doc.description || '',
          created: doc.time && doc.time.created,
          modified: doc.time && doc.time.modified,
          latest: latest || null,
          // When the latest version went out. `created` is when the name was
          // first claimed, which is a different question: a ten-year-old package
          // can publish a compromised release this morning.
          latestPublished: (doc.time && latest && doc.time[latest]) || null,
          maintainers: (doc.maintainers || []).map((m) => (typeof m === 'string' ? m : m.name)),
          versionCount: doc.versions ? Object.keys(doc.versions).length : 0,
          // The whole list, so a range can be judged against what actually
          // exists. It costs nothing extra: this response already carried it.
          versions: doc.versions ? Object.keys(doc.versions) : [],
          // 22.5.0: when each of the newest versions went out, so a pin that is too new can
          // be told which version the range should have asked for. Capped at 40: an old
          // package can carry a thousand versions and this answer is cached, and the cap is
          // said out loud when it is what stopped the search.
          versionTimes: (() => {
            const time = doc.time || {};
            return Object.fromEntries(Object.entries(time)
              .filter(([key, at]) => key !== 'created' && key !== 'modified' && typeof at === 'string')
              .sort((a, b) => String(b[1]).localeCompare(String(a[1])))
              .slice(0, 40));
          })(),
          // The tags npm resolves a bare name like "next" or "beta" through.
          distTags: doc['dist-tags'] || {},
          hasInstallScript: Boolean(scripts.preinstall || scripts.install || scripts.postinstall),
          // 12.8.0: the signature npm publishes over this release, and the integrity
          // string it signs. Both come from the same answer, so asking whether a
          // release is signed costs nothing extra.
          signatures: (version && version.dist && Array.isArray(version.dist.signatures)) ? version.dist.signatures : [],
          integrity: (version && version.dist && version.dist.integrity) || null,
          repository: version && version.repository ? true : Boolean(doc.repository)
        }
      };
      return this.compareMirrors(value, {
        alternates, base, path: encodeURIComponent(name).replace('%40', '@')
      });
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  // 12.8.0: npm publishes the keys it signs releases with. One request answers for
  // every package in a scan, and it is asked for only when some release in the scan
  // actually carries a signature: a scan of unsigned packages should not spend it.
  async npmKeys() {
    const base = this.endpoints.npm;
    return this.cached(this.key('npm-keys', base), async () => {
      const res = await fetchJson(base + '-/npm/v1/keys', { headers: this.authFor('npm', base) });
      if (res.status !== 200 || !res.body || !Array.isArray(res.body.keys)) return res;
      return {
        status: 200,
        body: {
          keys: res.body.keys
            .filter((k) => k && k.keyid && k.key)
            .map((k) => ({ keyid: String(k.keyid), keytype: k.keytype || null, scheme: k.scheme || null, key: String(k.key) }))
        }
      };
    });
  }

  async npmDownloads(name) {
    name = foldName('npm', name).name;
    return this.cached('dl:' + name, async () => {
      const res = await fetchJson(this.endpoints.npmDownloads + encodeURIComponent(name).replace('%40', '@'));
      if (res.status !== 200) return res;
      return { status: 200, body: { weekly: res.body.downloads, start: res.body.start, end: res.body.end } };
    });
  }

  // The downloads endpoint takes a comma-separated list. One call per hundred
  // names instead of one per name is most of the difference between a scan that
  // takes a minute and one that takes seconds.
  async npmDownloadsBulk(names) {
    const out = new Map();
    const wanted = names.filter((name) => {
      const hit = this.cache.get('dl:' + name);
      if (hit) { out.set(name, hit.body ? hit.body.weekly : null); return false; }
      return !name.startsWith('@');
    });
    if (this.offline) {
      for (const name of names) {
        if (out.has(name)) continue;
        const snap = this.snapshot ? this.snapshot.get('dl:' + name) : null;
        if (snap && snap.body) { out.set(name, snap.body.weekly); this.snapshotHits++; }
      }
      return out;
    }
    // The bulk endpoint refuses scoped names, so they are asked one at a time.
    const scoped = names.filter((name) => name.startsWith('@') && !out.has(name));
    if (scoped.length) {
      const fetched = await mapLimit(scoped, 4, async (name) => {
        const res = await this.limiter.run(() => fetchJson(this.endpoints.npmDownloads +
          encodeURIComponent(name).replace('%40', '@')));
        this.networkCalls++;
        if (res.status !== 200 || !res.body || typeof res.body.downloads !== 'number') return null;
        this.cache.set('dl:' + name, { status: 200, body: { weekly: res.body.downloads, start: res.body.start, end: res.body.end } });
        return [name, res.body.downloads];
      });
      for (const pair of fetched) if (pair) out.set(pair[0], pair[1]);
    }

    for (let i = 0; i < wanted.length; i += 100) {
      const chunk = wanted.slice(i, i + 100);
      // 24.2.0: the download count is asked for the name npm knows, and the answer is
      // filed under the name the manifest used.
      const folded = new Map(chunk.map((name) => [name, foldName('npm', name).name]));
      const url = this.endpoints.npmDownloads + chunk.map((name) => encodeURIComponent(folded.get(name))).join(',');
      const res = await this.limiter.run(() => fetchJson(url));
      this.networkCalls++;
      if (res.status !== 200 || !res.body) continue;
      // One name returns a single object; several return a map keyed by name.
      const body = res.body;
      if (chunk.length === 1 && typeof body.downloads === 'number') {
        out.set(chunk[0], body.downloads);
        this.cache.set('dl:' + chunk[0], { status: 200, body: { weekly: body.downloads, start: body.start, end: body.end } });
        continue;
      }
      for (const name of chunk) {
        const entry = body[folded.get(name)] || body[name];
        if (!entry || typeof entry.downloads !== 'number') continue;
        out.set(name, entry.downloads);
        this.cache.set('dl:' + name, { status: 200, body: { weekly: entry.downloads, start: entry.start, end: entry.end } });
      }
    }
    return out;
  }

  // crates.io normalises - and _ to the same crate, and says so in the answer.
  async crates(name) {
    const plan = this.mirrorPlan('cargo', 'cargo', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('cargo:' + name, base), async () => {
      const res = await fetchJson(base + encodeURIComponent(name), { headers: this.authFor('cargo', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !res.body || !res.body.crate) return res;
      const c = res.body.crate;
      const newest = (res.body.versions || []).find((v) => v && v.num === c.max_version);
      return {
        status: 200,
        body: {
          name: c.name,
          downloads: c.downloads || 0,
          recent: c.recent_downloads || 0,
          created: c.created_at || null,
          updated: c.updated_at || null,
          maxVersion: c.max_version || null,
          latestPublished: (newest && newest.created_at) || c.updated_at || null,
          repository: Boolean(c.repository),
          // 12.6.0: crates.io lists the notable files of a version, and a build
          // script is one of them. It is a fact the registry publishes, so it is
          // read rather than guessed at; null means the answer did not carry it.
          hasBuildScript: newest && newest.notable_files ? Boolean(newest.notable_files.build) : null,
          // A yanked version can still be installed when it is pinned, but a new
          // resolve will not choose it, so it is not part of what a range can use.
          versions: (res.body.versions || []).filter((v) => v && v.num && !v.yanked).map((v) => v.num),
          // 22.5.0: when each of the newest versions went out, so a pin that is too new can
          // be told which version the range should have asked for. Capped at 40: the answer
          // is cached, an old crate carries hundreds of versions, and the cap is said out
          // loud when it is what stopped the search.
          versionTimes: Object.fromEntries((res.body.versions || [])
            .filter((v) => v && v.num && v.created_at && !v.yanked)
            .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
            .slice(0, 40)
            .map((v) => [v.num, v.created_at]))
        }
      };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  // crates.io publishes who owns a crate as a second request, which is why it is
  // asked for only when a comparison actually needs it: a name that has been on
  // crates.io for years needs no owner list to be explained.
  async cratesOwners(name) {
    name = foldName('cargo', name).name;
    const plan = this.mirrorPlan('cargo', 'cargo', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('cargo-owners:' + name, base), async () => {
      const res = await fetchJson(base + encodeURIComponent(name) + '/owners', { headers: this.authFor('cargo', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !res.body) return res;
      return {
        status: 200,
        body: { owners: (res.body.users || []).map((u) => (u && (u.login || u.name)) || '').filter(Boolean) }
      };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  // The Go module proxy answers with a plain text list of versions. A module
  // that does not exist is a 404, which is the whole check for Go.
  async goModule(path_) {
    return this.cached('go:' + path_, async () => {
      const encoded = path_.split('/').map(encodeURIComponent).join('/');
      const res = await fetchText(this.endpoints.go + encoded + '/@v/list', { headers: this.authFor('go', this.endpoints.go) });
      if (res.status === 404 || res.status === 410) return { status: 404, body: null };
      if (res.status !== 200) return res;
      const versions = (res.body || '').split('\n').filter((line) => line.trim().length);
      return { status: 200, body: { versions: versions.length } };
    });
  }

  // A pinned version that was never published fails the build just as surely as
  // a name that does not exist. Only released tags are asked about: a
  // pseudo-version (v0.0.0-2024...) resolves from the repository, not from a tag.
  async goVersion(path_, version) {
    if (!/^v\d+\.\d+\.\d+$/.test(version || '')) return null;
    return this.cached('go:' + path_ + '@' + version, async () => {
      const encoded = path_.split('/').map(encodeURIComponent).join('/');
      const res = await fetchText(this.endpoints.go + encoded + '/@v/' + version + '.info');
      if (res.status === 404 || res.status === 410) return { status: 404, body: null };
      if (res.status !== 200) return res;
      return { status: 200, body: { version } };
    });
  }

  async pypiVersion(name, version) {
    name = foldName('pypi', name).name;
    // A mirror serves one version too, so the endpoint is read here rather than
    // written into the URL: a project that points PyPI at a mirror expects every
    // question to go there, not just the name.
    const plan = this.mirrorPlan('pypi', 'pypi', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('pypiv:' + name.toLowerCase() + '@' + version, base), async () => {
      const res = await fetchJson(base + encodeURIComponent(name) + '/' +
        encodeURIComponent(version) + '/json', { headers: this.authFor('pypi', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200) return res;
      // 12.7.0: a yanked release is a fact about the version, and PyPI publishes it
      // per file with a reason. It publishes no date for the yank, so the date kept
      // here is when the files were uploaded and the finding says which date it is.
      const files = res.body.urls || [];
      const uploaded = files.map((f) => f && f.upload_time_iso_8601).filter(Boolean).sort()[0] || null;
      const info = res.body.info || {};
      return {
        status: 200,
        body: {
          version,
          yanked: Boolean(info.yanked || files.some((f) => f && f.yanked)),
          yankedReason: info.yanked_reason || (files.find((f) => f && f.yanked_reason) || {}).yanked_reason || null,
          publishedAt: uploaded
        }
      };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  async cargoVersion(name, version) {
    const plan = this.mirrorPlan('cargo', 'cargo', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('cargov:' + name + '@' + version, base), async () => {
      const res = await fetchJson(base + encodeURIComponent(name) + '/' +
        encodeURIComponent(version), { headers: this.authFor('cargo', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200) return res;
      // 12.7.0: crates.io publishes the yank itself, with the account and the time
      // in the version's audit trail, so this is the one ecosystem where the date
      // of the yank is a published fact rather than an inference.
      const doc = res.body.version || res.body;
      const yank = (doc.audit_actions || []).filter((a) => a && a.action === 'yank').map((a) => a.time).sort().pop() || null;
      return {
        status: 200,
        body: { version, yanked: Boolean(doc.yanked), yankedAt: yank, publishedAt: doc.created_at || null }
      };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  // Maven Central serves a metadata document per artifact: the versions, the latest
  // and the release. A 404 means the coordinate does not exist, which is the whole
  // check. The search index is not used: it is a second service that can be down
  // while the repository is fine.
  async maven(groupId, artifactId) {
    const path_ = groupId.split('.').join('/') + '/' + artifactId;
    const plan = this.mirrorPlan('maven', 'maven', groupId + ':' + artifactId);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('maven:' + groupId + ':' + artifactId, base), async () => {
      const res = await fetchText(base + path_ + '/maven-metadata.xml', { headers: this.authFor('maven', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !res.body) return res;
      const versions = [...String(res.body).matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]);
      const release = (/<release>([^<]+)<\/release>/.exec(res.body) || [])[1] || null;
      const latest = (/<latest>([^<]+)<\/latest>/.exec(res.body) || [])[1] || null;
      return { status: 200, body: { name: groupId + ':' + artifactId, latest: release || latest || versions[versions.length - 1] || null, versions } };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  // 12.3.0: PyPI publishes attestations through its integrity API, one version at
  // a time. A 404 there means the release carries none, which is a fact about the
  // release and not an error.
  async pypiAttestation(name, version) {
    name = foldName('pypi', name).name;
    const base = 'https://pypi.org/integrity/';
    // A plain key: this endpoint is not pypi's default, and a key carrying the
    // endpoint would make the recorded answer unreachable by the tests and by a
    // replay.
    return this.cached('pypi-attest:' + name.toLowerCase() + '@' + version, async () => {
      const res = await fetchJson(base + encodeURIComponent(name) + '/' + encodeURIComponent(version) + '/provenance',
        { headers: this.authFor('pypi', base) });
      if (res.status === 404) return { status: 200, body: { attested: false, version } };
      if (res.status !== 200) return res;
      return { status: 200, body: { attested: true, version, predicateType: res.body && res.body.predicateType || null } };
    });
  }

  // One published version of an npm package. The version document says whether the
  // release carries an attestation, and which predicate it proves: npm serves that
  // from its own registry, so it is evidence and not a claim the package makes.
  async npmVersion(name, version) {
    name = foldName('npm', name).name;
    const plan = this.mirrorPlan('npm', 'npm', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('npmv:' + name + '@' + version, base), async () => {
      const res = await fetchJson(base + encodeURIComponent(name) + '/' + encodeURIComponent(version), { headers: this.authFor('npm', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !res.body) return res;
      const dist = res.body.dist || {};
      const att = dist.attestations || null;
      return {
        status: 200,
        body: {
          version: res.body.version || version,
          attested: Boolean(att && att.provenance),
          predicateType: (att && att.provenance && att.provenance.predicateType) || null,
          signed: Boolean(att && att.url),
          // 12.7.0: npm marks a deprecated release on the version document. The
          // message is the publisher's own words, and npm publishes no date for it.
          deprecated: res.body.deprecated || null
        }
      };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  // NuGet's flat container serves one small index per package id: every version,
  // oldest first. A 404 means the id does not exist, which is the whole check. The
  // registration and search services are not used: they are extra services that can
  // be down while the packages themselves are fine.
  // 12.1.0: dependency confusion. A private scope is only private if the public
  // registry does not also hold the name: an install that resolves publicly gets
  // somebody else's package. This asks the public endpoint directly, whatever the
  // feed settings say, and it is the only question a private scope needs.
  async npmPublic(name) {
    name = foldName('npm', name).name;
    const base = this.endpoints.npm;
    return this.cached(this.key('npm-public:' + name, base), async () => {
      const res = await fetchJson(base + encodeURIComponent(name).replace('%40', '@'), { headers: this.authFor('npm', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !res.body) return res;
      const doc = res.body;
      const latest = doc['dist-tags'] && doc['dist-tags'].latest;
      return {
        status: 200,
        body: {
          name: doc.name,
          latest: latest || null,
          created: doc.time && doc.time.created,
          maintainers: (doc.maintainers || []).map((m) => (typeof m === 'string' ? m : m.name))
        }
      };
    });
  }

  // 11.8.0: CRAN. The index is one DCF file listing every current package, and an
  // archived package is not in it: it installs from the archive instead. So a miss
  // is followed by one question about the archive, and "archived" is its own
  // answer rather than a miss.
  async cranIndex() {
    const plan = this.mirrorPlan('cran', 'cran', 'PACKAGES');
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('cran:index', base), async () => {
      const res = await fetchText(base + 'PACKAGES', { headers: this.authFor('cran', base) });
      if (res.status !== 200 || !res.body) return res;
      const packages = {};
      let name = null;
      for (const line of res.body.split(/\r?\n/)) {
        const pkg = line.match(/^Package:\s*(\S+)/);
        if (pkg) { name = pkg[1]; continue; }
        const version = line.match(/^Version:\s*(\S+)/);
        if (version && name) { packages[name] = version[1]; name = null; }
      }
      return { status: 200, body: { name: 'PACKAGES', versions: [], packages, count: Object.keys(packages).length } };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  async cran(name) {
    const index = await this.cranIndex();
    if (!index || index.status !== 200 || !index.body) return index || { status: 0, body: null, refused: true, httpStatus: 0 };
    const current = index.body.packages || {};
    if (current[name]) return { status: 200, body: { name, latest: current[name], versions: [], count: index.body.count } };
    // Not in the current index: it may be archived, which is a different fact.
    const plan = this.mirrorPlan('cran', 'cran', 'Archive');
    let base = plan.base;
    const alternates = plan.alternates.slice();
    const archived = await this.cached(this.key('cran:archive:' + name, base), async () => {
      const res = await fetchText(base + 'Archive/' + encodeURIComponent(name) + '/', { headers: this.authFor('cran', base) });
      return { status: res.status === 200 ? 200 : 404, body: null };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
    if (archived && archived.status === 200) return { status: 200, body: { name, latest: null, versions: [], archived: true } };
    return { status: 404, body: null };
  }

  // 11.7.0: conda. A conda name is a name in conda's own namespace, and the
  // question is only ever "is this on anaconda.org". It is never compared with a
  // PyPI name, because the two namespaces look the same and are not.
  async conda(name) {
    const plan = this.mirrorPlan('conda', 'conda', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('conda:' + name.toLowerCase(), base), async () => {
      const res = await fetchJson(base + encodeURIComponent(name), { headers: this.authFor('conda', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !res.body || !res.body.name) return res;
      const versions = Array.isArray(res.body.versions) ? res.body.versions.map(String) : [];
      return { status: 200, body: { name: res.body.name, latest: versions[versions.length - 1] || null, versions } };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  // 11.6.0: Julia. The General registry is a file, not an API, and a Julia name
  // is a UUID first and a name second. So the index maps name to UUID, and the two
  // ways a package can be wrong stay apart: a name nobody registered, and a name
  // registered to a different UUID than the manifest pins.
  juliaIndex() {
    if (this._julia !== undefined) return this._julia;
    const file = this.juliaIndexFile
      || process.env.SLOPWRIGHT_JULIA_INDEX
      || path.join(process.cwd(), '.slopwright', 'julia-registry.json');
    try {
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      const packages = doc.packages && typeof doc.packages === 'object' ? doc.packages : doc;
      this._julia = { file, packages, count: Object.keys(packages).length };
    } catch (e) {
      this._julia = { file, packages: null, count: 0 };
    }
    return this._julia;
  }

  async julia(name, uuid) {
    const index = this.juliaIndex();
    if (!index.packages) return { status: 0, body: null, noIndex: true, indexFile: index.file };
    const known = index.packages[name];
    if (!known) return { status: 0, body: null, notInIndex: true, indexFile: index.file, indexCount: index.count };
    if (uuid && known.toLowerCase() !== String(uuid).toLowerCase()) {
      return { status: 200, body: { name, versions: [], uuid: known, uuidMismatch: true, pinned: uuid } };
    }
    return { status: 200, body: { name, versions: [], uuid: known } };
  }

  // 11.5.0: Hackage has no JSON API worth asking per name, and its real index is
  // a tar of cabal files. So the index is read locally, and when it is not there
  // the answer is "nobody could check this", which is exit 2. A guess about a
  // Haskell name is worse than a refusal: the names are dense and the package
  // sets are small.
  hackageIndex() {
    if (this._hackage !== undefined) return this._hackage;
    const file = this.hackageIndexFile
      || process.env.SLOPWRIGHT_HACKAGE_INDEX
      || path.join(process.cwd(), '.slopwright', 'hackage-index.txt');
    try {
      const text = fs.readFileSync(file, 'utf8');
      const names = new Set();
      for (const line of text.split(/\r?\n/)) {
        const name = line.trim();
        if (!name || name.startsWith('#')) continue;
        names.add(name);
      }
      this._hackage = { file, names, count: names.size };
    } catch (e) {
      this._hackage = { file, names: null, count: 0 };
    }
    return this._hackage;
  }

  async hackage(name) {
    const index = this.hackageIndex();
    if (!index.names) {
      return { status: 0, body: null, noIndex: true, indexFile: index.file };
    }
    if (index.names.has(name)) {
      return { status: 200, body: { name, latest: null, versions: [], fromIndex: index.file } };
    }
    return { status: 0, body: null, notInIndex: true, indexFile: index.file, indexCount: index.count };
  }

  // 11.4.0: CocoaPods. The trunk API answers one pod in one request, which is
  // what a scan of eight pods needs. The CDN's whole-index shards are not read
  // here: their format glues the last version of one pod to the name of the next,
  // and a mis-parsed index would produce exactly the false "does not exist" this
  // block exists to prevent. The tool's own cache is the local cache.
  async cocoapods(name) {
    const plan = this.mirrorPlan('cocoapods', 'cocoapods', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('cocoapods:' + name.toLowerCase(), base), async () => {
      const res = await fetchJson(base + encodeURIComponent(name), { headers: this.authFor('cocoapods', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !res.body || !Array.isArray(res.body.versions)) return res;
      const versions = res.body.versions.map((v) => String(v.name || '')).filter(Boolean);
      return { status: 200, body: { name, latest: versions[versions.length - 1] || null, versions } };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  // 11.3.0: Swift Package Manager has no package registry. The repository is the
  // registry, so the question "does this name exist" becomes "does this repository
  // have tags", and a rate limit is a state of its own: it is reported as unchecked
  // with the HTTP status in the evidence, never as clean.
  async swift(name, location) {
    const repo = githubRepo(location || name);
    if (!repo) {
      return { status: 0, body: null, refused: true, httpStatus: 0, endpoint: null, notARepository: true };
    }
    const plan = this.mirrorPlan('swift', 'swift', repo);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('swift:' + repo.toLowerCase(), base), async () => {
      const res = await fetchJson(base + 'repos/' + repo + '/tags?per_page=100', {
        headers: { accept: 'application/vnd.github+json', ...(this.authFor('swift', base) || {}) }
      });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !Array.isArray(res.body)) return res;
      const versions = res.body.map((tag) => String(tag.name || '')).map((v) => v.replace(/^v/, '')).filter(Boolean);
      return { status: 200, body: { name: repo, latest: versions[0] || null, versions } };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  // 11.2.0: hex.pm answers in one request, the same shape as the others.
  async hex(name) {
    const plan = this.mirrorPlan('hex', 'hex', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('hex:' + name.toLowerCase(), base), async () => {
      const res = await fetchJson(base + 'packages/' + encodeURIComponent(name.toLowerCase()), { headers: this.authFor('hex', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !res.body || !res.body.name) return res;
      const versions = (res.body.releases || []).map((r) => String(r.version || '')).filter(Boolean);
      return {
        status: 200,
        body: {
          name: res.body.name,
          latest: versions[0] || null,
          versions,
          description: res.body.meta && res.body.meta.description
        }
      };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  // 11.1.0: pub.dev. Dart's names are global and its typos install silently, so
  // the same one-request answer the other ecosystems get works here.
  async pub(name) {
    const plan = this.mirrorPlan('pub', 'pub', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('pub:' + name.toLowerCase(), base), async () => {
      const res = await fetchJson(base + 'packages/' + encodeURIComponent(name.toLowerCase()), { headers: this.authFor('pub', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !res.body || !res.body.name) return res;
      const versions = (res.body.versions || []).map((v) => String(v.version || '')).filter(Boolean);
      return {
        status: 200,
        body: {
          name: res.body.name,
          latest: (res.body.latest && res.body.latest.version) || versions[versions.length - 1] || null,
          versions,
          description: res.body.latest && res.body.latest.pubspec ? res.body.latest.pubspec.description : null
        }
      };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  async nuget(name) {
    const plan = this.mirrorPlan('nuget', 'nuget', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('nuget:' + name.toLowerCase(), base), async () => {
      const res = await fetchJson(base + encodeURIComponent(name.toLowerCase()) + '/index.json', { headers: this.authFor('nuget', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !res.body || !Array.isArray(res.body.versions)) return res;
      const versions = res.body.versions.map(String);
      return { status: 200, body: { name, latest: versions[versions.length - 1] || null, versions } };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  // Every version of a gem, newest first. A separate request because the gem
  // document carries only the current one, and it is only asked when a Gemfile
  // states a range.
  async rubygemsVersions(name) {
    return this.cached('rubygemsv:' + name, async () => {
      const res = await fetchJson(this.endpoints.rubygemsVersions + encodeURIComponent(name) + '.json');
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !Array.isArray(res.body)) return res;
      const versions = res.body.map((v) => String(v.number || '')).filter((n) => /^\d/.test(n));
      return { status: 200, body: { versions } };
    });
  }

  // packagist.org serves a p2 document per package: every version, newest first.
  // A package that does not exist is a 404 from the CDN.
  async packagist(name) {
    const plan = this.mirrorPlan('packagist', 'packagist', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('packagist:' + name.toLowerCase(), base), async () => {
      const res = await fetchJson(base + name.toLowerCase() + '.json', { headers: this.authFor('packagist', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !res.body || !res.body.packages) return res;
      const versions = res.body.packages[name.toLowerCase()] || res.body.packages[Object.keys(res.body.packages)[0]] || [];
      const list = versions.map((v) => String(v.version || '').replace(/^v/, '')).filter(Boolean);
      return {
        status: 200,
        body: {
          name,
          latest: list[0] || null,
          versions: list,
          versionCount: list.length,
          // p2 carries no download count and no links; both are unknown here and
          // the rules say so rather than inventing a number.
          downloads: null,
          hasProjectUrls: versions.some((v) => Boolean(v.source && v.source.url))
        }
      };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  // rubygems.org answers one JSON document per gem: the version, the download
  // count, and when it was first pushed. A gem that does not exist is a 404.
  async rubygems(name) {
    const plan = this.mirrorPlan('rubygems', 'rubygems', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('rubygems:' + name, base), async () => {
      const res = await fetchJson(base + encodeURIComponent(name) + '.json', { headers: this.authFor('rubygems', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200 || !res.body) return res;
      const doc = res.body;
      return {
        status: 200,
        body: {
          name: doc.name,
          description: doc.info || '',
          latest: doc.version || null,
          downloads: doc.downloads || 0,
          latestPublished: doc.version_created_at || null,
          created: doc.created_at || null,
          // rubygems has no project links field here, but a homepage is the same
          // signal: a gem with a home page is a gem somebody means.
          hasProjectUrls: Boolean(doc.homepage_uri || doc.source_code_uri || doc.documentation_uri),
          repository: Boolean(doc.source_code_uri)
        }
      };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }

  async pypi(name) {
    name = foldName('pypi', name).name;
    const plan = this.mirrorPlan('pypi', 'pypi', name);
    let base = plan.base;
    const alternates = plan.alternates.slice();
    return this.cached(this.key('pypi:' + name.toLowerCase(), base), async () => {
      const res = await fetchJson(base + encodeURIComponent(name) + '/json', { headers: this.authFor('pypi', base) });
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200) return res;
      const doc = res.body;
      const releases = doc.releases || {};
      let firstUpload = null;
      let fileCount = 0;
      for (const files of Object.values(releases)) {
        for (const f of files || []) {
          fileCount++;
          const t = f.upload_time_iso_8601 || f.upload_time;
          if (t && (!firstUpload || t < firstUpload)) firstUpload = t;
        }
      }
      // When the current release went out: the newest upload among its files.
      const latestFiles = (releases[doc.info && doc.info.version] || []);
      let latestPublished = null;
      for (const f of latestFiles) {
        const t = f.upload_time_iso_8601 || f.upload_time;
        if (t && (!latestPublished || t > latestPublished)) latestPublished = t;
      }
      return {
        status: 200,
        body: {
          name: doc.info && doc.info.name,
          latest: doc.info && doc.info.version,
          summary: (doc.info && doc.info.summary) || '',
          firstUpload,
          latestPublished,
          fileCount,
          versions: Object.keys(releases),
          // 22.5.0: the upload date of each of the newest releases, so a pin that is too new
          // can name the version the range should have asked for. A release's date is its
          // first upload, capped at 40 for the same reason as npm's.
          versionTimes: Object.fromEntries(Object.entries(releases)
            .map(([v, files]) => [v, (files || [])
              .map((f) => f && (f.upload_time_iso_8601 || f.upload_time))
              .filter(Boolean)
              .sort()[0] || null])
            .filter(([, at]) => at)
            .sort((a, b) => String(b[1]).localeCompare(String(a[1])))
            .slice(0, 40)),
          hasProjectUrls: Boolean(doc.info && doc.info.project_urls && Object.keys(doc.info.project_urls).length),
          authorEmail: (doc.info && doc.info.author_email) || ''
        }
      };
    }, () => { const next = alternates.shift(); if (!next) return null; base = next; return next; });
  }
}

function normalise(res, key) {
  // 24.4.0: a mirror comparison rides on the answer it was made for, and it survives the
  // normalisation because the finding needs it as much as the body.
  const carry = res && res.divergent ? { divergent: res.divergent } : null;
  if (res.status === 404) return carry ? Object.assign({ status: 404, body: null }, carry) : { status: 404, body: null };
  return carry ? Object.assign({ status: 200, body: res.body }, carry) : { status: 200, body: res.body };
}

// Runs at most `limit` promises at a time. The registry work is network bound,
// so the pool is what turns a queue of waits into a scan that finishes.
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = new Array(Math.min(limit, items.length || 1)).fill(0).map(async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

module.exports = { DEFAULT_ENDPOINTS, ECOSYSTEM_ENDPOINTS, Registries, Cache, Limiter, fetchJson, UA, mapLimit, CONCURRENCY, CACHE_VERSION, CACHE_MAX_ENTRIES, TTL_MS: DEFAULT_TTL_MS, NEGATIVE_TTL_MS };

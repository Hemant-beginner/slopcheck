'use strict';
const fs = require('fs');
const path = require('path');

const UA = 'slopcheck/0.1 (package-name checker; +https://github.com/)';
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const MIN_GAP_MS = 120;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

class Cache {
  constructor(file, ttlMs = DEFAULT_TTL_MS) {
    this.file = file;
    this.ttlMs = ttlMs;
    this.data = {};
    try { this.data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { this.data = {}; }
    this.dirty = false;
  }
  get(key) {
    const hit = this.data[key];
    if (!hit) return null;
    // A pinned entry is a recorded answer used by the tests; it never expires.
    if (!hit.pinned && Date.now() - hit.t > this.ttlMs) return null;
    return hit.v;
  }
  set(key, value) {
    this.data[key] = { t: Date.now(), v: value };
    this.dirty = true;
  }
  save() {
    if (!this.dirty) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 0));
    } catch (e) { /* a read-only checkout should not break the run */ }
  }
}

class Limiter {
  constructor(gapMs = MIN_GAP_MS) { this.gapMs = gapMs; this.last = 0; this.chain = Promise.resolve(); }
  run(fn) {
    const next = this.chain.then(async () => {
      const wait = this.gapMs - (Date.now() - this.last);
      if (wait > 0) await sleep(wait);
      this.last = Date.now();
      return fn();
    });
    this.chain = next.catch(() => {});
    return next;
  }
}

async function fetchJson(url, { timeoutMs = 10000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'user-agent': UA, accept: 'application/json' }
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

class Registries {
  constructor({ cache, offline = false, refresh = false, limiter } = {}) {
    this.cache = cache;
    this.offline = offline;
    this.refresh = refresh;
    this.limiter = limiter || new Limiter();
    this.networkCalls = 0;
  }

  async cached(key, fetcher) {
    if (!this.refresh) {
      const hit = this.cache.get(key);
      if (hit) return { ...hit, fromCache: true };
    }
    if (this.offline) return null;
    const result = await this.limiter.run(fetcher);
    this.networkCalls++;
    if (result.status === 429) {
      // one polite retry, honouring Retry-After when present
      const wait = Math.min(5000, (result.retryAfter || 2) * 1000);
      await sleep(wait);
      const retry = await this.limiter.run(fetcher);
      this.networkCalls++;
      if (retry.status !== 200 && retry.status !== 404) return null;
      const value = normalise(retry, key);
      this.cache.set(key, value);
      return value;
    }
    if (result.status !== 200 && result.status !== 404) return null;
    const value = normalise(result, key);
    this.cache.set(key, value);
    return value;
  }

  async npm(name) {
    return this.cached('npm:' + name, async () => {
      const res = await fetchJson('https://registry.npmjs.org/' + encodeURIComponent(name).replace('%40', '@'));
      if (res.status === 404) return { status: 404, body: null };
      if (res.status !== 200) return res;
      const doc = res.body;
      const latest = doc['dist-tags'] && doc['dist-tags'].latest;
      const version = latest && doc.versions ? doc.versions[latest] : null;
      const scripts = (version && version.scripts) || {};
      return {
        status: 200,
        body: {
          name: doc.name,
          description: doc.description || '',
          created: doc.time && doc.time.created,
          modified: doc.time && doc.time.modified,
          latest: latest || null,
          maintainers: (doc.maintainers || []).map((m) => (typeof m === 'string' ? m : m.name)),
          versionCount: doc.versions ? Object.keys(doc.versions).length : 0,
          hasInstallScript: Boolean(scripts.preinstall || scripts.install || scripts.postinstall),
          repository: version && version.repository ? true : Boolean(doc.repository)
        }
      };
    });
  }

  async npmDownloads(name) {
    return this.cached('dl:' + name, async () => {
      const res = await fetchJson('https://api.npmjs.org/downloads/point/last-week/' + encodeURIComponent(name).replace('%40', '@'));
      if (res.status !== 200) return res;
      return { status: 200, body: { weekly: res.body.downloads, start: res.body.start, end: res.body.end } };
    });
  }

  async pypi(name) {
    return this.cached('pypi:' + name.toLowerCase(), async () => {
      const res = await fetchJson('https://pypi.org/pypi/' + encodeURIComponent(name) + '/json');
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
      return {
        status: 200,
        body: {
          name: doc.info && doc.info.name,
          latest: doc.info && doc.info.version,
          summary: (doc.info && doc.info.summary) || '',
          firstUpload,
          fileCount,
          hasProjectUrls: Boolean(doc.info && doc.info.project_urls && Object.keys(doc.info.project_urls).length),
          authorEmail: (doc.info && doc.info.author_email) || ''
        }
      };
    });
  }
}

function normalise(res, key) {
  if (res.status === 404) return { status: 404, body: null };
  return { status: 200, body: res.body };
}

module.exports = { Registries, Cache, Limiter, fetchJson, UA };

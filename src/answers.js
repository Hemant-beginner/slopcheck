'use strict';
// 25.1.0: an append-only store of what the registries answered.
//
// The cache is a convenience: it expires, it is rewritten, and it exists to save a request.
// The archive is evidence: one line per answer, never rewritten and never deleted, so a name
// that changed at the registry can be seen changing rather than rediscovered, and a scan from
// last month can be reconstructed instead of re-run against a different world.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// A stable hash of the answer: two identical answers hash the same, whatever order their keys
// arrived in, and a changed body hashes differently.
function bodyHash(body) {
  const canonical = (value) => {
    if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    const keys = Object.keys(value).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  };
  return crypto.createHash('sha256').update(canonical(body === undefined ? null : body)).digest('hex');
}

// 25.2.0: the facts a diff needs, read from the body in the ecosystem's own shape. A hash can
// say that something changed; only the facts can say what.
function factsOf(ecosystem, body) {
  if (!body || typeof body !== 'object') return null;
  const out = {};
  if (typeof body.latest === 'string') out.latest = body.latest;
  if (Array.isArray(body.versions)) out.versionCount = body.versions.length;
  else if (body.versionCount !== undefined) out.versionCount = body.versionCount;
  if (Array.isArray(body.maintainers)) out.maintainers = body.maintainers.slice().sort();
  if (typeof body.deprecated === 'boolean') out.deprecated = body.deprecated;
  else if (body.deprecated) out.deprecated = true;
  // A yanked release is a fact about the release, and the ecosystems say it differently: a
  // crates version carries `yanked`, PyPI drops the files from a release.
  if (typeof body.yanked === 'boolean') out.yanked = body.yanked;
  // 25.3.0: a name the registry has taken over. npm says it in the description, and the
  // release it holds the name with ends in -security.
  if (/security holding/i.test(String(body.description || '')) || /-security$/.test(String(body.latest || ''))) {
    out.holding = true;
  }
  return Object.keys(out).length ? out : null;
}

// What changed between the first and the last answer the archive holds for one name. Only
// fields both rows carry are compared: a row written before this version is not evidence that
// nothing changed, it is evidence that the tool was not looking.
function diffRows(rows) {
  if (!rows || rows.length < 2) return null;
  const firstRow = rows[0];
  const lastRow = rows[rows.length - 1];
  const first = firstRow.facts || null;
  const last = lastRow.facts || null;
  const changes = [];
  // 25.3.0: a name that left the registry has no body to compare, so the status is the fact.
  // This is checked before the facts guard: the case where facts are missing is exactly the
  // case where the answer stopped existing.
  if (firstRow.status === 200 && lastRow.status === 404) changes.push({ kind: 'gone' });
  if (last && last.holding === true && (!first || first.holding !== true)) changes.push({ kind: 'held' });
  if (!first || !last) return changes.length ? changes : null;
  if (first.latest !== undefined && last.latest !== undefined && first.latest !== last.latest) {
    changes.push({ kind: 'published', from: first.latest, to: last.latest });
  }
  if (first.versionCount !== undefined && last.versionCount !== undefined && last.versionCount < first.versionCount) {
    changes.push({ kind: 'yanked', from: first.versionCount, to: last.versionCount });
  }
  const was = new Set(first.maintainers || []);
  const now = new Set(last.maintainers || []);
  const added = [...now].filter((m) => !was.has(m));
  const removed = [...was].filter((m) => !now.has(m));
  if (added.length) changes.push({ kind: 'maintainer-added', names: added });
  if (removed.length) changes.push({ kind: 'maintainer-removed', names: removed });
  if (first.deprecated !== true && last.deprecated === true) changes.push({ kind: 'deprecated' });
  if (first.yanked !== true && last.yanked === true) changes.push({ kind: 'yanked-release' });
  // 25.3.0: revocation. A name that was there and is not, or that the registry has taken over,
  // is the one change where yesterday's clean answer is the thing that hurts.
  return changes.length ? changes : null;
}

class Answers {
  constructor(file) {
    this.file = file || null;
    this.written = 0;
  }

  // The file sits beside the cache, under its own name: the two never share expiry rules.
  static forCache(cacheFile, root) {
    if (cacheFile) return new Answers(String(cacheFile) + '.answers.jsonl');
    return new Answers(path.join(root || process.cwd(), '.slopwright', 'answers.jsonl'));
  }

  record({ name, ecosystem, endpoint, status, body, ts }) {
    if (!this.file) return null;
    const line = {
      ts: ts || new Date().toISOString(),
      name: name === undefined ? null : name,
      ecosystem: ecosystem || null,
      endpoint: endpoint || null,
      status: typeof status === 'number' ? status : null,
      hash: bodyHash(body),
      // 25.2.0: the facts the body carried, so a later diff can say what changed rather than
      // only that something did.
      facts: factsOf(ecosystem, body)
    };
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.appendFileSync(this.file, JSON.stringify(line) + '\n');
      this.written++;
      return line;
    } catch (e) {
      return null;
    }
  }

  read() {
    if (!this.file) return [];
    let raw = '';
    try { raw = fs.readFileSync(this.file, 'utf8'); } catch (e) { return []; }
    const out = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line)); } catch (e) { /* a torn last line is not evidence */ }
    }
    return out;
  }

  size() {
    try { return fs.statSync(this.file).size; } catch (e) { return 0; }
  }
}

module.exports = { Answers, bodyHash, factsOf, diffRows };

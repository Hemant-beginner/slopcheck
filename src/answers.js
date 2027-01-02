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
      hash: bodyHash(body)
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

module.exports = { Answers, bodyHash };

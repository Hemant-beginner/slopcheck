'use strict';
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'snapshot.json');
// 24.9.0: the stated age after which an offline answer says it may have moved. One constant,
// documented in CONTRACT.md, so a person can see the threshold rather than infer it.
const STALE_DAYS = 30;

// Recorded registry answers, shipped with the tool, so --offline can still give
// a verdict instead of "unknown". One entry per name, in the same shape the
// cache uses.
class Snapshot {
  constructor(doc) {
    this.doc = doc || { generated: null, entries: {} };
    this.entries = this.doc.entries || {};
    this.hits = 0;
    // A snapshot this install carries, or one the run was pointed at.
    this.supplied = Boolean(process.env.SLOPWRIGHT_SNAPSHOT);
  }

  // 15.6.0: a team can ship its own offline answers, so the file the scan reads
  // is the one it was pointed at, or the one this install carries.
  static load(file = process.env.SLOPWRIGHT_SNAPSHOT || FILE) {
    try {
      return new Snapshot(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (e) {
      return new Snapshot(null);
    }
  }

  // 24.9.0: an offline answer is only as good as its date. Every row names the endpoint it
  // came from and the day it was fetched; a row written before that existed falls back to the
  // file's own date, and a row with no date at all has an unknown age rather than a fresh one.
  provenance(key) {
    const hit = this.entries[key] || null;
    if (!hit) return null;
    const fetchedAt = hit.fetchedAt || this.doc.fetchedAt || this.doc.generated || null;
    const at = fetchedAt ? Date.parse(fetchedAt) : NaN;
    const days = Number.isFinite(at) ? Math.floor((Date.now() - at) / 86400000) : null;
    return {
      endpoint: hit.endpoint || this.doc.endpoint || null,
      fetchedAt,
      days,
      stale: days === null ? true : days > STALE_DAYS
    };
  }

  // The same lookup without counting a hit: a comparison against the record is not
  // the record answering the question.
  peek(key) {
    return this.entries[key] || null;
  }

  get(key) {
    const hit = this.entries[key];
    if (!hit) return null;
    this.hits++;
    return hit;
  }

  get generated() { return this.doc.generated || null; }
  get size() { return Object.keys(this.entries).length; }
}

module.exports = {
  STALE_DAYS, Snapshot, FILE };

'use strict';
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'snapshot.json');

// Recorded registry answers, shipped with the tool, so --offline can still give
// a verdict instead of "unknown". One entry per name, in the same shape the
// cache uses.
class Snapshot {
  constructor(doc) {
    this.doc = doc || { generated: null, entries: {} };
    this.entries = this.doc.entries || {};
    this.hits = 0;
  }

  static load(file = FILE) {
    try {
      return new Snapshot(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (e) {
      return new Snapshot(null);
    }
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

module.exports = { Snapshot, FILE };

#!/usr/bin/env node
'use strict';
// 25.7.0: the snapshot's checksum. The shipped snapshot is what every offline user relies on,
// so it says who built it, from which endpoints and when, and carries a checksum over its own
// rows. Rebuilding it must reproduce the checksum; a changed row must break it.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'snapshot.json');

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}

function checksumOf(doc) {
  const entries = doc.entries || {};
  const rows = Object.keys(entries).sort().map((key) => [key, entries[key]]);
  return crypto.createHash('sha256').update(canonical(rows)).digest('hex');
}

function main() {
  const doc = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const table = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'endpoints.json'), 'utf8')).endpoints;
  const used = [...new Set(Object.values(doc.entries).map((row) => row.endpoint).filter(Boolean))].sort();
  doc.builder = doc.builder || 'slopwright update-db';
  doc.endpoints = used.length ? used : Object.values(table).map((e) => e.url).sort();
  doc.fetchedAt = doc.fetchedAt || doc.generated;
  doc.checksum = checksumOf(doc);
  fs.writeFileSync(FILE, JSON.stringify(doc, null, 2) + '\n');
  console.log('snapshot checksum ' + doc.checksum + ' over ' + Object.keys(doc.entries).length +
    ' rows from ' + doc.endpoints.length + ' endpoint(s)');
}

if (require.main === module) main();
module.exports = { checksumOf };

'use strict';
// 25.7.0: snapshot governance. The shipped snapshot is what every offline user relies on, so it
// says who built it, from which endpoints and when, and carries a checksum over its own rows.
// A rebuild reproduces the checksum; a changed row breaks it.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { checksumOf } = require('../scripts/snapshot-checksum.js');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'data', 'snapshot.json');

const doc = JSON.parse(fs.readFileSync(FILE, 'utf8'));

// Provenance: who, from where, when.
assert.ok(doc.builder && String(doc.builder).length > 3, 'the snapshot names who built it');
assert.match(String(doc.fetchedAt || doc.generated || ''), /^\d{4}-\d{2}-\d{2}/, 'and when');
assert.ok(Array.isArray(doc.endpoints) && doc.endpoints.length > 0, 'and from which endpoints');
for (const url of doc.endpoints) {
  assert.match(String(url), /^https?:\/\//, 'every endpoint is a URL: ' + url);
}
const rows = Object.values(doc.entries || {});
assert.ok(rows.length > 0, 'the snapshot has rows');
for (const row of rows) {
  assert.ok(String(row.endpoint || '').length > 0, 'every row names an endpoint');
}

// The checksum: it is there, and it is the checksum of these rows.
assert.match(String(doc.checksum || ''), /^[0-9a-f]{64}$/, 'the snapshot carries a sha256 checksum');
assert.strictEqual(checksumOf(doc), doc.checksum, 'the checksum is the checksum of the shipped rows');

// A rebuild of the same rows reproduces it, in any key order.
const rebuilt = { entries: {} };
for (const key of Object.keys(doc.entries).reverse()) rebuilt.entries[key] = doc.entries[key];
assert.strictEqual(checksumOf(rebuilt), doc.checksum, 'the same rows in another order hash the same');

// A changed row breaks it, which is the whole point of carrying it.
const tampered = JSON.parse(JSON.stringify(doc));
const firstKey = Object.keys(tampered.entries)[0];
tampered.entries[firstKey].status = tampered.entries[firstKey].status === 200 ? 404 : 200;
assert.notStrictEqual(checksumOf(tampered), doc.checksum, 'a changed row breaks the checksum');

// And a row added or removed breaks it too.
const removed = JSON.parse(JSON.stringify(doc));
delete removed.entries[firstKey];
assert.notStrictEqual(checksumOf(removed), doc.checksum, 'a removed row breaks the checksum');

console.log('snapshot-governance suite passed');

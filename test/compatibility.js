'use strict';
// 19.7.0: the compatibility matrix. The page a person reads before pinning a version in CI,
// generated from the schemas and the fixtures, and checked here so it cannot be assembled
// from memory.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const compatibility = require('../scripts/compatibility.js');
const runRecord = require('../src/run.js');
const { SCHEMA_VERSION } = require('./schema-version.js');

// 1. The checked-in page is what the generator writes.
{
  const text = fs.readFileSync(compatibility.OUT, 'utf8');
  assert.strictEqual(text, compatibility.build(), 'docs/COMPATIBILITY.md is stale: run node scripts/compatibility.js');
  console.log('  ok   the compatibility page is what the generator writes today');
}

// 2. It states the range this tool actually has, and a row per version it can read.
{
  const text = fs.readFileSync(compatibility.OUT, 'utf8');
  assert.match(text, new RegExp('\\| Reads document schema \\| ' + runRecord.MIN_SCHEMA + ' to ' + SCHEMA_VERSION + ' \\|'));
  assert.match(text, new RegExp('\\| Writes document schema \\| ' + SCHEMA_VERSION + ' \\|'));
  for (const fixture of compatibility.contractFixtures()) {
    assert.match(text, new RegExp('\\| ' + fixture.version + ' \\| yes \\|'), 'no row for schema ' + fixture.version);
  }
  assert.match(text, new RegExp('\\| ' + SCHEMA_VERSION + ' \\| yes \\| no \\| yes \\|'), 'no row for the schema this tool writes');
  console.log('  ok   the page states the range the tool has, and a row per version it reads');
}

// 3. The reader and the page cannot disagree: every version the page says is read is one
// the reader accepts, and the version it says is written is the one the tool writes.
{
  const text = fs.readFileSync(compatibility.OUT, 'utf8');
  const rows = [...text.matchAll(/^\| (\d+) \| yes \|/gm)].map((m) => Number(m[1]));
  assert.ok(rows.length >= 7, 'the page lists the versions it reads');
  for (const version of rows) {
    assert.ok(version >= runRecord.MIN_SCHEMA && version <= runRecord.CURRENT_SCHEMA,
      'the page says schema ' + version + ' is read, but the reader does not accept it');
  }
  assert.strictEqual(runRecord.CURRENT_SCHEMA, SCHEMA_VERSION, 'the reader and the tool disagree about the schema');
  console.log('  ok   the page, the reader and the tool agree about what is read and written');
}

console.log('compatibility suite passed');

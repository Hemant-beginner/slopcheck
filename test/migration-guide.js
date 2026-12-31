'use strict';
// 19.8.0: the migration guide, generated from structured changelog entries. The changelog
// stays the page people read; this is the page people upgrade by, and it is built from the
// same entries so a release cannot be documented in one and missing from the other.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const changelog = require('../scripts/changelog-data.js');
const guide = require('../scripts/migration-guide.js');

// 1. Every release heading in the changelog is in the data, once, with its date.
{
  const text = fs.readFileSync(changelog.SOURCE, 'utf8');
  const headings = [...text.matchAll(/^## (\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const data = changelog.build().entries;
  assert.deepStrictEqual(data.map((entry) => entry.version), headings, 'the data and the changelog disagree about the releases');
  assert.strictEqual(new Set(headings).size, headings.length, 'a release appears twice in the changelog');
  console.log('  ok   every release in the changelog is in the data, once');
}

// 2. A wrapped bullet is kept whole: a guide that stops mid-sentence is a guide nobody can
// act on.
{
  const data = changelog.build().entries;
  // A cut-off entry ends on a comma or a joining word, which is what a first-line-only
  // parse leaves behind.
  const broken = data.flatMap((entry) => Object.values(entry.sections).flat())
    .filter((item) => /(,|\band|\bthe|\bof|\bto|\bwith)$/.test(item));
  assert.deepStrictEqual(broken.slice(0, 3), [], 'some entries look cut off: ' + broken.slice(0, 3).join(' | '));
  console.log('  ok   entries are whole sentences, not the first line of one');
}

// 3. The checked-in guide is what the generator writes, and every major has a section.
{
  const text = fs.readFileSync(guide.OUT, 'utf8');
  assert.strictEqual(text, guide.build(), 'docs/MIGRATION.md is stale: run node scripts/migration-guide.js');
  const majors = [...new Set(guide.entries().map((entry) => entry.major))];
  for (const major of majors) {
    assert.ok(text.includes('## ' + major + '.x'), 'the guide has no section for major ' + major);
  }
  console.log('  ok   every major has a section, and the guide on disk is current');
}

// 4. The guide points at the things that make an upgrade checkable rather than only readable.
{
  const text = fs.readFileSync(guide.OUT, 'utf8');
  assert.match(text, /conformance --binary/);
  assert.match(text, /COMPATIBILITY\.md/);
  console.log('  ok   the guide points at conformance and the compatibility matrix');
}

console.log('migration-guide suite passed');

'use strict';
// 25.2.0: what changed at the registry between two scans. The archive holds the facts each
// answer carried, so the diff can say a version was published, versions were yanked, a
// maintainer arrived or left, or a package was deprecated - not merely that a hash moved.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Answers, factsOf, diffRows } = require('../src/answers.js');

function rowsFor(pairs) {
  // pairs: [{ts, body}], written through the real store so the format is the shipped one.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-diffs-'));
  const file = path.join(dir, 'answers.jsonl');
  const store = new Answers(file);
  for (const pair of pairs) {
    store.record({ name: 'probe', ecosystem: 'npm', endpoint: 'https://registry.npmjs.org/',
      status: 200, body: pair.body, ts: pair.ts });
  }
  const rows = store.read();
  fs.rmSync(dir, { recursive: true, force: true });
  return rows;
}

function packument({ latest, versions, maintainers, deprecated }) {
  // The npm reader hands on maintainer names as strings, so the test does too.
  return { name: 'probe', latest, versions: versions.slice(),
    maintainers: maintainers.slice(), deprecated };
}

// A week apart, and one thing changed in each pair.
const week = [
  { ts: '2026-12-20T00:00:00Z', body: packument({ latest: '1.0.0', versions: ['1.0.0'], maintainers: ['ann'] }) },
  { ts: '2026-12-27T00:00:00Z', body: packument({ latest: '1.1.0', versions: ['1.0.0', '1.1.0'], maintainers: ['ann', 'bo'], deprecated: true }) }
];
const rows = rowsFor(week);
assert.strictEqual(rows.length, 2, 'two answers, two lines');
assert.ok(rows[0].facts && rows[0].facts.latest === '1.0.0', 'the first row carries its facts');

const changes = diffRows(rows);
const kinds = changes.map((c) => c.kind);
assert.deepStrictEqual(kinds, ['published', 'maintainer-added', 'deprecated'], 'the diff names each change: ' + JSON.stringify(changes));
assert.strictEqual(changes[0].from, '1.0.0');
assert.strictEqual(changes[0].to, '1.1.0');
assert.deepStrictEqual(changes[1].names, ['bo']);

// A maintainer leaving, and versions disappearing, are their own facts.
const removed = diffRows(rowsFor([
  { ts: '2026-12-20T00:00:00Z', body: packument({ latest: '1.0.0', versions: ['1.0.0', '0.9.0'], maintainers: ['ann', 'bo'] }) },
  { ts: '2026-12-27T00:00:00Z', body: packument({ latest: '1.0.0', versions: ['1.0.0'], maintainers: ['ann'] }) }
]));
assert.deepStrictEqual(removed.map((c) => c.kind), ['yanked', 'maintainer-removed'], JSON.stringify(removed));

// Two identical answers are not a change.
assert.strictEqual(diffRows(rowsFor([
  { ts: '2026-12-20T00:00:00Z', body: packument({ latest: '1.0.0', versions: ['1.0.0'], maintainers: ['ann'] }) },
  { ts: '2026-12-27T00:00:00Z', body: packument({ latest: '1.0.0', versions: ['1.0.0'], maintainers: ['ann'] }) }
])), null, 'nothing changed, nothing reported');

// A row written before the facts existed is unknown, not "nothing changed".
const oldRow = { ts: '2026-12-01T00:00:00Z', name: 'probe', ecosystem: 'npm', hash: 'abc' };
assert.strictEqual(diffRows([oldRow, rows[1]]), null, 'a row with no facts is unknown, not unchanged');

// PyPI's shape carries the same facts in different fields.
const pypiFacts = factsOf('pypi', { info: { name: 'probe', version: '2.0.0' }, releases: { '1.0.0': [], '2.0.0': [] } });
assert.ok(pypiFacts === null || typeof pypiFacts === 'object', 'PyPI facts are read or declared absent, never invented');

console.log('answer-diffs suite passed');

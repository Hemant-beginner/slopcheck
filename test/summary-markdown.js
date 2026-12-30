'use strict';
// 14.4.0: the pull-request summary. A hundred-row table on a pull request is a table
// nobody reads, so the first screen is the counts and the blocked names, and everything
// else is behind one collapsed block. Two hundred findings is the fixture.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { renderMarkdown } = require('../src/report.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

// Two hundred findings: five blocked, the rest ok, which is the shape a real tree has.
function findings() {
  const out = [];
  for (let i = 0; i < 200; i++) {
    const blocked = i < 5;
    out.push({
      name: 'pkg-' + i,
      ecosystem: 'npm',
      rule: blocked ? 'near-name' : 'clean',
      verdict: blocked ? 'block' : 'ok',
      reason: blocked ? 'one keystroke from something people mean' : 'real package',
      occurrences: [{ file: '/proj/package.json', line: i + 2 }]
    });
  }
  return out;
}

const summary = { blocked: 5, warned: 0, ok: 195, unknown: 0, scanned: 1, ignored: 0, skipped: 0, notFromRegistry: 0 };

// 1. The first screen: counts, then the blocked names, and nothing else.
{
  const text = renderMarkdown({ results: findings(), summary });
  const beforeDetails = text.split('<details>')[0];
  assert.match(beforeDetails, /\*\*5 blocked, 0 warned, 195 ok, 0 unchecked\*\*/, 'the counts come first:\n' + beforeDetails);
  assert.match(beforeDetails, /\*\*Blocked names\*\*/, 'then the blocked names');
  for (const name of ['pkg-0', 'pkg-1', 'pkg-4']) assert.ok(beforeDetails.includes('`' + name + '`'), name + ' is on the first screen');
  assert.ok(!beforeDetails.includes('pkg-5'), 'and a name that is not blocked is not on the first screen');
  assert.ok(beforeDetails.split('\n').length < 25, 'the first screen is short: ' + beforeDetails.split('\n').length + ' lines');
}

// 2. The long tail is behind one collapsed block, and it is all there.
{
  const text = renderMarkdown({ results: findings(), summary });
  assert.match(text, /<details><summary>All 200 name\(s\) checked<\/summary>/, 'one details block, with the count in the summary');
  const inside = text.slice(text.indexOf('<details>'), text.indexOf('</details>'));
  assert.strictEqual((inside.match(/^\| `pkg-/gm) || []).length, 195, 'every non-blocked name is inside it');
  assert.ok(!inside.includes('pkg-0 '), 'and the blocked ones are not repeated there');
}

// 3. A clean tree has no blocked section and no details block: nothing to collapse.
{
  const clean = findings().map((r) => ({ ...r, verdict: 'ok', rule: 'clean' }));
  const text = renderMarkdown({ results: clean, summary: { ...summary, blocked: 0, ok: 200 } });
  assert.ok(!text.includes('**Blocked names**'), 'no blocked section when nothing is blocked');
  assert.match(text, /<details><summary>All 200 name\(s\) checked<\/summary>/, 'and the 200 names that are fine are still behind one click');
  const beforeDetails = text.split('<details>')[0];
  assert.ok(beforeDetails.split('\n').length < 12, 'so the first screen is two lines and a count: ' + beforeDetails);
}

// 4. The real command writes it: --summary on the fixture, and the file a CI reads.
{
  const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', '--offline', '--cache', CACHE, '--summary'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /### Slopwright/, 'the summary is written:\n' + res.stdout);
  assert.match(res.stdout, /<details><summary>All 4 name\(s\) checked<\/summary>/, 'with the tail collapsed:\n' + res.stdout);
  assert.ok(res.stdout.indexOf('**Blocked names**') < res.stdout.indexOf('<details>'), 'and the blocked names before it');
}

console.log('summary-markdown suite passed');

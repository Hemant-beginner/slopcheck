'use strict';
// 26.0.0: the block 16 proof. One page per name holding every answer the tool has, when it came,
// from where and what changed - with every claim on the page mapping to a field in the archive,
// and a week of recorded fixtures replaying to a checked-in expected file.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { diffRows } = require('../src/answers.js');

const ROOT = path.join(__dirname, '..');
const WEEK = path.join(ROOT, 'fixtures', 'evidence', 'week.jsonl');
const EXPECTED = path.join(ROOT, 'fixtures', 'evidence', 'week.expected.json');

async function run(args) {
  const out = [];
  const write = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.stderr.write = () => true;
  process.exitCode = 0;
  const { main } = require('../src/cli.js');
  let status = 0;
  try {
    await main(args);
    status = process.exitCode || 0;
  } finally {
    process.stdout.write = write;
    process.stderr.write = errWrite;
    process.exitCode = 0;
  }
  return { status, stdout: out.join('') };
}

const weekRows = () => fs.readFileSync(WEEK, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-evidence-'));
  const cache = path.join(dir, 'cache.json');
  try {
    fs.writeFileSync(cache + '.answers.jsonl', fs.readFileSync(WEEK, 'utf8'));

    // 1. The week replays to the checked-in expected file, exactly.
    const expected = JSON.parse(fs.readFileSync(EXPECTED, 'utf8')).expected;
    const rows = weekRows();
    for (const [name, want] of Object.entries(expected)) {
      const mine = rows.filter((r) => r.name === name).sort((a, b) => a.ts.localeCompare(b.ts));
      assert.strictEqual(mine.length, want.answers, name + ' has the answers the fixture says');
      const changes = [];
      for (let i = 1; i < mine.length; i++) {
        const diff = diffRows([mine[i - 1], mine[i]]);
        if (diff) changes.push({ at: mine[i].ts, changes: diff });
      }
      assert.deepStrictEqual(changes, want.changes, name + ' replays to the expected diffs');
    }

    // 2. Every claim on a page maps to a field in the archive.
    const res = await run(['evidence', 'busy-probe', '--cache', cache]);
    assert.strictEqual(res.status, 0, res.stdout);
    const lines = res.stdout.split('\n').filter((l) => /^\s{4}\d{4}-\d{2}-\d{2}/.test(l));
    const mine = rows.filter((r) => r.name === 'busy-probe').sort((a, b) => a.ts.localeCompare(b.ts));
    assert.strictEqual(lines.length, mine.length, 'one line per answer');
    for (let i = 0; i < mine.length; i++) {
      const row = mine[i];
      const line = lines[i];
      assert.ok(line.includes(String(row.ts).slice(0, 10)), 'the date is the row\'s: ' + line);
      assert.ok(line.includes(row.endpoint), 'the endpoint is the row\'s: ' + line);
      assert.ok(line.includes('HTTP ' + row.status), 'the status is the row\'s: ' + line);
      const latest = (row.facts && row.facts.latest) || null;
      assert.strictEqual(line.includes('latest ' + latest), Boolean(latest), 'the latest version is the row\'s: ' + line);
      const change = i === 0 ? null : diffRows([mine[i - 1], row]);
      assert.strictEqual(/changed:/.test(line), Boolean(change), 'a change line appears exactly where the archive changed: ' + line);
    }

    // 3. A name the archive never held is exit 2, not an empty page.
    const missing = await run(['evidence', 'never-held', '--cache', cache]);
    assert.strictEqual(missing.status, 2, 'no answers is not a clean answer');

    // 4. --all covers every name the archive holds.
    const all = await run(['evidence', '--all', '--cache', cache]);
    assert.strictEqual(all.status, 0, all.stdout);
    for (const name of Object.keys(expected)) assert.ok(all.stdout.includes('  ' + name + '  '), name + ' has a page');

    // 5. The page written to a file is self-contained: no scripts, no external URL.
    const out = path.join(dir, 'evidence.html');
    const written = await run(['evidence', '--all', '--out', out, '--cache', cache]);
    assert.strictEqual(written.status, 0, written.stdout);
    const html = fs.readFileSync(out, 'utf8');
    assert.ok(html.startsWith('<!doctype html>'), 'it is a page');
    assert.ok(!/<script/i.test(html), 'and it carries no script');
    assert.ok(!/https?:\/\/(?!registry\.npmjs\.org)/.test(html.replace(/https:\/\/registry\.npmjs\.org/g, '')),
      'and no URL that is not a fact from the archive');
    for (const name of Object.keys(expected)) assert.ok(html.includes(name), name + ' is on the page');
    assert.match(html, /published 1\.1\.0 \(was 1\.0\.0\)/, 'the changes are on the page');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('evidence-page suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

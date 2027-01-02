'use strict';
// 25.4.0: the archive's size discipline. A year of answers, a documented bytes-per-answer
// budget, and a compaction that keeps the first and last answer of each month - because an
// archive nobody bounds is a file somebody deletes.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Answers, compactRows, BYTES_PER_ANSWER } = require('../src/answers.js');

async function run(args) {
  const out = [];
  const errs = [];
  const write = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.stderr.write = (chunk) => { errs.push(String(chunk)); return true; };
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
  return { status, stdout: out.join(''), stderr: errs.join('') };
}

function body(latest) {
  return { name: 'probe', latest, versions: [latest], maintainers: ['ann', 'bo', 'cy'] };
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-archive-size-'));
  const cache = path.join(dir, 'cache.json');
  try {
    // A year of answers: twelve months, three names, four answers a month each.
    const store = new Answers(cache + '.answers.jsonl');
    const names = ['alpha-probe', 'bravo-probe', 'charlie-probe'];
    for (let month = 1; month <= 12; month++) {
      for (let week = 0; week < 4; week++) {
        const ts = '2026-' + String(month).padStart(2, '0') + '-' + String(week * 7 + 1).padStart(2, '0') + 'T00:00:00Z';
        for (const name of names) {
          store.record({ name, ecosystem: 'npm', endpoint: 'https://registry.npmjs.org/',
            status: 200, body: body('1.' + month + '.' + week), ts });
        }
      }
    }
    const rows = store.read();
    assert.strictEqual(rows.length, 144, 'a year of answers: ' + rows.length);

    // The documented budget: the archive stays under it per answer.
    const perAnswer = store.size() / rows.length;
    assert.ok(perAnswer <= BYTES_PER_ANSWER,
      'the archive is within its documented budget: ' + perAnswer.toFixed(1) + ' bytes per answer, budget ' + BYTES_PER_ANSWER);

    // Compaction keeps each month's first and last answer for every name, and both ends of
    // each name's whole story.
    const compacted = compactRows(rows);
    assert.ok(compacted.dropped > 0, 'the year compacts: ' + compacted.dropped + ' dropped');
    const kept = compacted.rows;
    for (const name of names) {
      const mine = kept.filter((r) => r.name === name).sort((a, b) => a.ts.localeCompare(b.ts));
      const all = rows.filter((r) => r.name === name).sort((a, b) => a.ts.localeCompare(b.ts));
      assert.strictEqual(mine[0].ts, all[0].ts, name + ' keeps its first answer');
      assert.strictEqual(mine[mine.length - 1].ts, all[all.length - 1].ts, name + ' keeps its last answer');
      const months = new Set(all.map((r) => r.ts.slice(0, 7)));
      assert.strictEqual(mine.length, months.size * 2, name + ' keeps two answers a month: ' + mine.length);
      for (const month of months) {
        const inMonth = all.filter((r) => r.ts.startsWith(month));
        assert.ok(mine.some((r) => r.ts === inMonth[0].ts), name + ' keeps the first answer of ' + month);
        assert.ok(mine.some((r) => r.ts === inMonth[inMonth.length - 1].ts), name + ' keeps the last answer of ' + month);
      }
    }

    // Through the command: only when asked, and it says what it did.
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'size-tree', version: '1.0.0', dependencies: {} }));
    const quiet = await run(['check', dir, '--offline', '--cache', cache, '--json']);
    assert.ok(quiet.stdout.length > 0, 'the scan ran');
    assert.strictEqual(fs.readFileSync(cache + '.answers.jsonl', 'utf8').trim().split('\n').length, 144,
      'a scan does not compact the archive on its own');
    const compact = await run(['check', dir, '--offline', '--cache', cache, '--compact-answers', '--json']);
    assert.match(compact.stderr, /answers archive: 72 answer\(s\) kept, 72 dropped/, compact.stderr);
    const after = fs.readFileSync(cache + '.answers.jsonl', 'utf8').trim().split('\n');
    assert.strictEqual(after.length, 72, 'the file is the compacted one');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('archive-size suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

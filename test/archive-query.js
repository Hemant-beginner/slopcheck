'use strict';
// 25.5.0: `slopwright archive <name>` - every answer the tool holds for a name, oldest first,
// with the endpoint and the date, and what changed between each pair. The question it answers
// is when something changed, which no single scan can.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Answers } = require('../src/answers.js');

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

function body(latest, maintainers) {
  return { name: 'history-probe', latest, versions: ['1.0.0'], maintainers };
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-archive-query-'));
  const cache = path.join(dir, 'cache.json');
  try {
    const store = new Answers(cache + '.answers.jsonl');
    // Five answers; two of them differ from the one before.
    const answers = [
      { ts: '2026-12-01T00:00:00Z', body: body('1.0.0', ['ann']) },
      { ts: '2026-12-08T00:00:00Z', body: body('1.0.0', ['ann']) },
      { ts: '2026-12-15T00:00:00Z', body: body('1.1.0', ['ann']) },
      { ts: '2026-12-22T00:00:00Z', body: body('1.1.0', ['ann']) },
      { ts: '2026-12-29T00:00:00Z', body: body('1.1.0', ['ann', 'bo']) }
    ];
    for (const answer of answers) {
      store.record({ name: 'history-probe', ecosystem: 'npm',
        endpoint: 'https://registry.npmjs.org/', status: 200, body: answer.body, ts: answer.ts });
    }

    const res = await run(['archive', 'history-probe', '--cache', cache]);
    const text = res.stdout;
    assert.strictEqual(res.status, 0, 'a name with answers exits 0: ' + text);
    assert.match(text, /5 answer\(s\)/, text);
    const stamps = [...text.matchAll(/(\d{4}-\d{2}-\d{2})/g)].map((m) => m[1]);
    const unique = [...new Set(stamps)];
    assert.deepStrictEqual(unique, ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29'],
      'oldest first, every answer: ' + text);
    assert.ok(text.includes('https://registry.npmjs.org/'), 'the endpoint is named');
    assert.strictEqual((text.match(/changed:/g) || []).length, 2, 'exactly the two answers that changed say so: ' + text);
    assert.match(text, /changed: published 1\.1\.0 \(was 1\.0\.0\)/, text);
    assert.match(text, /changed: maintainer added: bo/, text);

    // A name the archive never saw is exit 2, not an empty success.
    const missing = await run(['archive', 'never-recorded', '--cache', cache]);
    assert.strictEqual(missing.status, 2, 'nothing held for a name is not a clean answer');
    assert.match(missing.stdout, /no answers held for never-recorded/);

    // No name at all is a usage error, not a crash.
    const usage = await run(['archive']);
    assert.strictEqual(usage.status, 2, 'the command says what it needs');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('archive-query suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

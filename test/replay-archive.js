'use strict';
// 25.6.0: replay from the archive. Today's scan runs against the answers as they stood on a
// date, for an audit that has to be reproducible. The verdict is fact-level and says so: the
// archive keeps facts, not bodies, and a replay that filled in the rest would be inventing the
// past.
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

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-replay-'));
  const cache = path.join(dir, 'cache.json');
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      name: 'replay-tree', version: '1.0.0',
      dependencies: { 'replay-probe': '1.0.0', 'replay-absent': '1.0.0' }
    }));
    const store = new Answers(cache + '.answers.jsonl');
    // One name was on the registry in December and gone by the end of it.
    store.record({ name: 'replay-probe', ecosystem: 'npm', endpoint: 'https://registry.npmjs.org/',
      status: 200, ts: '2026-12-01T00:00:00Z', body: { latest: '1.0.0', versions: ['1.0.0'], maintainers: ['ann'] } });
    store.record({ name: 'replay-probe', ecosystem: 'npm', endpoint: 'https://registry.npmjs.org/',
      status: 404, ts: '2026-12-20T00:00:00Z', body: null });

    // The earlier date: the name was there, and the verdict matches what that day would say.
    const early = await run(['check', dir, '--offline', '--cache', cache, '--replay-archive', '2026-12-05', '--json']);
    const earlyDoc = JSON.parse(early.stdout);
    assert.ok(earlyDoc.replay, 'the document says it is a replay: ' + JSON.stringify(earlyDoc.replay));
    assert.strictEqual(earlyDoc.replay.asOf, '2026-12-05');
    assert.strictEqual(earlyDoc.replay.factLevel, true, 'and that the verdicts are fact-level');
    const earlyRow = earlyDoc.packages.find((p) => p.name === 'replay-probe');
    assert.strictEqual(earlyRow.verdict, 'ok', 'as of the 5th the name was on the registry: ' + JSON.stringify(earlyRow));
    assert.match(earlyRow.reason, /as of 2026-12-05/);

    // The later date: the same tree, the same scan, a different answer from the archive.
    const late = await run(['check', dir, '--offline', '--cache', cache, '--replay-archive', '2026-12-25', '--json']);
    const lateRow = JSON.parse(late.stdout).packages.find((p) => p.name === 'replay-probe');
    assert.strictEqual(lateRow.verdict, 'block', 'as of the 25th it was gone: ' + JSON.stringify(lateRow));
    assert.strictEqual(lateRow.rule, 'not-on-registry');

    // A name the archive never held is unchecked, not clean.
    const absent = earlyDoc.packages.find((p) => p.name === 'replay-absent');
    assert.strictEqual(absent.verdict, 'unknown', 'no answer in the archive is unknown: ' + JSON.stringify(absent));
    assert.match(absent.reason, /no answer in the archive for 2026-12-05/);

    // The human report says it is a replay before it says anything else.
    const human = await run(['check', dir, '--offline', '--cache', cache, '--replay-archive', '2026-12-05']);
    assert.match(human.stdout, /replay: answers as of 2026-12-05/, human.stdout);

    // A date that is not a date is refused, and says so.
    const bad = await run(['check', dir, '--offline', '--cache', cache, '--replay-archive', 'yesterday']);
    assert.strictEqual(bad.status, 2, 'a malformed date is a refusal, not a replay of everything');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('replay-archive suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

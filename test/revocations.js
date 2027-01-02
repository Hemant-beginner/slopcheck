'use strict';
// 25.3.0: revocation. A name that was clean and is now held or gone is the case where
// yesterday's clean answer is the thing that hurts, and the archive is the only place that
// knows it. The next scan says so first, without re-fetching the whole tree.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Answers } = require('../src/answers.js');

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

const healthy = (latest) => ({ name: 'x', latest, versions: [latest], maintainers: ['ann'] });

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-revoked-'));
  const cache = path.join(dir, 'cache.json');
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      name: 'revoke-tree', version: '1.0.0', dependencies: { 'still-fine': '1.0.0', 'now-gone': '1.0.0', 'now-held': '1.0.0' }
    }));
    const store = new Answers(cache + '.answers.jsonl');
    const record = (name, status, body, ts) => store.record({ name, ecosystem: 'npm',
      endpoint: 'https://registry.npmjs.org/', status, body, ts });
    // A week ago all three were clean; today one is gone, one is held, one is fine.
    for (const name of ['still-fine', 'now-gone', 'now-held']) record(name, 200, healthy('1.0.0'), '2026-12-20T00:00:00Z');
    record('still-fine', 200, healthy('1.0.1'), '2026-12-27T00:00:00Z');
    record('now-gone', 404, null, '2026-12-27T00:00:00Z');
    record('now-held', 200, { name: 'now-held', latest: '1.0.0-security', versions: ['1.0.0-security'],
      maintainers: ['npm'], description: 'security holding package' }, '2026-12-27T00:00:00Z');

    const res = await run(['check', dir, '--offline', '--cache', cache, '--registry-changes', '--json']);
    const doc = JSON.parse(res.stdout);
    assert.ok(Array.isArray(doc.revocations), 'the document carries revocations');
    const kinds = new Map(doc.revocations.map((r) => [r.name, r.kind]));
    assert.strictEqual(kinds.get('now-gone'), 'gone', 'a name that left the registry is revoked: ' + JSON.stringify(doc.revocations));
    assert.strictEqual(kinds.get('now-held'), 'held', 'a name the registry took over is revoked');
    assert.ok(!kinds.has('still-fine'), 'a name that is still fine is not revoked');
    assert.ok(!kinds.has('never-seen'), 'and a name the archive never saw is not revoked');

    // The scan says it first, above the findings.
    const human = await run(['check', dir, '--offline', '--cache', cache, '--registry-changes']);
    const text = human.stdout;
    const at = text.indexOf('revoked since the first recorded answer');
    assert.ok(at !== -1, 'the scan names the revocations:\n' + text);
    const findings = text.indexOf('slopwright  ');
    assert.ok(at < findings || findings === -1, 'the revocation comes before the findings:\n' + text);
    assert.match(text, /now-gone {2}no longer on the registry/, text);
    assert.match(text, /now-held {2}held by the registry/, text);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('revocations suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

'use strict';
// 24.4.0: two mirrors for one ecosystem are two sources of truth. A team behind a proxy
// has both and no way to notice they disagree, so the run asks the next live mirror the
// same question and reports both answers when they differ.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const NAME = 'mirror-probe-pkg';

function mirror(versions) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    const latest = versions[versions.length - 1];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      name: NAME,
      'dist-tags': { latest },
      versions: Object.fromEntries(versions.map((v) => [v, {}])),
      time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z' },
      maintainers: [{ name: 'owner' }]
    }));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, asked, url: 'http://127.0.0.1:' + server.address().port + '/' }));
  });
}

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

// A tree with one dependency, scanned against two mirrors named in one --registry flag.
async function scan(current, stale) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-mirror-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      name: 'mirror-probe', version: '1.0.0', dependencies: { [NAME]: '^1.0.0' }
    }));
    const res = await run(['check', dir, '--cache', path.join(dir, 'cache.json'),
      '--registry', 'npm=' + current.url + ',' + stale.url, '--json']);
    const doc = JSON.parse(res.stdout);
    return { doc, row: doc.packages.find((p) => p.name === NAME), status: res.status };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  // One mirror is current and one is stale: the same name, two answers.
  const current = await mirror(['1.0.0', '1.1.0']);
  const stale = await mirror(['1.0.0']);
  try {
    const { row } = await scan(current, stale);
    assert.ok(row, 'the name is judged');
    assert.strictEqual(row.verdict, 'warn', 'disagreement is a warning, not a clean pass: ' + JSON.stringify(row) + ' asked ' + JSON.stringify([current.asked, stale.asked]));
    assert.strictEqual(row.rule, 'mirror-divergence');
    assert.match(row.reason, /the mirrors disagree/, row.reason);
    assert.ok(row.reason.includes(current.url) && row.reason.includes(stale.url), 'both endpoints are named: ' + row.reason);
    assert.ok(row.reason.includes('1.1.0') && row.reason.includes('1.0.0'), 'both answers are named: ' + row.reason);
    assert.ok(current.asked.length > 0 && stale.asked.length > 0, 'both mirrors were actually asked');
  } finally {
    current.server.close();
    stale.server.close();
  }

  // Two mirrors that agree are not a finding: the same answer twice is one answer.
  const a = await mirror(['1.0.0', '1.1.0']);
  const b = await mirror(['1.0.0', '1.1.0']);
  try {
    const { row } = await scan(a, b);
    assert.ok(row, 'the name is judged');
    assert.notStrictEqual(row.rule, 'mirror-divergence', 'an agreeing pair is not divergent: ' + JSON.stringify(row));
    assert.strictEqual(row.evidence && row.evidence.name, 'found', 'and the answer is the one both mirrors gave');
  } finally {
    a.server.close();
    b.server.close();
  }

  console.log('mirror-divergence suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

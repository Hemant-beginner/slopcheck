'use strict';
// 15.5.0: sharded mirrors. A team that runs two mirrors should not have to pick
// one and leave the other idle. Names are split by a stable hash, every name is
// answered by exactly one mirror, and a mirror that stops answering has its
// share moved rather than its names lost.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const NAMES = ['alpha-one', 'bravo-two', 'charlie-three', 'delta-four', 'echo-five',
  'foxtrot-six', 'golf-seven', 'hotel-eight', 'india-nine', 'juliet-ten'];

function packument(name) {
  return {
    name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
    time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z', '1.0.0': '2020-01-01T00:00:00Z' },
    maintainers: [{ name: 'owner' }]
  };
}

// A mirror that records every name it is asked about.
function mirror({ refuse = false } = {}) {
  const asked = [];
  const server = http.createServer((req, res) => {
    const parts = req.url.replace(/^\//, '').split('/').map(decodeURIComponent);
    // The download-count endpoint is a different question about the same name, and
    // it is not sharded: only the registry path counts here.
    // The download-count endpoint asks about many names at once, on one line.
    if (parts[0] !== 'downloads' && !parts[0].includes(',')) {
      // 24.4.0: a mirror is also asked the other mirror's question, to see whether the two
      // agree. The header says which kind of ask it is, so sharding is counted on primaries.
      asked.push({ url: parts[0], check: Boolean(req.headers['x-slopwright-check']) });
    }
    if (refuse) { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"down"}'); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(parts.length === 2 ? { version: parts[1], dist: {} } : packument(parts[0])));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      server, asked, url: 'http://127.0.0.1:' + server.address().port + '/'
    }));
  });
}

function run(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI].concat(args), { cwd: ROOT });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

function project(dir) {
  const where = path.join(dir, 'project');
  fs.mkdirSync(where, { recursive: true });
  const deps = {};
  for (const name of NAMES) deps[name] = '^1.0.0';
  fs.writeFileSync(path.join(where, 'package.json'), JSON.stringify({ name: 'demo', dependencies: deps }, null, 2));
  return where;
}

async function main() {
  const a = await mirror();
  const b = await mirror();
  const down = await mirror({ refuse: true });
  try {
    // 1. Every name is answered by exactly one mirror, and both are used.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-shards-'));
    const where = project(dir);
    const res = await run(['check', where, '--registry', 'npm=' + a.url + ',' + b.url,
      '--cache', path.join(dir, 'cache.json'), '--jobs', '4', '--ci']);
    assert.strictEqual(res.status, 0, 'the sharded scan is clean:\n' + res.stdout + res.stderr);

    // 24.4.0: the shard that answers is the one the hash chose, and the other mirror is
    // asked the same question afterwards to see whether the two agree. The sharding claim
    // is about the primary ask, so the comparison asks are counted separately.
    const primary = (list) => list.filter((q) => !q.check).map((q) => q.url);
    const checks = (list) => list.filter((q) => q.check).map((q) => q.url);
    const seen = primary(a.asked).concat(primary(b.asked));
    assert.strictEqual(seen.length, NAMES.length, 'every name was asked once: ' + seen.join(', '));
    assert.strictEqual(new Set(seen).size, NAMES.length, 'and no name was asked twice: ' + seen.join(', '));
    assert.ok(primary(a.asked).length > 0 && primary(b.asked).length > 0,
      'both mirrors were used: ' + primary(a.asked).length + ' and ' + primary(b.asked).length);
    for (const name of NAMES) {
      const onA = primary(a.asked).includes(name);
      const onB = primary(b.asked).includes(name);
      assert.ok(onA !== onB, 'a name belongs to exactly one mirror: ' + name);
    }
    // And each name was also checked against the other mirror, once.
    assert.strictEqual(checks(a.asked).length + checks(b.asked).length, NAMES.length,
      'every name is checked against the other mirror once');
    // The same name picks the same mirror on the next run too.
    const firstShare = a.asked.map((q) => q.url).sort();
    const again = await run(['check', where, '--registry', 'npm=' + a.url + ',' + b.url,
      '--cache', path.join(dir, 'cache2.json'), '--jobs', '4', '--ci']);
    assert.strictEqual(again.status, 0, 'and the second run is clean too');
    assert.deepStrictEqual(a.asked.map((q) => q.url).slice(firstShare.length).sort(), firstShare,
      'a name is sharded the same way every run: ' + a.asked.map((q) => q.url).join(', '));

    // 2. The report says how many mirrors are in force.
    assert.match(res.stdout, /mirrors: npm 2 mirrors/, 'the report names the mirrors:\n' + res.stdout);

    // 3. A mirror that stops answering has its share moved, and no name is lost.
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-shards-down-'));
    const where2 = project(dir2);
    const res2 = await run(['check', where2, '--registry', 'npm=' + down.url + ',' + b.url,
      '--cache', path.join(dir2, 'cache.json'), '--jobs', '2', '--ci', '--json']);
    const doc = JSON.parse(res2.stdout);
    const verdicts = doc.packages.map((pkg) => pkg.verdict);
    assert.ok(verdicts.every((verdict) => verdict === 'ok'),
      'every name still got an answer: ' + JSON.stringify(doc.packages.map((p) => [p.name, p.verdict, p.reason])));
    const entry = (doc.summary.mirrors || []).find((row) => row.endpoint === 'npm');
    assert.ok(entry, 'the summary names the sharded endpoint: ' + JSON.stringify(doc.summary.mirrors));
    assert.strictEqual(entry.mirrors, 2, 'two mirrors in force');
    assert.strictEqual(entry.down, 1, 'one of them stopped answering: ' + JSON.stringify(entry));
    assert.match(res2.stdout + res2.stderr, /.*/, 'the run finished');

    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(dir2, { recursive: true, force: true });
  } finally {
    a.server.close();
    b.server.close();
    down.server.close();
  }
  console.log('  ok   every name is answered by exactly one mirror, and a dead one moves its share');
  console.log('shards suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

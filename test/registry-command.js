'use strict';
// 25.0.0: the block 15 proof. `slopwright registry` shows, for each ecosystem, what the
// endpoint answered, what the tool understood, and what it would do with that answer - and
// the stand-in below answers 200, 404, 401, 429 and 500 in each ecosystem's own shape.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

// One stand-in per shape. The 200 body is the smallest thing that shape's reader understands.
function standIn(shape, status) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    const headers = { 'content-type': 'application/json', 'retry-after': '0' };
    if (status !== 200) { res.writeHead(status, headers); res.end('{"error":"stand-in"}'); return; }
    const name = decodeURIComponent(req.url.replace(/^\//, '').split('/')[0]);
    if (shape === 'npm') {
      res.writeHead(200, headers);
      res.end(JSON.stringify({ name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
        time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z' }, maintainers: [{ name: 'o' }] }));
      return;
    }
    if (shape === 'pypi') {
      res.writeHead(200, headers);
      res.end(JSON.stringify({ info: { name, version: '1.0.0' }, releases: { '1.0.0': [{ upload_time: '2020-01-01T00:00:00Z' }] } }));
      return;
    }
    res.writeHead(200, headers);
    res.end(JSON.stringify({ crate: { name, max_version: '1.0.0', downloads: 1, recent_downloads: 1,
      created_at: '2015-01-01T00:00:00Z', updated_at: '2020-01-01T00:00:00Z' },
      versions: [{ num: '1.0.0', created_at: '2020-01-01T00:00:00Z' }] }));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, asked, url: 'http://127.0.0.1:' + server.address().port + '/' }));
  });
}

// In process, so the stand-in in this file can answer: a spawnSync call would block the
// event loop the stand-in's server runs on.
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
  // Every status, in npm's shape.
  const cases = [
    { status: 200, understood: 'found', would: /the name is on npm/ },
    { status: 404, understood: 'not on this registry', would: /npm does not have this name/ },
    { status: 401, understood: 'nothing: the registry did not answer', would: /npm refused the credentials this run offered/ },
    { status: 429, understood: 'nothing: the registry did not answer', would: /npm throttled the scan/ },
    { status: 500, understood: 'nothing: the registry did not answer', would: /npm failed to answer/ }
  ];
  for (const testCase of cases) {
    const stand = await standIn('npm', testCase.status);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-registry-cmd-'));
    try {
      const res = await run(['registry', 'npm', '--registry', 'npm=' + stand.url, '--cache', path.join(dir, 'cache.json')]);
      const out = res.stdout + res.stderr;
      assert.ok(out.includes('HTTP ' + testCase.status), 'the status is reported for ' + testCase.status + ': ' + out);
      assert.ok(out.includes('understood: ' + testCase.understood), 'what was understood for ' + testCase.status + ': ' + out);
      assert.match(out, testCase.would, 'what it would do for ' + testCase.status + ': ' + out);
      const expectedExit = testCase.status === 200 || testCase.status === 404 ? 0 : 2;
      assert.strictEqual(res.status, expectedExit, 'the exit for ' + testCase.status + ': ' + out);
    } finally {
      stand.server.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // The other shapes: the same command, two more readers, so the proof is not one reader wide.
  for (const shape of ['pypi', 'cargo']) {
    const stand = await standIn(shape, 200);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-registry-shape-'));
    try {
      const res = await run(['registry', shape, '--registry', shape + '=' + stand.url, '--cache', path.join(dir, 'cache.json')]);
      const out = res.stdout + res.stderr;
      assert.strictEqual(res.status, 0, shape + ' answers and the command is clean: ' + out);
      assert.ok(out.includes('understood: found'), shape + ' is understood: ' + out);
      assert.ok(stand.asked.length > 0, shape + ' was actually asked');
    } finally {
      stand.server.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // A registry nobody pointed anywhere is still a documented endpoint: the command names it.
  const res = await run(['registry', 'npm', '--offline']);
  assert.strictEqual(res.status, 2, 'offline, nothing was asked and the command says so');
  assert.match(res.stdout, /registry\.npmjs\.org/, 'the endpoint is named even when it did not answer');

  console.log('registry-command suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

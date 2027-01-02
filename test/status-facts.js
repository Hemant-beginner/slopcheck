'use strict';
// 24.1.0: status codes as facts. A stand-in registry answers each status for the same
// name, and each answer has to become a different verdict and a different sentence.
// Only 404 may become "not on registry": the rest are the registry talking about itself,
// and reading them as a missing name invents typos during an outage.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const NAME = 'qqzzxx-unlikely-name-24-1-0';

function standIn(status) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    const headers = { 'content-type': 'application/json', 'retry-after': '0' };
    res.writeHead(status, headers);
    res.end(JSON.stringify({ error: 'stand-in answering ' + status }));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, asked, url: 'http://127.0.0.1:' + server.address().port + '/' }));
  });
}

async function run(args) {
  const out = [];
  const write = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  const errs = [];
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

async function lookup(status) {
  const stand = await standIn(status);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-status-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      name: 'status-facts', version: '1.0.0', dependencies: { [NAME]: '1.0.0' }
    }));
    const res = await run(['check', dir, '--cache', path.join(dir, 'cache.json'),
      '--registry', 'npm=' + stand.url, '--json']);
    const doc = JSON.parse(res.stdout);
    const row = doc.packages.find((p) => p.name === NAME);
    assert.ok(row, 'the name is in the run: ' + res.stdout.slice(0, 400));
    assert.ok(stand.asked.length > 0, 'the stand-in was asked about the name');
    return row;
  } finally {
    stand.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  // 404 is the one status that is about the name.
  const missing = await lookup(404);
  assert.strictEqual(missing.verdict, 'block', '404 is a finding: ' + JSON.stringify(missing));
  assert.strictEqual(missing.rule, 'not-on-registry', '404 becomes not-on-registry');

  const seen = new Map();
  for (const status of [401, 403, 500, 429]) {
    const row = await lookup(status);
    assert.strictEqual(row.verdict, 'unknown', 'HTTP ' + status + ' is not a verdict about the name: ' + JSON.stringify(row));
    assert.notStrictEqual(row.rule, 'not-on-registry', 'HTTP ' + status + ' is never a missing name');
    assert.ok(row.reason && row.reason.length > 20, 'HTTP ' + status + ' has a sentence of its own');
    assert.ok(row.reason.includes(String(status)), 'HTTP ' + status + ' names its status: ' + row.reason);
    assert.strictEqual(seen.get(row.reason), undefined, 'HTTP ' + status + ' has a sentence no other status uses');
    seen.set(row.reason, status);
  }

  // The sentences are about the registry, not about the name: none of them says the name
  // does not exist, and none of them suggests a spelling.
  for (const [reason, status] of seen) {
    assert.ok(!/does not have this name/.test(reason), 'HTTP ' + status + ' does not claim the name is missing: ' + reason);
    assert.ok(!/did you mean/.test(reason), 'HTTP ' + status + ' does not suggest a spelling: ' + reason);
  }

  // A registry that refuses everything still exits 2 rather than 0 or 1: nothing was
  // checked, and that is not the same as clean.
  const stand = await standIn(403);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-status-exit-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      name: 'status-facts-exit', version: '1.0.0', dependencies: { [NAME]: '1.0.0' }
    }));
    const res = await run(['check', dir, '--cache', path.join(dir, 'cache.json'),
      '--registry', 'npm=' + stand.url, '--ci']);
    assert.strictEqual(res.status, 2, 'a run nobody answered for exits 2, not 0: ' + res.stdout + res.stderr);
  } finally {
    stand.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log('status-facts suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

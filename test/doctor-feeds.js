'use strict';
// 7.5.0: `doctor` checks the feeds too. A private registry is part of the install now,
// so "is this telling me the truth right now" includes "can I reach my own registry,
// and does it want a token".
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function registry(mode) {
  const server = http.createServer((req, res) => {
    if (mode === 'hangup') { req.destroy(); return; }
    res.writeHead(mode, { 'content-type': 'application/json' });
    res.end(mode === 200 ? JSON.stringify({
      name: 'express', 'dist-tags': { latest: '4.18.2' }, versions: { '4.18.2': {} },
      time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z' }, maintainers: [{ name: 'o' }]
    }) : '{"error":"no"}');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, url: 'http://127.0.0.1:' + server.address().port + '/' }));
  });
}

async function doctor(args, env = {}) {
  const out = [];
  const errs = [];
  const write = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.stderr.write = (chunk) => { errs.push(String(chunk)); return true; };
  process.exitCode = 0;
  const saved = {};
  for (const [k, v] of Object.entries(env)) { saved[k] = process.env[k]; process.env[k] = v; }
  const { main } = require('../src/cli.js');
  let status = 0;
  try {
    await main(args);
    status = process.exitCode || 0;
  } finally {
    for (const k of Object.keys(env)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    process.stdout.write = write;
    process.stderr.write = errWrite;
    process.exitCode = 0;
  }
  return { status, stdout: out.join(''), stderr: errs.join('') };
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-doctor-feeds-'));
  const cache = path.join(dir, 'doctor-cache.json');

  // 1. A feed that answers is a pass, and it is asked for a name it should know.
  {
    const reg = await registry(200);
    try {
      const res = await doctor(['doctor', '--json', '--cache', cache, '--registry', 'npm=' + reg.url]);
      const doc = JSON.parse(res.stdout);
      const feed = doc.checks.find((c) => c.id === 'feed-npm');
      assert.ok(feed, 'the feed is a check of its own');
      assert.strictEqual(feed.status, 'ok');
      assert.match(feed.detail, /answered for express/);
      assert.ok(feed.detail.includes(reg.url), 'the check names the feed');
    } finally { reg.server.close(); }
  }

  // 2. A feed that wants a token says so, and says how to give it one.
  {
    const reg = await registry(401);
    try {
      const res = await doctor(['doctor', '--json', '--cache', cache, '--registry', 'npm=' + reg.url]);
      const feed = JSON.parse(res.stdout).checks.find((c) => c.id === 'feed-npm');
      assert.strictEqual(feed.status, 'warn', 'a token is a warning, not a broken install');
      assert.match(feed.detail, /needs a token \(HTTP 401\)/);
      assert.match(feed.detail, /SLOPWRIGHT_NPM_TOKEN/);
    } finally { reg.server.close(); }
  }

  // 3. A feed that cannot be reached is a fail, and the install says it is broken.
  {
    const reg = await registry('hangup');
    try {
      const res = await doctor(['doctor', '--json', '--cache', cache, '--registry', 'npm=' + reg.url]);
      const doc = JSON.parse(res.stdout);
      const feed = doc.checks.find((c) => c.id === 'feed-npm');
      assert.strictEqual(feed.status, 'fail');
      assert.match(feed.detail, /could not be reached/);
      assert.strictEqual(res.status, 2, 'a broken feed makes the install broken');
      assert.match(doc.summary, /This install is broken/);
    } finally { reg.server.close(); }
  }

  // 4. A scope feed is checked on its own, and a token is never printed.
  {
    const reg = await registry(200);
    try {
      const res = await doctor(['doctor', '--json', '--cache', cache, '--feed', '@acme=' + reg.url],
        { SLOPWRIGHT_NPM_TOKEN: 'tok_secret_value' });
      const doc = JSON.parse(res.stdout);
      const feed = doc.checks.find((c) => c.id === 'feed-acme');
      assert.ok(feed, 'the scope feed is a check');
      assert.match(feed.detail, /answered for @acme\/probe/);
      assert.ok(!res.stdout.includes('tok_secret_value'), 'the token is not in the report');
      assert.ok(!res.stderr.includes('tok_secret_value'), 'nor on the error stream');
    } finally { reg.server.close(); }
  }

  // 5. With no feed configured there is no feed check, and nothing is invented.
  {
    const res = await doctor(['doctor', '--json', '--cache', cache, '--offline']);
    const doc = JSON.parse(res.stdout);
    assert.strictEqual(doc.checks.filter((c) => c.id.startsWith('feed-')).length, 0);
  }

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('doctor-feeds suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

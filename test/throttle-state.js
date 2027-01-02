'use strict';
// 24.6.0: a rate limit is a state, not a silence. The run says which window the limiter
// settled on, how many retries it declined to send, and how many names that left unchecked -
// as one fact, because a person reading a run of unchecked names needs to know whether the
// registry said no or the limiter stopped asking.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// Ten requests answered, then 429 forever, which is the shape the block asks for.
function throttling(after) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    if (asked.length > after) {
      res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '0' });
      res.end('{"error":"slow down"}');
      return;
    }
    const name = decodeURIComponent(req.url.replace(/^\//, '').split('/')[0]);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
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

async function main() {
  const server = await throttling(10);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-throttle-'));
  try {
    const deps = {};
    for (let i = 0; i < 12; i++) deps['throttle-probe-' + i] = '1.0.0';
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'throttle-probe', version: '1.0.0', dependencies: deps }));

    const json = await run(['check', dir, '--cache', path.join(dir, 'cache.json'),
      '--registry', 'npm=' + server.url, '--json']);
    const doc = JSON.parse(json.stdout);
    assert.strictEqual(json.status, 2, 'a throttled run is never clean');
    assert.ok(doc.throttle, 'the document carries the throttle: ' + JSON.stringify(doc.throttle));
    assert.ok(Array.isArray(doc.throttle.windows) && doc.throttle.windows.length >= 1, 'and the window it settled on');
    const window = doc.throttle.windows[0];
    assert.ok(window.host.includes('127.0.0.1'), 'the window names the host: ' + JSON.stringify(window));
    assert.ok(window.gapMs > 25, 'the limiter widened its spacing: ' + window.gapMs);
    assert.ok(window.throttled >= 1, 'and counted the throttled answers: ' + window.throttled);
    assert.ok(doc.throttle.unchecked >= 1, 'and the names it left unchecked: ' + doc.throttle.unchecked);
    assert.ok(doc.throttle.declined >= 0, 'and the retries it did not send: ' + doc.throttle.declined);

    // The same run as a person reads it: one line, one fact.
    const human = await run(['check', dir, '--cache', path.join(dir, 'cache2.json'),
      '--registry', 'npm=' + server.url, '--ci']);
    assert.strictEqual(human.status, 2);
    const line = human.stdout.split('\n').find((l) => /throttled/.test(l));
    assert.ok(line, 'the report has a throttled line:\n' + human.stdout);
    assert.match(line, /spaced requests \d+ms apart/, 'the window is in the line: ' + line);
    assert.match(line, /\d+ retr(y|ies) not sent/, 'and the retries it declined: ' + line);
    assert.match(line, /\d+ name\(s\) not checked/, 'and what it cost: ' + line);

    // A run that is not throttled says nothing about throttling.
    const quiet = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-throttle-quiet-'));
    try {
      const calm = await throttling(1000);
      try {
        fs.writeFileSync(path.join(quiet, 'package.json'), JSON.stringify({
          name: 'throttle-quiet', version: '1.0.0', dependencies: { 'throttle-probe-0': '1.0.0' }
        }));
        const res = await run(['check', quiet, '--cache', path.join(quiet, 'cache.json'),
          '--registry', 'npm=' + calm.url, '--json']);
        const calmDoc = JSON.parse(res.stdout);
        assert.strictEqual(calmDoc.throttle, null, 'nothing throttled, nothing said: ' + JSON.stringify(calmDoc.throttle));
      } finally {
        calm.server.close();
      }
    } finally {
      fs.rmSync(quiet, { recursive: true, force: true });
    }
  } finally {
    server.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log('throttle-state suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

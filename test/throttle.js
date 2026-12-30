'use strict';
// 9.3.0: throttled is not clean. A registry that answers 429 or 503 with Retry-After is
// asked again, after the wait it asked for; when the retries are spent the name is
// reported as throttled and the scan exits 2. A name nobody answered for is a name
// nobody checked, and a scan that calls that a pass is a scan that ships a typo.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

const PACKUMENT = (name) => JSON.stringify({
  name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
  time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z', '1.0.0': '2020-01-01T00:00:00Z' },
  maintainers: [{ name: 'throttle-owner' }]
});

// A stand-in registry whose first N answers are refusals of the shape asked for.
function registry({ refusals = 1, status = 429, retryAfter = '0' } = {}) {
  const asked = [];
  let left = refusals;
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.replace(/^\//, '').split('/')[0]);
    asked.push(name);
    if (left > 0) {
      left--;
      res.writeHead(status, { 'retry-after': retryAfter });
      res.end('not now');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(PACKUMENT(name));
  });
  return { server, asked };
}

// The CLI in this process, so the stand-in registry can answer: a blocking child process
// would stop the server from ever replying.
async function scan(dir, port, extra = []) {
  const out = [];
  const write = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.stderr.write = () => true;
  process.exitCode = 0;
  let status = 0;
  try {
    const { main } = require('../src/cli.js');
    await main(['check', dir, '--registry', 'npm=http://127.0.0.1:' + port + '/',
      '--cache', path.join(dir, 'cache.json'), '--json'].concat(extra));
    status = process.exitCode || 0;
  } finally {
    process.stdout.write = write;
    process.stderr.write = errWrite;
    process.exitCode = 0;
  }
  return { status, doc: JSON.parse(out.join('')) };
}
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-throttle-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: { 'throttled-pkg': '1.0.0' } }));
  return dir;
}

async function main() {
  // 1. A refusal the registry itself says is temporary is waited out, and the answer is
  //    the answer: one retry, the real verdict, exit 0.
  {
    const { server, asked } = registry({ refusals: 1 });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const dir = repo();
    const { status, doc } = await scan(dir, server.address().port);
    server.close();
    const packument = asked.filter((u) => u.indexOf('throttled-pkg') !== -1 && u.indexOf('/1.0.0') === -1 && u.indexOf('downloads') === -1);
    // The scan asks for the same name more than once (the pin check and the range check
    // each want the packument), so what matters is that every call was retried once:
    // an even count, at least two, and the answer still decides the verdict.
    assert.ok(packument.length >= 2 && packument.length % 2 === 0, 'every call was refused once and asked again: ' + JSON.stringify(asked));
    assert.strictEqual(doc.packages[0].verdict, 'ok', 'the retry got a real answer');
    assert.strictEqual(doc.packages[0].rule, 'clean');
    assert.strictEqual(status, 0, 'and the scan passes on the answer it got');
    console.log('  ok   a throttled answer is retried, and the retry decides the verdict');
  }

  // 2. A registry that keeps saying no is a name nobody checked: exit 2, the reason says
  //    throttled rather than refused, and the retries are counted.
  {
    const { server, asked } = registry({ refusals: 99 });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const dir = repo();
    const { status, doc } = await scan(dir, server.address().port);
    server.close();
    const p = doc.packages[0];
    const tries = asked.filter((u) => u.indexOf('throttled-pkg') !== -1 && u.indexOf('/1.0.0') === -1 && u.indexOf('downloads') === -1).length;
    assert.ok(tries >= 3 && tries % 3 === 0, 'one ask and two retries per call, then it stops: ' + tries);
    assert.strictEqual(p.verdict, 'unknown', 'throttled is not a verdict on the name');
    assert.match(p.reason, /throttled the scan \(HTTP 429\)/, 'the reason says throttled');
    assert.match(p.reason, /after 2 retries/, 'and how many times it was asked again');
    assert.match(p.reason, /nothing was checked/);
    assert.strictEqual(status, 2, 'and the scan is incomplete, not clean');
    console.log('  ok   a registry that keeps refusing is exit 2, with the retries in the reason');
  }

  // 3. The wait is the one the registry asked for, not a number this tool invented.
  {
    const { server } = registry({ refusals: 1, retryAfter: '1' });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const dir = repo();
    const started = Date.now();
    await scan(dir, server.address().port);
    const elapsed = Date.now() - started;
    server.close();
    assert.ok(elapsed >= 900, 'Retry-After: 1 means a second, and it was waited: ' + elapsed + ' ms');
    console.log('  ok   Retry-After is honoured, not guessed at');
  }

  // 4. A 503 is the same kind of answer as a 429: the registry is telling the scan to
  //    come back, not that the name does not exist.
  {
    const { server, asked } = registry({ refusals: 99, status: 503 });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const dir = repo();
    const { status, doc } = await scan(dir, server.address().port);
    server.close();
    const tries503 = asked.filter((u) => u.indexOf('throttled-pkg') !== -1 && u.indexOf('/1.0.0') === -1 && u.indexOf('downloads') === -1).length;
    assert.ok(tries503 >= 3 && tries503 % 3 === 0, 'a 503 is retried too: ' + tries503);
    assert.match(doc.packages[0].reason, /throttled the scan \(HTTP 503\)/);
    assert.strictEqual(status, 2);
    console.log('  ok   a 503 is retried and reported the same way as a 429');
  }

  // 5. A refusal is never cached. The next run asks again, because a throttle says
  //    nothing about the name.
  {
    const { server } = registry({ refusals: 99 });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const dir = repo();
    await scan(dir, server.address().port);
    server.close();
    // No cache file at all is the strongest form of "nothing was cached": the scan had
    // nothing worth writing.
    const file = path.join(dir, 'cache.json');
    const cache = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    assert.ok(!Object.keys(cache).some((k) => k.startsWith('npm:throttled-pkg')), 'a refusal is not an answer, so it is not cached');
    console.log('  ok   a refusal is not written to the cache');
  }

  console.log('throttle suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

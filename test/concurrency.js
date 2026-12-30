'use strict';
// 15.4.0: adaptive concurrency. Backing off was already here; knowing which host
// was slow, and saying so, is what makes a scan of a hundred thousand names
// diagnosable. One registry refusing does not slow the one that answers.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const { Limiter } = require('../src/registry.js');

function packument(name) {
  return {
    name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
    time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z', '1.0.0': '2020-01-01T00:00:00Z' },
    maintainers: [{ name: 'owner' }]
  };
}

// One server that refuses every name, and one that answers.
function servers() {
  const refusing = http.createServer((req, res) => {
    res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '0' });
    res.end('{"error":"slow down"}');
  });
  const answering = http.createServer((req, res) => {
    const parts = req.url.replace(/^\//, '').split('/').map(decodeURIComponent);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(parts.length === 2 ? { version: parts[1], dist: {} } : packument(parts[0])));
  });
  return new Promise((resolve) => {
    refusing.listen(0, '127.0.0.1', () => {
      answering.listen(0, '127.0.0.1', () => resolve({
        refusing, answering,
        refusedUrl: 'http://127.0.0.1:' + refusing.address().port + '/',
        answeredUrl: 'http://127.0.0.1:' + answering.address().port + '/'
      }));
    });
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

// 1. The spacing learns: a refusal doubles it, an answer gives it back.
{
  const limiter = new Limiter(25);
  limiter.run('slow.example', async () => ({ status: 200 }));
  limiter.throttled('slow.example');
  assert.strictEqual(limiter.slot('slow.example').gapMs, 50, 'a refusal doubles the spacing');
  limiter.throttled('slow.example');
  assert.strictEqual(limiter.slot('slow.example').gapMs, 100, 'and again');
  for (let i = 0; i < 40; i++) limiter.answered('slow.example', 5);
  assert.strictEqual(limiter.slot('slow.example').gapMs, 25, 'answers bring it back to the base, never below');
  limiter.answered('slow.example', 9000);
  assert.strictEqual(limiter.slot('slow.example').slow, 1, 'a slow answer is counted as slow, not as room to speed up');
  assert.strictEqual(limiter.slot('fast.example').gapMs, 25, 'and a host nobody talked to is untouched');
  console.log('  ok   the spacing doubles on a refusal and comes back on answers');
}

async function main() {
  const { refusing, answering, refusedUrl, answeredUrl } = await servers();
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-concurrency-'));
    const project = path.join(dir, 'project');
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(path.join(project, 'package.json'),
      JSON.stringify({ name: 'demo', dependencies: { 'alpha-one': '^1.0.0' } }, null, 2));
    fs.writeFileSync(path.join(project, 'requirements.txt'), 'bravo-two==1.0.0\n');

    const res = await run(['check', project, '--registry', 'npm=' + refusedUrl, '--registry', 'pypi=' + answeredUrl,
      '--cache', path.join(dir, 'cache.json'), '--jobs', '2', '--ci']);
    assert.ok([1, 2].includes(res.status), 'the run finishes: ' + res.stdout + res.stderr);

    // 2. The report names both hosts and the spacing each settled on.
    const line = res.stdout.split('\n').find((row) => /request spacing:/.test(row));
    assert.ok(line, 'the report says what spacing it settled on:\n' + res.stdout);
    const refusedHost = new URL(refusedUrl).host;
    const answeredHost = new URL(answeredUrl).host;
    const refusedGap = Number((line.match(new RegExp(refusedHost.replace(/[.:]/g, '\\$&') + ' (\\d+)ms')) || [])[1]);
    const answeredGap = Number((line.match(new RegExp(answeredHost.replace(/[.:]/g, '\\$&') + ' (\\d+)ms')) || [])[1]);
    assert.ok(refusedGap > 25, 'the host that refused got more room: ' + line);
    assert.strictEqual(answeredGap, 25, 'the host that answered kept the base spacing: ' + line);
    assert.match(line, new RegExp(refusedHost.replace(/[.:]/g, '\\$&') + ' \\d+ms \\(\\d+ requests?, \\d+ refused\\)'),
      'and the refusals are counted beside it: ' + line);

    // 3. The machine output carries the same numbers.
    const json = await run(['check', project, '--registry', 'npm=' + refusedUrl, '--registry', 'pypi=' + answeredUrl,
      '--cache', path.join(dir, 'cache2.json'), '--jobs', '2', '--ci', '--json']);
    const doc = JSON.parse(json.stdout);
    assert.ok(Array.isArray(doc.summary.concurrency) && doc.summary.concurrency.length >= 2,
      'summary.concurrency names the hosts: ' + JSON.stringify(doc.summary.concurrency));
    const refusedEntry = doc.summary.concurrency.find((entry) => entry.host === refusedHost);
    const answeredEntry = doc.summary.concurrency.find((entry) => entry.host === answeredHost);
    assert.ok(refusedEntry && refusedEntry.throttled > 0, 'the refusing host is recorded as refusing');
    assert.ok(answeredEntry && answeredEntry.throttled === 0, 'the answering host is not');
    assert.ok(refusedEntry.gapMs > answeredEntry.gapMs, 'and the spacing reflects it');
    for (const entry of doc.summary.concurrency) {
      assert.ok(entry.requests > 0, 'only hosts this run talked to are listed: ' + JSON.stringify(entry));
    }

    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    refusing.close();
    answering.close();
  }
  console.log('  ok   a scan names the host that refused and the spacing it settled on');
  console.log('concurrency suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

'use strict';
// 15.8.0: cold-start honesty. A scan that runs out of time reports names as
// unchecked, which is honest but arrives too late to be useful. A tree that
// cannot be finished inside the budget at the measured rate is refused before the
// first request, with both numbers printed.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function packument(name) {
  return {
    name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
    time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z', '1.0.0': '2020-01-01T00:00:00Z' },
    maintainers: [{ name: 'owner' }]
  };
}

// A registry that answers, slowly: slow is what makes the rate measurable.
function registry(delayMs) {
  let asked = 0;
  const server = http.createServer((req, res) => {
    asked++;
    const parts = req.url.replace(/^\//, '').split('/').map(decodeURIComponent);
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(parts.length === 2 ? { version: parts[1], dist: {} } : packument(parts[0])));
    }, delayMs);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      server, url: 'http://127.0.0.1:' + server.address().port + '/', count: () => asked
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

function project(dir, count) {
  const where = path.join(dir, 'project');
  fs.mkdirSync(where, { recursive: true });
  const deps = {};
  for (let i = 0; i < count; i++) deps['cold-pkg-' + i] = '^1.0.0';
  fs.writeFileSync(path.join(where, 'package.json'), JSON.stringify({ name: 'cold', dependencies: deps }, null, 2));
  return where;
}

async function main() {
  const reg = await registry(120);
  try {
    // 1. A first run measures the rate and keeps it beside the cache.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-cold-'));
    const small = project(dir, 8);
    const first = await run(['check', small, '--registry', 'npm=' + reg.url, '--cache', path.join(dir, 'cache.json'),
      '--jobs', '1', '--ci']);
    assert.strictEqual(first.status, 0, 'the small run is clean: ' + first.stdout + first.stderr);
    const record = path.join(dir, '.slopwright-rate.json');
    assert.ok(fs.existsSync(record), 'the run records what an answer cost');
    const measured = JSON.parse(fs.readFileSync(record, 'utf8'));
    assert.ok(measured.perNameMs >= 100, 'the recorded rate is the delay it actually saw: ' + measured.perNameMs);

    // 2. A budget too small for a bigger tree is refused before anything is asked,
    // and the message names both numbers.
    const askedBefore = reg.count();
    const big = project(path.join(dir, 'big'), 40);
    const refused = await run(['check', big, '--registry', 'npm=' + reg.url, '--cache', path.join(dir, 'cache2.json'),
      '--jobs', '1', '--timeout', '1', '--ci']);
    assert.strictEqual(refused.status, 2, 'a tree that cannot finish is refused: ' + refused.stdout + refused.stderr);
    assert.match(refused.stderr, /refusing to start: 40 name\(s\) need the registry/,
      'naming the names: ' + refused.stderr);
    assert.match(refused.stderr, /about \d+ s at \d+ ms each with 1 in flight/,
      'and the rate it used: ' + refused.stderr);
    assert.match(refused.stderr, /and the budget is 1 s/, 'and the budget: ' + refused.stderr);
    assert.match(refused.stderr, /measured on this machine/, 'and that the rate is measured here: ' + refused.stderr);
    assert.strictEqual(reg.count(), askedBefore, 'nothing was asked before the refusal');
    assert.ok(!/BLOCK|WARN|ok\s/.test(refused.stdout), 'and nothing was claimed about a name: ' + refused.stdout);

    // 3. The same tree with a budget that covers it runs, and says what it expects.
    const allowed = await run(['check', big, '--registry', 'npm=' + reg.url, '--cache', path.join(dir, 'cache3.json'),
      '--jobs', '1', '--timeout', '60', '--ci']);
    assert.strictEqual(allowed.status, 0, 'a budget that covers the tree runs: ' + allowed.stdout + allowed.stderr);
    assert.match(allowed.stdout, /estimate: 40 name\(s\) to ask at \d+ ms each with 1 in flight is about \d+ s, inside the 60 s budget/,
      'and says what it expected: ' + allowed.stdout);

    // 4. With no measurement yet, the number is said to be a default rather than a fact.
    const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-cold-fresh-'));
    const tree = project(fresh, 40);
    const guess = await run(['check', tree, '--registry', 'npm=' + reg.url, '--cache', path.join(fresh, 'cache.json'),
      '--jobs', '1', '--timeout', '1', '--ci']);
    assert.strictEqual(guess.status, 2, 'and the refusal still happens');
    assert.match(guess.stderr, /a default: nothing has been measured here yet/, guess.stderr);

    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(fresh, { recursive: true, force: true });
  } finally {
    reg.server.close();
  }
  console.log('  ok   a tree that cannot finish inside the budget is refused, with both numbers');
  console.log('cold-start suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

'use strict';
// 7.1.0: `--registry <ecosystem>=<url>`. A mirror is a setting, not a second code
// path: the same reader and the same rules ask a different host, and the answers are
// cached under that host so they are never read back as the public registry's.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

// A stand-in registry: two names it knows, and a 404 for everything else.
function mirror() {
  const asked = [];
  const server = http.createServer((req, res) => {
    const parts = req.url.replace(/^\//, '').split('/').map(decodeURIComponent);
    const name = parts[0];
    asked.push(req.url);
    const known = {
      'left-pad': { name: 'left-pad', 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} }, time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z', '1.0.0': '2020-01-01T00:00:00Z' }, maintainers: [{ name: 'mirror-owner' }] },
      'mirror-only-pkg': { name: 'mirror-only-pkg', 'dist-tags': { latest: '2.0.0' }, versions: { '2.0.0': {} }, time: { created: '2021-01-01T00:00:00Z', modified: '2021-01-01T00:00:00Z', '2.0.0': '2021-01-01T00:00:00Z' }, maintainers: [{ name: 'mirror-owner' }] }
    };
    const doc = known[name];
    // A version document: the pin check asks for the version it has, so the mirror
    // answers for the versions it publishes and 404s for the ones it does not.
    if (parts.length === 2) {
      const latest = doc && doc['dist-tags'].latest;
      if (doc && parts[1] === latest) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ version: latest, dist: {} }));
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end('{"error":"no such version"}');
      return;
    }
    if (!doc) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"not found"}'); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(doc));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, asked, url: 'http://127.0.0.1:' + server.address().port + '/' }));
  });
}

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-mirror-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'm', version: '1.0.0',
    dependencies: { 'left-pad': '1.0.0', 'mirror-only-pkg': '2.0.0', ghostpkg: '1.0.0', express: '4.18.2' }
  }));
  return dir;
}

// The scan runs in this process: a mirror on 127.0.0.1 is reachable here, and the
// registry path exercised is the real one.
async function run(dir, ...args) {
  const out = [];
  const write = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.stderr.write = () => true;
  process.exitCode = 0;
  const { main } = require('../src/cli.js');
  let status = 0;
  try {
    await main(['check', dir, '--cache', path.join(dir, 'cache.json'), '--ci', '--json', ...args]);
    status = process.exitCode || 0;
  } finally {
    process.stdout.write = write;
    process.stderr.write = errWrite;
    process.exitCode = 0;
  }
  return { status, stdout: out.join('') };
}

async function main() {
  const { server, asked, url } = await mirror();
  try {
    const dir = project();

    // 1. The mirror answers, and it is the mirror that answered: express exists on
    //    the public registry and not on this one, so a public answer would say ok.
    const res = await run(dir, '--registry', 'npm=' + url);
    assert.strictEqual(res.status, 1, res.stdout + res.stderr);
    const doc = JSON.parse(res.stdout);
    const byName = new Map(doc.packages.map((p) => [p.name, p]));
    if (process.env.DEBUG_MIRROR) console.error(doc.packages.map((p) => p.name + ' ' + p.verdict + ' ' + p.reason).join('\n'));
    assert.strictEqual(byName.get('left-pad').verdict, 'ok', 'a name the mirror knows is ok');
    assert.strictEqual(byName.get('mirror-only-pkg').verdict, 'ok', 'a name only the mirror knows is ok');
    assert.strictEqual(byName.get('ghostpkg').verdict, 'block', 'a name the mirror does not know blocks');
    assert.strictEqual(byName.get('express').verdict, 'block',
      'express exists publicly, so a public answer would be ok: the mirror answered');
    assert.match(byName.get('express').reason, /not on npm|not published on npm/);
    assert.ok(asked.includes('/mirror-only-pkg'), 'the mirror was asked for the name');
    assert.ok(asked.includes('/mirror-only-pkg/2.0.0'), 'and for the version it pins');
    assert.ok(doc.summary.networkCalls >= 4, 'the requests went to the mirror');

    // 2. The answers are cached under the mirror, never under the public registry.
    const cache = JSON.parse(fs.readFileSync(path.join(dir, 'cache.json'), 'utf8'));
    const keys = Object.keys(cache.entries || cache);
    assert.ok(keys.some((k) => k.includes('npm:left-pad#')), 'a mirror answer is keyed by its mirror');
    assert.ok(!keys.some((k) => k === 'npm:left-pad'), 'and never as the public answer');

    // 3. So the same cache, offline and without the mirror, does not pretend the
    //    mirror answered for the public registry.
    const again = await run(dir, '--offline');
    const doc2 = JSON.parse(again.stdout);
    if (process.env.DEBUG_MIRROR) console.error('offline:', doc2.packages.map((p) => p.name + ' ' + p.verdict).join(', '), 'exit', again.status);
    const only = doc2.packages.find((p) => p.name === 'mirror-only-pkg');
    assert.strictEqual(only.verdict, 'unknown', 'a mirror answer is not a public answer');

    // 4. A bad setting is refused before anything is asked.
    const badEco = spawnSync(process.execPath, [CLI, 'check', dir, '--registry', 'cobol=' + url], { cwd: ROOT, encoding: 'utf8' });
    assert.strictEqual(badEco.status, 2);
    assert.match(badEco.stderr, /is not an ecosystem this reads/);
    const badUrl = spawnSync(process.execPath, [CLI, 'check', dir, '--registry', 'npm=ftp://x/'], { cwd: ROOT, encoding: 'utf8' });
    assert.strictEqual(badUrl.status, 2);
    assert.match(badUrl.stderr, /is not an http\(s\) URL/);
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    server.close();
  }
  console.log('registry-mirror suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

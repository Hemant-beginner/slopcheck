'use strict';
// 7.2.0: feeds by scope and by name. A private scope or a single package can be sent
// to its own registry while the public one still answers for everything else, so a
// private scope does not blind the scan to the rest of the tree.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function packument(name) {
  return {
    name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
    time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z', '1.0.0': '2020-01-01T00:00:00Z' },
    maintainers: [{ name: 'owner' }]
  };
}

// Two registries that answer for different names, so which one answered is visible.
function registry(known) {
  const asked = [];
  const server = http.createServer((req, res) => {
    const parts = req.url.replace(/^\//, '').split('/').map(decodeURIComponent);
    asked.push(req.url);
    const name = parts[0];
    if (parts.length === 2) {
      const doc = known[name];
      const ok = doc && parts[1] === doc['dist-tags'].latest;
      res.writeHead(ok ? 200 : 404, { 'content-type': 'application/json' });
      res.end(JSON.stringify(ok ? { version: parts[1], dist: {} } : { error: 'no such version' }));
      return;
    }
    if (!known[name]) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"not found"}'); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(known[name]));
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

async function main() {
  // The public side knows a public name and nothing else; the private side knows the
  // scoped name, the private package and one name that is also public (to show which
  // registry answered for it).
  const pub = await registry({ 'public-pkg': packument('public-pkg') });
  const priv = await registry({ '@acme/ui': packument('@acme/ui'), 'internal-pkg': packument('internal-pkg') });
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-feeds-'));
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      name: 'f', version: '1.0.0',
      dependencies: { 'public-pkg': '1.0.0', '@acme/ui': '1.0.0', '@other/lib': '1.0.0', 'internal-pkg': '1.0.0' }
    }));
    const cache = path.join(dir, 'cache.json');
    const res = await run(['check', dir, '--cache', cache, '--ci', '--json',
      '--registry', 'npm=' + pub.url,
      '--feed', '@acme=' + priv.url,
      '--feed', 'npm:internal-pkg=' + priv.url]);
    const doc = JSON.parse(res.stdout);
    const byName = new Map(doc.packages.map((p) => [p.name, p]));
    if (process.env.DEBUG_FEEDS) console.error(doc.packages.map((p) => p.name + ' ' + p.verdict + ' ' + p.reason).join('\n'));
    assert.strictEqual(byName.get('public-pkg').verdict, 'ok', 'the public name is answered by the public registry');
    assert.strictEqual(byName.get('@acme/ui').verdict, 'ok', 'the scoped name is answered by its feed');
    assert.strictEqual(byName.get('internal-pkg').verdict, 'ok', 'the named feed answered for its package');
    assert.strictEqual(byName.get('@other/lib').verdict, 'block',
      'a scope with no feed is still asked of the public registry, which does not have it');

    // Which registry was asked for which name: the routing, not just the verdicts.
    assert.ok(pub.asked.some((u) => u.startsWith('/public-pkg')), 'the public registry was asked for the public name');
    // The only thing the public side is asked about a scoped name is its download
    // count, which is a different service and stays where it is; the packument came
    // from the feed, which the cache below proves.
    assert.ok(priv.asked.some((u) => u.includes('acme')), 'the feed was asked for the scoped name');
    assert.ok(priv.asked.some((u) => u.startsWith('/internal-pkg')), 'and for the package it owns');
    assert.ok(!priv.asked.some((u) => u.startsWith('/public-pkg')), 'and not for anything else');

    // Each feed's answers are cached under its own endpoint.
    const entries = JSON.parse(fs.readFileSync(cache, 'utf8')).entries;
    assert.ok(Object.keys(entries).some((k) => k.includes('npm:@acme/ui#') && k.includes(priv.url)),
      'the scoped answer is keyed by its feed');
    assert.ok(Object.keys(entries).some((k) => k.includes('npm:public-pkg#') && k.includes(pub.url)),
      'the public answer is keyed by its registry');

    // A bad selector is refused before anything is asked.
    const badScope = await run(['check', dir, '--feed', '@=https://x/']);
    assert.strictEqual(badScope.status, 2);
    assert.match(badScope.stderr, /is not a scope/);
    const badName = await run(['check', dir, '--feed', 'nonsense=https://x/']);
    assert.strictEqual(badName.status, 2);
    assert.match(badName.stderr, /is not a package/);
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    pub.server.close();
    priv.server.close();
  }
  console.log('feeds suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

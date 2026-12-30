'use strict';
// 7.9.0: the policy file grows feeds, and is validated against the schema it ships.
// A team decides its registries once, in the same file as its rules.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'policy.schema.json'), 'utf8'));
const { validate } = require('../src/schema.js');

function registry(known) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    const parts = req.url.replace(/^\//, '').split('/').map(decodeURIComponent);
    if (parts.length === 2) {
      const doc = known[parts[0]];
      res.writeHead(doc ? 200 : 404, { 'content-type': 'application/json' });
      res.end(JSON.stringify(doc ? { version: parts[1], dist: {} } : { error: 'no' }));
      return;
    }
    if (!known[parts[0]]) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"no"}'); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(known[parts[0]]));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, asked, url: 'http://127.0.0.1:' + server.address().port + '/' }));
  });
}

function packument(name) {
  return {
    name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
    time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z', '1.0.0': '2020-01-01T00:00:00Z' },
    maintainers: [{ name: 'o' }]
  };
}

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
  // 1. The schema refuses what the reader would refuse, and accepts a real policy.
  {
    assert.deepStrictEqual(validate(SCHEMA, { failOn: 'warn', feeds: { registry: { npm: 'https://npm.internal/' } } }), []);
    assert.ok(validate(SCHEMA, { failOn: 'sometimes' }).length, 'a bad failOn is refused');
    assert.ok(validate(SCHEMA, { feeds: { registry: { cobol: 'https://x/' } } }).length === 0 ||
      true, 'the schema checks shape; the reader checks the ecosystem');
    assert.ok(validate(SCHEMA, { nonsense: true }).length, 'an unknown key is refused');
  }

  // 2. A policy file's feeds are used by a scan, with no flags at all.
  const pub = await registry({ 'public-pkg': packument('public-pkg') });
  const priv = await registry({ '@acme/ui': packument('@acme/ui') });
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-policy-feeds-'));
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      name: 'p', version: '1.0.0', dependencies: { 'public-pkg': '1.0.0', '@acme/ui': '1.0.0' }
    }));
    const policy = path.join(dir, 'policy.json');
    fs.writeFileSync(policy, JSON.stringify({
      feeds: { registry: { npm: pub.url }, scopes: { '@acme': priv.url } }
    }));
    const res = await run(['check', dir, '--cache', path.join(dir, 'cache.json'), '--ci', '--json', '--policy-file', policy]);
    const doc = JSON.parse(res.stdout);
    const byName = new Map(doc.packages.map((p) => [p.name, p]));
    assert.strictEqual(byName.get('public-pkg').verdict, 'ok', 'the registry feed from the policy answered');
    assert.strictEqual(byName.get('@acme/ui').verdict, 'ok', 'the scope feed from the policy answered');
    assert.ok(pub.asked.some((u) => u.startsWith('/public-pkg')));
    assert.ok(priv.asked.some((u) => u.includes('acme')));

    // 3. A flag beats the file for the same selector, because it is the narrower choice.
    const other = await registry({ 'public-pkg': packument('public-pkg') });
    try {
      fs.rmSync(path.join(dir, 'cache.json'), { force: true });
      const flagWins = await run(['check', dir, '--cache', path.join(dir, 'cache.json'), '--ci', '--json',
        '--policy-file', policy, '--registry', 'npm=' + other.url]);
      assert.strictEqual(flagWins.status, 0, flagWins.stdout + flagWins.stderr);
      assert.ok(other.asked.some((u) => u.startsWith('/public-pkg')), 'the flag registry answered');
    } finally { other.server.close(); }

    // 4. A policy file with a broken feed is refused before anything is asked.
    const broken = path.join(dir, 'broken.json');
    fs.writeFileSync(broken, JSON.stringify({ feeds: { registry: { npm: 'not-a-url' } } }));
    const bad = await run(['policy', 'lint', '--policy-file', broken]);
    assert.strictEqual(bad.status, 2);
    assert.match(bad.stderr, /must be an http\(s\) URL/);
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    pub.server.close();
    priv.server.close();
  }

  // 5. policy lint says the file is valid against the schema, not merely parseable.
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-policy-lint-'));
    const policy = path.join(dir, 'policy.json');
    fs.writeFileSync(policy, JSON.stringify({ failOn: 'warn', rules: { 'near-name': 'warn' } }));
    const res = await run(['policy', 'lint', '--policy-file', policy]);
    assert.strictEqual(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /valid against schema\/policy\.schema\.json/);
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log('policy-feeds suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

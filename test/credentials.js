'use strict';
// 7.3.0: credentials for a private feed. A token comes from a file or the
// environment, is used to build a header at request time, is only sent to a private
// endpoint, and never appears in a report, a cache entry or a log line.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { Registries, DEFAULT_ENDPOINTS } = require('../src/registry.js');

const ROOT = path.join(__dirname, '..');
const TOKEN = 'tok_s3cret_value_do_not_print';

// A private registry that wants a bearer token, and records what it was sent.
function registry() {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization || null, nuget: req.headers['x-nuget-apikey'] || null });
    if (req.headers.authorization !== 'Bearer ' + TOKEN) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end('{"error":"unauthorized"}');
      return;
    }
    const parts = req.url.replace(/^\//, '').split('/').map(decodeURIComponent);
    if (parts.length === 2) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ version: parts[1], dist: {} }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      name: parts[0], 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
      time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z', '1.0.0': '2020-01-01T00:00:00Z' },
      maintainers: [{ name: 'owner' }]
    }));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, seen, url: 'http://127.0.0.1:' + server.address().port + '/' }));
  });
}

async function run(args, env = {}) {
  const out = [];
  const errs = [];
  const write = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.stderr.write = (chunk) => { errs.push(String(chunk)); return true; };
  process.exitCode = 0;
  const saved = {};
  for (const [key, value] of Object.entries(env)) { saved[key] = process.env[key]; process.env[key] = value; }
  const { main } = require('../src/cli.js');
  let status = 0;
  try {
    await main(args);
    status = process.exitCode || 0;
  } finally {
    for (const key of Object.keys(env)) {
      if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
    }
    process.stdout.write = write;
    process.stderr.write = errWrite;
    process.exitCode = 0;
  }
  return { status, stdout: out.join(''), stderr: errs.join('') };
}

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-creds-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'c', version: '1.0.0', dependencies: { 'private-pkg': '1.0.0' } }));
  return dir;
}

async function main() {
  const priv = await registry();
  try {
    const dir = project();
    const cache = path.join(dir, 'cache.json');
    const base = ['check', dir, '--cache', cache, '--ci', '--json', '--registry', 'npm=' + priv.url];

    // 1. Without a token the feed refuses, and a refusal is not a pass.
    const anon = await run(base);
    assert.strictEqual(anon.status, 2, 'a feed that refuses is exit 2: ' + anon.stdout);
    const anonDoc = JSON.parse(anon.stdout);
    assert.strictEqual(anonDoc.packages[0].verdict, 'unknown', 'a refused name is unknown, never clean');
    assert.strictEqual(priv.seen[0].auth, null, 'no header was sent without a token');

    // 2. A token from the environment is used, and the name is checked.
    const fromEnv = await run(base, { SLOPWRIGHT_NPM_TOKEN: TOKEN });
    assert.strictEqual(fromEnv.status, 0, fromEnv.stdout + fromEnv.stderr);
    assert.strictEqual(JSON.parse(fromEnv.stdout).packages[0].verdict, 'ok');
    assert.ok(priv.seen.some((r) => r.auth === 'Bearer ' + TOKEN), 'the token was sent as a bearer header');

    // 3. A token from a file works the same way, and the file is not the config.
    fs.rmSync(cache, { force: true });
    const tokenFile = path.join(dir, 'tokens.json');
    fs.writeFileSync(tokenFile, JSON.stringify({ npm: TOKEN }));
    const fromFile = await run([...base, '--registry-token-file', tokenFile]);
    assert.strictEqual(fromFile.status, 0, fromFile.stdout + fromFile.stderr);
    assert.strictEqual(JSON.parse(fromFile.stdout).packages[0].verdict, 'ok');

    // 4. The token is nowhere it could be read back: not in the output, not in the
    //    cache, not in the error stream.
    for (const [label, text] of [['stdout', fromFile.stdout], ['stderr', fromFile.stderr],
      ['cache', fs.readFileSync(cache, 'utf8')]]) {
      assert.ok(!text.includes(TOKEN), 'the token is not in the ' + label);
    }

    // 5. A missing or malformed token file is a refusal, not a scan without one.
    const missing = await run([...base, '--registry-token-file', path.join(dir, 'nope.json')]);
    assert.strictEqual(missing.status, 2);
    assert.match(missing.stderr, /cannot read the token file/);
    const malformed = path.join(dir, 'bad.json');
    fs.writeFileSync(malformed, 'not json');
    const bad = await run([...base, '--registry-token-file', malformed]);
    assert.strictEqual(bad.status, 2);
    assert.match(bad.stderr, /must be one JSON object/);
    const wrongEco = path.join(dir, 'wrong.json');
    fs.writeFileSync(wrongEco, JSON.stringify({ cobol: TOKEN }));
    const wrong = await run([...base, '--registry-token-file', wrongEco]);
    assert.strictEqual(wrong.status, 2);
    assert.match(wrong.stderr, /not an ecosystem this reads/);
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    priv.server.close();
  }

  // 6. A token is never sent to a public registry: the header exists only for a
  //    private endpoint.
  {
    const registries = new Registries({ cache: { get: () => null, set: () => {} }, tokens: { npm: TOKEN } });
    assert.strictEqual(registries.authFor('npm', DEFAULT_ENDPOINTS.npm), null,
      'a token meant for an internal mirror does not travel to the public registry');
    const privateOne = new Registries({
      cache: { get: () => null, set: () => {} }, tokens: { npm: TOKEN }, endpoints: { npm: 'https://npm.internal/' }
    });
    assert.deepStrictEqual(privateOne.authFor('npm', 'https://npm.internal/'), { authorization: 'Bearer ' + TOKEN });
    // Each ecosystem gets the header it actually wants.
    const nuget = new Registries({
      cache: { get: () => null, set: () => {} }, tokens: { nuget: TOKEN }, endpoints: { nuget: 'https://nuget.internal/' }
    });
    assert.deepStrictEqual(nuget.authFor('nuget', 'https://nuget.internal/'), { 'x-nuget-apikey': TOKEN });
    const pypi = new Registries({
      cache: { get: () => null, set: () => {} }, tokens: { pypi: TOKEN }, endpoints: { pypi: 'https://pypi.internal/' }
    });
    assert.match(pypi.authFor('pypi', 'https://pypi.internal/').authorization, /^Basic /);
    console.log('  ok   a token goes only to a private endpoint, in the header that ecosystem wants');
  }

  console.log('credentials suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

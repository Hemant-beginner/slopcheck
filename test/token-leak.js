'use strict';
// 24.7.0: auth without leaking. A 401 names the feed and never the token, and every output
// of every command is scanned for the token itself. The credential path already keeps tokens
// out of the config; this makes that a property the suite proves for every format.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
// Distinctive enough that a substring search over any output is decisive.
const TOKEN = 'npm_9f3c2b1a7d4e6f8a0b5c6d7e';

// A private feed that refuses every request with 401, and records whether the token arrived
// in the header - the token has to reach the wire, and must not reach a single output file.
function privateFeed() {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization || null });
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end('{"error":"unauthorised"}');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, seen, url: 'http://127.0.0.1:' + server.address().port + '/' }));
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

function scan(label, text, found) {
  assert.ok(!String(text).includes(TOKEN), 'the token is not in ' + label + ': ' + String(text).slice(0, 200));
  if (String(text).includes(TOKEN)) found.push(label);
}

async function main() {
  process.env.SLOPWRIGHT_NPM_TOKEN = TOKEN;
  const feed = await privateFeed();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-token-'));
  const found = [];
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      name: 'token-probe', version: '1.0.0',
      dependencies: { 'token-probe-one': '1.0.0', 'token-probe-two': '1.0.0', 'token-probe-three': '1.0.0' }
    }));
    const common = ['check', dir, '--cache', path.join(dir, 'cache.json'), '--registry', 'npm=' + feed.url];

    // Every output format the check command writes.
    const human = await run(common.concat(['--ci']));
    scan('the human report', human.stdout + human.stderr, found);
    const json = await run(common.concat(['--json']));
    scan('check --json', json.stdout + json.stderr, found);
    const sarifFile = path.join(dir, 'out.sarif');
    const sarif = await run(common.concat(['--sarif', sarifFile]));
    scan('check --sarif stdout', sarif.stdout + sarif.stderr, found);
    scan('the SARIF file', fs.readFileSync(sarifFile, 'utf8'), found);
    const gitlab = await run(common.concat(['--format', 'gitlab']));
    scan('the GitLab report', gitlab.stdout + gitlab.stderr, found);
    const junitFile = path.join(dir, 'junit.xml');
    await run(common.concat(['--junit', junitFile]));
    scan('the JUnit file', fs.readFileSync(junitFile, 'utf8'), found);
    const htmlFile = path.join(dir, 'page.html');
    await run(common.concat(['--html', htmlFile]));
    scan('the HTML page', fs.readFileSync(htmlFile, 'utf8'), found);
    // And the cache, which is the file most likely to hold an answer verbatim.
    const cacheFile = path.join(dir, 'cache.json');
    if (fs.existsSync(cacheFile)) scan('the cache file', fs.readFileSync(cacheFile, 'utf8'), found);

    // The token did reach the wire, in a header, which is the only place it belongs.
    assert.ok(feed.seen.length > 0, 'the private feed was asked');
    assert.ok(feed.seen.some((s) => s.auth && s.auth.includes(TOKEN)),
      'the token is sent as a header to the private feed');

    // The 401 names the feed and says nothing about the credential's value.
    const doc = JSON.parse(json.stdout);
    const refused = doc.packages.find((p) => p.verdict === 'unknown');
    assert.ok(refused, 'a 401 is an unchecked name: ' + json.stdout.slice(0, 300));
    assert.ok(refused.reason.includes(feed.url), 'the sentence names the feed: ' + refused.reason);
    assert.match(refused.reason, /refused the credentials this run offered|refused/i, refused.reason);
    assert.ok(!refused.reason.includes(TOKEN), 'and never the token');
    assert.strictEqual(json.status, 2, 'a run that could not check is not clean');
    assert.deepStrictEqual(found, [], 'no output file contains the token');
  } finally {
    delete process.env.SLOPWRIGHT_NPM_TOKEN;
    feed.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('token-leak suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

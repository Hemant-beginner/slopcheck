'use strict';
// 7.4.0: a feed that refuses. A private registry saying no is a fact the report has to
// carry: which feed, which status, and a name that stays unchecked rather than clean.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { validate } = require('../src/schema.js');

const ROOT = path.join(__dirname, '..');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'check.schema.json'), 'utf8'));

// A registry with a fixed answer for every request: a status, or no answer at all.
function registry(mode) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    if (mode === 'hangup') { req.destroy(); return; }
    res.writeHead(mode, { 'content-type': 'application/json' });
    res.end('{"error":"no"}');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, asked, url: 'http://127.0.0.1:' + server.address().port + '/' }));
  });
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

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-refused-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: { 'private-pkg': '1.0.0' } }));
  return dir;
}

async function main() {
  // Each way a feed can say no, one after the other.
  const cases = [
    // 24.1.0: each status has its own sentence; a 401 is about the credentials.
    { mode: 401, expect: /npm refused the credentials this run offered \(HTTP 401\)/ },
    { mode: 403, expect: /npm refused to answer for this name \(HTTP 403\)/ },
    { mode: 'hangup', expect: /npm did not answer \(no answer\)/ }
  ];
  for (const { mode, expect } of cases) {
    const reg = await registry(mode);
    try {
      const dir = project();
      const res = await run(['check', dir, '--cache', path.join(dir, 'cache.json'), '--ci', '--json',
        '--registry', 'npm=' + reg.url]);
      const doc = JSON.parse(res.stdout);
      const pkg = doc.packages[0];
      assert.strictEqual(res.status, 2, 'a feed that refuses is exit 2, never a pass (' + mode + ')');
      assert.strictEqual(pkg.verdict, 'unknown', 'the name stays unchecked');
      assert.match(pkg.reason, expect, 'the reason names the registry and the status');
      assert.ok(pkg.reason.includes(reg.url), 'and names the feed that refused');
      assert.strictEqual(pkg.evidence.endpoint, reg.url, 'the endpoint is in the evidence');
      assert.strictEqual(pkg.evidence.name, 'refused');
      assert.deepStrictEqual(validate(SCHEMA, doc), [], 'the JSON matches the shipped schema');
      assert.ok(reg.asked.length > 0, 'the feed was actually asked');
      fs.rmSync(dir, { recursive: true, force: true });
    } finally {
      reg.server.close();
    }
  }
  // A public registry's refusal carries no endpoint, because there was no feed to name.
  {
    const dir = project();
    const res = await run(['check', dir, '--cache', path.join(dir, 'cache.json'), '--ci', '--json', '--offline']);
    const doc = JSON.parse(res.stdout);
    assert.strictEqual(doc.packages[0].evidence.endpoint, null);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('refused-feed suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

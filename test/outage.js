'use strict';
// 24.5.0: a registry that refuses everything is not a run full of unchecked names, it is an
// outage. The run says so once, at the top, with the endpoint, the date and what was not
// checked, and it never reads as clean while it holds.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function refusing(status) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'the registry is down' }));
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

function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-outage-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'outage-probe', version: '1.0.0',
    dependencies: { 'outage-probe-one': '1.0.0', 'outage-probe-two': '1.0.0', 'outage-probe-three': '1.0.0', 'outage-probe-four': '1.0.0' }
  }));
  return dir;
}

async function main() {
  const down = await refusing(500);
  const dir = tree();
  try {
    const json = await run(['check', dir, '--cache', path.join(dir, 'cache.json'),
      '--registry', 'npm=' + down.url, '--json']);
    const doc = JSON.parse(json.stdout);
    assert.strictEqual(json.status, 2, 'a run nobody answered for exits 2, never 0');
    assert.ok(Array.isArray(doc.outages) && doc.outages.length === 1, 'the document carries one outage: ' + JSON.stringify(doc.outages));
    const outage = doc.outages[0];
    assert.strictEqual(outage.endpoint, down.url, 'the outage names the endpoint');
    assert.strictEqual(outage.ecosystem, 'npm');
    assert.strictEqual(outage.httpStatus, 500, 'and the status it answered');
    assert.match(outage.date, /^\d{4}-\d{2}-\d{2}$/, 'and the date: ' + outage.date);
    assert.ok(outage.names >= 3, 'and how many names were not checked: ' + outage.names);

    // The same run as a person reads it: the outage is the first line of the report.
    const human = await run(['check', dir, '--cache', path.join(dir, 'cache2.json'),
      '--registry', 'npm=' + down.url, '--ci']);
    assert.strictEqual(human.status, 2);
    const lines = human.stdout.split('\n');
    const header = lines.findIndex((line) => /^\s*slopwright\s/.test(line));
    assert.ok(header !== -1, 'the report has a header:\n' + human.stdout);
    const first = lines[header + 1] || '';
    assert.match(first, /registry outage/, 'the first line after the header names the outage: ' + JSON.stringify(first));
    assert.ok(first.includes(down.url), 'and the endpoint: ' + first);
    assert.match(first, /\d{4}-\d{2}-\d{2}/, 'and the date: ' + first);
    assert.match(first, /\d+ name\(s\) were not checked/, 'and what it cost: ' + first);
    assert.match(human.stdout, /\d+ unchecked/, 'the counts still show the names as unchecked');

    // A single refusal is not an outage: one name on a registry that says no to it.
    const thin = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-outage-thin-'));
    try {
      fs.writeFileSync(path.join(thin, 'package.json'), JSON.stringify({
        name: 'outage-thin', version: '1.0.0', dependencies: { 'outage-probe-one': '1.0.0' }
      }));
      const one = await run(['check', thin, '--cache', path.join(thin, 'cache.json'),
        '--registry', 'npm=' + down.url, '--json']);
      const oneDoc = JSON.parse(one.stdout);
      assert.deepStrictEqual(oneDoc.outages, [], 'one refused name is a refusal, not an outage');
      assert.strictEqual(one.status, 2, 'and it still is not clean');
    } finally {
      fs.rmSync(thin, { recursive: true, force: true });
    }
  } finally {
    down.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log('outage suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

'use strict';
// 9.8.0: where the answers came from. A green scan that cannot say how much of it was
// fresh is a green scan nobody can audit, so the counts are in the report: live, cache,
// snapshot, refused.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { validate } = require('../src/schema.js');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'check.schema.json'), 'utf8'));

function json(args) {
  return JSON.parse(spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' }).stdout);
}

// The CLI in this process, so a stand-in registry can answer while it runs.
async function scan(dir, extra) {
  const out = [];
  const write = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.stderr.write = () => true;
  process.exitCode = 0;
  let status = 0;
  try {
    const { main } = require('../src/cli.js');
    await main(['check', dir].concat(extra));
    status = process.exitCode || 0;
  } finally {
    process.stdout.write = write;
    process.stderr.write = errWrite;
    process.exitCode = 0;
  }
  return { status, stdout: out.join('') };
}
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-prov-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: { 'prov-pkg': '1.0.0' } }));
  return dir;
}

async function main() {
  // 1. A warm cache is counted as cache, and the document still matches its schema.
  {
    const doc = json(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--json']);
    assert.deepStrictEqual(validate(SCHEMA, doc), [], 'check --json matches the schema with provenance in it');
    assert.ok(doc.provenance.cache > 0, 'a warm cache is counted: ' + JSON.stringify(doc.provenance));
    assert.strictEqual(doc.provenance.live, 0, 'nothing was asked over the network');
    assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
    console.log('  ok   a warm cache is counted as cache, and the document still matches its schema');
  }

  // 2. The text report says the same thing in one line.
  {
    const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', '--offline', '--cache', CACHE], { cwd: ROOT, encoding: 'utf8' });
    assert.match(res.stdout, /answers: \d+ from cache/);
    console.log('  ok   the text report carries the same counts');
  }

  // 3. The bundled snapshot is counted as a snapshot, with its date.
  {
    const dir = repo();
    // A name the bundled snapshot actually knows: the snapshot is the shipped list, not
    // an answer for anything.
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: { lodash: '4.17.21' } }));
    const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--json'], { cwd: ROOT, encoding: 'utf8' });
    const doc = JSON.parse(res.stdout);
    assert.ok(doc.provenance.snapshot >= 1, 'the snapshot answered: ' + JSON.stringify(doc.provenance));
    assert.ok(doc.provenance.snapshotDate, 'and the snapshot says what date it is');
    console.log('  ok   a snapshot answer is counted, with the date of the snapshot');
  }

  // 4. A live answer is counted as live, and a refusal as refused: the two facts a person
  //    needs to tell "checked now" from "could not ask".
  {
    const server = http.createServer((req, res) => {
      const name = decodeURIComponent(req.url.replace(/^\//, '').split('/')[0]);
      if (name === 'refused-pkg') { res.writeHead(500); return res.end('no'); }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
        time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z', '1.0.0': '2020-01-01T00:00:00Z' },
        maintainers: [{ name: 'prov' }] }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const dir = repo();
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: { 'prov-pkg': '1.0.0', 'refused-pkg': '1.0.0' } }));
    const res = await scan(dir, ['--registry', 'npm=http://127.0.0.1:' + server.address().port + '/', '--cache', path.join(dir, 'cache.json'), '--json']);
    server.close();
    const doc = JSON.parse(res.stdout);
    assert.ok(doc.provenance.live > 0, 'a live answer is counted: ' + JSON.stringify(doc.provenance));
    assert.ok(doc.provenance.refused > 0, 'and a refusal is counted as a refusal');
    assert.strictEqual(res.status, 2, 'a refused name still exits 2');
    console.log('  ok   live answers and refusals are counted separately');
  }

  console.log('provenance-answers suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

'use strict';
// 25.1.0: the archive of answers. The cache expires and is rewritten; this file is evidence -
// one line per answer, appended, never rewritten and never deleted.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { Answers, bodyHash } = require('../src/answers.js');

const NAME = 'archive-probe';

function registry(latest) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      name: NAME, 'dist-tags': { latest }, versions: { [latest]: {} },
      time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z' }, maintainers: [{ name: 'o' }]
    }));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, asked, url: 'http://127.0.0.1:' + server.address().port + '/' }));
  });
}

async function run(args) {
  const out = [];
  const write = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.stderr.write = () => true;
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
  return { status, stdout: out.join('') };
}

async function main() {
  // The hash is of the answer, not of the moment: the same body hashes the same whatever
  // order its keys arrived in.
  assert.strictEqual(bodyHash({ a: 1, b: [1, 2] }), bodyHash({ b: [1, 2], a: 1 }), 'key order does not change the hash');
  assert.notStrictEqual(bodyHash({ a: 1 }), bodyHash({ a: 2 }), 'a changed body changes the hash');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-archive-'));
  const cache = path.join(dir, 'cache.json');
  const first = await registry('1.0.0');
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      name: 'archive-tree', version: '1.0.0', dependencies: { [NAME]: '1.0.0' }
    }));
    // Two runs of the same tree, against the same registry, with the cache thrown away
    // between them so both answers are live.
    await run(['check', dir, '--cache', cache, '--registry', 'npm=' + first.url, '--json']);
    const afterFirst = fs.readFileSync(cache + '.answers.jsonl', 'utf8');
    fs.rmSync(cache, { force: true });
    await run(['check', dir, '--cache', cache, '--registry', 'npm=' + first.url, '--json']);
    const afterSecond = fs.readFileSync(cache + '.answers.jsonl', 'utf8');

    const lines = afterSecond.trim().split('\n').map((l) => JSON.parse(l));
    // Two runs, and the scan asks two things of npm: the packument and the download count.
    // Each is an answer, so each gets a line.
    assert.strictEqual(lines.length, 4, 'two runs, one line per answer: ' + afterSecond);
    assert.ok(afterSecond.startsWith(afterFirst), "the lines from the first run are untouched: the file only grew");
    const groups = new Map();
    for (const line of lines) {
      const key = line.name + ' ' + line.endpoint;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(line);
    }
    assert.strictEqual(groups.size, 2, 'two endpoints answered');
    for (const [key, group] of groups) {
      assert.strictEqual(group.length, 2, key + ' was answered twice');
      assert.strictEqual(group[0].hash, group[1].hash, key + ' hashes the same both times');
      assert.ok(String(group[0].name).startsWith(NAME), 'the line names the package: ' + group[0].name);
      assert.strictEqual(group[0].ecosystem, 'npm');
      assert.strictEqual(group[0].status, 200);
      assert.ok(String(group[0].endpoint).includes('127.0.0.1'), 'and the endpoint that answered');
      assert.ok(Date.parse(group[0].ts) > 0, 'and when');
    }

    // A changed answer is a different line, not a rewritten one.
    const second = await registry('2.0.0');
    try {
      await run(['check', dir, '--cache', cache, '--registry', 'npm=' + second.url, '--json']);
      const grown = fs.readFileSync(cache + '.answers.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      assert.strictEqual(grown.length, 6, 'a third run is two more answers, not a rewrite');
      assert.notStrictEqual(grown[4].hash, grown[0].hash, 'and a changed answer hashes differently');
      assert.deepStrictEqual(grown.slice(0, 4), lines, 'the earlier lines are byte-identical');
    } finally {
      second.server.close();
    }

    // A cache hit is not an answer from a registry, so it is not evidence: nothing is added.
    const before = fs.readFileSync(cache + '.answers.jsonl', 'utf8');
    await run(['check', dir, '--cache', cache, '--registry', 'npm=' + second.url, '--json']);
    assert.strictEqual(fs.readFileSync(cache + '.answers.jsonl', 'utf8'), before,
      'a cached answer is not archived again');
  } finally {
    first.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // The store has no expiry of its own: an old line is still read.
  const file = path.join(os.tmpdir(), 'slopwright-archive-old-' + process.pid + '.jsonl');
  try {
    fs.writeFileSync(file, JSON.stringify({ ts: '2020-01-01T00:00:00Z', name: 'old', ecosystem: 'npm',
      endpoint: 'https://registry.npmjs.org/', status: 200, hash: 'abc' }) + '\n');
    const store = new Answers(file);
    assert.strictEqual(store.read().length, 1, 'a five-year-old line is still evidence');
  } finally {
    fs.rmSync(file, { force: true });
  }

  console.log('answers-store suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

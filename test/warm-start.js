'use strict';
// 25.8.0: warm-start honesty. A run that answered from the archive says how old each answer is,
// per ecosystem, in the report itself. An answer from six weeks ago and one from six minutes
// ago are not the same evidence, and the report should not imply they are.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Answers } = require('../src/answers.js');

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

const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString();

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-warm-'));
  const cache = path.join(dir, 'cache.json');
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      name: 'warm-tree', version: '1.0.0',
      dependencies: { 'warm-new': '1.0.0', 'warm-old': '1.0.0' }
    }));
    // Two names in the archive: one answered two days ago, one forty-one days ago.
    const store = new Answers(cache + '.answers.jsonl');
    for (const [name, days] of [['warm-new', 2], ['warm-old', 41]]) {
      store.record({ name, ecosystem: 'npm', endpoint: 'https://registry.npmjs.org/', status: 200,
        ts: daysAgo(days), body: { latest: '1.0.0', versions: ['1.0.0'], maintainers: ['ann'] } });
    }

    // Offline with an empty cache: the archive is the only place an answer can come from.
    const json = await run(['check', dir, '--offline', '--cache', cache, '--json']);
    const doc = JSON.parse(json.stdout);
    const ages = doc.packages.map((p) => p.evidence && p.evidence.age).filter(Boolean);
    const byName = new Map(doc.packages.map((p) => [p.name, p]));
    assert.match(byName.get('warm-new').reason, /from the archive, 2 days old/, byName.get('warm-new').reason);
    assert.match(byName.get('warm-old').reason, /from the archive, 41 days old/, byName.get('warm-old').reason);

    // The report carries one line per ecosystem, newest and oldest.
    const human = await run(['check', dir, '--offline', '--cache', cache]);
    const line = human.stdout.split('\n').find((l) => /answers\s+npm:/.test(l));
    assert.ok(line, 'the report has a line per ecosystem:\n' + human.stdout);
    assert.match(line, /\d+ from the archive/, line);
    assert.match(line, /newest 2 day\(s\)/, line);
    assert.match(line, /oldest 41 day\(s\)/, line);

    // A run with nothing from the archive says nothing about ages.
    const clean = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-warm-clean-'));
    try {
      fs.writeFileSync(path.join(clean, 'package.json'), JSON.stringify({
        name: 'warm-clean', version: '1.0.0', dependencies: { 'warm-absent': '1.0.0' }
      }));
      const res = await run(['check', clean, '--offline', '--cache', path.join(clean, 'cache.json')]);
      assert.ok(!/answers\s+npm:/.test(res.stdout), 'no archive answers, no age line:\n' + res.stdout);
    } finally {
      fs.rmSync(clean, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('warm-start suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

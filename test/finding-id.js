'use strict';
// 26.1.0: a quotable finding id. Seven characters a reviewer can paste into a comment, derived
// from the fingerprint so it is the same across runs and machines.
const assert = require('assert');
const { shortId } = require('../src/findingid.js');
const { fingerprint } = require('../src/gitlab.js');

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
  // Seven characters, derived from the fingerprint, not from a path or a clock.
  const one = { ecosystem: 'npm', name: 'expresss', rule: 'near-name' };
  assert.strictEqual(shortId(one).length, 7, 'seven characters');
  assert.match(shortId(one), /^[0-9a-f]{7}$/, 'and they are the fingerprint\'s own characters');
  assert.strictEqual(shortId(one), fingerprint(one).slice(0, 7), 'derived from the fingerprint');

  // Stable: the same finding gives the same id, and a different name, rule or ecosystem does not.
  assert.strictEqual(shortId({ ...one }), shortId(one), 'the same finding is the same id');
  assert.notStrictEqual(shortId({ ...one, name: 'express' }), shortId(one), 'a different name is a different id');
  assert.notStrictEqual(shortId({ ...one, rule: 'token-order' }), shortId(one), 'a different rule is a different id');
  assert.notStrictEqual(shortId({ ...one, ecosystem: 'pypi' }), shortId(one), 'a different ecosystem is a different id');
  // A path or a line is not part of the identity: the same typo in two files is one finding.
  assert.strictEqual(shortId({ ...one, occurrences: [{ file: 'a/package.json', line: 4 }] }),
    shortId({ ...one, occurrences: [{ file: 'b/package.json', line: 90 }] }), 'the file does not change the id');

  // Two runs of one tree produce the same ids, and the report and the JSON agree.
  const first = await run(['check', 'fixtures/before', '--offline', '--cache', 'test/fixtures/cache.json', '--json']);
  const second = await run(['check', 'fixtures/before', '--offline', '--cache', 'test/fixtures/cache.json', '--json']);
  const idsFirst = JSON.parse(first.stdout).packages.map((p) => p.id);
  const idsSecond = JSON.parse(second.stdout).packages.map((p) => p.id);
  assert.deepStrictEqual(idsSecond, idsFirst, 'two runs produce the same ids');
  assert.ok(idsFirst.every((id) => /^[0-9a-f]{7}$/.test(String(id))), 'every finding has an id: ' + idsFirst.join(','));

  const human = await run(['check', 'fixtures/before', '--offline', '--cache', 'test/fixtures/cache.json']);
  for (const id of idsFirst.slice(0, 3)) assert.ok(human.stdout.includes(id), 'the report shows ' + id);

  console.log('finding-id suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

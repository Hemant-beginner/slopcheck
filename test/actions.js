'use strict';
// 20.5.0: the actions a workflow uses. A `uses: owner/repo@ref` names a repository on
// GitHub, so the question has an answer - and the answer is GitHub's. A rate limit is
// unknown, and unknown is never clean.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'github-cache.json');
const COLD = path.join(ROOT, 'test', 'fixtures', 'empty-cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The uses: lines are read, and a local action or a docker reference is not a repository.
{
  const { usesIn } = require('../src/actions.js');
  const found = usesIn(path.join(ROOT, 'fixtures', 'workflows', '.github', 'workflows', 'ci.yml'));
  assert.deepStrictEqual(found.map((action) => action.owner + '/' + action.repo), ['actions/checkout', 'actions/setup-node', 'some-org/does-not-exist']);
  assert.strictEqual(found[0].ref, 'v4');
  assert.strictEqual(found[2].line, 11);
  console.log('  ok   uses: lines are read, and a local or docker reference is skipped');
}

// 2. A made-up action blocks, with the file and line it is used on; a real one is quiet.
{
  const doc = JSON.parse(run(['check', 'fixtures/workflows', '--offline', '--cache', CACHE, '--json']).stdout);
  const missing = doc.packages.filter((pkg) => pkg.ecosystem === 'github');
  assert.deepStrictEqual(missing.map((pkg) => pkg.name), ['some-org/does-not-exist@v1']);
  assert.strictEqual(missing[0].verdict, 'block');
  assert.strictEqual(missing[0].rule, 'missing-action');
  assert.match(missing[0].reason, /\.github\/workflows\/ci\.yml:11/);
  console.log('  ok   a made-up action blocks, with the file and line it is used on');
}

// 3. Offline with no recorded answer is unknown, not clean and not a block.
{
  fs.writeFileSync(COLD, JSON.stringify({}) + '\n');
  const doc = JSON.parse(run(['check', 'fixtures/workflows', '--offline', '--cache', COLD, '--json']).stdout);
  const unchecked = doc.packages.filter((pkg) => pkg.ecosystem === 'github');
  assert.strictEqual(unchecked.length, 3, 'every action is reported as unchecked');
  assert.ok(unchecked.every((pkg) => pkg.verdict === 'unknown' && pkg.rule === 'action-unchecked'));
  assert.match(unchecked[0].reason, /offline, and no recorded answer/);
  fs.rmSync(COLD, { force: true });
  console.log('  ok   an action nobody could check is unknown, not clean');
}

// 4. A rate limit is unknown, and says so: the answer is GitHub's, and GitHub declined.
async function rateLimitCase() {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 403, headers: { get: () => null } });
  try {
    const actions = require('../src/actions.js');
    const used = [{ owner: 'some-org', repo: 'rate-limited', ref: 'v1', spec: 'some-org/rate-limited@v1', file: 'x.yml', line: 1 }];
    const checked = await actions.check(used, { offline: false, cacheFile: null });
    const answer = checked.answers.get('github:some-org/rate-limited');
    assert.strictEqual(answer.status, 0, 'a rate limit is not an answer about the repository');
    assert.match(answer.why, /rate limited/);
  } finally {
    globalThis.fetch = realFetch;
  }
  console.log('  ok   a rate limit is unknown, and the reason says so');
}

// 5. Install lines inside a run: step are read as the ecosystem the command names.
{
  const doc = JSON.parse(run(['check', 'fixtures/workflows', '--offline', '--cache', CACHE, '--json']).stdout);
  const names = doc.packages.map((pkg) => pkg.ecosystem + ':' + pkg.name);
  for (const expected of ['npm:express', 'npm:left-pad', 'pypi:requests', 'pypi:reqeusts']) {
    assert.ok(names.includes(expected), expected + ' should be read from the run: step');
  }
  console.log('  ok   install lines inside a run: step are read as the ecosystem they name');
}

rateLimitCase().then(() => console.log('actions suite passed'), (err) => { console.error(err); process.exitCode = 1; });

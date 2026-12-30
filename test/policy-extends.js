'use strict';
// 13.1.0: policy inheritance. A chain of three files, a cycle and a missing parent,
// each with its own message. The chain is resolved before anything reads the policy,
// so what the linter prints is what a scan would follow.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CHAIN = path.join(ROOT, 'fixtures', 'policy-chain');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. A chain of three: the files are named in order, and the flattened result is what
//    a scan would follow. The child wins on a key it sets, the lists are joined, and
//    the maps are merged.
{
  const res = run(['policy', 'lint', CHAIN]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const order = ['org.json', 'team.json', 'repo.json'].map((f) => res.stdout.indexOf(f));
  assert.ok(order.every((at) => at > -1), 'every file in the chain is named:\n' + res.stdout);
  assert.ok(order[0] < order[1] && order[1] < order[2], 'and named from the outermost parent to the file that was read:\n' + res.stdout);
  assert.match(res.stdout, /3 files, flattened/, 'and the chain says how long it is:\n' + res.stdout);
  assert.match(res.stdout, /minAgeDays 14/, 'the child wins on a key it sets:\n' + res.stdout);
  assert.match(res.stdout, /failOn warn/, 'and on another:\n' + res.stdout);
  assert.match(res.stdout, /3 ignore\(s\)/, 'the ignore lists are joined rather than replaced:\n' + res.stdout);
  assert.match(res.stdout, /near-name=warn low-adoption=warn/, 'the rule maps are merged:\n' + res.stdout);
  assert.ok(/"extends"/.test(fs.readFileSync(path.join(CHAIN, 'repo.json'), 'utf8')),
    'the fixture really does name an extends, so the chain above was read rather than assumed');
}

// 2. A cycle is refused, and the message names the files in it.
{
  const res = run(['policy', 'lint', '--policy-file', path.join(CHAIN, 'cycle-a.json')]);
  assert.strictEqual(res.status, 2, 'a cycle exits 2:\n' + res.stdout + res.stderr);
  const text = res.stdout + res.stderr;
  assert.match(text, /policy cycle:/, 'and says what it is:\n' + text);
  assert.ok(text.includes('cycle-a.json') && text.includes('cycle-b.json'), 'and names both files in it:\n' + text);
}

// 3. A missing parent has its own message, and names the file that asked for it.
{
  const res = run(['policy', 'lint', '--policy-file', path.join(CHAIN, 'orphan.json')]);
  assert.strictEqual(res.status, 2, 'a missing parent exits 2:\n' + res.stdout + res.stderr);
  const text = res.stdout + res.stderr;
  assert.match(text, /no policy file at .*not-there\.json/, 'the missing file is named:\n' + text);
  assert.match(text, /extended by .*orphan\.json/, 'and so is the file that extended it:\n' + text);
}

// 4. A policy that extends nothing still lints, and says it is one file.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-extends-'));
  fs.writeFileSync(path.join(dir, 'solo.json'), JSON.stringify({ failOn: 'warn' }, null, 2));
  const res = run(['policy', 'lint', '--policy-file', path.join(dir, 'solo.json')]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /extends  none \(one file\)/, 'a single policy says so:\n' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
}

// 5. A scan reads the same flattened policy the linter prints: the inherited
//    minAgeDays is what the scan applies, not the one in the repository's own file.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-extends-scan-'));
  fs.writeFileSync(path.join(dir, 'base.json'), JSON.stringify({ scopes: ['@acme'] }, null, 2));
  fs.writeFileSync(path.join(dir, 'team.json'), JSON.stringify({ extends: './base.json', minAgeDays: 30 }, null, 2));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { express: '^4.0.0' } }, null, 2));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ policyFile: './team.json' }, null, 2));
  const res = run(['check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--json']);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.summary.minAgeDays, 30, 'the scan applies the inherited minimum age');
  assert.ok(doc.summary.ageUnchecked > 0, 'and says how many names it could not judge');
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('policy-extends suite passed');

'use strict';
// 6.8.0: --policy-file. One policy, many repositories. The file is the same shape as
// the config and is read and validated the same way; for every key it sets it wins
// over the repository's own file, and a scan under it behaves exactly as the same
// policy written inline.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { validate } = require('../src/schema.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'check.schema.json'), 'utf8'));

// A repository with one name, and a cache that answers it: real, but one keystroke
// from a popular name, so the default run warns and a policy can say what that means.
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-policy-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: { lodas: '1.0.0' } }));
  const now = Date.now();
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({
    'npm:lodas': { t: now, v: { status: 200, body: { name: 'lodas', latest: '1.0.0', versions: ['1.0.0'], maintainers: ['someone'], hasProjectUrls: true } }, pinned: true },
    'dl:lodas': { t: now, v: { status: 200, body: { weekly: 12 } }, pinned: true },
    'npmv:lodas@1.0.0': { t: now, v: { status: 200, body: { version: '1.0.0' } }, pinned: true }
  }));
  return dir;
}

function run(dir, ...args) {
  return spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--json', ...args],
    { cwd: ROOT, encoding: 'utf8' });
}

const POLICY = { rules: { 'near-name': 'warn' }, failOn: 'warn' };

// 1. The policy applies, the repository file still supplies what the policy leaves
//    out, and the JSON says which policy was used.
{
  const dir = repo();
  const policyPath = path.join(dir, 'team-policy.json');
  fs.writeFileSync(policyPath, JSON.stringify(POLICY));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ failOn: 'block', ignoreDev: true }));
  const res = run(dir, '--policy-file', policyPath);
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.deepStrictEqual(validate(SCHEMA, doc), [], 'the JSON matches the shipped schema');
  assert.strictEqual(doc.policyFile, policyPath, 'the JSON names the policy that was used');
  assert.strictEqual(doc.summary.failOnUnknown !== undefined, true);
  assert.strictEqual(doc.packages[0].verdict, 'warn');
  assert.strictEqual(doc.packages[0].rule, 'near-name');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a policy file applies, and the JSON names it');
}

// 2. The proof the block asks for: the same policy written inline behaves the same.
//    The policy file lives outside both repositories, so neither scan sees one more
//    file than the other.
{
  const shared = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-policy-shared-'));
  const policyPath = path.join(shared, 'team-policy.json');
  fs.writeFileSync(policyPath, JSON.stringify(POLICY));
  const a = repo();
  fs.writeFileSync(path.join(a, '.slopwrightrc.json'), JSON.stringify({ ignoreDev: true }));
  const viaFile = run(a, '--policy-file', policyPath);

  const b = repo();
  fs.writeFileSync(path.join(b, '.slopwrightrc.json'), JSON.stringify({ ignoreDev: true, ...POLICY }));
  const inline = run(b);

  const strip = (doc) => {
    const copy = JSON.parse(JSON.stringify(doc));
    // Two different temporary directories, scanned at two different moments: the run
    // record's path and time are expected to differ, and only its id is comparable.
    delete copy.root; delete copy.config; delete copy.policyFile; delete copy.run;
    // 12.9.0: every finding carries the time its evidence was fetched, and these two
    // scans ran at two different moments. Everything else about them must match.
    for (const pkg of copy.packages || []) if (pkg.evidence) delete pkg.evidence.fetchedAt;
    return copy;
  };
  assert.strictEqual(viaFile.status, inline.status, 'the same exit code');
  assert.deepStrictEqual(strip(JSON.parse(viaFile.stdout)), strip(JSON.parse(inline.stdout)),
    'a shared policy and the same policy inline give the same scan');
  fs.rmSync(a, { recursive: true, force: true });
  fs.rmSync(b, { recursive: true, force: true });
  fs.rmSync(shared, { recursive: true, force: true });
  console.log('  ok   a shared policy and the same policy inline give the same scan');
}

// 3. A repository can name the policy itself, relative to its own config file.
{
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'team-policy.json'), JSON.stringify(POLICY));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ policyFile: 'team-policy.json' }));
  const res = run(dir);
  assert.strictEqual(res.status, 1, 'the named policy makes the warning a failure');
  assert.strictEqual(JSON.parse(res.stdout).policyFile, path.join(dir, 'team-policy.json'));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a config can name its policy, relative to itself');
}

// 4. A bad policy is refused before anything is scanned, and a policy cannot chain.
{
  const dir = repo();
  const bad = path.join(dir, 'bad-policy.json');
  fs.writeFileSync(bad, JSON.stringify({ rules: { 'no-such-rule': 'warn' } }));
  const res = run(dir, '--policy-file', bad);
  assert.strictEqual(res.status, 2, 'a bad policy is a refusal');
  assert.match(res.stderr, /unknown rule "no-such-rule"/);
  assert.doesNotMatch(res.stdout, /"packages"/, 'nothing was scanned');

  const chained = path.join(dir, 'chained.json');
  fs.writeFileSync(chained, JSON.stringify({ policyFile: 'team-policy.json' }));
  const chain = run(dir, '--policy-file', chained);
  assert.strictEqual(chain.status, 2, 'a policy cannot point at another policy');
  assert.match(chain.stderr, /cannot point at another policy file/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a bad policy is refused before scanning, and a policy cannot chain');
}

// 5. `policy lint --policy-file` reads it on its own.
{
  const dir = repo();
  const policyPath = path.join(dir, 'team-policy.json');
  fs.writeFileSync(policyPath, JSON.stringify(POLICY));
  const res = spawnSync(process.execPath, [CLI, 'policy', 'lint', '--policy-file', policyPath], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /2 setting\(s\) \(rules, failOn\), valid against schema\/policy\.schema\.json/);
  const json = spawnSync(process.execPath, [CLI, 'policy', 'lint', '--policy-file', policyPath, '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.deepStrictEqual(JSON.parse(json.stdout).keys, ['rules', 'failOn']);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   policy lint reads a shared policy on its own');
}

console.log('policy-file suite passed');

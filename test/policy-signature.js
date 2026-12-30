'use strict';
// 13.8.0: signed policies. A valid signature, an edited file and a policy with no
// signature at all. The signature covers the canonical JSON, so an editor that only
// reformats the file does not break it, and an edit that changes a setting does.
// Unsigned is reported as unsigned, never as invalid.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const policy = require('../src/policy.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-policy-sig-'));
const keyPath = path.join(dir, 'policy.pub.pem');
fs.writeFileSync(keyPath, publicKey.export({ format: 'pem', type: 'spki' }));

const body = { policyVersion: 1, ignore: [{ name: 'npm:lodahs', reason: 'fixture', until: '2027-06-30', owner: 'ops' }], failOn: 'block' };
const policyPath = path.join(dir, 'policy.json');
fs.writeFileSync(policyPath, JSON.stringify(body, null, 2) + '\n');
const signed = crypto.sign(null, Buffer.from(policy.canonicalise(body), 'utf8'), privateKey);
fs.writeFileSync(policyPath + '.sig', signed.toString('base64') + '\n');

// 1. A valid signature verifies, and the policy still reads.
{
  const res = run(['policy', 'lint', '--policy-file', policyPath, '--policy-key', keyPath]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /signature  verified: the signature matches the canonical policy JSON/, 'a real signature verifies:\n' + res.stdout);
}

// 2. Canonical JSON is what makes that true: reformatting the file does not break it.
{
  fs.writeFileSync(policyPath, JSON.stringify(body) + '\n');
  const res = run(['policy', 'lint', '--policy-file', policyPath, '--policy-key', keyPath]);
  assert.strictEqual(res.status, 0, 'a reformatted file still verifies:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /signature  verified/, 'because the bytes signed are the canonical ones');
}

// 3. An edit that changes a setting does not.
{
  fs.writeFileSync(policyPath, JSON.stringify({ ...body, failOn: 'warn' }, null, 2) + '\n');
  const res = run(['policy', 'lint', '--policy-file', policyPath, '--policy-key', keyPath]);
  assert.strictEqual(res.status, 2, 'an edited policy exits 2:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /signature  invalid: the policy does not match its signature/, 'and says what is wrong:\n' + res.stdout);
}

// 4. No signature at all is unsigned, and unsigned is not a failure.
{
  const plain = path.join(dir, 'plain.json');
  fs.writeFileSync(plain, JSON.stringify(body, null, 2) + '\n');
  const res = run(['policy', 'lint', '--policy-file', plain, '--policy-key', keyPath]);
  assert.strictEqual(res.status, 0, 'an unsigned policy lints:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /signature  unsigned: no detached signature beside the policy/, 'and is reported as unsigned:\n' + res.stdout);
  assert.ok(!/invalid/.test(res.stdout), 'and never as invalid:\n' + res.stdout);
}

// 5. Signed with a key nobody gave: unknown, not invalid.
{
  fs.writeFileSync(policyPath, JSON.stringify(body, null, 2) + '\n');
  const res = run(['policy', 'lint', '--policy-file', policyPath]);
  assert.strictEqual(res.status, 0, 'a signed policy with no key given still lints:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /signature  unknown: signed, and no --policy-key was given/, 'and says the check was not made:\n' + res.stdout);
}

// 6. A scan refuses an invalid signature too: the refusal is not only the linter's.
{
  fs.writeFileSync(policyPath, JSON.stringify({ ...body, failOn: 'warn' }, null, 2) + '\n');
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-policy-sig-scan-'));
  fs.copyFileSync(policyPath, path.join(project, 'policy.json'));
  fs.copyFileSync(policyPath + '.sig', path.join(project, 'policy.json.sig'));
  fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { express: '^4.0.0' } }, null, 2));
  fs.writeFileSync(path.join(project, '.slopwrightrc.json'), JSON.stringify({ policyFile: './policy.json' }, null, 2));
  const res = run(['check', project, '--offline', '--cache', path.join(project, 'cache.json'), '--policy-key', keyPath]);
  assert.strictEqual(res.status, 2, 'a scan with an invalid signature exits 2:\n' + res.stdout + res.stderr);
  assert.match(res.stdout + res.stderr, /does not match its signature/, 'and says why:\n' + res.stdout + res.stderr);
  fs.rmSync(project, { recursive: true, force: true });
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('policy-signature suite passed');

'use strict';
// 18.2.0: signed history entries. An entry may carry a signature over its canonical JSON
// made with a key on this machine. An entry nobody signed is not evidence that anything is
// wrong - it is evidence of nothing - and the report says which of the three it is.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const history = require('../src/history.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-sign-'));
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const priv = path.join(dir, 'key.pem');
const pub = path.join(dir, 'key.pub');
fs.writeFileSync(priv, privateKey.export({ type: 'pkcs8', format: 'pem' }));
fs.writeFileSync(pub, publicKey.export({ type: 'spki', format: 'pem' }));
const file = path.join(dir, 'history.jsonl');
const entry = (i) => ({ at: '2026-12-0' + (i + 1) + 'T02:00:00.000Z', version: '18.1.0', root: '/work/app',
  counts: { blocked: i, warned: 0, ok: 10, unknown: 0 }, findings: i ? ['npm:lodahs'] : [] });
fs.writeFileSync(file, [0, 1, 2].map((i) => JSON.stringify(entry(i))).join('\n') + '\n');

// 1. The three cases: signed and untouched verifies, signed and edited does not, unsigned
// is its own answer rather than a failure.
{
  const signed = history.signEntry(entry(0), fs.readFileSync(priv, 'utf8'));
  const pubKey = fs.readFileSync(pub, 'utf8');
  assert.strictEqual(history.verifyEntry(signed, pubKey), 'valid');
  const edited = { ...signed, counts: { blocked: 99, warned: 0, ok: 10, unknown: 0 } };
  assert.strictEqual(history.verifyEntry(edited, pubKey), 'invalid', 'an edited entry is invalid, not unsigned');
  assert.strictEqual(history.verifyEntry(entry(1), pubKey), 'unsigned');
  // A signature checked against a different key is invalid, not unsigned.
  const other = crypto.generateKeyPairSync('ed25519');
  assert.strictEqual(history.verifyEntry(signed, other.publicKey.export({ type: 'spki', format: 'pem' })), 'invalid');
  console.log('  ok   valid, invalid and unsigned are three different answers');
}

// 2. The command signs every unsigned entry, and verifies the file afterwards.
{
  const sign = run(['history', dir, '--history', file, '--sign', priv], dir);
  assert.strictEqual(sign.status, 0, sign.stdout + sign.stderr);
  assert.match(sign.stdout, /signed 3 entries/, sign.stdout);
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(lines.every((e) => e.sig && e.sig.alg === 'ed25519'), 'every entry carries a signature');

  const verify = run(['history', dir, '--history', file, '--verify-signatures', pub, '--json'], dir);
  assert.strictEqual(verify.status, 0, verify.stdout + verify.stderr);
  const doc = JSON.parse(verify.stdout);
  assert.strictEqual(doc.valid, 3);
  assert.strictEqual(doc.invalid, 0);
  assert.strictEqual(doc.unsigned, 0);
  console.log('  ok   the command signs every unsigned entry and verifies the file');
}

// 3. An edited entry verifies as invalid, and the command says so with exit 1.
{
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  lines[1].counts.blocked = 42;
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const verify = run(['history', dir, '--history', file, '--verify-signatures', pub], dir);
  assert.strictEqual(verify.status, 1, 'an invalid signature is exit 1: ' + verify.stdout + verify.stderr);
  assert.match(verify.stdout, /1 invalid/, verify.stdout);
  assert.match(verify.stdout, /0 unsigned/, verify.stdout);
  console.log('  ok   an edited entry verifies as invalid and the command exits 1');
}

// 4. An unsigned entry is reported as unsigned, not as a problem.
{
  const mixed = path.join(dir, 'mixed.jsonl');
  const signed = history.signEntry(entry(0), fs.readFileSync(priv, 'utf8'));
  fs.writeFileSync(mixed, [signed, entry(1)].map((e) => JSON.stringify(e)).join('\n') + '\n');
  const verify = run(['history', dir, '--history', mixed, '--verify-signatures', pub], dir);
  assert.strictEqual(verify.status, 0, 'unsigned alone is not a failure: ' + verify.stdout + verify.stderr);
  assert.match(verify.stdout, /1 valid, 0 invalid, 1 unsigned/, verify.stdout);
  assert.match(verify.stdout, /evidence of nothing/, verify.stdout);
  console.log('  ok   an unsigned entry is its own answer, not a failure');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('history-sign suite passed');

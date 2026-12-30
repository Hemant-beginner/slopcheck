'use strict';
// 12.8.0: registry signatures. A real signature, a tampered one, and one with no
// signature at all, checked with Node's own crypto so no dependency enters the tree.
// Unsigned must come back as unsigned: most of the registry is unsigned, and calling
// that invalid would make the signal worthless.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

// A real P-256 key, made here so the test proves verification rather than a fixture.
const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const KEYID = 'SHA256:slopwright-test-key';
const spki = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');

function sign(name, version, integrity) {
  return crypto.sign('sha256', Buffer.from(name + '@' + version + ':' + integrity, 'utf8'), privateKey).toString('base64');
}

function startServer() {
  const packages = {
    'signed-ok': { version: '1.0.0', integrity: 'sha512-aaa' },
    'signed-bad': { version: '1.0.0', integrity: 'sha512-bbb' },
    'not-signed': { version: '1.0.0', integrity: 'sha512-ccc' }
  };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url || '');
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url === '/npm/-/npm/v1/keys') return json(200, { keys: [{ keyid: KEYID, keytype: 'ecdsa-sha2-nistp256', scheme: 'ecdsa-sha2-nistp256', key: spki }] });
    if (url.startsWith('/npm/')) {
      const name = url.slice('/npm/'.length);
      const entry = packages[name];
      if (!entry) return json(404, { error: 'not found' });
      const dist = { integrity: entry.integrity, tarball: 'https://example.invalid/' + name + '.tgz' };
      if (name === 'signed-ok') dist.signatures = [{ keyid: KEYID, sig: sign(name, entry.version, entry.integrity) }];
      // The tampered case: a real signature over a different release, served with this one.
      if (name === 'signed-bad') dist.signatures = [{ keyid: KEYID, sig: sign(name, entry.version, 'sha512-other') }];
      return json(200, {
        name,
        'dist-tags': { latest: entry.version },
        versions: { [entry.version]: { name, version: entry.version, dist } },
        time: { created: '2020-01-01T00:00:00.000Z', [entry.version]: '2020-01-01T00:00:00.000Z' },
        maintainers: [{ name: 'someone' }]
      });
    }
    return json(404, { message: 'not found' });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function run(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI].concat(args), { cwd: ROOT });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

(async () => {
  const server = await startServer();
  const base = 'http://127.0.0.1:' + server.address().port;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-sig-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'demo', dependencies: { 'signed-ok': '^1.0.0', 'signed-bad': '^1.0.0', 'not-signed': '^1.0.0' }
  }, null, 2));
  const res = await run(['check', dir, '--json', '--registry', 'npm=' + base + '/npm/', '--cache', path.join(dir, 'cache.json')]);
  const out = JSON.parse(res.stdout);
  const byName = new Map(out.packages.map((p) => [p.name, p]));

  const ok = byName.get('signed-ok');
  assert.strictEqual(ok.evidence.signature.status, 'verified', 'a real signature verifies:\n' + JSON.stringify(ok.evidence.signature));
  assert.strictEqual(ok.evidence.signature.keyid, KEYID, 'and the answer names the key');
  assert.strictEqual(ok.verdict, 'ok', 'and a verified release stays clean');

  const bad = byName.get('signed-bad');
  assert.strictEqual(bad.evidence.signature.status, 'invalid', 'a signature over different bytes is invalid:\n' + JSON.stringify(bad.evidence.signature));
  assert.strictEqual(bad.verdict, 'block', 'and it blocks: the registry served bytes its own key does not vouch for');
  assert.strictEqual(bad.rule, 'invalid-signature', 'under its own rule');

  const none = byName.get('not-signed');
  assert.strictEqual(none.evidence.signature.status, 'unsigned', 'a release with no signature is unsigned:\n' + JSON.stringify(none.evidence.signature));
  assert.strictEqual(none.verdict, 'ok', 'and unsigned is not a finding');

  assert.strictEqual(out.summary.signatures.verified, 1, 'the summary counts the verified release');
  assert.strictEqual(out.summary.signatures.invalid, 1, 'and the invalid one');
  assert.strictEqual(out.summary.signatures.unsigned, 1, 'and the unsigned one');

  const text = await run(['check', dir, '--registry', 'npm=' + base + '/npm/', '--cache', path.join(dir, 'cache2.json')]);
  assert.match(text.stdout, /1 release\(s\) failed their registry signature/, 'the report says so in words:\n' + text.stdout);
  assert.match(text.stdout, /1 release\(s\) carry a signature that verifies/, 'and names the verified one:\n' + text.stdout);

  fs.rmSync(dir, { recursive: true, force: true });
  server.close();
  console.log('signatures suite passed');
})();

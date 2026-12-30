'use strict';
// 12.3.0: attestation per version. npm and PyPI both publish one; crates.io
// publishes no such mechanism, so there the answer says so rather than reporting
// an absence as a fault.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function project(files, cache) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-attest-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify(cache));
  return dir;
}

const now = Date.now();
const pin = (value) => ({ t: now, v: value, pinned: true });

// 1. PyPI: a version with an attestation passes, one without warns when asked.
{
  const dir = project({
    'requirements.txt': 'attested-pkg==1.0.0\nplain-pkg==1.0.0\n'
  }, {
    'pypi:attested-pkg': pin({ status: 200, body: { name: 'attested-pkg', latest: '1.0.0', versions: ['1.0.0'], hasProjectUrls: true } }),
    'pypi:plain-pkg': pin({ status: 200, body: { name: 'plain-pkg', latest: '1.0.0', versions: ['1.0.0'], hasProjectUrls: true } }),
    'pypiv:attested-pkg@1.0.0': pin({ status: 200, body: { version: '1.0.0' } }),
    'pypiv:plain-pkg@1.0.0': pin({ status: 200, body: { version: '1.0.0' } }),
    'pypi-attest:attested-pkg@1.0.0': pin({ status: 200, body: { attested: true, version: '1.0.0', predicateType: 'https://slsa.dev/provenance/v1' } }),
    'pypi-attest:plain-pkg@1.0.0': pin({ status: 200, body: { attested: false, version: '1.0.0' } })
  });
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ attestation: ['plain-pkg'] }, null, 2));
  const res = run(['check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--ci']);
  assert.match(res.stdout, /WARN\s+plain-pkg[\s\S]*publishes no attestation on PyPI/, 'a required attestation that is missing warns:\n' + res.stdout);
  assert.ok(!/WARN\s+attested-pkg/.test(res.stdout), 'an attested version is not warned about:\n' + res.stdout);
  assert.strictEqual(res.status, 0, 'a warning alone does not fail the run');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   PyPI attestations are checked for the version in play');
}

// 2. The policy can be "require" for every name.
{
  const dir = project({ 'requirements.txt': 'plain-pkg==1.0.0\n' }, {
    'pypi:plain-pkg': pin({ status: 200, body: { name: 'plain-pkg', latest: '1.0.0', versions: ['1.0.0'], hasProjectUrls: true } }),
    'pypiv:plain-pkg@1.0.0': pin({ status: 200, body: { version: '1.0.0' } }),
    'pypi-attest:plain-pkg@1.0.0': pin({ status: 200, body: { attested: false, version: '1.0.0' } })
  });
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ attestation: 'require' }, null, 2));
  const res = run(['check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--ci']);
  assert.match(res.stdout, /WARN\s+plain-pkg[\s\S]*no attestation/, res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   attestation: require covers every name');
}

// 3. crates.io has no attestation mechanism, and the tool says that rather than
//    reporting an absence as a fault.
{
  const dir = project({ 'Cargo.toml': '[dependencies]\nserde = "1.0.0"\n' }, {
    'cargo:serde': pin({ status: 200, body: { name: 'serde', latest: '1.0.0', versions: ['1.0.0'] } }),
    'cargov:serde@1.0.0': pin({ status: 200, body: { version: '1.0.0' } })
  });
  const res = run(['check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--ci', '--require-provenance']);
  assert.match(res.stdout, /WARN\s+serde|ok\s+serde/, res.stdout);
  assert.ok(!/publishes no attestation/.test(res.stdout), 'crates is not blamed for a mechanism it does not have:\n' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   crates.io is not reported as missing an attestation it cannot have');
}

console.log('attestation suite passed');

'use strict';
// 6.5.0: provenance. Whether a release publishes an attestation is a fact the
// registry serves, so it is reported as evidence. It changes a verdict only when
// the run asks for it with --require-provenance.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { validate } = require('../src/schema.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'check.schema.json'), 'utf8'));

// A tiny project with three npm names: one attested, one not, one unknown to the
// recorded answers.
function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-prov-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'prov-app', version: '1.0.0',
    dependencies: { 'prov-attested': '1.0.0', 'prov-plain': '2.0.0' }
  }, null, 2));
  const now = Date.now();
  const cache = {
    'npm:prov-attested': { t: now, v: { status: 200, body: { name: 'prov-attested', latest: '1.0.0', versions: ['1.0.0'] } }, pinned: true },
    'npm:prov-plain': { t: now, v: { status: 200, body: { name: 'prov-plain', latest: '2.0.0', versions: ['2.0.0'] } }, pinned: true },
    'dl:prov-attested': { t: now, v: { status: 200, body: { weekly: 900000 } }, pinned: true },
    'dl:prov-plain': { t: now, v: { status: 200, body: { weekly: 800000 } }, pinned: true },
    'npmv:prov-attested@1.0.0': { t: now, v: { status: 200, body: { version: '1.0.0', attested: true, predicateType: 'https://slsa.dev/provenance/v1', signed: true } }, pinned: true },
    'npmv:prov-plain@2.0.0': { t: now, v: { status: 200, body: { version: '2.0.0', attested: false, predicateType: null, signed: false } }, pinned: true }
  };
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify(cache));
  return dir;
}

function run(dir, ...args) {
  return spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--json', ...args],
    { cwd: ROOT, encoding: 'utf8' });
}

// 1. Evidence only: no verdict changes, and the JSON says which release proved what.
{
  const dir = project();
  const res = run(dir, '--provenance');
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.deepStrictEqual(validate(SCHEMA, doc), [], 'the JSON matches the shipped schema');
  const byName = new Map(doc.packages.map((p) => [p.name, p]));
  assert.strictEqual(byName.get('prov-attested').evidence.provenance.status, 'attested');
  assert.strictEqual(byName.get('prov-attested').evidence.provenance.predicateType, 'https://slsa.dev/provenance/v1');
  assert.strictEqual(byName.get('prov-plain').evidence.provenance.status, 'none');
  assert.strictEqual(byName.get('prov-plain').verdict, 'ok', 'evidence alone does not warn');
  assert.strictEqual(doc.summary.provenance.attested, 1);
  assert.strictEqual(doc.summary.provenance.none, 1);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   provenance is reported as evidence, and changes no verdict');
}

// 2. --require-provenance: an unattested release warns with its own rule.
{
  const dir = project();
  const res = run(dir, '--require-provenance');
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  const byName = new Map(doc.packages.map((p) => [p.name, p]));
  const plain = byName.get('prov-plain');
  assert.strictEqual(plain.verdict, 'warn');
  assert.strictEqual(plain.rule, 'unattested-release');
  assert.match(plain.reason, /version 2\.0\.0 publishes no attestation/);
  assert.strictEqual(byName.get('prov-attested').verdict, 'ok');
  // With --fail-on warn the run fails, so the policy can be a gate.
  const gate = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'),
    '--require-provenance', '--fail-on', 'warn'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(gate.status, 1, 'the policy can fail a build');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an unattested release warns, and can fail a build when asked to');
}

// 3. A version nobody could ask about is never reported as attested.
{
  const dir = project();
  const cache = JSON.parse(fs.readFileSync(path.join(dir, 'cache.json'), 'utf8'));
  delete cache['npmv:prov-plain@2.0.0'];
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify(cache));
  const res = run(dir, '--require-provenance');
  const doc = JSON.parse(res.stdout);
  const byName = new Map(doc.packages.map((p) => [p.name, p]));
  assert.strictEqual(byName.get('prov-plain').evidence.provenance.status, 'not-checked');
  assert.strictEqual(byName.get('prov-plain').verdict, 'unknown', 'an unchecked provenance is not a pass');
  assert.strictEqual(doc.summary.provenance.notChecked, 1);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an unchecked provenance is unknown, never attested');
}

// 4. An ecosystem with no attestation mechanism says so, and is not a finding.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-prov-py-'));
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'requests==2.31.0\n');
  const now = Date.now();
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({
    'pypi:requests': { t: now, v: { status: 200, body: { name: 'requests', latest: '2.32.3', versions: ['2.32.3'], downloads: { weekly: 90000000 }, hasProjectUrls: true } }, pinned: true },
    'pypiv:requests@2.31.0': { t: now, v: { status: 200, body: { version: '2.31.0' } }, pinned: true }
  }));
  // 12.3.0: PyPI does publish attestations, so an unanswered question there is
  // "not checked" rather than "not supported".
  const res = run(dir, '--provenance');
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.packages[0].evidence.provenance.status, 'not-checked');
  assert.strictEqual(doc.packages[0].verdict, 'ok', 'an unanswered question is not a finding');
  fs.rmSync(dir, { recursive: true, force: true });

  // The ecosystem with no mechanism at all is named, not blamed.
  const cargoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-prov-cargo-'));
  fs.writeFileSync(path.join(cargoDir, 'Cargo.toml'), '[dependencies]\nserde = "1.0.0"\n');
  fs.writeFileSync(path.join(cargoDir, 'cache.json'), JSON.stringify({
    'cargo:serde': { t: now, v: { status: 200, body: { name: 'serde', latest: '1.0.0', versions: ['1.0.0'] } }, pinned: true },
    'cargov:serde@1.0.0': { t: now, v: { status: 200, body: { version: '1.0.0' } }, pinned: true }
  }));
  const cargo = run(cargoDir, '--provenance');
  const cargoDoc = JSON.parse(cargo.stdout);
  assert.strictEqual(cargoDoc.packages[0].evidence.provenance.status, 'not-supported');
  assert.strictEqual(cargoDoc.summary.provenance.notSupported, 1);
  fs.rmSync(cargoDir, { recursive: true, force: true });
  console.log('  ok   an ecosystem with no attestation mechanism is named, not blamed');
}

console.log('provenance suite passed');

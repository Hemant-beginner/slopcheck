'use strict';
// 2.7.0: a registry that refuses is a fact, not a crash and not a silent
// "unknown". The difference between "nobody asked" and "we asked and were
// refused" is what a person needs to know.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Cache, Registries } = require('../src/registry.js');
const { judgeNpm } = require('../src/rules.js');

const realFetch = global.fetch;
function refuse(status) {
  global.fetch = async () => ({
    status,
    ok: false,
    headers: { get: () => null },
    json: async () => ({})
  });
}
function restore() { global.fetch = realFetch; }

function coldCache() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-refused-'));
  return new Cache(path.join(dir, 'cache.json'));
}

// 1. A 503 comes back as a refusal, with the status, not as null.
async function serverError() {
  refuse(503);
  const registries = new Registries({ cache: coldCache() });
  const info = await registries.npm('express');
  assert.ok(info, 'a refusal is an answer, not nothing');
  assert.strictEqual(info.refused, true);
  assert.strictEqual(info.httpStatus, 503);
  restore();

  const verdict = judgeNpm('express', info, { popular: [], topNames: new Set() });
  assert.strictEqual(verdict.verdict, 'unknown', 'a refusal is never a pass');
  // 9.3.0: a 503 is retried first, so the reason says throttled rather than refused.
  assert.match(verdict.reason, /npm throttled the scan \(HTTP 503\)/);
  console.log('  ok   a 503 is a refusal with its status, and the verdict says so');
}

// 2. A 429 is retried once, then reported as a refusal rather than swallowed.
async function rateLimited() {
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return { status: 429, ok: false, headers: { get: () => '0' }, json: async () => ({}) };
  };
  const registries = new Registries({ cache: coldCache() });
  const info = await registries.npm('express');
  assert.strictEqual(calls, 3, 'a 429 gets two retries since 9.3.0, got ' + calls + ' calls');
  assert.strictEqual(info.refused, true);
  assert.strictEqual(info.httpStatus, 429);
  restore();
  console.log('  ok   a 429 is retried twice and then reported as a refusal');
}

// 3. One name refusing does not stop the rest: the run reports what it has and
// exits 2, because something was not checked.
async function partial() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-partial-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'x', dependencies: { chalk: '^6.0.0', someunrecordedname: '^1.0.0' }
  }));
  const { spawnSync } = require('child_process');
  const cli = path.join(__dirname, '..', 'bin', 'slopwright.js');
  const cache = path.join(dir, 'cache.json');
  fs.writeFileSync(cache, JSON.stringify({
    'npm:chalk': { t: 0, pinned: true, v: { status: 200, body: { latest: '6.0.1', versions: ['6.0.1'], distTags: { latest: '6.0.1' }, description: '', created: '2013-08-03', maintainers: ['x'], versionCount: 1, hasInstallScript: false, repository: true } } }
  }));
  const res = spawnSync(process.execPath, [cli, 'check', dir, '--offline', '--cache', cache, '--ci'], { encoding: 'utf8' });
  assert.strictEqual(res.status, 2, 'an unchecked name exits 2 even when another name was fine: ' + res.stdout);
  assert.match(res.stdout, /chalk/);
  assert.match(res.stdout, /could not be checked/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   one name unknown does not hide the rest, and the run exits 2');
}

(async () => {
  await serverError();
  await rateLimited();
  await partial();
  console.log('refused suite passed');
})().catch((err) => {
  restore();
  console.error(err);
  process.exit(1);
});

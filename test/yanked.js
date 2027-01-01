'use strict';
// 22.2.0: yanked and deprecated versions. The name is right and the release is withdrawn,
// and those are two different facts - so a pin to a withdrawn release warns, names the date
// where the registry publishes one, and names the nearest version that is still installable.
// The point of the last part is that it has to be a version the registry would serve today.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-yanked-'));
const CACHE = path.join(dir, 'cache.json');
const now = Date.now();
const pinned = (v) => ({ t: now, pinned: true, v });
fs.writeFileSync(CACHE, JSON.stringify({
  // npm: the release is deprecated, and npm publishes no date for that.
  // A name the popular list does not cover, so the registry answer is the one that carries
  // the version list. A popular name would be answered from the shipped list instead.
  'npm:cookie-signature': pinned({ status: 200, body: { name: 'cookie-signature', latest: '1.2.2',
    versions: ['1.2.1', '1.2.2'], created: '2013-01-01T00:00:00Z', maintainers: ['x'], hasProjectUrls: true } }),
  'npmv:cookie-signature@1.2.1': pinned({ status: 200, body: { version: '1.2.1', deprecated: 'use 1.2.2 instead' } }),
  // PyPI: the release is yanked, and PyPI publishes no date for the yank.
  // Also a name outside the popular list, for the same reason as the npm one above.
  'pypi:cmarkgfm': pinned({ status: 200, body: { name: 'cmarkgfm', latest: '0.8.0',
    versions: ['0.7.0', '0.8.0'], firstUpload: '2018-02-14T00:00:00Z' } }),
  'pypiv:cmarkgfm@0.7.0': pinned({ status: 200, body: { version: '0.7.0', yanked: true,
    yankedReason: 'wrong sdist', publishedAt: '2024-01-01T00:00:00Z' } }),
  // crates.io: the one ecosystem that publishes when the yank happened.
  // A name outside the 300-crate popular list, so the registry answer carries the versions.
  'cargo:globset': pinned({ status: 200, body: { name: 'globset', downloads: 1, recent: 25000000,
    created: '2016-01-01T00:00:00Z', maxVersion: '0.4.15', versions: ['0.4.14', '0.4.15'] } }),
  'cargov:globset@0.4.14': pinned({ status: 200, body: { version: '0.4.14', yanked: true,
    yankedAt: '2025-06-01T12:00:00Z', publishedAt: '2024-06-01T00:00:00Z' } })
}));
const offline = ['--offline', '--cache', CACHE];

function tree(files) {
  const made = fs.mkdtempSync(path.join(dir, 't-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(made, name), body);
  return made;
}
function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}
function finding(files) {
  const made = tree(files);
  const res = run(['check', made].concat(offline, ['--json']), made);
  const doc = JSON.parse(res.stdout);
  return (doc.packages || [])[0];
}

// 1. npm: a deprecated pin warns, and names the version to pin instead.
{
  const found = finding({ 'package.json': JSON.stringify({ name: 'd', dependencies: { 'cookie-signature': '1.2.1' } }) });
  assert.strictEqual(found.rule, 'deprecated-version', 'a deprecated pin is its own rule: ' + JSON.stringify(found));
  assert.strictEqual(found.verdict, 'warn', 'and it warns rather than blocks');
  assert.match(found.reason, /is deprecated on npm/, 'it says what happened: ' + found.reason);
  assert.match(found.reason, /no date for a deprecation/, 'and does not invent a date npm does not publish');
  assert.match(found.reason, /nearest version still installable is 1\.2\.2/, 'and names the one to pin instead: ' + found.reason);
  console.log('  ok   npm: a deprecated pin names the version still installable');
}

// 2. PyPI: a yanked pin warns, with the upload date and the version to use instead.
{
  const found = finding({ 'requirements.txt': 'cmarkgfm==0.7.0\n' });
  assert.strictEqual(found.rule, 'yanked-release', JSON.stringify(found));
  assert.match(found.reason, /is yanked on PyPI/, found.reason);
  assert.match(found.reason, /wrong sdist/, 'with the reason the registry gives: ' + found.reason);
  assert.match(found.reason, /no yank date/, 'and says which date it does not have');
  assert.match(found.reason, /nearest version still installable is 0\.8\.0/, found.reason);
  console.log('  ok   pypi: a yanked pin names the version still installable');
}

// 3. crates.io: the yank date is published, so it is named - and so is the version to use.
{
  const found = finding({ 'Cargo.toml': '[package]\nname = "d"\nversion = "0.1.0"\n\n[dependencies]\nglobset = "=0.4.14"\n' });
  assert.strictEqual(found.rule, 'yanked-release', JSON.stringify(found));
  assert.match(found.reason, /is yanked on crates\.io/, found.reason);
  assert.match(found.reason, /yanked 2025-06-01/, 'the date the registry publishes is named: ' + found.reason);
  assert.match(found.reason, /nearest version still installable is 0\.4\.15/, found.reason);
  console.log('  ok   crates.io: the yank date and the version still installable are both named');
}

// 4. The suggestion is a version the registry would serve: it comes from the published
//    list, never from the withdrawn one, and never from a version that does not exist.
{
  const rules = require(path.join(ROOT, 'src', 'rules.js'));
  assert.strictEqual(rules.nearestInstallable('1.0.218', ['1.0.218', '1.0.219'], 'cargo'), '1.0.219');
  assert.strictEqual(rules.nearestInstallable('1.0.219', ['1.0.218', '1.0.219'], 'cargo'), '1.0.218',
    'the withdrawn one is never suggested back');
  assert.strictEqual(rules.nearestInstallable('1.0.219', ['1.0.219'], 'cargo'), null,
    'and nothing is suggested when there is nothing else');
  assert.strictEqual(rules.nearestInstallable('2.31.0', ['2.31.0', '2.32.0'], 'pypi'), '2.32.0');
  assert.strictEqual(rules.nearestInstallable('1.0.0', null, 'npm'), null, 'and an answer with no list suggests nothing');
  console.log('  ok   the suggested version comes from the published list and is never the withdrawn one');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('  yanked suite passed');

'use strict';
// 21.7.0: the lock gate. The lock is the tree that installs, so the gate asks what an
// install needs answered: does every entry resolve to a name that exists, and does it still
// carry the integrity the lock records? An untouched lock passes; a lock somebody edited by
// hand refuses, and says which entry and why.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const { validate } = require(path.join(ROOT, 'src', 'schema.js'));
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'lock-gate.schema.json'), 'utf8'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-lockgate-'));
const CACHE = path.join(dir, 'cache.json');
const now = Date.now();
fs.writeFileSync(CACHE, JSON.stringify({
  'npm:lodash': { t: now, pinned: true, v: { status: 200, body: { name: 'lodash', latest: '4.18.1',
    versions: ['4.18.1'], created: '2012-04-23T00:00:00Z', maintainers: ['x'], hasProjectUrls: true } } },
  'dl:lodash': { t: now, pinned: true, v: { status: 200, body: { weekly: 190000000 } } },
  'npm:express': { t: now, pinned: true, v: { status: 200, body: { name: 'express', latest: '5.0.0',
    versions: ['5.0.0'], created: '2010-01-01T00:00:00Z', maintainers: ['x'], hasProjectUrls: true } } },
  'dl:express': { t: now, pinned: true, v: { status: 200, body: { weekly: 200000000 } } },
  // A pin is checked against the version endpoint, so the version has to be answered for
  // the pin to be checked at all.
  'npmv:cookie-signature@1.2.2': { t: now, pinned: true, v: { status: 200, body: { version: '1.2.2' } } },
  // The registry's answer for a version nobody published: the pin cannot resolve.
  'npmv:cookie-signature@9.9.9': { t: now, pinned: true, v: { status: 404, body: null } }
}));
const offline = ['--offline', '--cache', CACHE];

function lockFile(entries) {
  return JSON.stringify({ name: 'demo', version: '1.0.0', lockfileVersion: 3,
    requires: true, packages: { '': { name: 'demo', version: '1.0.0' }, ...entries } }, null, 2) + '\n';
}
// cookie-signature is in the shipped snapshot and not in the popular list, so its
// versions are answered without a request: the pin can be checked in a test.
const NAME = 'cookie-signature';
const goodEntry = { version: '1.2.2', resolved: 'https://registry.npmjs.org/cookie-signature/-/cookie-signature-1.2.2.tgz', integrity: 'sha512-AAAA' };

function tree(files) {
  const made = fs.mkdtempSync(path.join(dir, 't-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(made, name), body);
  return made;
}
function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}
const manifest = JSON.stringify({ name: 'demo', version: '1.0.0', dependencies: { [NAME]: '1.2.2' } }, null, 2) + '\n';

// 1. An untouched lock passes, and the document says what it read.
{
  const made = tree({ 'package.json': manifest, 'package-lock.json': lockFile({ ['node_modules/' + NAME]: goodEntry }) });
  const res = run(['lock-gate', made].concat(offline, ['--json']), made);
  assert.strictEqual(res.status, 0, 'an untouched lock passes: ' + res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.deepStrictEqual(validate(SCHEMA, doc), [], 'the document matches its schema');
  assert.strictEqual(doc.verdict, 'pass');
  assert.strictEqual(doc.entries, 1, 'the lock carries one package');
  assert.strictEqual(doc.lock, path.join(made, 'package-lock.json'));
  assert.deepStrictEqual(doc.refused, []);
  assert.match(run(['lock-gate', made].concat(offline), made).stdout, /every entry resolves/);
  console.log('  ok   an untouched lock passes');
}

// 2. An entry somebody edited by hand: the integrity the lock records is gone.
{
  const edited = { ...goodEntry };
  delete edited.integrity;
  const made = tree({ 'package.json': manifest, 'package-lock.json': lockFile({ ['node_modules/' + NAME]: edited }) });
  const res = run(['lock-gate', made].concat(offline, ['--json']), made);
  assert.strictEqual(res.status, 1, 'a hand-edited entry refuses: ' + res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.verdict, 'refuse');
  assert.strictEqual(doc.refused.length, 1);
  assert.strictEqual(doc.refused[0].kind, 'no-integrity');
  assert.strictEqual(doc.refused[0].name, NAME);
  assert.ok(doc.refused[0].file.endsWith('package-lock.json'), 'and names the file: ' + JSON.stringify(doc.refused[0]));
  console.log('  ok   a lock whose entry lost its integrity refuses');
}

// 3. A version edited to one that was never published, and a name that does not exist.
{
  const edited = { ...goodEntry, version: '9.9.9' };
  const made = tree({ 'package.json': manifest, 'package-lock.json': lockFile({ ['node_modules/' + NAME]: edited }) });
  const res = run(['lock-gate', made].concat(offline, ['--json']), made);
  assert.strictEqual(res.status, 1, 'a version that was never published refuses: ' + res.stdout);
  assert.strictEqual(JSON.parse(res.stdout).refused[0].kind, 'not-on-registry');

  const missing = tree({
    'package.json': JSON.stringify({ name: 'demo', dependencies: { lodahs: '1.0.0' } }, null, 2) + '\n',
    'package-lock.json': lockFile({ 'node_modules/lodahs': { ...goodEntry } })
  });
  const gone = run(['lock-gate', missing].concat(offline, ['--json']), missing);
  assert.strictEqual(gone.status, 1, 'a name that does not exist refuses: ' + gone.stdout);
  assert.strictEqual(JSON.parse(gone.stdout).refused[0].name, 'lodahs');
  console.log('  ok   a version that was never published, and a name that does not exist, both refuse');
}

// 4. A tree with no lock is not a pass: there is nothing to gate.
{
  const made = tree({ 'package.json': manifest });
  const res = run(['lock-gate', made].concat(offline), made);
  assert.strictEqual(res.status, 2, 'no lock is a cannot-gate, not a pass: ' + res.stdout);
  assert.match(res.stderr, /no lock file in this tree/, 'and it says so: ' + res.stderr);
  console.log('  ok   a tree with no lock is not a pass');
}

// 5. The shipped fixture: the lock carries a name npm has taken over, so the gate refuses.
{
  const res = run(['lock-gate', 'fixtures/lockfile-dirty'].concat(offline), ROOT);
  assert.strictEqual(res.status, 1, 'the dirty fixture refuses: ' + res.stdout);
  assert.match(res.stdout, /refused\s+lodahs/, 'and names the entry: ' + res.stdout);
  console.log('  ok   the dirty fixture refuses by name');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('  lock-gate suite passed');

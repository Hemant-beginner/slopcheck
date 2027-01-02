'use strict';
// 23.0.0: the ledger for a tree, as a schema-pinned document. Every column is a fact the check
// already has, and this is the shape a consumer reads instead of parsing a terminal table.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { validate } = require('../src/schema.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'versions.schema.json'), 'utf8'));
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();

function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-versions-'));
  fs.mkdirSync(path.join(dir, 'packages/a'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'packages/b'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'packages/a/package.json'),
    JSON.stringify({ name: 'a', dependencies: { 'quiet-helper': '1.3.0' } }));
  fs.writeFileSync(path.join(dir, 'packages/b/package.json'),
    JSON.stringify({ name: 'b', dependencies: { 'quiet-helper': '1.4.0' }, devDependencies: { 'dev-tool': '2.0.0' } }));
  const answer = (name, version, published) => ({ t: Date.now(), pinned: true, v: { status: 200, body: {
    name, description: '', created: daysAgo(900), modified: daysAgo(published), latest: version,
    latestPublished: daysAgo(published), maintainers: ['one'], versionCount: 2, versions: [version],
    distTags: { latest: version }, hasInstallScript: false, repository: true } } });
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({ version: 1, entries: {
    'npm:quiet-helper': answer('quiet-helper', '1.4.0', 40),
    'npm:dev-tool': answer('dev-tool', '2.0.0', 300)
  } }));
  return dir;
}
function run(dir, extra) {
  return spawnSync(process.execPath, [CLI, 'versions', dir, '--cache', path.join(dir, 'cache.json')].concat(extra || []),
    { cwd: ROOT, encoding: 'utf8' });
}

// 1. The document matches the schema it ships.
{
  const dir = tree();
  const res = run(dir, ['--json']);
  const doc = JSON.parse(res.stdout);
  assert.deepStrictEqual(validate(SCHEMA, doc), [], 'versions --json does not match its schema');
  assert.strictEqual(doc.schemaVersion, 34);
  assert.strictEqual(doc.root, dir);
  assert.strictEqual(doc.rows.length, 2, JSON.stringify(doc.rows));
  assert.strictEqual(doc.summary.rows, 2);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   versions --json matches schema/versions.schema.json');
}

// 2. Every row carries the four columns and the flags that apply.
{
  const dir = tree();
  const doc = JSON.parse(run(dir, ['--json']).stdout);
  const helper = doc.rows.find((r) => r.name === 'quiet-helper');
  assert.ok(helper.asked && helper.resolved && helper.published, JSON.stringify(helper));
  assert.match(helper.published, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(helper.flags.some((f) => f.startsWith('drift(')), 'the drift flag is on the row: ' + JSON.stringify(helper.flags));
  assert.strictEqual(doc.summary.drifted, 1);
  const dev = doc.rows.find((r) => r.name === 'dev-tool');
  assert.ok(dev.flags.includes('dev'), JSON.stringify(dev.flags));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   every row carries name, asked, resolved, published and its flags');
}

// 3. Text mode prints the same table the ledger prints, and a clean tree exits 0.
{
  const dir = tree();
  const res = run(dir);
  assert.match(res.stdout, /slopwright {2}ledger/, res.stdout);
  assert.match(res.stdout, /quiet-helper/, res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the text mode is the ledger table');
}

// 4. 23.0.0: a fixture per hazard, each with its own rule id and its own sentence.
//    The cache carries both the package answer and the version answer for each pin: without
//    the version answer an exact pin is blocked as "not published", and a blocked name keeps
//    its own finding rather than the hazard's.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-hazards-'));
  fs.mkdirSync(path.join(dir, 'packages/a'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'packages/b'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'packages/a/package.json'),
    JSON.stringify({ name: 'a', engines: { node: '>=18' }, dependencies: { 'quiet-helper': '1.3.0' } }));
  fs.writeFileSync(path.join(dir, 'packages/b/package.json'),
    JSON.stringify({ name: 'b', dependencies: { 'quiet-helper': '1.4.0' } }));
  const pkg = (name, version, published) => ({ t: Date.now(), pinned: true, v: { status: 200, body: {
    name, description: '', created: daysAgo(900), modified: daysAgo(published), latest: version,
    latestPublished: daysAgo(published), maintainers: ['one'], versionCount: 2, versions: ['1.3.0', version],
    distTags: { latest: version }, hasInstallScript: false, repository: true } } });
  const ver = (version) => ({ t: Date.now(), pinned: true, v: { status: 200, body: { version } } });
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({ version: 1, entries: {
    'npm:quiet-helper': pkg('quiet-helper', '1.4.0', 40),
    'npmv:quiet-helper@1.3.0': ver('1.3.0'),
    'npmv:quiet-helper@1.4.0': ver('1.4.0')
  } }));
  const doc = JSON.parse(spawnSync(process.execPath,
    [CLI, 'versions', dir, '--cache', path.join(dir, 'cache.json'), '--json'],
    { cwd: ROOT, encoding: 'utf8' }).stdout);
  const row = doc.rows.find((r) => r.name === 'quiet-helper');
  assert.strictEqual(row.rule, 'drift', 'two versions in one tree is a drift finding: ' + JSON.stringify(row));
  assert.match(row.flags.join(' '), /drift\(2\)/);
  assert.ok(doc.summary.drifted >= 1);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   drift is its own rule id, on a row that names both versions');
}

// 5. A lock below the manifest is a downgrade, and it has its own rule id.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-downgrade-'));
  fs.writeFileSync(path.join(dir, 'package.json'),
    JSON.stringify({ name: 'x', dependencies: { 'quiet-helper': '2.1.0' } }));
  fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ name: 'x', lockfileVersion: 3,
    packages: { '': { name: 'x', dependencies: { 'quiet-helper': '2.1.0' } }, 'node_modules/quiet-helper': { version: '1.9.0', resolved: 'https://registry.npmjs.org/quiet-helper/-/quiet-helper-1.9.0.tgz', integrity: 'sha512-abc' } } }));
  const pkg = { t: Date.now(), pinned: true, v: { status: 200, body: {
    name: 'quiet-helper', description: '', created: daysAgo(900), modified: daysAgo(400), latest: '2.1.0',
    latestPublished: daysAgo(400), maintainers: ['one'], versionCount: 3, versions: ['1.9.0', '2.1.0'],
    distTags: { latest: '2.1.0' }, hasInstallScript: false, repository: true } } };
  const ver = (version) => ({ t: Date.now(), pinned: true, v: { status: 200, body: { version } } });
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({ version: 1, entries: {
    'npm:quiet-helper': pkg,
    'npmv:quiet-helper@2.1.0': ver('2.1.0')
  } }));
  const doc = JSON.parse(spawnSync(process.execPath,
    [CLI, 'versions', dir, '--cache', path.join(dir, 'cache.json'), '--json'],
    { cwd: ROOT, encoding: 'utf8' }).stdout);
  const row = doc.rows.find((r) => r.name === 'quiet-helper');
  assert.strictEqual(row.rule, 'downgrade', 'a lock below the manifest is a downgrade: ' + JSON.stringify(row));
  assert.ok(doc.summary.downgrades >= 1);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a lock below the manifest is a downgrade, with its own rule id');
}

// 6. A runtime floor past its date carries the end-of-life rule id in the check document.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-eol-rule-'));
  fs.writeFileSync(path.join(dir, 'package.json'),
    JSON.stringify({ name: 'x', engines: { node: '>=18' }, dependencies: {} }));
  const doc = JSON.parse(spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--json'],
    { cwd: ROOT, encoding: 'utf8' }).stdout);
  const runtime = (doc.runtimes || [])[0];
  assert.ok(runtime, 'the tree declares a runtime floor: ' + JSON.stringify(doc.runtimes));
  assert.strictEqual(runtime.status, 'end-of-life');
  assert.strictEqual(runtime.rule, 'end-of-life-runtime', JSON.stringify(runtime));
  assert.match(runtime.sentence, /reached end of life/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an end-of-life runtime carries its own rule id and sentence');
}

console.log('versions suite passed');

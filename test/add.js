'use strict';
// 21.1.0: add <ecosystem> <name>. The common case is one name an agent is about to type,
// not a whole tree, so the verdict for a name has to be the verdict the scan would give
// for it. That is the first thing tested here: the same name, alone and inside a tree,
// gets the same verdict and the same rule.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const { validate } = require(path.join(ROOT, 'src', 'schema.js'));
const ADD_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'add.schema.json'), 'utf8'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-add-'));
const CACHE = path.join(dir, 'cache.json');
const now = Date.now();
const npm = (name, latest, versions, extra = {}) => ({ t: now, pinned: true,
  v: { status: 200, body: { name, latest, versions: versions || [latest], created: '2015-01-01T00:00:00Z', maintainers: ['x'], hasProjectUrls: true, ...extra } } });
const notFound = { t: now, pinned: true, v: { status: 404, body: null } };
fs.writeFileSync(CACHE, JSON.stringify({
  'npm:lodahs': notFound,
  'npm:expresss': notFound,
  'npm:lodash': npm('lodash', '4.18.1', ['4.18.1', '4.17.21']),
  'dl:lodash': { t: now, pinned: true, v: { status: 200, body: { weekly: 190552547 } } },
  'npm:express': npm('express', '5.0.0'),
  'dl:express': { t: now, pinned: true, v: { status: 200, body: { weekly: 40000000 } } },
  'npm:chalk': npm('chalk', '5.6.0'),
  'pypi:reqeusts': notFound,
  'pypi:requests': { t: now, pinned: true, v: { status: 200, body: { name: 'requests', latest: '2.34.2', versions: ['2.34.2'], firstUpload: '2011-02-14T00:00:00Z', summary: 'HTTP for Humans', fileCount: 2, hasProjectUrls: true } } },
  'cargo:serde': { t: now, pinned: true, v: { status: 200, body: { name: 'serde', downloads: 900000000, recent: 25000000, created: '2014-01-01T00:00:00Z', maxVersion: '1.0.219', versions: ['1.0.219'] } } },
  'cargo:serfee': notFound
}));
const offline = ['--offline', '--cache', CACHE];

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}
function tree(files) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-add-tree-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(made, name), body);
  return made;
}

// 1. A name alone and the same name in a tree get the same verdict and the same rule.
async function equality() {
  const made = tree({
    'package.json': JSON.stringify({ name: 'eq', version: '1.0.0', dependencies: {
      lodahs: '^1.0.0', expresss: '^1.0.0', lodash: '^4.17.0', express: '^5.0.0' } }, null, 2),
    // Unpinned on purpose: a pin is a question about a version, and add asks about a name.
    'requirements.txt': 'reqeusts\nrequests\n'
  });
  const scanned = JSON.parse(run(['check', made].concat(offline, ['--json'])).stdout);
  const seen = new Map();
  for (const result of scanned.packages) seen.set(result.ecosystem + ':' + result.name, result);
  const cases = [['npm', 'lodahs'], ['npm', 'expresss'], ['npm', 'lodash'], ['npm', 'express'],
    ['pypi', 'reqeusts'], ['pypi', 'requests']];
  for (const [eco, name] of cases) {
    const inTree = seen.get(eco + ':' + name);
    assert.ok(inTree, name + ' should be in the tree scan');
    const alone = run(['add', eco, name].concat(offline, ['--json']));
    const doc = JSON.parse(alone.stdout);
    assert.strictEqual(doc.verdict, inTree.verdict,
      name + ': alone is ' + doc.verdict + ', in a tree it is ' + inTree.verdict);
    assert.strictEqual(doc.rule, inTree.rule,
      name + ': alone is ' + doc.rule + ', in a tree it is ' + inTree.rule);
    assert.strictEqual(alone.status, doc.verdict === 'block' ? 1 : doc.verdict === 'unknown' ? 2 : 0,
      name + ': the exit code follows the verdict');
  }
  assert.strictEqual(seen.get('npm:lodahs').verdict, 'block', 'the tree blocks the typo');
  assert.strictEqual(seen.get('npm:lodash').verdict, 'ok', 'and clears the real name');
  console.log('  ok   a name alone gets the verdict and rule it gets inside a tree');
}

// 2. The document is the one the schema describes.
function documentShape() {
  const res = run(['add', 'npm', 'lodahs'].concat(offline, ['--json']));
  const doc = JSON.parse(res.stdout);
  const errors = validate(ADD_SCHEMA, doc);
  assert.deepStrictEqual(errors, [], 'add --json matches schema/add.schema.json: ' + errors.join('; '));
  assert.strictEqual(doc.schemaVersion, require(path.join(ROOT, 'test', 'schema-version.js')).SCHEMA_VERSION,
    'the document carries the schema version');
  assert.strictEqual(doc.verdict, 'block');
  assert.ok(doc.evidence.length > 0, 'the verdict carries evidence');
  assert.strictEqual(doc.fix.writes, 'lodash', 'and the fix names the package it meant');
  assert.strictEqual(doc.manifest.requested, false, 'nothing was asked to be written');
  assert.strictEqual(doc.manifest.wrote, false);
  console.log('  ok   add --json is the documented document');
}

// 3. Nothing is written unless --write says so, and what is written is one line.
function writes() {
  const made = tree({ 'package.json': '{\n  "name": "demo",\n  "version": "1.0.0",\n  "dependencies": {\n    "chalk": "^5.0.0"\n  }\n}\n' });
  const before = fs.readFileSync(path.join(made, 'package.json'), 'utf8');
  const dry = run(['add', 'npm', 'lodash'].concat(offline), made);
  assert.strictEqual(dry.status, 0, 'a clean name exits 0: ' + dry.stderr);
  assert.strictEqual(fs.readFileSync(path.join(made, 'package.json'), 'utf8'), before,
    'without --write the manifest is untouched');
  assert.match(dry.stdout, /manifest\s+not written \(--write does it\)/, 'and it says so: ' + dry.stdout);

  const written = run(['add', 'npm', 'lodash', '--write'].concat(offline), made);
  assert.strictEqual(written.status, 0, 'a written name exits 0: ' + written.stderr);
  const after = fs.readFileSync(path.join(made, 'package.json'), 'utf8');
  assert.match(written.stdout, /wrote "lodash": "\^4\.18\.1" to package\.json/, 'the version came from the registry: ' + written.stdout);
  assert.ok(after.includes('"lodash": "^4.18.1"'), 'the entry is in the manifest');
  assert.ok(after.includes('"chalk": "^5.0.0"'), 'the entry that was there is still there');
  assert.strictEqual(JSON.parse(after).name, 'demo', 'and the rest of the document is intact');
  // One line added, nothing else moved: the diff a person reads is the entry.
  assert.strictEqual(after.split('\n').length, before.split('\n').length + 1, 'exactly one line was added');

  const again = run(['add', 'npm', 'lodash', '--write'].concat(offline), made);
  assert.strictEqual(again.status, 0);
  assert.match(again.stdout, /already names lodash, nothing written/, 'adding it twice writes it once: ' + again.stdout);
  assert.strictEqual(fs.readFileSync(path.join(made, 'package.json'), 'utf8'), after, 'and the file does not move');
  console.log('  ok   --write is the only thing that writes, and it adds one line');
}

// 4. A blocked name is never written, whatever --write says.
function refusesToWrite() {
  const made = tree({ 'package.json': '{\n  "dependencies": {\n    "chalk": "^5.0.0"\n  }\n}\n' });
  const before = fs.readFileSync(path.join(made, 'package.json'), 'utf8');
  const res = run(['add', 'npm', 'lodahs', '--write'].concat(offline), made);
  assert.strictEqual(res.status, 1, 'a blocked name exits 1: ' + res.stdout + res.stderr);
  assert.strictEqual(fs.readFileSync(path.join(made, 'package.json'), 'utf8'), before, 'and the manifest is untouched');
  assert.match(res.stdout, /not written: a blocked name is not added/, 'with the reason: ' + res.stdout);
  console.log('  ok   a blocked name is judged and not written');
}

// 5. The other two manifests: a requirements line and a Cargo table.
function otherManifests() {
  const made = tree({ 'requirements.txt': 'flask\n' });
  const py = run(['add', 'pypi', 'requests', '--write'].concat(offline), made);
  assert.strictEqual(py.status, 0, py.stderr);
  assert.strictEqual(fs.readFileSync(path.join(made, 'requirements.txt'), 'utf8'), 'flask\nrequests==2.34.2\n',
    'the requirements line carries the version PyPI publishes: ' + py.stdout);

  const crate = tree({ 'Cargo.toml': '[package]\nname = "demo"\nversion = "0.1.0"\n\n[dependencies]\nanyhow = "1"\n' });
  const cargo = run(['add', 'cargo', 'serde', '--write'].concat(offline), crate);
  assert.strictEqual(cargo.status, 0, cargo.stderr);
  const toml = fs.readFileSync(path.join(crate, 'Cargo.toml'), 'utf8');
  assert.ok(toml.includes('[dependencies]\nserde = "1.0.219"\nanyhow = "1"'), 'the crate is under [dependencies]: ' + toml);

  // A crate with no Cargo.toml is not created: an invented manifest is not a crate.
  const empty = tree({ 'README.md': 'nothing here\n' });
  const noFile = run(['add', 'cargo', 'serde', '--write'].concat(offline), empty);
  assert.strictEqual(noFile.status, 0, 'the name is still judged: ' + noFile.stdout);
  assert.ok(!fs.existsSync(path.join(empty, 'Cargo.toml')), 'no Cargo.toml is invented');
  assert.match(noFile.stdout, /no Cargo\.toml here/, 'and it says why: ' + noFile.stdout);
  console.log('  ok   pypi and cargo are written where they belong, and a crate manifest is not invented');
}

// 6. The refusals: an ecosystem add does not write, and a missing argument.
function refusals() {
  const eco = run(['add', 'maven', 'org.apache:commons']);
  assert.strictEqual(eco.status, 2);
  assert.match(eco.stderr, /add writes \(npm, pypi, cargo\)/, 'it names what it can do: ' + eco.stderr);
  assert.match(eco.stderr, /slopwright check/, 'and what to run instead');
  const bare = run(['add', 'npm']);
  assert.strictEqual(bare.status, 2);
  assert.match(bare.stderr, /give an ecosystem and a name/);
  const shape = run(['add', 'npm', 'a b']);
  assert.strictEqual(shape.status, 2, 'a name with a space in it is not a name');
  console.log('  ok   the refusals name the way forward');
}

(async () => {
  await equality();
  documentShape();
  writes();
  refusesToWrite();
  otherManifests();
  refusals();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  add suite passed');
})().catch((err) => { console.error(err); process.exitCode = 1; });

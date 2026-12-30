'use strict';
// 2.4.0: a lockfile should hold exactly what the tree needs. A package nothing
// asks for is the shape of something put there by hand.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const AUDIT_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'audit.schema.json'), 'utf8'));

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-audit-'));
  for (const [name, body] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), typeof body === 'string' ? body : JSON.stringify(body, null, 2));
  }
  return dir;
}

// 1. A package nothing asks for is an orphan, with its lock line and where it
// would be fetched from.
{
  const res = run(['audit', 'fixtures/lockfile-dirty']);
  assert.strictEqual(res.status, 1, 'an orphan should exit 1: ' + res.stdout);
  assert.match(res.stdout, /ORPHAN\s+lodahs@0\.0\.1-security/);
  assert.match(res.stdout, /package-lock\.json:18/);
  assert.match(res.stdout, /registry\.npmjs\.org\/lodahs/);
  assert.match(res.stdout, /1 package\(s\) in the lock that nothing asks for/);
  console.log('  ok   an orphan is reported with its lock line and its source');
}

// 2. A transitive package is not an orphan: something does ask for it.
{
  const res = run(['audit', 'fixtures/parents']);
  assert.strictEqual(res.status, 0, 'a transitive package is not an orphan: ' + res.stdout);
  assert.match(res.stdout, /every package in the lock is reachable/);
  console.log('  ok   a transitive package is not reported as an orphan');
}

// 3. The JSON matches the schema it ships, and carries the same facts.
{
  const res = run(['audit', 'fixtures/lockfile-dirty', '--json']);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(doc.summary.orphans, 1);
  assert.strictEqual(doc.orphans[0].name, 'lodahs');
  assert.strictEqual(doc.lockfile, 'package-lock.json');
  for (const key of AUDIT_SCHEMA.required) assert.ok(key in doc, 'the JSON is missing ' + key);
  for (const key of Object.keys(doc)) assert.ok(AUDIT_SCHEMA.properties[key], 'unexpected key ' + key);
  console.log('  ok   the audit JSON carries the same facts and matches its schema');
}

// 4. A lock where everything is asked for exits 0, including a deep tree.
{
  const dir = project({
    'package-lock.json': {
      name: 'x', lockfileVersion: 3,
      packages: {
        '': { name: 'x', dependencies: { a: '^1.0.0' } },
        'node_modules/a': { version: '1.0.0', dependencies: { b: '^1.0.0' } },
        'node_modules/b': { version: '1.0.0' }
      }
    }
  });
  assert.strictEqual(run(['audit', dir]).status, 0);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a clean lock exits 0');
}

// 5. No lockfile is exit 2 with a reason, not a silent pass.
{
  const dir = project({ 'package.json': { name: 'x', dependencies: { express: '^5.0.0' } } });
  const res = run(['audit', dir]);
  assert.strictEqual(res.status, 2, 'no lockfile must exit 2');
  assert.match(res.stderr, /no package-lock\.json or npm-shrinkwrap\.json/);
  assert.strictEqual(run(['audit', 'no-such-folder']).status, 2);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   no lockfile, or no folder, exits 2 with a reason');
}

console.log('audit suite passed');

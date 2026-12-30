'use strict';
// 8.1.0: the version the tool reports, the version in package.json and the newest
// entry in the changelog are the same number. They drifted once - 8.0.0 shipped with
// package.json still saying 7.9.0 - and a release whose own --version disagrees with
// its name is a release nobody can pin.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const SCHEMA_VERSION = Number(/const SCHEMA_VERSION = (\d+);/.exec(fs.readFileSync(path.join(ROOT, 'src', 'cli.js'), 'utf8'))[1]);
const reported = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'slopwright.js'), '--version'], { encoding: 'utf8' }).stdout.trim();
assert.strictEqual(reported, pkg.version, '--version and package.json agree');

const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
const first = /^## (\d+\.\d+\.\d+)/m.exec(changelog);
assert.ok(first, 'the changelog has a version heading');
assert.strictEqual(first[1], pkg.version, 'the newest changelog entry is this version');

// The JSON documents carry the same version too.
const cache = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const res = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'slopwright.js'), 'check', 'fixtures/pins', '--offline', '--cache', cache, '--json'],
  { cwd: ROOT, encoding: 'utf8' });
const doc = JSON.parse(res.stdout);
assert.strictEqual(doc.version, pkg.version, 'check --json carries this version');
assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION, 'and the schema this version ships');

// The schema number lives in cli.js and in every schema file. One place drifting from the
// other is the same class of bug as a version that disagrees with its own name.
const schemaDir = path.join(ROOT, 'schema');
const numbers = new Set();
for (const file of fs.readdirSync(schemaDir).filter((f) => f.endsWith('.json'))) {
  const text = fs.readFileSync(path.join(schemaDir, file), 'utf8');
  for (const m of text.matchAll(/"const":\s*(\d+)/g)) numbers.add(Number(m[1]));
}
assert.ok(numbers.size > 0, 'the schemas pin a version number');
assert.deepStrictEqual([...numbers], [SCHEMA_VERSION], 'every schema pins the schema this version ships, not an older one');

console.log('version-consistency suite passed');

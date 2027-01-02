'use strict';
// 22.8.0: the same package at several versions in one tree is reported with the file that
// asked for each. Two versions of one package is the most common cause of a bug that only
// happens in one directory.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function tree(packages) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-drift-'));
  for (const [where, deps] of Object.entries(packages)) {
    const sub = path.join(dir, where);
    fs.mkdirSync(sub, { recursive: true });
    fs.writeFileSync(path.join(sub, 'package.json'), JSON.stringify({ name: where, dependencies: deps }, null, 2));
  }
  return dir;
}
function check(dir) {
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--json'], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(res.stdout);
}

// 1. Three versions of one name in three packages: all three files are named.
{
  const dir = tree({
    'packages/a': { 'left-pad': '1.0.0' },
    'packages/b': { 'left-pad': '1.1.0' },
    'packages/c': { 'left-pad': '2.0.0' }
  });
  const doc = check(dir);
  const found = doc.packages.find((p) => p.name === 'left-pad');
  assert.ok(found.drift, 'the package carries drift: ' + JSON.stringify(found));
  assert.strictEqual(found.drift.count, 3);
  const files = found.drift.versions.map((v) => v.file).sort();
  assert.deepStrictEqual(files, ['packages/a/package.json', 'packages/b/package.json', 'packages/c/package.json'],
    'every file that asked for a version is named: ' + JSON.stringify(found.drift));
  const versions = found.drift.versions.map((v) => v.version);
  assert.deepStrictEqual(versions, ['1.0.0', '1.1.0', '2.0.0'], 'in version order: ' + JSON.stringify(versions));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   three versions of one name name all three files');
}

// 2. The same version in several places is not drift, and a range-only record is not either.
{
  const same = tree({ 'packages/a': { 'left-pad': '1.0.0' }, 'packages/b': { 'left-pad': '1.0.0' } });
  const doc = check(same);
  assert.strictEqual(doc.packages.find((p) => p.name === 'left-pad').drift, undefined,
    'one version in two files is not drift');
  fs.rmSync(same, { recursive: true, force: true });
  const ranged = tree({ 'packages/a': { 'left-pad': '^1.0.0' } });
  assert.strictEqual(check(ranged).packages.find((p) => p.name === 'left-pad').drift, undefined,
    'a range names no version, so it cannot drift');
  fs.rmSync(ranged, { recursive: true, force: true });
  console.log('  ok   one version in several files, and a range, are not drift');
}

// 3. The text report names the versions and their files.
{
  const dir = tree({ 'packages/a': { 'left-pad': '1.0.0' }, 'packages/b': { 'left-pad': '2.0.0' } });
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(res.stdout, /drift:/, res.stdout);
  assert.match(res.stdout, /left-pad: 2 versions - 1\.0\.0 \(packages\/a\/package\.json\), 2\.0\.0 \(packages\/b\/package\.json\)/, res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the text report names every version and its file');
}

console.log('drift suite passed');

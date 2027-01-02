'use strict';
// 23.1.0: a fleet is a list of roots in a file, because the alternative is a list of paths in a
// shell script that nobody can review. A root may name the policy it runs under.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function fleetFile(body, extraFiles) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fleet-'));
  for (const [where, content] of Object.entries(extraFiles || {})) {
    const file = path.join(dir, where);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  const file = path.join(dir, '.slopwright-fleet.json');
  fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body, null, 2));
  return { dir, file };
}
const run = (file, extra) => spawnSync(process.execPath, [CLI, 'fleet', file].concat(extra || []),
  { cwd: ROOT, encoding: 'utf8' });

// 1. Five roots, two of which carry their own policy.
{
  const roots = ['apps/web', 'apps/api', 'libs/ui', 'libs/core', 'tools/cli'];
  const files = {};
  for (const r of roots) files[r + '/package.json'] = JSON.stringify({ name: r });
  files['apps/web/.slopwrightrc.json'] = JSON.stringify({ minAgeDays: 7 });
  files['libs/core/.slopwrightrc.json'] = JSON.stringify({ failOn: 'warn' });
  const { file } = fleetFile({ roots: [
    { path: 'apps/web', policy: 'apps/web/.slopwrightrc.json' },
    'apps/api',
    { path: 'libs/ui' },
    { path: 'libs/core', policy: 'libs/core/.slopwrightrc.json' },
    'tools/cli'
  ] }, files);
  const res = run(file);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /5 root\(s\), 2 with their own policy/, res.stdout);
  assert.match(res.stdout, /apps\/web\s+policy apps\/web\/\.slopwrightrc\.json/, res.stdout);
  assert.match(res.stdout, /apps\/api/, res.stdout);
  const doc = JSON.parse(run(file, ['--json']).stdout);
  assert.strictEqual(doc.roots.length, 5);
  assert.strictEqual(doc.roots.filter((r) => r.ownPolicy).length, 2);
  assert.ok(doc.roots.every((r) => r.exists), 'every root resolves to a directory that is there');
  console.log('  ok   five roots are read, and the two with their own policy say so');
}

// 2. A fleet-wide policy is the default for a root that names none.
{
  const { file } = fleetFile({ policy: 'policy.json', roots: ['apps/a', 'apps/b'] },
    { 'policy.json': JSON.stringify({ failOn: 'warn' }), 'apps/a/package.json': '{}', 'apps/b/package.json': '{}' });
  const doc = JSON.parse(run(file, ['--json']).stdout);
  assert.ok(doc.policy && doc.policy.endsWith('policy.json'));
  assert.ok(doc.roots.every((r) => r.policy && r.policy.endsWith('policy.json') && !r.ownPolicy),
    'each root inherits the fleet policy: ' + JSON.stringify(doc.roots));
  console.log('  ok   a root with no policy runs under the fleet policy');
}

// 3. A file that is not a fleet is refused with the reason, not read as an empty one.
{
  for (const [body, expected] of [
    ['not json', /is not JSON/],
    ['{}', /names no roots/],
    [JSON.stringify({ roots: [] }), /names no roots/],
    [JSON.stringify({ roots: [{ nope: true }] }), /has no "path"/],
    [JSON.stringify({ roots: ['a', 'a'] }), /named twice/]
  ]) {
    const { file } = fleetFile(body);
    const res = run(file);
    assert.strictEqual(res.status, 2, body + ' should be refused: ' + res.stdout);
    assert.match(res.stderr, expected, res.stderr);
  }
  const missing = run(path.join(os.tmpdir(), 'no-such-fleet.json'));
  assert.strictEqual(missing.status, 2);
  assert.match(missing.stderr, /cannot read/);
  console.log('  ok   a file that is not a fleet is refused with its reason');
}

// 4. A root that is not there is reported, and the exit code says so.
{
  const { file } = fleetFile({ roots: ['apps/here', 'apps/gone'] },
    { 'apps/here/package.json': '{}' });
  const res = run(file);
  assert.strictEqual(res.status, 2, res.stdout);
  assert.match(res.stdout, /apps\/gone\s+missing/, res.stdout);
  console.log('  ok   a missing root is named and the exit code says so');
}



// 5. 23.2.0: the fleet scan. One process, one verdict, a table per root - and the fleet is as
//    clean as its dirtiest root, not as clean as its best one.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fleetscan-'));
  const write = (where, body) => {
    const file = path.join(dir, where);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write('apps/a/package.json', JSON.stringify({ name: 'a', dependencies: { 'quiet-helper': '1.4.0' } }));
  write('apps/b/package.json', JSON.stringify({ name: 'b', dependencies: { 'quiet-helper': '1.4.0' } }));
  write('libs/c/package.json', JSON.stringify({ name: 'c', dependencies: { 'ghost-package': '1.0.0' } }));
  const answer = (name) => ({ t: Date.now(), pinned: true, v: { status: 200, body: {
    name, description: '', created: '2020-01-01T00:00:00Z', modified: '2026-12-01T00:00:00Z', latest: '1.4.0',
    latestPublished: '2026-12-01T00:00:00Z', maintainers: ['one'], versionCount: 1, versions: ['1.4.0'],
    distTags: { latest: '1.4.0' }, hasInstallScript: false, repository: true } } });
  write('cache.json', JSON.stringify({ version: 1, entries: {
    'npm:quiet-helper': answer('quiet-helper'),
    'npmv:quiet-helper@1.4.0': { t: Date.now(), pinned: true, v: { status: 200, body: { version: '1.4.0' } } }
  } }));
  write('.slopwright-fleet.json', JSON.stringify({ roots: ['apps/a', 'apps/b', 'libs/c'] }));
  const res = spawnSync(process.execPath, [CLI, 'fleet', path.join(dir, '.slopwright-fleet.json'), '--scan',
    '--cache', path.join(dir, 'cache.json'), '--offline'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(res.stdout, /slopwright {2}fleet {2}(BLOCK|OK|UNKNOWN)/, res.stdout);
  assert.match(res.stdout, /apps\/a/, res.stdout);
  assert.match(res.stdout, /libs\/c/, res.stdout);
  assert.match(res.stdout, /3 root\(s\), the fleet is/, res.stdout);
  const doc = JSON.parse(spawnSync(process.execPath, [CLI, 'fleet', path.join(dir, '.slopwright-fleet.json'),
    '--scan', '--cache', path.join(dir, 'cache.json'), '--offline', '--json'], { cwd: ROOT, encoding: 'utf8' }).stdout);
  assert.strictEqual(doc.roots.length, 3);
  // One root names a package nothing knows; the fleet is not "ok" because the other two are.
  assert.notStrictEqual(doc.verdict, 'ok', 'a fleet with an unanswerable root is not ok: ' + JSON.stringify(doc.verdict));
  assert.strictEqual(doc.verdict, doc.roots.map((r) => r.verdict).sort((a, b) => ['ok', 'warn', 'unknown', 'block'].indexOf(b) - ['ok', 'warn', 'unknown', 'block'].indexOf(a))[0],
    'the merged verdict is the worst root: ' + JSON.stringify(doc.roots));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   23.2.0: the fleet scan answers once, per root, with the worst root verdict');
}

console.log('fleet suite passed');

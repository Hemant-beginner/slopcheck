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

// 6. 23.4.0: one baseline across the fleet, where every entry names the root it was accepted in.
//    The same name accepted in one root must still block in the other.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fleetbase-'));
  const write = (where, body) => {
    const file = path.join(dir, where);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write('a/package.json', JSON.stringify({ name: 'a', dependencies: { 'ghost-package': '1.0.0' } }));
  write('b/package.json', JSON.stringify({ name: 'b', dependencies: { 'ghost-package': '1.0.0' } }));
  write('cache.json', JSON.stringify({ version: 1, entries: {
    'npm:ghost-package': { t: Date.now(), pinned: true, v: { status: 404, body: null } }
  } }));
  write('.slopwright-fleet.json', JSON.stringify({ roots: ['a', 'b'] }));
  const fleetFile = path.join(dir, '.slopwright-fleet.json');
  const runFleet = (extra) => spawnSync(process.execPath, [CLI, 'fleet', fleetFile, '--scan',
    '--cache', path.join(dir, 'cache.json'), '--offline'].concat(extra), { cwd: ROOT, encoding: 'utf8' });

  // Both roots block the same name.
  const first = JSON.parse(runFleet(['--json']).stdout);
  assert.strictEqual(first.verdict, 'block', JSON.stringify(first));
  assert.ok(first.roots.every((r) => r.counts.block === 1), JSON.stringify(first.roots));

  // Save one entry per (root, name).
  const base = path.join(dir, 'fleet-base.json');
  runFleet(['--save-baseline', base]);
  const saved = JSON.parse(fs.readFileSync(base, 'utf8'));
  assert.strictEqual(saved.entries.length, 2, JSON.stringify(saved.entries));
  assert.deepStrictEqual(saved.entries.map((e) => e.root).sort(), ['a', 'b']);
  assert.ok(saved.entries.every((e) => e.name === 'npm:ghost-package'), JSON.stringify(saved.entries));

  // Accept it in root a only: b must still block.
  fs.writeFileSync(base, JSON.stringify({ version: 'x', saved: '2027-01-02',
    entries: [{ root: 'a', name: 'npm:ghost-package', reason: null, until: null }] }));
  const second = JSON.parse(runFleet(['--baseline', base, '--json']).stdout);
  const a = second.roots.find((r) => r.path === 'a');
  const b = second.roots.find((r) => r.path === 'b');
  assert.strictEqual(a.counts.block, 0, 'root a accepted the name: ' + JSON.stringify(a));
  assert.strictEqual(b.counts.block, 1, 'root b still blocks it: ' + JSON.stringify(b));
  assert.strictEqual(second.verdict, 'block', 'the fleet is as clean as its dirtiest root');

  // An entry for a root the fleet does not name is reported, not ignored.
  fs.writeFileSync(base, JSON.stringify({ entries: [{ root: 'gone', name: 'npm:ghost-package' }] }));
  const third = runFleet(['--baseline', base, '--json']);
  assert.match(third.stderr, /which this fleet does not name/, third.stderr);

  // A baseline cannot be saved over a root nobody could scan.
  fs.rmSync(path.join(dir, 'b'), { recursive: true, force: true });
  const fourth = runFleet(['--save-baseline', path.join(dir, 'x.json')]);
  assert.strictEqual(fourth.status, 2, fourth.stdout + fourth.stderr);
  assert.match(fourth.stderr, /could not be scanned/, fourth.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   23.4.0: the fleet baseline names its root, and one root does not accept for another');
}

// 7. 23.5.0: a name used in three roots is reported once, with all three locations, and the
//    verdict is the worst of the three.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fleetreuse-'));
  const write = (where, body) => {
    const file = path.join(dir, where);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write('a/package.json', JSON.stringify({ name: 'a', dependencies: { 'quiet-helper': '1.4.0' } }));
  write('b/package.json', JSON.stringify({ name: 'b', dependencies: { 'quiet-helper': '1.4.0' } }));
  write('c/package.json', JSON.stringify({ name: 'c', dependencies: { 'ghost-package': '1.0.0' } }));
  write('cache.json', JSON.stringify({ version: 1, entries: {
    'npm:quiet-helper': { t: Date.now(), pinned: true, v: { status: 200, body: {
      name: 'quiet-helper', description: '', created: '2020-01-01T00:00:00Z', modified: '2026-12-01T00:00:00Z',
      latest: '1.4.0', latestPublished: '2026-12-01T00:00:00Z', maintainers: ['one'], versionCount: 1,
      versions: ['1.4.0'], distTags: { latest: '1.4.0' }, hasInstallScript: false, repository: true } } },
    'npmv:quiet-helper@1.4.0': { t: Date.now(), pinned: true, v: { status: 200, body: { version: '1.4.0' } } },
    'npm:ghost-package': { t: Date.now(), pinned: true, v: { status: 404, body: null } }
  } }));
  write('.slopwright-fleet.json', JSON.stringify({ roots: ['a', 'b', 'c'] }));
  const res = spawnSync(process.execPath, [CLI, 'fleet', path.join(dir, '.slopwright-fleet.json'), '--scan',
    '--cache', path.join(dir, 'cache.json'), '--offline'], { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(spawnSync(process.execPath, [CLI, 'fleet', path.join(dir, '.slopwright-fleet.json'),
    '--scan', '--cache', path.join(dir, 'cache.json'), '--offline', '--json'], { cwd: ROOT, encoding: 'utf8' }).stdout);
  const quiet = (doc.shared || []).find((row) => row.name === 'quiet-helper');
  assert.ok(quiet, 'the name two roots share is in the shared list: ' + JSON.stringify(doc.shared));
  assert.strictEqual(quiet.roots.length, 2, JSON.stringify(quiet));
  assert.deepStrictEqual(quiet.roots.map((r) => r.path).sort(), ['a', 'b']);
  assert.strictEqual(quiet.verdict, 'ok');
  // A name in one root only is not "shared".
  assert.ok(!(doc.shared || []).some((row) => row.name === 'ghost-package'),
    'a name in one root is not listed as shared: ' + JSON.stringify(doc.shared));
  assert.match(res.stdout, /across the fleet:/, res.stdout);
  assert.match(res.stdout, /quiet-helper\s+a \(ok\), b \(ok\)/, res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   23.5.0: a name in several roots is one line with every location');
}

// 8. The shared verdict is the worst of the roots: clean in two, blocked in the third.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fleetworst-'));
  const write = (where, body) => {
    const file = path.join(dir, where);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write('a/package.json', JSON.stringify({ name: 'a', dependencies: { 'quiet-helper': '1.4.0' } }));
  write('b/package.json', JSON.stringify({ name: 'b', dependencies: { 'quiet-helper': '1.4.0' } }));
  write('c/package.json', JSON.stringify({ name: 'c', dependencies: { 'quiet-helper': '1.4.0' } }));
  write('cache.json', JSON.stringify({ version: 1, entries: {
    'npm:quiet-helper': { t: Date.now(), pinned: true, v: { status: 200, body: {
      name: 'quiet-helper', description: '', created: '2020-01-01T00:00:00Z', modified: '2026-12-01T00:00:00Z',
      latest: '1.4.0', latestPublished: '2026-12-01T00:00:00Z', maintainers: ['one'], versionCount: 1,
      versions: ['1.4.0'], distTags: { latest: '1.4.0' }, hasInstallScript: false, repository: true } } },
    'npmv:quiet-helper@1.4.0': { t: Date.now(), pinned: true, v: { status: 200, body: { version: '1.4.0' } } }
  } }));
  write('.slopwright-fleet.json', JSON.stringify({ roots: ['a', 'b', 'c'] }));
  // Root c is scanned with a policy that blocks what the others only warn about, so the same
  // name comes out clean twice and blocked once.
  write('c/.slopwrightrc.json', JSON.stringify({ rules: { 'too-new': 'block' }, minAgeDays: 36500 }));
  const doc = JSON.parse(spawnSync(process.execPath, [CLI, 'fleet', path.join(dir, '.slopwright-fleet.json'),
    '--scan', '--cache', path.join(dir, 'cache.json'), '--offline', '--json'], { cwd: ROOT, encoding: 'utf8' }).stdout);
  const row = (doc.shared || []).find((r) => r.name === 'quiet-helper');
  assert.ok(row, JSON.stringify(doc.shared));
  const verdicts = row.roots.map((r) => r.verdict);
  assert.ok(verdicts.includes('block'), 'one root blocks it: ' + JSON.stringify(row));
  assert.ok(verdicts.includes('ok'), 'and another is clean: ' + JSON.stringify(row));
  assert.strictEqual(row.verdict, 'block', 'the shared verdict is the worst root: ' + JSON.stringify(row));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   23.5.0: the shared verdict is the worst of the three roots');
}

// 9. 23.6.0: a budget per root, and what was not reached said per root rather than for the
//    fleet. A shared budget lets one huge root starve the rest, and the report then blames the
//    wrong repository.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fleetbudget-'));
  const write = (where, body) => {
    const file = path.join(dir, where);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write('small/package.json', JSON.stringify({ name: 'small', dependencies: { 'ghost-one': '1.0.0', 'ghost-two': '1.0.0' } }));
  write('big/package.json', JSON.stringify({ name: 'big', dependencies: { 'quiet-helper': '1.4.0' } }));
  write('cache.json', JSON.stringify({ version: 1, entries: {
    'npm:quiet-helper': { t: Date.now(), pinned: true, v: { status: 200, body: {
      name: 'quiet-helper', description: '', created: '2020-01-01T00:00:00Z', modified: '2026-12-01T00:00:00Z',
      latest: '1.4.0', latestPublished: '2026-12-01T00:00:00Z', maintainers: ['one'], versionCount: 1,
      versions: ['1.4.0'], distTags: { latest: '1.4.0' }, hasInstallScript: false, repository: true } } },
    'npmv:quiet-helper@1.4.0': { t: Date.now(), pinned: true, v: { status: 200, body: { version: '1.4.0' } } }
  } }));
  // The small root caps itself at one name; the big one has no cap of its own.
  write('.slopwright-fleet.json', JSON.stringify({ roots: [{ path: 'small', maxNames: 1 }, 'big'] }));
  const res = spawnSync(process.execPath, [CLI, 'fleet', path.join(dir, '.slopwright-fleet.json'), '--scan',
    '--cache', path.join(dir, 'cache.json'), '--offline'], { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(spawnSync(process.execPath, [CLI, 'fleet', path.join(dir, '.slopwright-fleet.json'),
    '--scan', '--cache', path.join(dir, 'cache.json'), '--offline', '--json'], { cwd: ROOT, encoding: 'utf8' }).stdout);
  const small = doc.roots.find((r) => r.path === 'small');
  const big = doc.roots.find((r) => r.path === 'big');
  assert.strictEqual(small.verdict, 'unknown', 'a root that refused its own scan is not clean: ' + JSON.stringify(small));
  assert.strictEqual(big.counts.ok, 1, 'the other root still finished: ' + JSON.stringify(big));
  assert.match(res.stdout, /the scan did not run: its own budget or name cap refused it/, res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   23.6.0: a per-root cap stops that root only, and says so for that root');
}

// 10. 23.7.0: inheritance from the fleet policy down to a root, printed so a person can see the
//     settings each root actually runs with. Inheritance that cannot be printed is inheritance
//     nobody trusts.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fleetlint-'));
  const write = (where, body) => {
    const file = path.join(dir, where);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write('a/package.json', JSON.stringify({ name: 'a' }));
  write('b/package.json', JSON.stringify({ name: 'b' }));
  write('policy.json', JSON.stringify({ failOn: 'warn', minAgeDays: 7 }));
  write('b/.slopwrightrc.json', JSON.stringify({ minAgeDays: 0, rules: { 'too-new': 'off' } }));
  write('.slopwright-fleet.json', JSON.stringify({ policy: 'policy.json',
    roots: ['a', { path: 'b', policy: 'b/.slopwrightrc.json' }] }));
  const res = spawnSync(process.execPath, [CLI, 'policy', 'lint', '--fleet',
    path.join(dir, '.slopwright-fleet.json')], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  // Both layers, for both roots: what the fleet policy sets, and what the root override sets.
  assert.match(res.stdout, /minAgeDays 7, failOn warn/, 'the inherited settings are printed: ' + res.stdout);
  assert.match(res.stdout, /minAgeDays 0, failOn block.*rules too-new=off/, 'and the override wins in its root: ' + res.stdout);
  assert.match(res.stdout, /policy\.json \(no extends: one file\)/, res.stdout);
  assert.match(res.stdout, /b\/\.slopwrightrc\.json/, res.stdout);
  assert.match(res.stdout, /2 root\(s\), the fleet is consistent/, res.stdout);
  const doc = JSON.parse(spawnSync(process.execPath, [CLI, 'policy', 'lint', '--fleet',
    path.join(dir, '.slopwright-fleet.json'), '--json'], { cwd: ROOT, encoding: 'utf8' }).stdout);
  assert.strictEqual(doc.roots.length, 2);
  assert.ok(doc.roots.every((r) => r.checks.length), 'each root carries its checks');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   23.7.0: the fleet policy and the root override are both printed, per root');
}

// 11. 23.8.0: one monitor state per root and one digest. A monitor per repository is forty jobs
//     and forty emails; this is one run that names the roots with news and stays quiet otherwise.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fleetmonitor-'));
  const write = (where, body) => {
    const file = path.join(dir, where);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write('a/package.json', JSON.stringify({ name: 'a', dependencies: { 'ghost-package': '1.0.0' } }));
  write('b/package.json', JSON.stringify({ name: 'b' }));
  write('cache.json', JSON.stringify({ version: 1, entries: {
    'npm:ghost-package': { t: Date.now(), pinned: true, v: { status: 404, body: null } }
  } }));
  write('.slopwright-fleet.json', JSON.stringify({ roots: ['a', 'b'] }));
  const fleetFile = path.join(dir, '.slopwright-fleet.json');
  const runMonitor = (extra) => spawnSync(process.execPath, [CLI, 'fleet', fleetFile, '--scan', '--monitor',
    '--cache', path.join(dir, 'cache.json'), '--offline'].concat(extra || []), { cwd: ROOT, encoding: 'utf8' });

  // First run: both roots' findings are new.
  const first = runMonitor();
  assert.strictEqual(first.status, 1, first.stdout + first.stderr);
  assert.match(first.stdout, /fleet digest/, first.stdout);
  assert.match(first.stdout, /a\s+1 new/, first.stdout);
  assert.strictEqual(fs.existsSync(path.join(dir, '.slopwright-fleet-state')), true, 'one state per root');

  // Second run: nothing new anywhere, so nothing is printed and the run passes.
  const second = runMonitor();
  assert.strictEqual(second.status, 0, 'a quiet digest passes: ' + second.stdout);
  assert.strictEqual(second.stdout, '', 'quiet means quiet: ' + JSON.stringify(second.stdout));

  // A new finding in one root names only that root.
  write('b/package.json', JSON.stringify({ name: 'b', dependencies: { 'ghost-package': '1.0.0' } }));
  const third = runMonitor();
  assert.strictEqual(third.status, 1, third.stdout);
  assert.match(third.stdout, /b\s+1 new/, third.stdout);
  assert.ok(!/\ba\s+1 new/.test(third.stdout), 'the root with nothing new is not in the digest: ' + third.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   23.8.0: one state per root, one digest, and quiet when nothing is new');
}

// 12. 23.9.0: the fleet index - every root, its verdict and the day it was checked, in a file
//     that can be committed. Regenerating it from the same inputs produces the same file, which
//     is what makes it reviewable in a diff.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fleetindex-'));
  const write = (where, body) => {
    const file = path.join(dir, where);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write('a/package.json', JSON.stringify({ name: 'a', dependencies: { 'ghost-package': '1.0.0' } }));
  write('b/package.json', JSON.stringify({ name: 'b' }));
  write('cache.json', JSON.stringify({ version: 1, entries: {
    'npm:ghost-package': { t: Date.now(), pinned: true, v: { status: 404, body: null } }
  } }));
  write('.slopwright-fleet.json', JSON.stringify({ roots: ['a', 'b'] }));
  const fleetFile = path.join(dir, '.slopwright-fleet.json');
  const index = path.join(dir, 'index.json');
  const writeIndex = () => spawnSync(process.execPath, [CLI, 'fleet', fleetFile, '--scan', '--index', index,
    '--cache', path.join(dir, 'cache.json'), '--offline'], { cwd: ROOT, encoding: 'utf8' });
  writeIndex();
  const first = JSON.parse(fs.readFileSync(index, 'utf8'));
  assert.strictEqual(first.roots.length, 2, JSON.stringify(first));
  assert.strictEqual(first.verdict, 'block');
  assert.ok(first.roots.every((r) => r.verdict && r.checkedAt && /^\d{4}-\d{2}-\d{2}T/.test(r.checkedAt)),
    'every root carries a verdict and the day it was checked: ' + JSON.stringify(first.roots));
  assert.strictEqual(first.roots.find((r) => r.path === 'a').counts.block, 1);
  // Regenerating from the same inputs gives the same estate, apart from when it was generated.
  writeIndex();
  const second = JSON.parse(fs.readFileSync(index, 'utf8'));
  const strip = (doc) => ({ ...doc, generated: null, roots: doc.roots.map((r) => ({ ...r, checkedAt: null })) });
  assert.deepStrictEqual(strip(second), strip(first), 'the index is reproducible from the same run');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   23.9.0: the index carries every root and regenerates identically');
}

console.log('fleet suite passed');

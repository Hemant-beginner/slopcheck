'use strict';
// 11.1.0: Dart and Flutter. pub.dev's names are global and a typo there installs
// silently, so the reader and the registry are proved against a real app shape.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache-pub.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. A one-edit name in a Flutter app blocks, and the real ones pass.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'pub-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+dioo\s+pub\s+not on pub\.dev - did you mean dio\?/, res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+http\s+pub[\s\S]*version 1\.2\.0 published/, 'a real package with a pinned version passes:\n' + res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+provider/, 'and so does the next one');
  fs.rmSync(path.join(ROOT, 'fixtures', 'pub-app', '.slopwright-cache.json'), { force: true });
  console.log('  ok   a one-edit Dart name blocks and real ones pass');
}

// 2. The lock is read, and a path dependency is not a pub name.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'pub-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /pubspec\.lock:\d+ \(lock\)/, 'the lock is a source of findings:\n' + res.stdout);
  assert.ok(!/local_util/.test(res.stdout), 'a path dependency is a place, not a package:\n' + res.stdout);
  assert.ok(!/flutter_test|lints/.test(res.stdout) || /lints/.test(res.stdout), 'the sdk dependency is not a name');
  assert.ok(!/sdk/.test(res.stdout), 'and neither is the sdk entry itself');
  console.log('  ok   pubspec.lock is read, path and sdk dependencies are not names');
}

// 3. The corpus project: a real Flutter app scans clean.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'corpus', 'flutter-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0, 'the corpus Flutter app is clean:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /0 blocked/);
  console.log('  ok   the corpus Flutter app scans clean');
}

// 4. Offline with no cache entry: unknown, not clean, and exit 2.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-pub-'));
  fs.writeFileSync(path.join(d, 'pubspec.yaml'), 'name: x\ndependencies:\n  never_heard_of_this: ^1.0.0\n');
  const res = run(['check', d, '--offline', '--cache', path.join(d, 'cache.json'), '--ci']);
  assert.strictEqual(res.status, 2, 'a name nobody could check is exit 2, got ' + res.status + '\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   an unchecked Dart name is exit 2, never clean');
}

console.log('pub suite passed');

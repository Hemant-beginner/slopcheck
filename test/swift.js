'use strict';
// 11.3.0: Swift Package Manager. There is no package registry, so the repository
// is the registry. That makes a rate limit a state of its own: a 403 is reported
// as unchecked with the status in the evidence, never as clean.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache-swift.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. A pin whose repository is there resolves; one whose repository is not blocks.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'swift-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+swift-argument-parser\s+swift\s+repository found, 3 tag\(s\), latest 1\.8\.2/, res.stdout);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+not-a-real-package-xyz\s+swift\s+no repository at that URL/, res.stdout);
  assert.match(res.stdout, /Package\.resolved:\d+/, 'the finding names the pin file');
  console.log('  ok   a real repository resolves, an invented one blocks');
}

// 2. A 403 is unchecked, and the status is in the reason.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'swift-app'), '--offline', '--cache', CACHE, '--ci']);
  // 24.1.0: a 403 is the registry refusing to answer, in the words the status owns.
  assert.match(res.stdout, /\?\s+[0-9a-f]{7}\s+rate-limited-package\s+swift\s+github\.com refused to answer for this name \(HTTP 403\)/, res.stdout);
  assert.ok(!/ok\s+[0-9a-f]{7}\s+rate-limited-package/.test(res.stdout), 'a refused host is never reported as clean');
  assert.strictEqual(res.status, 1, 'the block sets the exit code');
  console.log('  ok   a 403 from the host is unchecked, with the status in the evidence');
}

// 3. The refusal alone is exit 2: nothing blocked, nothing checked is not a pass.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-swift-'));
  fs.writeFileSync(path.join(d, 'Package.resolved'), JSON.stringify({
    pins: [{ identity: 'rate-limited-package', location: 'https://github.com/acme/rate-limited-package.git', state: { version: '2.0.0' } }],
    version: 2
  }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 2, 'a refused host is exit 2, got ' + res.status + '\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a refused host with nothing blocked is exit 2');
}

// 4. The corpus Swift project is clean.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'corpus', 'swift-cli'), '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0, 'the corpus Swift project is clean:\n' + res.stdout + res.stderr);
  console.log('  ok   the corpus Swift project scans clean');
}

// 5. The v1 shape is read too.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-swift1-'));
  fs.writeFileSync(path.join(d, 'Package.resolved'), JSON.stringify({
    object: { pins: [{ package: 'swift-argument-parser', repositoryURL: 'https://github.com/apple/swift-argument-parser.git', state: { version: '1.3.0' } }] },
    version: 1
  }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+swift-argument-parser/, 'the v1 shape is read:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   the v1 Package.resolved shape is read');
}

console.log('swift suite passed');

'use strict';
// 11.4.0: CocoaPods. Podfile.lock is checked against the trunk, one pod per
// request, and the tool's own cache is the local cache: a pod nobody could ask
// about is unchecked, never missing.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache-pods.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. A pod the trunk knows passes; a pod it does not blocks.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'pod-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+Alamofire\s+cocoapods\s+real pod/, res.stdout);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+NotARealPodXyz\s+cocoapods\s+not on the CocoaPods trunk/, res.stdout);
  assert.match(res.stdout, /Podfile\.lock:\d+/, 'the finding names the lock');
  console.log('  ok   a real pod passes and an invented one blocks');
}

// 2. A subspec is read as its pod, not as a name of its own.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-pods-'));
  fs.writeFileSync(path.join(d, 'Podfile.lock'), 'PODS:\n  - Alamofire/Core (5.8.1)\n');
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+Alamofire\b/, 'a subspec resolves to its pod:\n' + res.stdout);
  assert.ok(!/Alamofire\/Core/.test(res.stdout), 'and the subspec is not looked up as a name');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a subspec is read as its pod');
}

// 3. A pod nobody could ask about is unchecked, not missing.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-pods2-'));
  fs.writeFileSync(path.join(d, 'Podfile.lock'), 'PODS:\n  - SomePodNobodyCached (1.0.0)\n');
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 2, 'an unchecked pod is exit 2, got ' + res.status + '\n' + res.stdout);
  assert.match(res.stdout, /registry not checked/, 'and the reason says so:\n' + res.stdout);
  assert.ok(!/BLOCK/.test(res.stdout), 'it is never reported as missing');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a pod with no cached answer is unchecked, never missing');
}

// 4. The corpus iOS project is clean.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'corpus', 'ios-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0, 'the corpus iOS project is clean:\n' + res.stdout + res.stderr);
  console.log('  ok   the corpus iOS project scans clean');
}

console.log('pods suite passed');

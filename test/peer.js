'use strict';
// 10.4.0: a peer range is the one constraint that can make a correct name
// unusable. It is reported as unsatisfiable-peer, never as a typo, and only when
// a lock exists to say what the tree actually contains.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. A peer the locked tree does not contain blocks, and says why in its own words.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'peer'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+react-dom[\s\S]*required as a peer \(\^18\.0\.0\)[\s\S]*nothing in the locked tree provides it/, res.stdout);
  assert.ok(!/not on npm|did you mean/.test(res.stdout), 'the name is right, so it is not reported as a name problem:\n' + res.stdout);
  console.log('  ok   a peer the tree does not provide blocks as unsatisfiable-peer');
}

// 2. A peer the tree does contain is not a finding at all.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-peer-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({
    name: 'x', dependencies: { express: '^4.19.2' }, peerDependencies: { express: '^4.0.0' }
  }, null, 2));
  fs.writeFileSync(path.join(d, 'package-lock.json'), JSON.stringify({
    name: 'x', lockfileVersion: 3, packages: { '': { name: 'x' }, 'node_modules/express': { version: '4.19.2' } }
  }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.ok(!/unsatisfiable-peer|required as a peer/.test(res.stdout), 'a satisfied peer is silent:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a peer the tree provides is not reported');
}

// 3. No lock, no claim: a library's own peer list is not evidence about a tree.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-peer2-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({
    name: 'lib', peerDependencies: { 'react-dom': '^18.0.0' }
  }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.ok(!/required as a peer/.test(res.stdout), 'without a lock the tool does not guess:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   without a lock, nothing is claimed about peers');
}

console.log('peer suite passed');

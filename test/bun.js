'use strict';
// 10.6.0: bun's text lock is read; its binary lock is refused by name. An empty
// lock is the worst thing a reader can produce, because every name then reads as
// unverified and the report never says why.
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

// 1. bun.lock text: the entries are read as lock entries.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-bun-'));
  fs.writeFileSync(path.join(d, 'bun.lock'), [
    '{',
    '  "lockfileVersion": 1,',
    '  "packages": {',
    '    "express": ["express@4.19.2", "", {}, "sha512-x"],',
    '    "lodahs": ["lodahs@4.17.21", "", {}, "sha512-y"]',
    '  }',
    '}'
  ].join('\n'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: 'x', dependencies: { express: '^4.19.2' } }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1, 'a name in bun.lock is judged, so this run fails:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+lodahs[\s\S]*bun\.lock/, 'the finding comes from the lock:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   bun.lock is read as a lock, entry by entry');
}

// 2. bun.lockb binary: refused by name, exit 2, with the fix in the message.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-bunb-'));
  fs.writeFileSync(path.join(d, 'bun.lockb'), Buffer.from([0, 1, 2, 0, 255, 0, 3]));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: 'x', dependencies: { express: '^4.19.2' } }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 2, 'a lock nobody can read is exit 2, got ' + res.status + '\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /bun\.lockb is bun's binary lock format/, 'the message names the format:\n' + res.stderr);
  assert.match(res.stderr, /--save-text-lockfile/, 'and says what to do:\n' + res.stderr);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   bun.lockb is refused by name, exit 2, with the fix in the message');
}

console.log('bun suite passed');

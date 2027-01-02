'use strict';
// 11.2.0: Elixir and Hex. mix.lock is Erlang term syntax, so the reader takes a
// documented subset of it, classifies the sources it does not read, and refuses a
// lock it cannot recognise rather than reading it as empty.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache-hex.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. A mix.lock entry is read, a name that does not exist blocks, and a path
//    dependency is not a package.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'hex-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+plugg\s+hex\s+not on hex\.pm/, res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+plug\s+hex[\s\S]*version 1\.15\.3 published/, 'the hex entry is read with its version:\n' + res.stdout);
  assert.ok(!/local_dep/.test(res.stdout), 'a path dependency is a place:\n' + res.stdout);
  console.log('  ok   mix.lock is read, a missing name blocks, a path dependency is not a package');
}

// 2. mix.exs declarations are read too, including a test-only one.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'hex-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /mix\.exs:\d+/, 'the manifest is a source:\n' + res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+phoenix/, 'a declared dependency is judged');
  console.log('  ok   mix.exs declarations are read');
}

// 3. A lock the reader cannot recognise is refused, exit 2, and says why.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-hex-'));
  fs.writeFileSync(path.join(d, 'mix.lock'), '%{\n  "thing" => {:weird, "1.0.0"},\n}\n');
  fs.writeFileSync(path.join(d, 'mix.exs'), 'defmodule X do\n  defp deps, do: [{:plug, "~> 1.15"}]\nend\n');
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 2, 'an unreadable lock is exit 2, got ' + res.status + '\n' + res.stdout + res.stderr);
  assert.match(res.stderr, /mix\.lock has no entry this tool recognises/, res.stderr);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a mix.lock with no recognised entry is refused, exit 2');
}

// 4. The corpus Phoenix app is clean.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'corpus', 'phoenix-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0, 'the corpus Phoenix app is clean:\n' + res.stdout + res.stderr);
  console.log('  ok   the corpus Phoenix app scans clean');
}

console.log('hex suite passed');

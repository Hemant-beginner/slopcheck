'use strict';
// 14.3.2: the first run. Typing the tool's name with no arguments is a first run, not a
// mistake, and `slopwright demo` shows a real finding with nothing set up: the bundled
// app, the answers shipped with the tool, and no file written where the person is.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. No arguments: the three commands, and a clean exit.
{
  const res = run([]);
  assert.strictEqual(res.status, 0, 'a first run exits 0:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /slopwright check <path>/, 'it names check:\n' + res.stdout);
  assert.match(res.stdout, /slopwright explain <name>/, 'and explain:\n' + res.stdout);
  assert.match(res.stdout, /slopwright demo/, 'and demo:\n' + res.stdout);
  assert.match(res.stdout, /--help/, 'and says where the full list is:\n' + res.stdout);
  assert.ok(res.stdout.split('\n').length < 25, 'and it is orientation, not the help page:\n' + res.stdout);
}

// 2. --help is still the full list, and it is longer than the orientation.
{
  const help = run(['--help']);
  assert.strictEqual(help.status, 0, help.stderr);
  assert.ok(help.stdout.length > run([]).stdout.length * 3, 'the help page is the long one');
  assert.match(help.stdout, /--policy-bundle/, 'and carries the flags');
}

// 3. The demo, run from an empty directory, shows a real finding and exits 1.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-first-run-'));
  const res = run(['demo'], dir);
  assert.strictEqual(res.status, 1, 'the demo finds something, so it exits 1:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+lodahs/, 'a blocked name is shown:\n' + res.stdout);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+reqeusts/, 'from more than one ecosystem:\n' + res.stdout);
  assert.match(res.stdout, /no network/, 'and it says the answers are the shipped ones:\n' + res.stdout);
  assert.deepStrictEqual(fs.readdirSync(dir), [], 'and it writes nothing in the directory it was run from');
  fs.rmSync(dir, { recursive: true, force: true });
}

// 4. The demo does not depend on the working directory for its input either: the same
//    answer from two different places.
{
  const a = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-demo-a-'));
  const b = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-demo-b-'));
  const first = run(['demo'], a);
  const second = run(['demo'], b);
  const findings = (text) => text.split('\n').filter((line) => /^\s+(BLOCK|WARN|ok)\s/.test(line)).map((l) => l.trim());
  assert.deepStrictEqual(findings(first.stdout), findings(second.stdout), 'the same findings from two directories');
  fs.rmSync(a, { recursive: true, force: true });
  fs.rmSync(b, { recursive: true, force: true });
}

console.log('first-run suite passed');

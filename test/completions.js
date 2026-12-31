'use strict';
// 17.6.0: shell completions generated from the flag table. A hand-written completion file
// is a lie within two releases: it lists flags that were renamed and misses the ones that
// were added. These are built from the same tables the parser reads, and this test fails
// when the checked-in files are not what a fresh build produces.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { BOOLEAN, VALUED } = require('../src/cli.js');
const { build, COMMANDS } = require('../src/completions.js');
const { DIR } = require('../scripts/completions.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

// 1. The checked-in files are exactly what the tables produce now.
{
  const fresh = build({ BOOLEAN, VALUED });
  for (const [name, body] of Object.entries(fresh)) {
    const file = path.join(DIR, name);
    assert.ok(fs.existsSync(file), name + ' should be checked in; run node scripts/completions.js');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), body,
      name + ' is out of date: run node scripts/completions.js');
  }
  console.log('  ok   the checked-in completions are what the flag tables produce now');
}

// 2. Every flag the parser reads is offered, in every shell. This is the whole point: a
// new flag cannot be added to the parser and forgotten here.
{
  const all = Object.keys(BOOLEAN).concat(Object.keys(VALUED));
  const files = build({ BOOLEAN, VALUED });
  for (const [name, body] of Object.entries(files)) {
    for (const flag of all) {
      const short = flag.replace(/^--/, '');
      assert.ok(body.includes(flag) || body.includes(short), name + ' should offer ' + flag);
    }
    for (const command of COMMANDS) assert.ok(body.includes(command), name + ' should offer ' + command);
  }
  console.log('  ok   every flag and command the parser knows is offered in all three shells');
}

// 3. The command prints the same text as the file, so a shell can be set up from the tool.
{
  for (const [shell, name] of [['bash', 'slopwright.bash'], ['zsh', '_slopwright'], ['fish', 'slopwright.fish']]) {
    const res = spawnSync(process.execPath, [CLI, 'completions', shell], { cwd: ROOT, encoding: 'utf8' });
    assert.strictEqual(res.status, 0, res.stderr);
    assert.strictEqual(res.stdout, fs.readFileSync(path.join(DIR, name), 'utf8'), shell + ' should match its file');
  }
  const bad = spawnSync(process.execPath, [CLI, 'completions', 'powershell'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(bad.status, 2, 'an unknown shell is refused');
  assert.match(bad.stderr, /choose one of/, bad.stderr);
  console.log('  ok   the command prints what the file holds, and refuses a shell it does not write');
}

console.log('completions suite passed');

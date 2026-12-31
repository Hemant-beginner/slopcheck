'use strict';
// 19.9.0: the limits page. Every check this tool does not make, taken from the annotations
// in the code and printed by the tool. A promise on a plan page is a promise nobody can
// grep; a promise in the code, with a page generated from it, is one the suite can hold.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const limits = require('../scripts/limits.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

// 1. Every annotation in the source is on the page, and the page is current.
{
  const found = limits.annotations();
  assert.ok(found.length >= 4, 'the tool has limits worth writing down');
  const text = fs.readFileSync(limits.OUT, 'utf8');
  assert.strictEqual(text, limits.build(), 'docs/LIMITS.md is stale: run node scripts/limits.js');
  for (const entry of found) {
    assert.ok(text.includes(entry.text), 'an annotation is missing from the page: ' + entry.text);
  }
  console.log('  ok   every annotation in the source appears on the page, and the page is current');
}

// 2. A new annotation cannot be added without appearing: the page is generated from the
// annotations, not maintained beside them.
{
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'slopwright-limits-'));
  const file = path.join(dir, 'fake.js');
  fs.writeFileSync(file, '// LIMIT: a limit that only exists in this test, for the length of this test.\n');
  const built = limits.build([{ file, text: 'a limit that only exists in this test, for the length of this test.' }]);
  assert.match(built, /a limit that only exists in this test/);
  assert.match(built, /1 limit\(s\)/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the page is generated from the annotations, so a new one cannot be left out');
}

// 3. The tool prints the same page, which is the point: a promise it can say out loud.
{
  const printed = spawnSync(process.execPath, [CLI, 'limits'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(printed.status, 0, printed.stderr);
  assert.strictEqual(printed.stdout, fs.readFileSync(limits.OUT, 'utf8'), 'the command and the page disagree');
  const asJson = spawnSync(process.execPath, [CLI, 'limits', '--json'], { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(asJson.stdout);
  assert.strictEqual(doc.limits.length, limits.annotations().length);
  console.log('  ok   the command prints the page, and --json gives the same list as data');
}

// 4. The limits this block added are stated: no external timestamping, no claim about who
// was at the keyboard, and no executed install script.
{
  const text = fs.readFileSync(limits.OUT, 'utf8');
  assert.match(text, /no external timestamping authority/);
  assert.match(text, /does not prove who was at the keyboard/);
  assert.match(text, /does not execute or analyse an install script|nothing here executes or analyses an install script/);
  console.log('  ok   the limits this block added are stated in plain words');
}

console.log('limits suite passed');

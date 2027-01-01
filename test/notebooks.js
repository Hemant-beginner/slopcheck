'use strict';
// 20.3.0: notebooks. A large share of AI-written Python arrives in a .ipynb, where no
// manifest will ever mention the name. Code cells are read as Python, the cell index is
// carried so a finding reads file:cell:line, and outputs are not read at all.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The fixture's typo is found, in the cell it is written in.
{
  const doc = JSON.parse(run(['check', 'fixtures/notebook', '--offline', '--cache', CACHE, '--json']).stdout);
  const typo = doc.packages.find((pkg) => pkg.name === 'reqeusts');
  assert.ok(typo, 'the typo in the notebook is found');
  assert.strictEqual(typo.verdict, 'block');
  assert.strictEqual(typo.occurrences.length, 1, 'the typo appears once, not once per mention');
  assert.strictEqual(typo.occurrences[0].cell, 5, 'the finding carries the cell it is in');
  assert.strictEqual(typo.occurrences[0].line, 1);
  console.log('  ok   a typo in a notebook is found, with the cell it is in');
}

// 2. Outputs are not read: the same word printed by an earlier run is not a dependency.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-nb-'));
  const file = path.join(dir, 'out.ipynb');
  fs.writeFileSync(file, JSON.stringify({
    cells: [
      { cell_type: 'code', source: ["print('installed')\n"], outputs: [{ output_type: 'stream', text: ['reqeusts 2.31.0\n'] }] }
    ], nbformat: 4, nbformat_minor: 5
  }) + '\n');
  const doc = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json']).stdout);
  assert.deepStrictEqual(doc.packages, [], 'an output is not read as code');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an output is not read as code');
}

// 3. A markdown cell is prose, not code: a name mentioned in it is not an import.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-nb-md-'));
  const file = path.join(dir, 'doc.ipynb');
  fs.writeFileSync(file, JSON.stringify({
    cells: [{ cell_type: 'markdown', source: ['Run `pip install reqeusts` first.\n'] }], nbformat: 4, nbformat_minor: 5
  }) + '\n');
  const doc = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json']).stdout);
  assert.deepStrictEqual(doc.packages, [], 'a markdown cell is not Python');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a markdown cell is not read as Python');
}

// 4. The location a person reads is file:cell:line, because a line number alone points at
// nothing in a notebook.
{
  const out = run(['check', 'fixtures/notebook', '--offline', '--cache', CACHE, '--ci']).stdout;
  assert.match(out, /analysis\.ipynb:5:1/, out);
  console.log('  ok   the finding reads file:cell:line');
}

// 5. A notebook that is not JSON is skipped rather than crashing the scan.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-nb-bad-'));
  fs.writeFileSync(path.join(dir, 'broken.ipynb'), '{not json');
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'requests==2.31.0\n');
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--json']);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a notebook that is not JSON is skipped, not fatal');
}

console.log('notebooks suite passed');

'use strict';
// 15.7.0: the memory ceiling. Time had a guard; memory had a number nobody wrote
// down. This measures the process's own heap, records the budget in
// docs/PERFORMANCE.md, and fails when the budget is crossed - and the last check
// raises the window on purpose to prove the guard is not vacuous.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const { BUDGET, reading, overBudget } = require('../src/memory.js');
const NAMES = 5000;

// A lock with NAMES names, so the scan has real work and a real window.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-memory-'));
const names = [];
for (let i = 0; i < NAMES; i++) names.push('mem-pkg-' + i);
const packages = { '': { name: 'mem', dependencies: Object.fromEntries(names.map((n) => [n, '^1.0.0'])) } };
for (const name of names) packages['node_modules/' + name] = { version: '1.0.0' };
fs.writeFileSync(path.join(dir, 'package-lock.json'),
  JSON.stringify({ name: 'mem', lockfileVersion: 3, packages }));

function scan(jobs, cacheName) {
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, cacheName),
    '--ci', '--max-lock', '0', '--jobs', String(jobs)],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, SLOPWRIGHT_MEMORY_PROBE: '1' } });
  const line = res.stderr.split('\n').find((row) => /^memory: peak /.test(row));
  assert.ok(line, 'the run reports its own memory: ' + res.stderr);
  const measured = reading({
    heapPeak: Number((line.match(/peak ([\d.]+) MB/) || [])[1]) * 1048576,
    heapStart: Number((line.match(/baseline ([\d.]+) MB/) || [])[1]) * 1048576,
    names: Number((line.match(/over (\d+) name/) || [])[1]),
    window: Number((line.match(/window (\d+)/) || [])[1]),
    windowBytes: Number((line.match(/holding ([\d.]+) MB/) || [])[1]) * 1048576
  });
  return { res, measured, line, over: res.stderr.split('\n').filter((row) => /over budget/.test(row)) };
}

// 1. The default window stays inside the documented budget.
{
  const { res, measured, over } = scan(1, 'cache-default.json');
  assert.strictEqual(res.status, 2, 'offline names nobody could check is exit 2: ' + res.stdout);
  assert.strictEqual(measured.names, NAMES, 'every name was judged: ' + measured.names);
  assert.strictEqual(measured.window, 200, 'the default window is 200 names: ' + measured.window);
  assert.deepStrictEqual(overBudget(measured), [], 'the default window is inside the budget: ' + JSON.stringify(measured));
  assert.deepStrictEqual(over, [], 'and the run says nothing about a budget: ' + over.join(' '));
  assert.ok(measured.bytesPerName < BUDGET.bytesPerName,
    measured.bytesPerName + ' bytes per name is inside the ' + BUDGET.bytesPerName + ' ceiling');
  console.log('  ok   ' + NAMES + ' names: ' + measured.bytesPerName + ' bytes per name, ' +
    (measured.windowBytes / 1048576).toFixed(1) + ' MB in one window, inside the budget');
}

// 2. Raising the window on purpose crosses it, and the guard says so. A guard that
// cannot fail is a comment.
{
  const { measured, over } = scan(64, 'cache-wide.json');
  assert.strictEqual(measured.window, 6400, 'a wide window: ' + measured.window);
  assert.ok(measured.windowBytes > BUDGET.windowBytes,
    'a 6,400-name window holds ' + (measured.windowBytes / 1048576).toFixed(1) + ' MB, past the ceiling');
  const problems = overBudget(measured);
  assert.ok(problems.length > 0, 'so the guard fails it');
  assert.match(problems.join(' '), /past the 1\.0 MB ceiling/, 'and says which ceiling: ' + problems.join(' '));
  assert.ok(over.length > 0, 'and the run prints it: ' + over.join(' '));
  console.log('  ok   raising the window on purpose crosses the budget, and the guard fails it');
}

// 3. The budget is recorded, with its method, in the document that owns the numbers.
{
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'PERFORMANCE.md'), 'utf8');
  assert.match(doc, /## The memory budget/, 'the document has a memory budget section');
  assert.match(doc, /5,000/, 'and names the bytes-per-name ceiling');
  assert.match(doc, /SLOPWRIGHT_MEMORY_PROBE/, 'and says how to measure it yourself');
  assert.match(doc, /window/, 'and which number the window bounds');
  console.log('  ok   docs/PERFORMANCE.md records the memory budget and how to repeat it');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('memory-guard suite passed');

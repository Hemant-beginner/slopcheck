'use strict';
// 16.0.0: the scale proof. A hundred thousand names scanned inside the documented
// memory ceiling and the time budget, on the same harness the rest of the suite
// uses. The numbers are recorded in docs/PERFORMANCE.md; this is the guard.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const { BUDGET, reading, overBudget } = require('../src/memory.js');
const NAMES = 100000;
// Measured at 16.0.0: 71-85 s for 100,000 names, offline, streaming. The ceiling
// is generous on purpose: this guard catches a change in the shape of the work,
// not a slow machine.
const CEILING_MS = 240000;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-scale-'));
const names = [];
for (let i = 0; i < NAMES; i++) names.push('scale-pkg-' + i);
const packages = { '': { name: 'scale', dependencies: Object.fromEntries(names.map((n) => [n, '^1.0.0'])) } };
for (const name of names) packages['node_modules/' + name] = { version: '1.0.0' };
fs.writeFileSync(path.join(dir, 'package-lock.json'),
  JSON.stringify({ name: 'scale', lockfileVersion: 3, packages }));

const started = Date.now();
const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'),
  '--ci', '--max-lock', '0', '--max-names', String(NAMES), '--timeout', '240', '--json-stream'],
{ cwd: ROOT, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024,
  env: { ...process.env, SLOPWRIGHT_MEMORY_PROBE: '1' } });
const elapsed = Date.now() - started;

// 1. It finishes, inside the budget it was given, and says what it did.
assert.strictEqual(res.status, 2, 'names nobody could check is exit 2:\n' + res.stderr.slice(0, 2000));
assert.ok(elapsed < CEILING_MS, NAMES + ' names took ' + elapsed + ' ms, past the ' + CEILING_MS + ' ms ceiling');
assert.match(res.stdout, /"stream":true/, 'the run streamed its report');

// 2. Every name is in the report exactly once: a header, one document per package,
// and a summary. Nothing was silently dropped to make the number look good.
const lines = res.stdout.split('\n');
assert.strictEqual(lines[lines.length - 1], '', 'the stream ends with a newline');
const documents = lines.length - 1;
assert.strictEqual(documents, NAMES + 2, 'a header, ' + NAMES + ' packages and a summary: ' + documents);
const header = JSON.parse(lines[0]);
assert.strictEqual(header.stream, true, 'the first line says it is a stream');
const summary = JSON.parse(lines[lines.length - 2]);
assert.strictEqual(summary.summary.unknown, NAMES, 'every name is reported unchecked, not clean: ' +
  JSON.stringify(summary.summary));
assert.strictEqual(summary.summary.blocked, 0, 'and nothing is claimed about a name nobody asked about');

// 3. Inside the documented memory ceiling, measured from the process itself.
const line = res.stderr.split('\n').find((row) => /^memory: peak /.test(row));
assert.ok(line, 'the run reported its own memory: ' + res.stderr.slice(0, 800));
const measured = reading({
  heapPeak: Number((line.match(/peak ([\d.]+) MB/) || [])[1]) * 1048576,
  heapStart: Number((line.match(/baseline ([\d.]+) MB/) || [])[1]) * 1048576,
  names: Number((line.match(/over (\d+) name/) || [])[1]),
  window: Number((line.match(/window (\d+)/) || [])[1]),
  windowBytes: Number((line.match(/holding ([\d.]+) MB/) || [])[1]) * 1048576
});
assert.strictEqual(measured.names, NAMES, 'all ' + NAMES + ' names were judged: ' + measured.names);
assert.deepStrictEqual(overBudget(measured), [], 'inside the budget: ' + line);
assert.ok(measured.bytesPerName < BUDGET.bytesPerName, measured.bytesPerName + ' bytes per name');

// 4. The numbers are recorded, with the method, where the rest of them live.
const doc = fs.readFileSync(path.join(ROOT, 'docs', 'PERFORMANCE.md'), 'utf8');
assert.match(doc, /## At a hundred thousand names/, 'the document records the scale case');
assert.match(doc, /100,000/, 'and names the size');
assert.match(doc, /SLOPWRIGHT_MEMORY_PROBE/, 'and how it was measured');

fs.rmSync(dir, { recursive: true, force: true });
console.log('  ok   ' + NAMES + ' names in ' + Math.round(elapsed / 1000) + ' s, ' + measured.bytesPerName +
  ' bytes per name, ' + (measured.windowBytes / 1048576).toFixed(1) + ' MB in one window');
console.log('scale-proof suite passed');

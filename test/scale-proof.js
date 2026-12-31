'use strict';
// 16.0.0: the scale proof. A large tree scanned inside the documented memory
// ceiling and a time budget, on the same harness the rest of the suite uses.
//
// 16.2.2: the time is recorded, not gated. A wall-clock ceiling measures the
// runner: a slow CI box failed the proof while the product was unchanged, and a
// calibration on a smaller tree does not predict a larger one because the rate is
// not linear. What this guard asserts is what is true on any machine - the memory
// ceiling, an exact count, every name in the stream, and a run that completes. The
// time is printed and written down, so a person reading CI sees the number and can
// judge it, and the product is not failed for the box it ran on.
//
// The hundred-thousand-name proof is the documented one and it is opt-in, because
// it is the number docs/PERFORMANCE.md records and it is not something to run on
// every push: SLOPWRIGHT_SCALE_PROOF=full node test/scale-proof.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const { BUDGET, reading, overBudget } = require('../src/memory.js');

const FULL = process.env.SLOPWRIGHT_SCALE_PROOF === 'full';
const NAMES = FULL ? 100000 : 20000;


function lockfile(dir, count) {
  const where = path.join(dir, 'tree-' + count);
  fs.mkdirSync(where, { recursive: true });
  const names = [];
  for (let i = 0; i < count; i++) names.push('scale-pkg-' + i);
  const packages = { '': { name: 'scale', dependencies: Object.fromEntries(names.map((n) => [n, '^1.0.0'])) } };
  for (const name of names) packages['node_modules/' + name] = { version: '1.0.0' };
  fs.writeFileSync(path.join(where, 'package-lock.json'),
    JSON.stringify({ name: 'scale', lockfileVersion: 3, packages }));
  return where;
}

function scan(dir, count, cacheName) {
  const started = Date.now();
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(path.dirname(dir), cacheName),
    '--ci', '--max-lock', '0', '--max-names', String(count), '--json-stream'],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024,
    env: { ...process.env, SLOPWRIGHT_MEMORY_PROBE: '1' } });
  return { res, elapsed: Date.now() - started };
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-scale-'));

// 1. The proof. The time it takes is recorded and printed; it is not a gate.
const proof = scan(lockfile(dir, NAMES), NAMES, 'proof.json');
assert.strictEqual(proof.res.status, 2, 'names nobody could check is exit 2:\n' + proof.res.stderr.slice(0, 2000));
assert.match(proof.res.stdout, /"stream":true/, 'the run streamed its report');

// 3. Every name is in the report exactly once: a header, one document per package,
// and a summary. Nothing was silently dropped to make the number look good.
const lines = proof.res.stdout.split('\n');
assert.strictEqual(lines[lines.length - 1], '', 'the stream ends with a newline');
assert.strictEqual(lines.length - 1, NAMES + 2, 'a header, ' + NAMES + ' packages and a summary: ' + (lines.length - 1));
const header = JSON.parse(lines[0]);
assert.strictEqual(header.stream, true, 'the first line says it is a stream');
const summary = JSON.parse(lines[lines.length - 2]);
assert.strictEqual(summary.summary.unknown, NAMES, 'every name is reported unchecked, not clean: ' +
  JSON.stringify(summary.summary));
assert.strictEqual(summary.summary.blocked, 0, 'and nothing is claimed about a name nobody asked about');

// 4. Inside the documented memory ceiling, measured from the process itself.
const line = proof.res.stderr.split('\n').find((row) => /^memory: peak /.test(row));
assert.ok(line, 'the run reported its own memory: ' + proof.res.stderr.slice(0, 800));
const measured = reading({
  heapPeak: Number((line.match(/peak ([\d.]+) MB/) || [])[1]) * 1048576,
  heapStart: Number((line.match(/baseline ([\d.]+) MB/) || [])[1]) * 1048576,
  names: Number((line.match(/over (\d+) name/) || [])[1]),
  window: Number((line.match(/window (\d+)/) || [])[1]),
  windowBytes: Number((line.match(/holding ([\d.]+) MB/) || [])[1]) * 1048576
});
assert.strictEqual(measured.names, NAMES, 'all ' + NAMES + ' names were judged: ' + measured.names);
assert.deepStrictEqual(overBudget(measured), [], 'inside the budget: ' + line);

// 5. The numbers are recorded, with the method, where the rest of them live.
const doc = fs.readFileSync(path.join(ROOT, 'docs', 'PERFORMANCE.md'), 'utf8');
assert.match(doc, /## At a hundred thousand names/, 'the document records the scale case');
assert.match(doc, /100,000/, 'and names the size');
assert.match(doc, /SLOPWRIGHT_MEMORY_PROBE/, 'and how it was measured');
assert.match(doc, /SLOPWRIGHT_SCALE_PROOF/, 'and that the hundred-thousand-name run is opt-in');
assert.match(doc, /recorded, not gated/, 'and that the time is recorded rather than a gate');

fs.rmSync(dir, { recursive: true, force: true });
// The time is a recorded number, not a verdict: a slow machine is not a regression.
console.log('  ok   ' + NAMES + ' names in ' + Math.round(proof.elapsed / 1000) + ' s (' +
  (proof.elapsed / NAMES).toFixed(2) + ' ms per name), ' + measured.bytesPerName + ' bytes per name, ' +
  'every name in the stream' + (FULL ? ' - the hundred-thousand-name proof' : ''));
console.log('scale-proof suite passed');

'use strict';
// 16.0.0: the scale proof. A large tree scanned inside the documented memory
// ceiling and a time budget, on the same harness the rest of the suite uses.
//
// 16.2.1: the time ceiling is derived from a measured per-name rate on the machine
// that is running, not from a fixed number of minutes. A fixed wall-clock ceiling
// measures the runner: a slow CI box failed the proof while the product was
// unchanged. A rate-derived ceiling still catches a regression, because a change in
// the shape of the work moves the rate, and the same scan is calibrated and then
// measured on the same machine.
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
const CALIBRATION_NAMES = 2000;
// How far past the measured rate a run may land before it is a regression. Three
// times the calibration rate leaves room for a busy machine and for the larger
// tree's own fixed costs, and a quadratic loop is far past it.
const RATE_FACTOR = 3;
// A floor, so a very fast calibration cannot make the ceiling absurdly tight.
const FLOOR_MS = 30000;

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

// 1. Calibrate: what one name costs on this machine, right now, measured the same
// way the proof is measured.
const calibration = scan(lockfile(dir, CALIBRATION_NAMES), CALIBRATION_NAMES, 'calibration.json');
assert.strictEqual(calibration.res.status, 2, 'the calibration scan runs: ' + calibration.res.stderr.slice(0, 500));
const perNameMs = Math.max(0.05, calibration.elapsed / CALIBRATION_NAMES);
const ceiling = Math.max(FLOOR_MS, Math.round(perNameMs * NAMES * RATE_FACTOR));

// 2. The proof: the same shape of scan, on a tree this machine can do, inside a
// ceiling this machine's own rate allows.
const proof = scan(lockfile(dir, NAMES), NAMES, 'proof.json');
assert.strictEqual(proof.res.status, 2, 'names nobody could check is exit 2:\n' + proof.res.stderr.slice(0, 2000));
assert.ok(proof.elapsed < ceiling,
  NAMES + ' names took ' + proof.elapsed + ' ms, past the ' + ceiling + ' ms ceiling (' +
  perNameMs.toFixed(2) + ' ms per name at calibration, ' + RATE_FACTOR + 'x allowed)');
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

fs.rmSync(dir, { recursive: true, force: true });
console.log('  ok   ' + NAMES + ' names in ' + Math.round(proof.elapsed / 1000) + ' s (' +
  perNameMs.toFixed(2) + ' ms per name measured, ceiling ' + Math.round(ceiling / 1000) + ' s), ' +
  measured.bytesPerName + ' bytes per name' + (FULL ? ' - the hundred-thousand-name proof' : ''));
console.log('scale-proof suite passed');

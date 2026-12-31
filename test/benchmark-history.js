'use strict';
// 15.9.0: performance history. benchmark prints today; a printed number is
// forgotten by the next commit. --save writes it down, and --compare fails a case
// that regressed past a set percentage - and only that case.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args),
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 180000 });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-bench-history-'));
const baseline = path.join(dir, 'benchmark.json');

// 1. Saving writes the numbers down, with the version that took them.
{
  const res = run(['benchmark', '--runs', '1', '--save', baseline]);
  assert.strictEqual(res.status, 0, 'saving works: ' + res.stdout + res.stderr);
  assert.match(res.stderr, /wrote .*benchmark\.json/, 'and says where: ' + res.stderr);
  const doc = JSON.parse(fs.readFileSync(baseline, 'utf8'));
  assert.strictEqual(doc.version, 1, 'the file has a version');
  assert.ok(doc.at && /^\d{4}-\d{2}-\d{2}T/.test(doc.at), 'and the time it was taken: ' + doc.at);
  const cases = Object.keys(doc.cases);
  assert.strictEqual(cases.length, 3, 'one entry per case: ' + cases.join(', '));
  for (const name of cases) {
    assert.ok(doc.cases[name].ms > 0, 'each case carries its median: ' + name);
    assert.ok(doc.cases[name].rssMb > 0, 'and its peak memory: ' + name);
  }
  console.log('  ok   --save records every case, with the time it was taken');
}

// 2. Comparing against the same numbers passes: nothing moved, nothing fails.
{
  const res = run(['benchmark', '--runs', '1', '--compare', baseline]);
  assert.strictEqual(res.status, 0, 'a comparison against today passes: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /nothing regressed past 20%/, 'and says so: ' + res.stdout);
}

// 3. One case made slower than the baseline fails - that case alone, and by name.
{
  const doc = JSON.parse(fs.readFileSync(baseline, 'utf8'));
  const slowest = Object.keys(doc.cases).sort((a, b) => doc.cases[b].ms - doc.cases[a].ms)[0];
  // A baseline twice as fast as this machine: every run of that case looks slower.
  doc.cases[slowest].ms = Math.max(1, Math.round(doc.cases[slowest].ms / 4));
  fs.writeFileSync(baseline, JSON.stringify(doc, null, 2));

  const res = run(['benchmark', '--runs', '1', '--compare', baseline]);
  assert.strictEqual(res.status, 1, 'a regression fails the comparison: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /1 case\(s\) regressed past 20%/, 'and counts it: ' + res.stdout);
  const line = res.stdout.split('\n').find((row) => /REGRESSED past 20%/.test(row));
  assert.ok(line, 'naming the case that regressed:\n' + res.stdout);
  assert.ok(line.includes(slowest), 'and it is the case the baseline was lowered for: ' + line);
  const others = res.stdout.split('\n').filter((row) => /ms  was/.test(row) && !/REGRESSED/.test(row));
  assert.strictEqual(others.length, 2, 'the other two cases are reported without a failure: ' + others.join(' | '));

  // 4. The percentage is the caller's: a generous one passes the same numbers.
  const loose = run(['benchmark', '--runs', '1', '--compare', baseline, '--max-regression', '1000']);
  assert.strictEqual(loose.status, 0, 'a percentage that allows it passes: ' + loose.stdout);
  assert.match(loose.stdout, /nothing regressed past 1000%/, loose.stdout);
}

// 5. A missing baseline is a refusal, not a comparison against nothing.
{
  const missing = run(['benchmark', '--runs', '1', '--compare', path.join(dir, 'nope.json')]);
  assert.strictEqual(missing.status, 2, 'no baseline is exit 2: ' + missing.stdout + missing.stderr);
  assert.match(missing.stderr, /no baseline at .*run benchmark --save first/, missing.stderr);
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('benchmark-history suite passed');

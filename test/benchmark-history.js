'use strict';
// 15.9.0: performance history. benchmark prints today; a printed number is
// forgotten by the next commit. --save writes it down, and --compare names a case
// that regressed past a set percentage.
// 16.3.1: the test asserts the report, not the clock. Comparing a fresh run against a
// baseline taken a minute earlier on a busy machine made every case look slower, so a
// gate meant to catch a real change failed on load alone. The numbers are still
// printed and still compared; what the suite no longer does is fail because the runner
// was busy.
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

// 2. Comparing against a recorded baseline passes when the numbers are inside the
// allowance, and says so. The baseline is the one just taken with headroom added, so
// this asserts what --compare does with a file, not how fast this machine is today.
{
  const doc = JSON.parse(fs.readFileSync(baseline, 'utf8'));
  for (const name of Object.keys(doc.cases)) doc.cases[name].ms *= 100;
  fs.writeFileSync(baseline, JSON.stringify(doc, null, 2));

  const res = run(['benchmark', '--runs', '1', '--compare', baseline]);
  assert.strictEqual(res.status, 0, 'a comparison inside the allowance passes: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /nothing regressed past 20%/, 'and says so: ' + res.stdout);
  const rows = res.stdout.split('\n').filter((row) => /ms  was/.test(row));
  assert.strictEqual(rows.length, 3, 'one row per case in the baseline: ' + res.stdout);
}

// 3. One case made slower than its record fails - that case alone, and by name. The
// other two keep their headroom, so a busy machine cannot decide the answer.
{
  const doc = JSON.parse(fs.readFileSync(baseline, 'utf8'));
  const slowest = Object.keys(doc.cases).sort((a, b) => doc.cases[b].ms - doc.cases[a].ms)[0];
  // A record of a millisecond: slower than anything this machine can do, however slow
  // the run was. Dividing the recorded number instead would depend on that first run.
  doc.cases[slowest].ms = 1;
  fs.writeFileSync(baseline, JSON.stringify(doc, null, 2));

  const res = run(['benchmark', '--runs', '1', '--compare', baseline]);
  assert.strictEqual(res.status, 1, 'a comparison that finds a regression exits 1: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /1 case\(s\) regressed past 20%/, 'and counts it: ' + res.stdout);
  const line = res.stdout.split('\n').find((row) => /REGRESSED past 20%/.test(row));
  assert.ok(line, 'naming the case that regressed:\n' + res.stdout);
  assert.ok(line.includes(slowest), 'and it is the case the record was lowered for: ' + line);
  const others = res.stdout.split('\n').filter((row) => /ms  was/.test(row) && !/REGRESSED/.test(row));
  assert.strictEqual(others.length, 2, 'the other two cases are reported without a failure: ' + others.join(' | '));

  // 4. The percentage is the caller's, and it is the line the comparison draws:
  // checked on the comparison itself, so a slow machine cannot decide the answer.
  const { compare } = require('../src/benchmark.js');
  const rows2 = [{ case: 'a case', ms: 200, rssMb: 10 }];
  const doc2 = { cases: { 'a case': { ms: 100 } } };
  assert.strictEqual(compare(rows2, doc2, { maxRegressionPct: 150 }).failed.length, 0,
    'twice as slow passes a 150% allowance');
  assert.strictEqual(compare(rows2, doc2, { maxRegressionPct: 50 }).failed.length, 1,
    'and fails a 50% one');
  assert.strictEqual(compare(rows2, { cases: {} }, { maxRegressionPct: 1 }).rows[0].verdict, 'new',
    'a case the baseline never had is new, not a regression');
}

// 5. A missing baseline is a refusal, not a comparison against nothing.
{
  const missing = run(['benchmark', '--runs', '1', '--compare', path.join(dir, 'nope.json')]);
  assert.strictEqual(missing.status, 2, 'no baseline is exit 2: ' + missing.stdout + missing.stderr);
  assert.match(missing.stderr, /no baseline at .*run benchmark --save first/, missing.stderr);
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('benchmark-history suite passed');

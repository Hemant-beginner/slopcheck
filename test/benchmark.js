'use strict';
// 4.9.0: the envelope, measured again on this machine. A benchmark that printed a
// promise instead of a measurement would be worse than none.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { lockOf, timeOnce, render } = require('../src/benchmark.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

async function main() {
function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The lockfile it builds is a real lockfile the scanner reads.
{
  const text = lockOf(['express', 'lodahs']);
  const doc = JSON.parse(text);
  assert.deepStrictEqual(Object.keys(doc.packages).sort(), ['', 'node_modules/express', 'node_modules/lodahs']);
  assert.deepStrictEqual(doc.packages[''].dependencies, { express: '^1.0.0', lodahs: '^1.0.0' });
  assert.strictEqual(doc.lockfileVersion, 3);
  console.log('  ok   the generated lockfile is one the scanner can read');
}

// 2. A measurement is a measurement: it has a time and a memory figure, and it
//    runs the work it was given.
{
  let ran = 0;
  const one = await timeOnce(async () => { ran++; await new Promise((r) => setTimeout(r, 10)); });
  assert.strictEqual(ran, 1, 'the work ran exactly once');
  assert.ok(one.ms >= 5, 'the time includes the work: ' + one.ms);
  assert.ok(one.rssMb > 0, 'a memory figure was taken');
  console.log('  ok   a run is timed and its memory sampled');
}

// 3. The command prints a table with numbers, and the numbers are not invented.
{
  const res = run(['benchmark', '--runs', '1']);
  assert.strictEqual(res.status, 0, res.stderr);
  assert.match(res.stdout, /case\s+median\s+min\s+max\s+peak rss/);
  assert.match(res.stdout, /\d+ms\s+\d+ms\s+\d+ms\s+\d+ MB/);
  assert.match(res.stdout, /measured in this process/);
  assert.match(res.stdout, /docs\/PERFORMANCE\.md has the same cases measured end to end/);

  const json = JSON.parse(run(['benchmark', '--runs', '1', '--json']).stdout);
  assert.strictEqual(json.runs, 1);
  assert.strictEqual(json.cases.length, 3, 'the popular list, this repository, and the 10,000-name tree');
  for (const c of json.cases) {
    assert.ok(c.ms >= 0 && c.rssMb > 0, 'each case carries its own numbers');
    assert.strictEqual(c.runs.length, 1);
  }
  assert.ok(json.cases.some((c) => /10000 synthetic names/.test(c.case)), 'the large case is one of them');
  console.log('  ok   the command prints a table and the same numbers as JSON');
}

// 4. A run count nobody can honour is refused.
{
  for (const bad of ['0', '10', '2.5', 'many']) {
    const res = run(['benchmark', '--runs', bad]);
    assert.strictEqual(res.status, 2, '--runs ' + bad + ' is refused');
    assert.match(res.stderr, /--runs must be a whole number from 1 to 9/);
  }
  console.log('  ok   an impossible run count is refused');
}

// 5. The table says median, and the median is the middle of the runs it took.
{
  const rows = [{ case: 'x', ms: 20, rssMb: 70, runs: [{ ms: 30, rssMb: 70 }, { ms: 20, rssMb: 70 }, { ms: 10, rssMb: 70 }] }];
  const text = render(rows);
  assert.match(text, /x\s+20ms\s+10ms\s+30ms\s+70 MB/, 'median, min and max from the same runs');
  console.log('  ok   the table reports median, min and max from the runs it took');
}

}

main().then(() => console.log('benchmark suite passed')).catch((err) => { console.error(err); process.exit(1); });

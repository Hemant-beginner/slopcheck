'use strict';
// `slopwright benchmark`: the envelope docs/PERFORMANCE.md records, measured again
// on this machine, in this process. It says what it measures: the scan, not node
// starting up, so the numbers are lower than the ones in the doc - and it never
// claims a number it did not take.
const fs = require('fs');
const os = require('os');
const path = require('path');

function lockOf(names) {
  const packages = { '': { name: 'benchmark', dependencies: Object.fromEntries(names.map((n) => [n, '^1.0.0'])) } };
  for (const name of names) packages['node_modules/' + name] = { version: '1.0.0' };
  return JSON.stringify({ name: 'benchmark', lockfileVersion: 3, packages });
}

// One scan, timed, with the process's own peak RSS sampled while it runs.
async function timeOnce(fn) {
  const start = process.hrtime.bigint();
  let peak = process.memoryUsage().rss;
  const timer = setInterval(() => {
    const now = process.memoryUsage().rss;
    if (now > peak) peak = now;
  }, 5);
  timer.unref();
  try { await fn(); } finally { clearInterval(timer); }
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  const after = process.memoryUsage().rss;
  return { ms: Math.round(ms), rssMb: Math.round(Math.max(peak, after) / 1048576) };
}

function median(runs) {
  const sorted = [...runs].sort((a, b) => a.ms - b.ms);
  return sorted[Math.floor(sorted.length / 2)];
}

async function run({ runs = 3, root, check, data }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-bench-'));
  const results = [];

  // 1. Every name in the bundled popular list, offline, cold cache.
  const names = data.npmPopular.map((p) => p.name);
  const popularDir = path.join(dir, 'popular');
  fs.mkdirSync(popularDir, { recursive: true });
  fs.writeFileSync(path.join(popularDir, 'package-lock.json'), lockOf(names));
  const popularRuns = [];
  for (let i = 0; i < runs; i++) {
    const cache = path.join(dir, 'cache-' + i + '.json');
    popularRuns.push(await timeOnce(() => check(popularDir, { offline: true, cache, collect: true, jobs: 8, maxLock: 0 })));
  }
  results.push({ case: names.length + ' popular names, offline, cold cache', ...median(popularRuns), runs: popularRuns });

  // 2. This repository, offline, cold cache: the case a person runs by hand.
  const repoRuns = [];
  for (let i = 0; i < runs; i++) {
    const cache = path.join(dir, 'repo-cache-' + i + '.json');
    repoRuns.push(await timeOnce(() => check(root, { offline: true, cache, collect: true, jobs: 8, maxLock: 0 })));
  }
  results.push({ case: 'this repository, offline, cold cache', ...median(repoRuns), runs: repoRuns });

  // 3. A synthetic tree large enough to matter: 10,000 names the tool has never seen,
  //    so this measures the reader and the report path rather than the popular list. The
  //    lock-name cap is lifted for this case: otherwise the case would measure 400 names
  //    and call it 10,000.
  const bigNames = [];
  for (let i = 0; i < 10000; i++) bigNames.push('bench-pkg-' + i);
  const bigDir = path.join(dir, 'big');
  fs.mkdirSync(bigDir, { recursive: true });
  fs.writeFileSync(path.join(bigDir, 'package-lock.json'), lockOf(bigNames));
  const bigRuns = [];
  for (let i = 0; i < runs; i++) {
    const cache = path.join(dir, 'big-cache-' + i + '.json');
    bigRuns.push(await timeOnce(() => check(bigDir, { offline: true, cache, collect: true, jobs: 8, maxLock: 0 })));
  }
  results.push({ case: bigNames.length + ' synthetic names, offline, cold cache', ...median(bigRuns), runs: bigRuns });

  fs.rmSync(dir, { recursive: true, force: true });
  return results;
}

function render(rows) {
  const lines = [];
  lines.push('  case'.padEnd(46) + 'median   min    max    peak rss');
  for (const row of rows) {
    const times = row.runs.map((r) => r.ms).sort((a, b) => a - b);
    lines.push('  ' + row.case.padEnd(44) + String(row.ms).padStart(5) + 'ms ' +
      String(times[0]).padStart(5) + 'ms ' + String(times[times.length - 1]).padStart(5) + 'ms  ' +
      String(row.rssMb).padStart(6) + ' MB');
  }
  lines.push('');
  lines.push('  measured in this process, so node starting up is not in these numbers;');
  lines.push('  docs/PERFORMANCE.md has the same cases measured end to end from a shell.');
  return lines.join('\n') + '\n';
}

// 15.9.0: a printed number is forgotten by the next commit. --save writes the
// numbers down; --compare reads them back and fails a case that regressed past a
// set percentage. The percentage is on the median, because that is the number the
// table shows and the one a person trusts.
const DEFAULT_REGRESSION_PCT = 20;

function snapshot(rows, { version = null, at = null } = {}) {
  const cases = {};
  for (const row of rows) cases[row.case] = { ms: row.ms, rssMb: row.rssMb };
  return { version: 1, tool: version, at: at || new Date().toISOString(), cases };
}

function save(file, rows, { version = null } = {}) {
  fs.writeFileSync(file, JSON.stringify(snapshot(rows, { version }), null, 2) + '\n');
}

function load(file) {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (err) {
    if (err.code === 'ENOENT') return { error: 'no baseline at ' + file + ': run benchmark --save first' };
    return { error: 'cannot read the baseline at ' + file + ': ' + (err.code || 'bad JSON') };
  }
  if (!doc || typeof doc !== 'object' || !doc.cases || typeof doc.cases !== 'object') {
    return { error: 'cannot read the baseline at ' + file + ': it has no cases' };
  }
  return { doc };
}

// What moved, case by case. A case the baseline does not have is new, not a
// regression; a case that got faster is a change worth seeing and not a failure.
function compare(rows, doc, { maxRegressionPct = DEFAULT_REGRESSION_PCT } = {}) {
  const out = [];
  for (const row of rows) {
    const before = doc.cases[row.case];
    if (!before || typeof before.ms !== 'number' || !before.ms) {
      out.push({ case: row.case, before: null, now: row.ms, changePct: null, verdict: 'new' });
      continue;
    }
    const changePct = Math.round(((row.ms - before.ms) / before.ms) * 1000) / 10;
    const verdict = changePct > maxRegressionPct ? 'regressed' : 'ok';
    out.push({ case: row.case, before: before.ms, now: row.ms, changePct, verdict });
  }
  return { rows: out, failed: out.filter((row) => row.verdict === 'regressed'), maxRegressionPct };
}

function renderComparison(result, file) {
  const lines = [];
  lines.push('');
  lines.push('  against ' + file);
  for (const row of result.rows) {
    if (row.verdict === 'new') {
      lines.push('  ' + row.case.padEnd(44) + String(row.now).padStart(6) + 'ms  (no baseline for this case)');
      continue;
    }
    const sign = row.changePct > 0 ? '+' : '';
    lines.push('  ' + row.case.padEnd(44) + String(row.now).padStart(6) + 'ms  was ' +
      String(row.before).padStart(6) + 'ms  ' + sign + row.changePct + '%' +
      (row.verdict === 'regressed' ? '  REGRESSED past ' + result.maxRegressionPct + '%' : ''));
  }
  lines.push('');
  lines.push(result.failed.length
    ? '  ' + result.failed.length + ' case(s) regressed past ' + result.maxRegressionPct + '%'
    : '  nothing regressed past ' + result.maxRegressionPct + '%');
  return lines.join('\n') + '\n';
}

module.exports = { run, render, lockOf, timeOnce, save, load, compare, renderComparison, snapshot, DEFAULT_REGRESSION_PCT };

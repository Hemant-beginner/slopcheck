'use strict';
// 24.0.0: block 14's proof. The fleet is the corpus arranged as five roots, because a proof on a
// hand-made fixture proves the fixture. Three things are checked, and they are the three the
// block names: the merged verdict is the worst root's, removing that root changes the verdict, and
// the index matches the run.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CORPUS = path.join(ROOT, 'fixtures', 'corpus');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

const fleetRun = (file, extra) => spawnSync(process.execPath,
  [CLI, 'fleet', file, '--scan', '--offline', '--cache', CACHE].concat(extra || []),
  { cwd: ROOT, encoding: 'utf8' });

// Scan every corpus project once, so the five roots can be chosen from what is actually there
// rather than from what somebody assumed would be there.
function verdicts() {
  const dirs = fs.readdirSync(CORPUS).filter((d) => fs.statSync(path.join(CORPUS, d)).isDirectory());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-proof-scan-'));
  const file = path.join(dir, 'fleet.json');
  fs.writeFileSync(file, JSON.stringify({ roots: dirs.map((d) => path.join(CORPUS, d)) }));
  const doc = JSON.parse(fleetRun(file, ['--json']).stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  return { dirs, byPath: new Map(doc.roots.map((r) => [r.path, r.verdict])) };
}

const rank = { block: 3, warn: 2, unknown: 1, ok: 0 };
const worstOf = (verdicts) => verdicts.reduce((a, b) => (rank[b] > rank[a] ? b : a), verdicts[0]);

// Pick five roots: one whose verdict is the worst of the corpus and four that are clean, so that
// removing the worst root must change the merged verdict. If the corpus cannot supply that shape,
// say so loudly rather than proving something weaker.
function fiveRoots() {
  const { dirs, byPath } = verdicts();
  const rows = dirs.map((d) => ({ dir: d, path: path.join(CORPUS, d), verdict: byPath.get(path.join(CORPUS, d)) || 'unknown' }));
  const worst = worstOf(rows.map((r) => r.verdict));
  const bad = rows.find((r) => r.verdict === worst);
  // Four roots strictly better than the worst one, whatever they are: removing the worst then has
  // to move the verdict, which is what the block asks the proof to show.
  const better = rows.filter((r) => r !== bad && rank[r.verdict] < rank[worst]);
  assert.ok(bad, 'the corpus has a root with a verdict');
  assert.ok(better.length >= 4, 'the corpus has four roots better than the worst (' + worst + '): ' + JSON.stringify(rows));
  return [bad, ...better.slice(0, 4)];
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fleet-proof-'));
const roots = fiveRoots();
const fleetFile = path.join(tmp, '.slopwright-fleet.json');
const writeFleet = (list) => fs.writeFileSync(fleetFile, JSON.stringify({ roots: list.map((r) => r.path) }, null, 2));

// 1. The merged verdict is the worst root's - computed from the same document, not assumed.
{
  writeFleet(roots);
  const doc = JSON.parse(fleetRun(fleetFile, ['--json']).stdout);
  assert.strictEqual(doc.roots.length, 5, JSON.stringify(doc.roots));
  const perRoot = doc.roots.map((r) => r.verdict);
  assert.strictEqual(doc.verdict, worstOf(perRoot),
    'the fleet verdict is the worst root: ' + JSON.stringify(doc.roots));
  console.log('  ok   the merged verdict is the worst of the five corpus roots (' + doc.verdict + ')');
}

// 2. Removing the root that carries the merged verdict changes the verdict.
{
  const before = JSON.parse(fleetRun(fleetFile, ['--json']).stdout);
  const bad = before.roots.find((r) => r.verdict === before.verdict);
  assert.ok(bad, 'there is a root carrying the merged verdict');
  const rest = roots.filter((r) => r.path !== bad.path);
  writeFleet(rest);
  const after = JSON.parse(fleetRun(fleetFile, ['--json']).stdout);
  assert.strictEqual(after.roots.length, 4);
  assert.notStrictEqual(after.verdict, before.verdict,
    'removing ' + bad.path + ' changes the fleet verdict: ' + before.verdict + ' -> ' + after.verdict);
  assert.strictEqual(after.verdict, worstOf(after.roots.map((r) => r.verdict)),
    'and the new verdict is the worst of what is left');
  console.log('  ok   removing the worst root changes the verdict (' + before.verdict + ' -> ' + after.verdict + ')');
}

// 3. The index matches the run, root for root.
{
  writeFleet(roots);
  const index = path.join(tmp, 'index.json');
  fleetRun(fleetFile, ['--index', index]);
  const doc = JSON.parse(fleetRun(fleetFile, ['--json']).stdout);
  const written = JSON.parse(fs.readFileSync(index, 'utf8'));
  assert.strictEqual(written.roots.length, doc.roots.length, JSON.stringify(written.roots));
  assert.strictEqual(written.verdict, doc.verdict, 'the index carries the run verdict');
  for (const row of written.roots) {
    const ran = doc.roots.find((r) => r.path === row.path);
    assert.ok(ran, 'the index names a root the run scanned: ' + row.path);
    assert.strictEqual(row.verdict, ran.verdict, 'verdict matches for ' + row.path);
    assert.deepStrictEqual(row.counts, ran.counts, 'counts match for ' + row.path);
  }
  console.log('  ok   the index matches the run, root for root');
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log('  fleet-proof suite passed');

'use strict';
// 18.8.0: one history, many roots. A monorepo and a single repository can share one
// record because every entry says which root it was recorded for, and a query per root
// answers about that root rather than averaging two projects together.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-roots-'));
const file = path.join(dir, 'history.jsonl');
const app = path.join(dir, 'apps', 'web');
const lib = path.join(dir, 'packages', 'lib');
const entry = (root, at, blocked, runId) => ({ at, version: '18.8.0', runId, root,
  counts: { blocked, warned: 0, ok: 4, unknown: 0 }, findings: [] });
fs.writeFileSync(file, [
  entry(app, '2026-12-01T02:00:00.000Z', 1, 'aaaaaaaaaaaaaaa1'),
  entry(lib, '2026-12-02T02:00:00.000Z', 0, 'bbbbbbbbbbbbbbb2'),
  entry(app, '2026-12-03T02:00:00.000Z', 2, 'ccccccccccccccc3'),
  entry(lib, '2026-12-04T02:00:00.000Z', 1, 'ddddddddddddddd4')
].map((e) => JSON.stringify(e)).join('\n') + '\n');

// 1. Without a root, the file is the whole record: four runs, two roots.
{
  const res = run(['history', dir, '--history', file, '--json']);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.runs, 4);
  assert.strictEqual(doc.roots, 2, 'the answer says how many roots it covers');
  assert.strictEqual(doc.root, null);
  console.log('  ok   the whole file is four runs across two roots, and says so');
}

// 2. A query per root returns only that root's runs, in order.
{
  const web = JSON.parse(run(['history', dir, '--history', file, '--root', app, '--json']).stdout);
  assert.strictEqual(web.runs, 2);
  assert.strictEqual(web.roots, 1);
  assert.strictEqual(web.root, app);
  assert.deepStrictEqual(web.rows.map((row) => row.at), ['2026-12-01T02:00:00.000Z', '2026-12-03T02:00:00.000Z']);

  const libRes = JSON.parse(run(['history', dir, '--history', file, '--root', lib, '--json']).stdout);
  assert.strictEqual(libRes.runs, 2);
  assert.deepStrictEqual(libRes.rows.map((row) => row.at), ['2026-12-02T02:00:00.000Z', '2026-12-04T02:00:00.000Z']);
  // The two answers do not overlap: this is the whole point of the version.
  const overlap = web.rows.map((row) => row.at).filter((at) => libRes.rows.some((row) => row.at === at));
  assert.deepStrictEqual(overlap, []);
  console.log('  ok   a query per root returns only its own runs, and the two do not overlap');
}

// 3. A root with no runs is said plainly, not answered with an empty table.
{
  const res = run(['history', dir, '--history', file, '--root', path.join(dir, 'nothing-here')]);
  assert.notStrictEqual(res.status, 0);
  assert.match(res.stderr, /no recorded runs for/, res.stderr);
  console.log('  ok   a root with no runs is refused by name');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('history-roots suite passed');

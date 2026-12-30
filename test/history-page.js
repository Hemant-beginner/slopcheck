'use strict';
// 8.9.0: the history page. The record a scan appends to is only worth keeping if a
// person can read it later, so `slopwright history` reads that file and writes a page:
// every run, the change since the run above, and the names that appeared or went away.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { validate } = require('../src/schema.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'history.schema.json'), 'utf8'));

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}
function entry(at, version, counts, findings) {
  const e = { at, version, root: '/tmp/app', counts };
  if (findings) e.findings = findings;
  return e;
}
function history(lines) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-history-'));
  const file = path.join(dir, 'history.jsonl');
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return { dir, file };
}

const RUNS = [
  entry('2026-12-01T09:00:00.000Z', '7.9.0', { blocked: 2, warned: 1, ok: 120, unknown: 0 }, ['npm:lodahs', 'npm:reactt', 'npm:left-pad']),
  entry('2026-12-08T09:00:00.000Z', '7.9.0', { blocked: 1, warned: 2, ok: 121, unknown: 0 }, ['npm:reactt', 'npm:left-pad', 'npm:<script>alert(1)</script>']),
  entry('2026-12-15T09:00:00.000Z', '8.1.0', { blocked: 0, warned: 2, ok: 122, unknown: 3 }, ['npm:reactt', 'npm:left-pad', 'npm:<script>alert(1)</script>']),
  entry('2026-12-22T09:00:00.000Z', '8.9.0', { blocked: 0, warned: 1, ok: 124, unknown: 0 }, ['npm:left-pad'])
];

// 1. No record yet is not an empty page: there is nothing to read, and saying so is
//    the honest answer.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-history-none-'));
  const res = run(['history', '--history', path.join(dir, 'missing.jsonl'), '--html', path.join(dir, 'page.html')]);
  assert.strictEqual(res.status, 2, 'an empty history is exit 2');
  assert.match(res.stderr, /no recorded runs/);
  assert.ok(!fs.existsSync(path.join(dir, 'page.html')), 'and no page is written');
  console.log('  ok   an empty history is a refusal, not an empty page');
}

// 2. A line nobody can read stops the reading. Starting over would forget what the
//    team already knows.
{
  const { dir, file } = history(RUNS);
  fs.appendFileSync(file, '{not json\n');
  const res = run(['history', '--history', file, '--html', path.join(dir, 'page.html')]);
  assert.strictEqual(res.status, 2, 'a broken history line is exit 2');
  assert.match(res.stderr, /is not valid JSON/);
  console.log('  ok   a broken history line is a refusal, with the line number');
}

// 3. The page: the runs, the changes, and the names - escaped, because a package name
//    is not markup.
{
  const { dir, file } = history(RUNS);
  const page = path.join(dir, 'page.html');
  const res = run(['history', '--history', file, '--html', page]);
  assert.strictEqual(res.status, 0, res.stderr);
  const html = fs.readFileSync(page, 'utf8');
  assert.match(html, /4 recorded run\(s\)/, 'the page says how many runs it covers');
  assert.match(html, /2026-12-01 09:00:00/, 'and when they happened');
  assert.match(html, /8\.9\.0/, 'and which version made them');
  assert.strictEqual(html.indexOf('<script'), -1, 'no script tag survives, even from a package name');
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/, 'the name is shown, escaped');
  assert.match(html, /No name was added or removed\./, 'a run that changed nothing says so in one line');
  assert.match(html, /<code>npm:lodahs<\/code>/, 'a name that went away is named');
  console.log('  ok   the page shows the runs, the changes and the names, escaped');
}

// 4. An entry with no recorded names says that, instead of reporting "nothing new".
//    The difference is the whole point of a record.
{
  const { dir, file } = history([
    entry('2026-12-01T09:00:00.000Z', '7.9.0', { blocked: 1, warned: 0, ok: 10, unknown: 0 }),
    entry('2026-12-08T09:00:00.000Z', '7.9.0', { blocked: 1, warned: 0, ok: 10, unknown: 0 }, ['npm:lodahs'])
  ]);
  const page = path.join(dir, 'page.html');
  assert.strictEqual(run(['history', '--history', file, '--html', page]).status, 0);
  assert.match(fs.readFileSync(page, 'utf8'), /no names recorded for this run/);
  console.log('  ok   a run with no recorded names says so, rather than claiming no change');
}

// 5. --json is the same reading as data, and it matches its schema.
{
  const { file } = history(RUNS);
  const res = run(['history', '--history', file, '--json']);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(res.status, 0);
  assert.deepStrictEqual(validate(SCHEMA, doc), [], 'history --json matches schema/history.schema.json');
  assert.strictEqual(doc.runs, 4);
  assert.strictEqual(doc.changes.length, 3, 'three transitions between four runs');
  const first = doc.changes[0];
  assert.deepStrictEqual(first.added, ['npm:<script>alert(1)</script>'], 'what the second run added');
  assert.deepStrictEqual(first.resolved, ['npm:lodahs'], 'and what it settled');
  const last = doc.changes[2];
  assert.deepStrictEqual(last.added, [], 'the last run added nothing');
  assert.deepStrictEqual(last.resolved, ['npm:<script>alert(1)</script>', 'npm:reactt'], 'sorted, so the order does not depend on the file');
  console.log('  ok   history --json matches its schema, and the added and resolved names are right');
}

// 6. Without --html it prints the same table --trend prints, so the page and the
//    terminal never disagree about the numbers.
{
  const { file } = history(RUNS);
  const text = run(['history', '--history', file]);
  const trend = run(['check', 'fixtures/clean', '--offline', '--cache', path.join(ROOT, 'test', 'fixtures', 'cache.json'), '--trend', '20', '--history', file]);
  assert.strictEqual(text.status, 0, text.stderr);
  assert.match(text.stdout, /slopwright {2}trend/);
  assert.match(text.stdout, /4 run\(s\) from /);
  assert.strictEqual(trend.status, 0);
  const rowCount = (s) => s.split('\n').filter((l) => /^ {2}\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(l)).length;
  assert.strictEqual(rowCount(text.stdout), rowCount(trend.stdout), 'the same rows as --trend');
  console.log('  ok   the text reading and --trend print the same rows');
}

// 7. The page is the same page twice, apart from the line that says when it was made.
{
  const { dir, file } = history(RUNS);
  const a = path.join(dir, 'a.html');
  const b = path.join(dir, 'b.html');
  run(['history', '--history', file, '--html', a]);
  run(['history', '--history', file, '--html', b]);
  const strip = (html) => html.replace(/on \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/, 'on <when>');
  assert.strictEqual(strip(fs.readFileSync(a, 'utf8')), strip(fs.readFileSync(b, 'utf8')), 'the same input gives the same page');
  console.log('  ok   the same history renders the same page');
}

console.log('history-page suite passed');

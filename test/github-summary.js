'use strict';
// 4.6.0: a job summary for GitHub Actions. It goes where the runner puts it, it
// appends rather than overwrites, and a flag with nowhere to write is a failure.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { renderJobSummary } = require('../src/report.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-summary-'));

function run(args, env) {
  return spawnSync(process.execPath, [CLI].concat(args), {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...(env || {}) }
  });
}

// 1. The document itself: a heading, the table, the counts, and the caveats.
{
  const results = [
    { name: 'lodahs', ecosystem: 'npm', verdict: 'block', reason: 'not on npm | really', occurrences: [{ file: path.join(ROOT, 'package.json'), line: 7 }] }
  ];
  const summary = { blocked: 1, warned: 0, ok: 0, unknown: 2, scanned: 3, privateScoped: 1, sinceSkipped: 4, diffSkipped: 5, ignored: 0, skipped: 0 };
  const text = renderJobSummary({ results, summary, root: '/tmp/project', version: '9.9.9' });
  assert.match(text, /^## slopwright 9\.9\.9/);
  assert.match(text, /`\/tmp\/project`/);
  assert.match(text, /\| Package \| Registry \| Verdict \| Why \| Where \|/);
  assert.match(text, /not on npm \\\| really/, 'a pipe in a reason is escaped');
  assert.match(text, /2 name\(s\) could not be checked\. An unchecked name is not a clean one\./);
  assert.match(text, /1 name\(s\) in your private scopes, not checked\./);
  assert.match(text, /4 name\(s\) unchanged since the older lock, not re-checked\./);
  assert.match(text, /5 name\(s\) not added by this diff, not re-checked\./);
  console.log('  ok   the summary carries the table, the counts and the caveats');
}

// 2. A named file is written, and a second scan appends rather than overwrites.
{
  const file = path.join(dir, 'summary.md');
  const first = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--github-summary', file]);
  assert.strictEqual(first.status, 1, 'the fixture blocks');
  assert.ok(fs.existsSync(file), 'the file is written');
  assert.match(fs.readFileSync(file, 'utf8'), /^\#\# slopwright /);
  const second = run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--ci', '--github-summary', file]);
  assert.strictEqual(second.status, 0);
  const text = fs.readFileSync(file, 'utf8');
  assert.strictEqual((text.match(/^## slopwright /gm) || []).length, 2, 'both scans are in the file');
  assert.match(text, /fixtures\/before/);
  assert.match(text, /fixtures\/clean/);
  console.log('  ok   a named file gets both scans, appended in order');
}

// 3. With no file name it goes to $GITHUB_STEP_SUMMARY.
{
  const file = path.join(dir, 'env-summary.md');
  const res = run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--ci', '--github-summary'],
    { GITHUB_STEP_SUMMARY: file });
  assert.strictEqual(res.status, 0, res.stderr);
  assert.ok(fs.existsSync(file), 'the runner\'s file is used');
  assert.match(res.stdout, /wrote the job summary to /);
  console.log('  ok   the flag with no file name writes to $GITHUB_STEP_SUMMARY');
}

// 4. Asked for a summary with nowhere to put it: a failure, not a quiet no-op.
{
  const env = { ...process.env };
  delete env.GITHUB_STEP_SUMMARY;
  const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/clean', '--offline', '--cache', CACHE, '--ci', '--github-summary'],
    { cwd: ROOT, encoding: 'utf8', env });
  assert.strictEqual(res.status, 2, 'a summary that cannot be written is a failure');
  assert.match(res.stderr, /--github-summary needs GITHUB_STEP_SUMMARY to be set, or a file name/);
  console.log('  ok   a summary with nowhere to go exits 2');
}

// 5. The summary is a view of the scan, not a second one: it agrees with --json.
{
  const file = path.join(dir, 'agree.md');
  const json = path.join(dir, 'agree.json');
  run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--github-summary', file, '--json-file', json]);
  const doc = JSON.parse(fs.readFileSync(json, 'utf8'));
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.includes('**' + doc.summary.blocked + ' blocked, ' + doc.summary.warned + ' warned, ' +
    doc.summary.ok + ' ok, ' + doc.summary.unknown + ' unchecked**'), 'the counts match the JSON');
  console.log('  ok   the summary and the JSON report the same counts');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('github-summary suite passed');

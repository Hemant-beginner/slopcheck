'use strict';
// 15.1.0: streaming output. A large scan should not have to build the whole report
// document before it can say anything, so --json-stream writes one document per package
// as it is judged. The property that matters is that it is the same report: field for
// field, the stream says exactly what the assembled document says.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

const base = ['check', 'fixtures/before', '--offline', '--cache', CACHE];

// 1. The stream: a header, one line per package, a summary. Every line is a document.
{
  const res = run(base.concat(['--json-stream']));
  assert.strictEqual(res.status, 1, res.stderr);
  const lines = res.stdout.trim().split('\n').map((line) => JSON.parse(line));
  assert.strictEqual(lines[0].stream, true, 'the first line says it is a stream');
  assert.strictEqual(lines[0].schemaVersion, require('./schema-version.js').SCHEMA_VERSION, 'and carries the schema version');
  const summary = lines[lines.length - 1];
  assert.ok(summary.summary && typeof summary.summary.blocked === 'number', 'the last line is the summary');
  const packages = lines.slice(1, -1);
  assert.ok(packages.length >= 4, 'and the middle is one document per package: ' + packages.length);
  for (const pkg of packages) {
    assert.ok(pkg.name && pkg.ecosystem && pkg.verdict, 'each package document has the fields a finding has: ' + JSON.stringify(pkg));
  }
}

// 2. The stream equals the assembled document, field for field.
{
  const whole = JSON.parse(run(base.concat(['--json'])).stdout);
  const lines = run(base.concat(['--json-stream'])).stdout.trim().split('\n').map((line) => JSON.parse(line));
  // Two runs, so the only field that may differ is the time a bundled answer was read:
  // it is stamped with the clock of the run that read it. Everything else must match.
  const strip = (packages) => JSON.parse(JSON.stringify(packages, (key, value) => (key === 'fetchedAt' ? undefined : value)));
  const streamed = lines.slice(1, -1);
  assert.deepStrictEqual(strip(streamed), strip(whole.packages), 'the streamed packages are the assembled packages');
  assert.deepStrictEqual(lines[lines.length - 1].summary, whole.summary, 'and the summary is the summary');
  assert.strictEqual(lines[0].root, whole.root, 'and the header carries the same root');
}

// 2b. 16.0.1: under GitHub Actions the tool turns annotations on by itself. A
// machine format owns stdout, so the annotations go to stderr and every line on
// stdout still parses. This is the defect that made the repository's CI red on
// every version from 15.1.0.
{
  const gh = { ...process.env, GITHUB_ACTIONS: 'true' };
  const stream = spawnSync(process.execPath, [CLI].concat(base.concat(['--json-stream'])),
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: gh });
  assert.strictEqual(stream.status, 1, 'the fixture still blocks: ' + stream.stderr);
  for (const line of stream.stdout.trim().split('\n')) {
    assert.doesNotThrow(() => JSON.parse(line), 'every stdout line is a document under GITHUB_ACTIONS: ' + line.slice(0, 120));
  }
  assert.match(stream.stderr, /::error file=/, 'and the annotations are on stderr, where a log reads them');

  const whole = spawnSync(process.execPath, [CLI].concat(base.concat(['--json'])),
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: gh });
  assert.doesNotThrow(() => JSON.parse(whole.stdout), '--json parses as one document under GITHUB_ACTIONS');
  assert.match(whole.stderr, /::error file=/, 'with the annotations on stderr');

  // Asked for by hand, on a human report, they are still on stdout.
  const human = spawnSync(process.execPath, [CLI].concat(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--github-annotations']),
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GITHUB_ACTIONS: '' } });
  assert.match(human.stdout, /::error file=/, 'a human report carries its annotations on stdout: ' + human.stderr);
}

// 3. One output at a time: the stream is a machine format, so asking for two is a refusal.
{
  const res = run(base.concat(['--json-stream', '--json']));
  assert.strictEqual(res.status, 2, 'two machine outputs is a refusal:\n' + res.stdout + res.stderr);
}

console.log('json-stream suite passed');

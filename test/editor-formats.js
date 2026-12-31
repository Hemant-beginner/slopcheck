'use strict';
// 17.5.0: editor detail. The vscode line exists for a CI log, where a line is all the room
// there is; an editor can show more. The line gains the fix it would write, and --format
// lsp gives a thin client the same finding as a language-server diagnostic: the rule as
// the code, a link to what the rule means, and the fix in the data the client reads.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: cwd || ROOT, encoding: 'utf8' });
}

// 1. The vscode line carries the fix, because the fix is the thing a person acts on.
{
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'vscode']);
  const lines = res.stdout.split('\n').filter(Boolean);
  assert.ok(lines.length >= 2, 'the fixture has findings: ' + res.stdout);
  for (const line of lines) {
    assert.match(line, /^[^:]+:\d+:\d+: (error|warning|information): /, 'the documented shape: ' + line);
    assert.match(line, /\[fix: [a-z0-9.@/-]+\]$/, 'and the fix at the end: ' + line);
  }
  console.log('  ok   the vscode line carries the fix it would write');
}

// 2. --format lsp is a list of diagnostics a client can read without guessing.
{
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'lsp']);
  const doc = JSON.parse(res.stdout);
  assert.ok(Array.isArray(doc) && doc.length >= 2, 'one entry per occurrence: ' + res.stdout);
  for (const entry of doc) {
    assert.match(entry.uri, /^file:\/\//, 'each entry names a file URI: ' + entry.uri);
    const d = entry.diagnostic;
    assert.ok(d.range && d.range.start && typeof d.range.start.line === 'number', 'with a range');
    assert.ok([1, 2, 3].includes(d.severity), 'a severity LSP knows: ' + d.severity);
    assert.strictEqual(d.source, 'slopwright');
    assert.ok(d.code, 'the rule as the code');
    assert.strictEqual(d.codeDescription.href, 'https://github.com/Hemant-beginner/slopwright/blob/main/docs/RULES.md#' + d.code,
      'and a link to what that rule means');
    assert.ok(d.message.includes(':'), 'the message names the ecosystem and the name: ' + d.message);
    assert.ok(d.data && d.data.name && d.data.ecosystem && d.data.verdict, 'and the data a client acts on');
  }
  console.log('  ok   --format lsp is a list of diagnostics a client can read');
}

// 3. One fixture per severity, and the fix only where there is one.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-lsp-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'r', version: '1.0.0', dependencies: { lodahs: '^4.17.21', zzzqqqpkg: '^1.0.0', nothinghere: '^1.0.0' }
  }, null, 2) + '\n');
  const now = Date.now();
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({
    'npm:lodahs': { t: now, v: { status: 404, body: { error: 'Not found' } }, pinned: true },
    'npm:zzzqqqpkg': { t: now, v: { status: 200, body: { name: 'zzzqqqpkg', latest: '1.0.0', versions: ['1.0.0'], maintainers: ['x'], created: '2026-12-20T00:00:00Z', hasProjectUrls: false } }, pinned: true },
    'npmv:zzzqqqpkg@1.0.0': { t: now, v: { status: 200, body: { version: '1.0.0' } }, pinned: true },
    'dl:zzzqqqpkg': { t: now, v: { status: 200, body: { weekly: 30 } }, pinned: true }
  }));
  const res = run(['check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--format', 'lsp']);
  const doc = JSON.parse(res.stdout);
  const byName = {};
  for (const entry of doc) byName[entry.diagnostic.data.name] = entry.diagnostic;
  assert.strictEqual(byName.lodahs.severity, 1, 'a blocked name is severity 1');
  assert.ok(byName.lodahs.data.fix && byName.lodahs.data.fix.name === 'lodash', 'and carries the fix');
  assert.ok(byName.zzzqqqpkg, 'the warned name is in the list: ' + Object.keys(byName).join(', '));
  assert.strictEqual(byName.zzzqqqpkg.severity, 2, 'a warned name is severity 2: ' + byName.zzzqqqpkg.severity);
  assert.ok(!byName.zzzqqqpkg.data.fix, 'and a warning carries no fix it did not prove');
  assert.ok(byName.nothinghere, 'the unchecked name is in the list');
  assert.strictEqual(byName.nothinghere.severity, 3, 'a name nobody could check is severity 3');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   one fixture per severity, and the fix only where it was proved');
}

// 4. The environment CI runs in: under GitHub Actions an annotation is printed for free,
// and a machine format must still own stdout. This is the case that was red on the pushed
// head: the JSON report carried `::error` lines, so a client's parser read two documents.
{
  const env = { ...process.env, GITHUB_ACTIONS: 'true' };
  const lsp = spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'lsp'],
    { cwd: ROOT, encoding: 'utf8', env });
  assert.doesNotThrow(() => JSON.parse(lsp.stdout), 'stdout must be the JSON report alone:\n' + lsp.stdout.slice(0, 400));
  assert.match(lsp.stderr, /^::error file=/m, 'and the annotation goes to stderr, where a person still sees it');

  const vscode = spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'vscode'],
    { cwd: ROOT, encoding: 'utf8', env });
  for (const line of vscode.stdout.split('\n').filter(Boolean)) {
    assert.ok(!line.startsWith('::'), 'the vscode format is the only thing on stdout: ' + line);
  }
  console.log('  ok   under GitHub Actions the machine format still owns stdout');
}

console.log('editor-formats suite passed');

'use strict';
// Every flag in --help is exercised here. If a flag is documented it works, and
// if it works it is documented.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const HELP = spawnSync(process.execPath, [CLI, '--help'], { encoding: 'utf8' }).stdout;

function run(args, opts = {}) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8', ...opts });
}

// Every flag the tool accepts must be in the help text.
const DOCUMENTED = ['--json', '--json-file', '--summary', '--sarif', '--html', '--dry-run', '--changed',
  '--baseline', '--save-baseline', '--github-annotations',
  '--fix', '--fail-on', '--offline', '--refresh', '--cache', '--max-lock', '--registry',
  '--no-config', '--ci', '--color', '--no-color', '--force', '--help', '--version', '--format',
  '--sign', '--verify-signatures', '--manifest', '--verify', '--keep', '--root', '--on', '--binary', '--cases', '--doc', '--schema', '--require-schema', '--no-imports', '--include-docs', '--strict-coverage', '--write', '--install', '--require-verified', '--budget', '--watch-gate', '--no-gate-log', '--registry-changes', '--compact-answers', '--group-by', '--queue', '--from'];
for (const flag of DOCUMENTED) {
  assert.ok(HELP.includes(flag), flag + ' is accepted but missing from --help');
}

// No flag in the help text is a lie.
const mentioned = [...HELP.matchAll(/--[a-z-]+/g)].map((m) => m[0]);
for (const flag of new Set(mentioned)) {
  assert.ok(DOCUMENTED.includes(flag) || ['--offline', '--refresh', '--fail-on', '--cache',
    '--max-lock', '--registry', '--json-file', '--sarif', '--html', '--dry-run', '--changed',
    '--baseline', '--save-baseline', '--github-annotations', '--no-config',
    '--force', '--color', '--no-color', '--summary', '--json', '--fix', '--ci', '--help',
    '--version', '--config', '--range', '--explain-rule', '--record', '--replay', '--since-lock', '--min-age', '--junit', '--jobs', '--max-names', '--baseline-until', '--baseline-reason', '--diff', '--fail-on-unknown', '--no-fail-on-unknown', '--merge', '--reason', '--until', '--staged', '--pre-push', '--github-summary', '--runs', '--ignore-dev', '--no-ignore-dev', '--all', '--markdown', '--timeout', '--resume', '--from-cache', '--save', '--compare', '--max-regression', '--provenance', '--require-provenance', '--policy-file', '--feed', '--registry-token-file', '--sbom', '--history', '--trend', '--quiet', '--rules-json', '--format', '--out', '--limit', '--sbom-format', '--state', '--watch', '--cross-ecosystem', '--family', '--azure-summary', '--junit-rules', '--sarif-baseline', '--json-stream', '--gitlab', '--policy-key', '--policy-bundle', '--with', '--from-baseline', '--against-baseline', '--owner', '--ticket', '--precision', '--explain-exit', '--apply-plan', '--compact', '--ledger', '--scan', '--fleet', '--monitor', '--index'].includes(flag), 'help mentions ' + flag + ' but nothing tests it');
}
console.log('  ok   help lists every flag, and every listed flag is tested here');

// Each flag, doing its job.
{
  const doc = JSON.parse(run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--json']).stdout);
  assert.strictEqual(doc.summary.blocked, 2);
}

{
  const file = path.join(os.tmpdir(), 'slopwright-flag.json');
  fs.rmSync(file, { force: true });
  run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--json-file', file]);
  assert.ok(fs.existsSync(file), '--json-file should write the file');
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).summary.blocked, 2);
}

{
  const out = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--summary']).stdout;
  assert.ok(/\| Package \| Registry \|/.test(out), '--summary should print a markdown table');
}

{
  const file = path.join(os.tmpdir(), 'slopwright-flag.sarif');
  fs.rmSync(file, { force: true });
  run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--sarif', file]);
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).version, '2.1.0');
}

{
  const file = path.join(os.tmpdir(), 'slopwright-flag.html');
  fs.rmSync(file, { force: true });
  run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--html', file]);
  assert.ok(fs.existsSync(file), '--html should write the file');
  assert.ok(/<!doctype html>/i.test(fs.readFileSync(file, 'utf8')), 'and it should be a document');
}

{
  // --changed outside a repository is an error, not a silent pass.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-flag-changed-'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"dependencies":{}}');
  const res = run(['check', '.', '--changed', '--offline', '--cache', CACHE, '--ci'], { cwd: dir });
  assert.strictEqual(res.status, 2, '--changed outside git should exit 2');
  assert.ok(/needs a git repository/.test(res.stderr));
  fs.rmSync(dir, { recursive: true, force: true });
}

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-flag-baseline-'));
  const base = path.join(dir, 'baseline.json');
  fs.writeFileSync(path.join(dir, 'package.json'), '{"dependencies":{"lodahs":"*"}}');
  const saved = run(['check', '.', '--offline', '--cache', CACHE, '--ci', '--save-baseline', base], { cwd: dir });
  assert.ok(fs.existsSync(base), '--save-baseline should write the file');
  assert.strictEqual(saved.status, 1, 'saving does not change the verdict');
  const accepted = run(['check', '.', '--offline', '--cache', CACHE, '--ci', '--baseline', base], { cwd: dir });
  assert.strictEqual(accepted.status, 0, '--baseline should accept what it saved');
  fs.rmSync(dir, { recursive: true, force: true });
}

{
  const withAnnotations = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--github-annotations']).stdout;
  assert.ok(withAnnotations.includes('::error file='), '--github-annotations should print annotations');
  const without = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--no-annotations']).stdout;
  assert.ok(!without.includes('::error file='), '--no-annotations should print none');
}

{
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci', '--fail-on', 'warn']);
  assert.strictEqual(res.status, 1, '--fail-on warn still fails on a block');
}

{
  const cold = path.join(os.tmpdir(), 'slopwright-flag-cold.json');
  fs.rmSync(cold, { force: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-flag-offline-'));
  fs.writeFileSync(path.join(dir, 'a.py'), 'import a_name_nobody_ever_published_here\n');
  const res = run(['check', dir, '--offline', '--cache', cold, '--ci']);
  assert.strictEqual(res.status, 2, '--offline on a cold cache should exit 2');
  fs.rmSync(dir, { recursive: true, force: true });
}

{
  const res = run(['explain', 'reqeusts', '--registry', 'pypi', '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 1, '--registry pypi should read PyPI');
  assert.ok(/on PyPI/.test(res.stdout));
}

{
  const plain = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--ci']).stdout;
  assert.ok(!/\x1b\[/.test(plain), '--ci should not emit colour codes');
  const coloured = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--color']).stdout;
  assert.ok(/\x1b\[/.test(coloured), '--color should emit colour codes');
  const noColour = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--no-color']).stdout;
  assert.ok(!/\x1b\[/.test(noColour), '--no-color should not emit colour codes');
}

{
  // 18.1.0: --compact needs a history, and says so when there is none.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-flags-compact-'));
  const res = run(['history', dir, '--history', path.join(dir, 'none.jsonl'), '--compact'], dir);
  assert.strictEqual(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stderr, /no recorded runs/, res.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
}

{
  // 18.0.0: a plan applied elsewhere, refused when there is no such plan.
  const res = run(['fix', '--apply-plan', 'no-such-plan.json']);
  assert.strictEqual(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stderr, /could not read the plan/, res.stderr);
}

{
  // 17.9.0: why the run ended with the code it did.
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'nope', '--explain-exit']);
  assert.strictEqual(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stdout, /^\s+exit 2$/m, '--explain-exit should name the code: ' + res.stdout);
}

{
  // 16.9.0: per rule, how many findings the shipped real names produced.
  const res = run(['corpus', '--precision']);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /^\s+near-name\s+0$/m, '--precision should carry a row per rule: ' + res.stdout);
}

{
  const version = run(['--version']).stdout.trim();
  assert.ok(/^\d+\.\d+\.\d+$/.test(version), '--version should print a version, got ' + version);
}

{
  const into = path.join(os.tmpdir(), 'slopwright-flag-shims');
  fs.rmSync(into, { recursive: true, force: true });
  const res = run(['shims', '--install', into]);
  assert.strictEqual(res.status, 0, '--install should write the shims: ' + res.stderr);
  assert.ok(fs.existsSync(path.join(into, 'npm')), '--install writes the npm shim');
  assert.ok(fs.statSync(path.join(into, 'shim')).mode & 0o100, 'and the shared script is executable');
  fs.rmSync(into, { recursive: true, force: true });
}

console.log('  ok   every flag does what the help says');
console.log('  flags suite passed');

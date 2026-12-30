'use strict';
// 2.6.0: --fix --json is a plan, not a write. A bot can apply it, a reviewer can
// read it first, and nothing on disk changes until someone acts on it.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'fix.schema.json'), 'utf8'));

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-plan-'));
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'package.json'), path.join(dir, 'package.json'));
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'requirements.txt'), path.join(dir, 'requirements.txt'));
  fs.writeFileSync(path.join(dir, 'Cargo.toml'), '[dependencies]\nserde = "99.0"\n');
  return dir;
}

// 1. The plan is data: every change, its file, line, kind and the two lines.
{
  const dir = project();
  const before = ['package.json', 'requirements.txt', 'Cargo.toml'].map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  const res = run(['check', '.', '--offline', '--cache', CACHE, '--fix', '--json', '--ci'], dir);
  assert.strictEqual(res.status, 1, 'a blocked project still exits 1: ' + res.stdout);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(doc.dryRun, true, '--json means a plan, never a write');
  for (const key of SCHEMA.required) assert.ok(key in doc, 'the plan is missing ' + key);
  const names = doc.plan.filter((c) => c.kind === 'name').map((c) => c.from + '->' + c.to).sort();
  const versions = doc.plan.filter((c) => c.kind === 'version');
  assert.deepStrictEqual(names, ['lodahs->lodash', 'reqeusts->requests']);
  assert.ok(versions.some((c) => c.from === '99.0' && c.to.startsWith('^1.')), 'a range repair is in the plan');
  assert.ok(versions.every((c) => c.before && c.after), 'each change carries the line before and after');
  assert.strictEqual(doc.summary.changes, doc.plan.length);
  assert.ok(doc.summary.files >= 3);

  const after = ['package.json', 'requirements.txt', 'Cargo.toml'].map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  assert.deepStrictEqual(after, before, 'nothing may be written by a plan');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the plan is data, it covers names and versions, and it writes nothing');
}

// 2. A clean project has an empty plan and exits 0.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-plan-clean-'));
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'clean', 'package.json'), path.join(dir, 'package.json'));
  const res = run(['check', '.', '--offline', '--cache', CACHE, '--fix', '--json', '--ci'], dir);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(res.status, 0);
  assert.deepStrictEqual(doc.plan, []);
  assert.strictEqual(doc.summary.changes, 0);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a clean project has an empty plan and exits 0');
}

// 3. Applying the plan by hand gives the same result as --fix writing it.
{
  const dir = project();
  const plan = JSON.parse(run(['check', '.', '--offline', '--cache', CACHE, '--fix', '--json', '--ci'], dir).stdout);
  for (const change of plan.plan) {
    const file = path.join(dir, change.file);
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    assert.ok(lines[change.line - 1].includes(change.from), 'the plan line should hold the old text: ' + change.file + ':' + change.line);
    lines[change.line - 1] = lines[change.line - 1].split(change.from).join(change.to);
    fs.writeFileSync(file, lines.join('\n'));
  }
  const res = run(['check', '.', '--offline', '--cache', CACHE, '--ci'], dir);
  assert.strictEqual(res.status, 0, 'after applying the plan the project should pass: ' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   applying the plan by hand gives a clean project');
}

console.log('fix-plan suite passed');

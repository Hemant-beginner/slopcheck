'use strict';
// A baseline is how a project with existing problems adopts the tool: the names
// in the file are still reported, and no longer fail the build.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-baseline-'));
  fs.writeFileSync(path.join(dir, 'package.json'),
    JSON.stringify({ name: 'x', dependencies: { express: '^4', lodahs: '*' } }, null, 2));
  return dir;
}

// 1. Save a baseline, then the same problems no longer fail the run.
{
  const dir = project();
  const base = path.join(dir, 'slopwright-baseline.json');
  const blocked = run(['check', '.', '--offline', '--cache', CACHE, '--ci'], dir);
  assert.strictEqual(blocked.status, 1, 'without a baseline it should fail');

  const saved = run(['check', '.', '--offline', '--cache', CACHE, '--ci', '--save-baseline', base], dir);
  assert.strictEqual(saved.status, 1, 'saving a baseline does not change the verdict');
  const doc = JSON.parse(fs.readFileSync(base, 'utf8'));
  assert.deepStrictEqual(doc.names, ['npm:lodahs'], 'the baseline should list the blocked name');
  assert.ok(/baseline written/.test(saved.stdout), 'and say where it wrote it');

  const accepted = run(['check', '.', '--offline', '--cache', CACHE, '--ci', '--baseline', base], dir);
  assert.strictEqual(accepted.status, 0, 'with the baseline it should pass, got ' + accepted.status + ': ' + accepted.stdout);
  assert.ok(/ACCEPT\s+[0-9a-f]{7}\s+lodahs/.test(accepted.stdout), 'the accepted name should still be shown: ' + accepted.stdout);
  assert.ok(/1 name\(s\) accepted by the baseline/.test(accepted.stdout), 'and counted');
  assert.ok(/0 blocked/.test(accepted.stdout), 'and not counted as blocked');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a saved baseline turns a known problem into an accepted one');
}

// 2. A new problem still fails the build.
{
  const dir = project();
  const base = path.join(dir, 'slopwright-baseline.json');
  run(['check', '.', '--offline', '--cache', CACHE, '--ci', '--save-baseline', base], dir);
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'reqeusts==2.31.0\n');
  const res = run(['check', '.', '--offline', '--cache', CACHE, '--ci', '--baseline', base], dir);
  assert.strictEqual(res.status, 1, 'a name that is not in the baseline must still fail');
  assert.ok(/BLOCK\s+[0-9a-f]{7}\s+reqeusts/.test(res.stdout), 'and be reported as blocked');
  assert.ok(/ACCEPT\s+[0-9a-f]{7}\s+lodahs/.test(res.stdout), 'while the accepted one stays accepted');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a name that is not in the baseline still fails the build');
}

// 3. A baseline that cannot be read is an error, not a silent pass.
{
  const dir = project();
  const res = run(['check', '.', '--offline', '--cache', CACHE, '--ci', '--baseline', path.join(dir, 'nope.json')], dir);
  assert.strictEqual(res.status, 2, 'a missing baseline must exit 2, got ' + res.status);
  assert.ok(/cannot read the baseline/.test(res.stderr), 'and say why');
  fs.writeFileSync(path.join(dir, 'bad.json'), 'not json');
  const broken = run(['check', '.', '--offline', '--cache', CACHE, '--ci', '--baseline', path.join(dir, 'bad.json')], dir);
  assert.strictEqual(broken.status, 2, 'a broken baseline must exit 2');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a missing or broken baseline exits 2');
}

// 4. The JSON says which names were accepted.
{
  const dir = project();
  const base = path.join(dir, 'slopwright-baseline.json');
  run(['check', '.', '--offline', '--cache', CACHE, '--save-baseline', base], dir);
  const doc = JSON.parse(run(['check', '.', '--offline', '--cache', CACHE, '--json', '--baseline', base], dir).stdout);
  const lodahs = doc.packages.find((p) => p.name === 'lodahs');
  assert.strictEqual(lodahs.accepted, true);
  assert.strictEqual(doc.summary.accepted, 1);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the JSON marks accepted names');
}

console.log('  baseline suite passed');

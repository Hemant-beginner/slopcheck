'use strict';
// 2.3.0: SARIF carries what produced the verdict - the policy, the range, the
// parent - and a baseline-accepted finding is a suppression, not a deletion.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function project(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-sarif2-'));
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', 'package.json'), path.join(dir, 'package.json'));
  if (config) fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify(config, null, 2));
  return dir;
}

function sarif(dir, extra = []) {
  const out = path.join(dir, 'out.sarif');
  run(['check', dir, '--offline', '--cache', CACHE, '--sarif', out, '--ci'].concat(extra));
  return JSON.parse(fs.readFileSync(out, 'utf8'));
}

// 1. A blocked finding is an error, and carries the range when there is one.
{
  const dir = project();
  const doc = sarif(dir);
  const run_ = doc.runs[0];
  const lodahs = run_.results.find((r) => r.message.text.startsWith('lodahs:'));
  assert.strictEqual(lodahs.level, 'error');
  assert.strictEqual(lodahs.properties.ecosystem, 'npm');
  assert.ok(lodahs.locations[0].physicalLocation.region.startLine > 0);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a blocked finding is an error with its location');
}

// 2. A rule policy that lowers a block to a warning lowers the SARIF level too,
// and says which policy did it.
{
  const dir = project({ rules: { 'security-holding': 'warn' } });
  const doc = sarif(dir);
  const lodahs = doc.runs[0].results.find((r) => r.message.text.startsWith('lodahs:'));
  assert.strictEqual(lodahs.level, 'warning', 'the level follows the verdict, not the rule');
  assert.strictEqual(lodahs.properties.policy, 'warn');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a policy that lowers a block lowers the SARIF level and is recorded');
}

// 3. A finding the baseline accepted is a suppression, not a disappearance.
{
  const dir = project();
  const baseline = path.join(dir, 'baseline.json');
  run(['check', dir, '--offline', '--cache', CACHE, '--save-baseline', baseline, '--ci']);
  const doc = sarif(dir, ['--baseline', baseline]);
  const lodahs = doc.runs[0].results.find((r) => r.message.text.startsWith('lodahs:'));
  assert.ok(lodahs, 'an accepted finding must still be in the SARIF');
  assert.strictEqual(lodahs.suppressions[0].kind, 'external');
  assert.match(lodahs.suppressions[0].justification, /baseline/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a baseline-accepted finding is a suppression, not a deletion');
}

// 4. The parent travels too, so a transitive alert says what pulled it in.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-sarif3-'));
  for (const file of ['package.json', 'package-lock.json']) {
    fs.copyFileSync(path.join(ROOT, 'fixtures', 'parents', file), path.join(dir, file));
  }
  const doc = sarif(dir);
  const lodahs = doc.runs[0].results.find((r) => r.message.text.startsWith('lodahs:'));
  assert.strictEqual(lodahs.properties.via, 'express');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a transitive alert carries the dependency that pulled it in');
}

console.log('sarif-policy suite passed');

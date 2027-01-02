'use strict';
// 10.7.0: a dev dependency that is wrong is a different problem from one that
// ships. The kind travels with the finding, and the project can decide what a
// dev-only one is worth.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. The kind is in the report and in the JSON.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'kinds'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+expresss[\s\S]*\[devDependencies\]/, 'a dev finding says so:\n' + res.stdout);
  assert.match(res.stdout, /\[optionalDependencies\]/, 'and so does an optional one:\n' + res.stdout);
  assert.ok(!/\[dependencies\]/.test(res.stdout), 'a shipping dependency needs no tag:\n' + res.stdout);
  const json = run(['check', path.join(ROOT, 'fixtures', 'kinds'), '--offline', '--cache', CACHE, '--json']);
  const doc = JSON.parse(json.stdout);
  const expresss = doc.packages.find((p) => p.name === 'expresss');
  assert.deepStrictEqual(expresss.kinds, ['devDependencies'], 'the JSON carries the kind');
  assert.strictEqual(expresss.occurrences[0].kind, 'devDependencies', 'and so does the occurrence');
  console.log('  ok   the dependency kind is in the report and in the JSON');
}

// 2. The same name blocks in dependencies and only warns in devDependencies.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-kinds-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({
    name: 'x', dependencies: { lodahs: '^4.17.21' }, devDependencies: { expresss: '^4.18.2' }
  }, null, 2));
  fs.writeFileSync(path.join(d, '.slopwrightrc.json'), JSON.stringify({ dev: 'warn' }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+lodahs/, 'a shipping dependency still blocks:\n' + res.stdout);
  assert.match(res.stdout, /WARN\s+[0-9a-f]{7}\s+expresss[\s\S]*a dev dependency, so a warning by policy/, 'a dev one only warns:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   the same name blocks in dependencies and warns in devDependencies');
}

// 3. dev: off is a decision, and it says so rather than going quiet.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-kinds2-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({
    name: 'x', devDependencies: { expresss: '^4.18.2' }
  }, null, 2));
  fs.writeFileSync(path.join(d, '.slopwrightrc.json'), JSON.stringify({ dev: 'off' }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /ACCEPT\s+[0-9a-f]{7}\s+expresss[\s\S]*ignored by policy/, 'dev: off says it was a decision:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   dev: off is reported as a decision, not silence');
}

console.log('kinds suite passed');

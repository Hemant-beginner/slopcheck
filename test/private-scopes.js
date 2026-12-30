'use strict';
// 3.2.0: a scope the project owns is its own name space. Names inside it are
// never reported as typos and never looked up, and the count says so out loud.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const config = require('../src/config.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project(deps, rc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-scope-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', dependencies: deps }));
  if (rc !== null) fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), typeof rc === 'string' ? rc : JSON.stringify(rc));
  return dir;
}

function run(dir, extra) {
  return spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--ci'].concat(extra || []), { cwd: ROOT, encoding: 'utf8' });
}

// 1. Scope forms: "@acme" and "@acme/*" mean the same thing, case never matters.
{
  assert.deepStrictEqual([...config.scopesOf({ scopes: ['@acme', '@ACME/*'] })], ['@acme']);
  assert.strictEqual(config.scopeOfName('@acme/lodahs'), '@acme');
  assert.strictEqual(config.scopeOfName('lodahs'), null);
  assert.strictEqual(config.scopeOfName('@acme'), '@acme');
  console.log('  ok   a scope reads the same as "@acme", "@ACME" and "@acme/*"');
}

// 2. A name in a declared scope is not reported, and the run says how many.
{
  const dir = project({ '@acme/lodahs': '^1.0.0' }, { scopes: ['@acme'] });
  const res = run(dir);
  assert.strictEqual(res.status, 0, 'nothing to report: ' + res.stdout + res.stderr);
  assert.doesNotMatch(res.stdout, /lodahs/, 'a private name is not listed');
  assert.match(res.stdout, /1 name\(s\) in your private scopes, not checked/);
  const doc = JSON.parse(run(dir, ['--json']).stdout);
  assert.strictEqual(doc.summary.privateScoped, 1);
  assert.strictEqual(doc.packages.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a name in a private scope is skipped, counted and named');
}

// 3. Without the scope declared the same name is still checked, so the silence
//    is the config's doing and not a hole in the tool.
{
  const dir = project({ '@acme/lodahs': '^1.0.0' }, {});
  const res = run(dir);
  assert.notStrictEqual(res.status, 0, 'unchecked, not silently clean');
  assert.match(res.stdout, /@acme\/lodahs/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an undeclared scope is still checked');
}

// 4. A private scope silences only itself: a fake name beside it still blocks.
{
  const dir = project({ '@acme/lodahs': '^1.0.0', lodahs: '^1.0.0' }, { scopes: ['@ACME/*'] });
  const res = run(dir);
  assert.strictEqual(res.status, 1, 'the unscoped fake still blocks: ' + res.stdout);
  assert.match(res.stdout, /\blodahs\b/);
  assert.match(res.stdout, /1 name\(s\) in your private scopes/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a private scope silences only itself');
}

// 5. A scope that is not a scope is a config error, not a quiet pass.
{
  const bad = ['{"scopes":["acme"]}', '{"scopes":"@acme"}', '{"scopes":[42]}'];
  for (const rc of bad) {
    const dir = project({ express: '^5.0.0' }, rc);
    const res = run(dir);
    assert.strictEqual(res.status, 2, rc + ' should be refused: ' + res.stdout);
    assert.match(res.stderr, /scopes/);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('  ok   a scope that is not a scope is refused');
}

// 6. The starter config explains the key, so nobody has to read the docs.
{
  assert.match(config.starter(), /"scopes": \[\]/);
  console.log('  ok   the starter config carries the scopes key');
}

console.log('private-scopes suite passed');

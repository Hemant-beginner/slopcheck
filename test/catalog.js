'use strict';
// 10.5.0: in a pnpm monorepo the version lives in pnpm-workspace.yaml, and a
// dependency says `catalog:`. Skipping it loses a real package; reading it as a
// range makes every workspace package unsatisfiable. It is resolved instead.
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

// 1. A catalog: dependency is judged against the version the catalog pins.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'catalog'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+express[\s\S]+\^4\.19\.2 satisfied/, 'the catalog version is what the range is checked against:\n' + res.stdout);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+lodahs/, 'and a name pinned by the catalog is still checked:\n' + res.stdout);
  assert.ok(!/spec\(s\) skipped/.test(res.stdout), 'a resolved catalog entry is not a skip:\n' + res.stdout);
  console.log('  ok   a catalog: dependency is resolved through pnpm-workspace.yaml');
}

// 2. A catalog: entry the workspace file does not pin is skipped, and says why.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-catalog-'));
  fs.writeFileSync(path.join(d, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\ncatalog:\n  express: ^4.19.2\n');
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({
    name: 'x', dependencies: { lodahs: 'catalog:' }
  }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /1 spec\(s\) skipped/, 'an unresolved catalog entry is counted:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a catalog entry with no version in the workspace file is skipped and counted');
}

// 3. A plain workspace: dependency is still the project's own package.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-catalog2-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({
    name: 'x', dependencies: { '@acme/ui': 'workspace:*', express: '^4.19.2' }
  }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.ok(!/@acme\/ui/.test(res.stdout), 'a workspace package is not a registry name:\n' + res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+express/);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a workspace: dependency is still the project\'s own');
}

console.log('catalog suite passed');

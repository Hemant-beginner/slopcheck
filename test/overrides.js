'use strict';
// 10.3.0: an override is what the install actually gets. npm `overrides`, yarn
// `resolutions`, pnpm `pnpm.overrides` and composer `replace` are read as names
// in their own right, and an override nothing depends on is reported as dead.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { extract } = require('../src/extract.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. Every override shape is read, and the source is named.
{
  const found = extract(path.join(ROOT, 'fixtures', 'overrides')).packages;
  const sources = new Map(found.map((p) => [p.ecosystem + ':' + p.name, p.occurrences.map((o) => o.source).join(',')]));
  assert.match(sources.get('npm:lodahs') || '', /overrides/, 'npm overrides: ' + JSON.stringify([...sources]));
  assert.match(sources.get('npm:expresss') || '', /resolutions/, 'yarn resolutions: ' + JSON.stringify([...sources]));
  assert.match(sources.get('npm:prettier') || '', /pnpm\.overrides/, 'pnpm overrides: ' + JSON.stringify([...sources]));
  assert.match(sources.get('packagist:acme/legacy-core') || '', /replace/, 'composer replace: ' + JSON.stringify([...sources]));
  console.log('  ok   npm overrides, yarn resolutions, pnpm overrides and composer replace are all read');
}

// 2. An override nothing depends on is reported, and the report says why.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'overrides'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /WARN\s+[0-9a-f]{7}\s+prettier[\s\S]*nothing in this project depends on it/, res.stdout);
  // A name nobody could check stays unchecked rather than becoming a stale-override note.
  assert.ok(!/WARN\s+[0-9a-f]{7}\s+acme\/legacy-core/.test(res.stdout), 'an unchecked override name is not demoted:\n' + res.stdout);
  // A blocked name keeps its block: the dead override is the smaller fact.
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+lodahs/, 'a blocked override name still blocks:\n' + res.stdout);
  assert.ok(!/WARN\s+[0-9a-f]{7}\s+lodahs/.test(res.stdout), 'and is not also reported as dead');
  console.log('  ok   a dead override warns, and a blocked one keeps its block');
}

// 3. An override that pins something the project does depend on is not dead.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-override-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({
    name: 'x',
    dependencies: { express: '^4.19.2' },
    overrides: { express: '4.19.2' }
  }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.ok(!/dead|nothing in this project depends on it/.test(res.stdout), 'a live override is not dead:\n' + res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+express/, 'and the name is still judged normally');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   an override of a real dependency is not reported as dead');
}

console.log('overrides suite passed');

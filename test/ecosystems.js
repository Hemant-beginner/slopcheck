'use strict';
// Cargo and Go: the two ecosystems added in 1.1.0.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { extract } = require('../src/extract.js');
const { judgeCargo, judgeGo } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-eco-'));
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return dir;
}

// 1. Cargo.toml, in the shapes people write it.
{
  const dir = project({
    'Cargo.toml': [
      '[package]',
      'name = "demo"',
      '',
      '[dependencies]',
      'serde = { version = "1.0", features = ["derive"] }',
      'serfe = "0.1"',
      'renamed = { package = "serde_json", version = "1" }',
      '',
      '[dependencies.tokio]',
      'version = "1"',
      '',
      '[dev-dependencies]',
      'tokoi = "0.1"',
      '',
      '[features]',
      'default = []'
    ].join('\n')
  });
  const scan = extract(dir);
  const names = scan.packages.map((p) => p.name).sort();
  assert.deepStrictEqual(names, ['serde', 'serde_json', 'serfe', 'tokio', 'tokoi'],
    'package name and features are not dependencies, and a rename points at the real crate');
  const tokio = scan.packages.find((p) => p.name === 'tokio');
  assert.strictEqual(tokio.occurrences[0].line, 9, 'the line should point at the table header');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   Cargo.toml: sections, inline tables, renames and table form');
}

// 2. go.mod: the require block, the single line, indirect, and what is not a module.
{
  const dir = project({
    'go.mod': [
      'module example.com/demo',
      '',
      'go 1.22',
      '',
      'require (',
      '\tgithub.com/gin-gonic/gin v1.9.1',
      '\tgithub.com/spf13/cobra v1.8.0 // indirect',
      '\tfmt v0.0.0',
      '\texample.com/demo v0.0.1',
      ')',
      '',
      'require github.com/gin-gonic/ginn v1.0.0',
      '',
      'replace github.com/gin-gonic/gin => ../gin'
    ].join('\n')
  });
  const names = extract(dir).packages.map((p) => p.name).sort();
  // 1.18.0: gin is replaced by a folder, so Go never downloads it and it is not
  // a name to check.
  assert.deepStrictEqual(names, ['github.com/gin-gonic/ginn', 'github.com/spf13/cobra'],
    'the standard library, the main module and a folder-replaced module are not dependencies');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   go.mod: require block, single line, indirect; stdlib and self skipped');
}

// 3. The rules: a crate that does not exist, one that is one keystroke off, one that is real.
{
  const popular = [{ name: 'serde', weekly: 2050447236 }, { name: 'tokio', weekly: 1429741308 }];
  const top = new Set(['serde', 'tokio']);
  const missing = judgeCargo('serfe', { status: 404, body: null }, { popular, topNames: top });
  assert.strictEqual(missing.verdict, 'block');
  assert.match(missing.reason, /did you mean serde/);

  const dash = judgeCargo('serde-json', { status: 200, body: { name: 'serde_json', recent: 586179779 } }, { popular, topNames: top });
  assert.strictEqual(dash.verdict, 'ok', 'crates.io treats - and _ as the same crate');

  const real = judgeCargo('serde', { status: 200, body: { name: 'serde', recent: 582649175, maxVersion: '1.0.230' } }, { popular, topNames: top });
  assert.strictEqual(real.verdict, 'ok');
  console.log('  ok   crates: missing blocks, -/_ is the same crate, real passes');
}

// 4. Go: existence is the whole check.
{
  assert.strictEqual(judgeGo('github.com/gin-gonic/ginn', { status: 404, body: null }).verdict, 'block');
  const real = judgeGo('github.com/gin-gonic/gin', { status: 200, body: { versions: 29 } });
  assert.strictEqual(real.verdict, 'ok');
  assert.match(real.reason, /29 tagged version/);
  assert.strictEqual(judgeGo('x', null).verdict, 'unknown');
  console.log('  ok   go: a missing module blocks, a real one passes, offline is unknown');
}

// 4b. A pinned version that was never published is its own finding.
{
  const missing = judgeGo('github.com/spf13/cobra', { status: 200, body: { versions: 27 } },
    { status: 404, body: null, version: 'v9.9.9' }, 'v9.9.9');
  assert.strictEqual(missing.verdict, 'block');
  assert.match(missing.reason, /version v9\.9\.9 is not published/);

  const published = judgeGo('github.com/spf13/cobra', { status: 200, body: { versions: 27 } },
    { status: 200, body: { version: 'v1.8.0' }, version: 'v1.8.0' }, 'v1.8.0');
  assert.strictEqual(published.verdict, 'ok');
  assert.match(published.reason, /v1\.8\.0 published/);

  const unchecked = judgeGo('github.com/spf13/cobra', { status: 200, body: { versions: 27 } }, null, 'v1.8.0');
  assert.strictEqual(unchecked.verdict, 'unknown', 'a version nobody checked is not a pass');
  assert.match(unchecked.reason, /was not checked/);
  console.log('  ok   go versions: missing blocks, published passes, unchecked is unknown');
}

// 4c. A pseudo-version is not asked about, because it resolves from a commit.
async function pseudoVersionTest() {
  const dir = project({
    'go.mod': 'module example.com/x\n\nrequire github.com/gin-gonic/gin v0.0.0-20240101120000-abcdefabcdef\n'
  });
  const pkg = extract(dir).packages.find((p) => p.ecosystem === 'go');
  assert.strictEqual(pkg.version, 'v0.0.0-20240101120000-abcdefabcdef');
  const { Registries, Cache } = require('../src/registry.js');
  const registries = new Registries({ cache: new Cache(CACHE), offline: true });
  assert.strictEqual(await registries.goVersion(pkg.name, pkg.version), null, 'a pseudo-version is not looked up');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   pseudo-versions are not version-checked');
}

// 5. End to end, offline, from the recorded answers.
{
  const dir = project({
    'Cargo.toml': '[dependencies]\nserde = "1"\nserfe = "0.1"\n',
    'go.mod': 'module example.com/demo\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.9.1\n\tgithub.com/gin-gonic/ginn v1.0.0\n)\n'
  });
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--ci'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, 'two fakes should block, got ' + res.status + ': ' + res.stdout);
  assert.ok(/BLOCK\s+serfe\s+cargo/.test(res.stdout), 'cargo block: ' + res.stdout);
  assert.ok(/BLOCK\s+github\.com\/gin-gonic\/ginn\s+go/.test(res.stdout), 'go block: ' + res.stdout);
  assert.ok(/ok\s+serde\s+cargo/.test(res.stdout), 'the real crate passes');
  assert.ok(/ok\s+github\.com\/gin-gonic\/gin\s+go/.test(res.stdout), 'the real module passes');

  const doc = JSON.parse(spawnSync(process.execPath,
    [CLI, 'check', dir, '--offline', '--cache', CACHE, '--json'], { cwd: ROOT, encoding: 'utf8' }).stdout);
  const ecosystems = new Set(doc.packages.map((p) => p.ecosystem));
  assert.deepStrictEqual([...ecosystems].sort(), ['cargo', 'go']);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   check reads Cargo and Go end to end, offline');
}

// 6. The demo app covers all four ecosystems now.
{
  const res = spawnSync(process.execPath, [CLI, 'check', 'demo-app', '--ci', '--offline', '--cache',
    path.join(os.tmpdir(), 'slopwright-eco-cold.json')], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1);
  for (const name of ['lodahs', 'reqeusts', 'serfe', 'ginn']) {
    assert.ok(res.stdout.includes(name), 'the demo should block ' + name);
  }
  console.log('  ok   the demo app shows npm, PyPI, Cargo and Go');
}

pseudoVersionTest().then(() => {
  console.log('  ecosystems suite passed');
}).catch((err) => {
  console.log('  FAIL ' + err.message);
  process.exitCode = 1;
});

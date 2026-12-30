'use strict';
// The config file: ignore lists, ignorePaths, failOn, and the flags that beat it.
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

function tmpProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-cfg-'));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  for (const file of ['package.json', 'requirements.txt', 'src/app.js', 'src/report.py']) {
    fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', file), path.join(dir, file));
  }
  return dir;
}

function writeConfig(dir, text) {
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), text);
}

// 1. init writes a starter file, and never overwrites one.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-init-'));
  const first = run(['init'], dir);
  assert.strictEqual(first.status, 0, 'init should succeed: ' + first.stderr);
  assert.ok(fs.existsSync(path.join(dir, '.slopwrightrc.json')), 'init should write the file');
  const second = run(['init'], dir);
  assert.strictEqual(second.status, 2, 'a second init must refuse to overwrite');
  assert.ok(/already exists/.test(second.stderr), 'and say why');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   init writes once and refuses to overwrite');
}

// 2. ignore silences a name, and the run says how many it silenced.
{
  const dir = tmpProject();
  writeConfig(dir, '{ "ignore": ["lodahs", "pypi:reqeusts"] }');
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--ci'], dir);
  assert.strictEqual(res.status, 0, 'both fakes ignored should pass, got ' + res.status + ': ' + res.stdout);
  assert.ok(!/lodahs/.test(res.stdout), 'the ignored name should not be reported');
  assert.ok(/2 name\(s\) ignored by config/.test(res.stdout), 'the run must count what it ignored');
  assert.ok(/config/.test(res.stdout), 'the header should name the config file it used');

  // 3. --no-config ignores the file entirely.
  const bare = run(['check', dir, '--offline', '--cache', CACHE, '--ci', '--no-config'], dir);
  assert.strictEqual(bare.status, 1, '--no-config must report the names again, got ' + bare.status);
  assert.ok(/lodahs/.test(bare.stdout), 'and list lodahs');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   ignore silences, counts, and --no-config undoes it');
}

// 4. ignorePaths skips a folder, and a name found only there stops being reported.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-paths-'));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'app.js'), "const _ = require('lodahs');\n");
  writeConfig(dir, '{ "ignorePaths": ["src"] }');
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--ci'], dir);
  assert.strictEqual(res.status, 0, 'the only occurrence is under an ignored path, got ' + res.status);
  assert.ok(/no package names found/.test(res.stdout), 'and it says there was nothing to report');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   ignorePaths skips a folder');
}

// 5. failOn comes from the config, and the flag still wins.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-warn-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { somebrandnewthing: '^1.0.0' } }, null, 2));
  const cache = path.join(dir, 'cache.json');
  const now = new Date().toISOString();
  fs.writeFileSync(cache, JSON.stringify({
    'npm:somebrandnewthing': { pinned: true, v: { status: 200, body: {
      name: 'somebrandnewthing', description: 'x', created: now, maintainers: ['a'],
      latest: '1.0.0', hasInstallScript: false, versionCount: 1 } } },
    'dl:somebrandnewthing': { pinned: true, v: { status: 200, body: { weekly: 12 } } }
  }));
  const quiet = run(['check', dir, '--offline', '--cache', cache, '--ci'], dir);
  assert.strictEqual(quiet.status, 0, 'a warning alone should not fail by default, got ' + quiet.status + ': ' + quiet.stdout);
  assert.ok(/WARN/.test(quiet.stdout), 'but it should be shown');

  writeConfig(dir, '{ "failOn": "warn" }');
  const strict = run(['check', dir, '--offline', '--cache', cache, '--ci'], dir);
  assert.strictEqual(strict.status, 1, 'failOn: warn in the config should fail the run, got ' + strict.status);

  const override = run(['check', dir, '--offline', '--cache', cache, '--ci', '--fail-on', 'block'], dir);
  assert.strictEqual(override.status, 0, 'the flag should beat the config, got ' + override.status);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   failOn reads from config, and the flag beats it');
}

// 6. A broken config stops the run and points at the line.
{
  const dir = tmpProject();
  writeConfig(dir, '{\n  "ignore": ["a",]\n}\n');
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--ci'], dir);
  assert.strictEqual(res.status, 2, 'bad JSON must exit 2, got ' + res.status);
  assert.ok(/bad config/.test(res.stderr), 'and say the config is bad: ' + res.stderr);

  writeConfig(dir, '{ "ignoree": ["a"] }');
  const unknown = run(['check', dir, '--offline', '--cache', CACHE, '--ci'], dir);
  assert.strictEqual(unknown.status, 2, 'an unknown key must exit 2, got ' + unknown.status);
  assert.ok(/unknown key "ignoree"/.test(unknown.stderr), 'and name the key: ' + unknown.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a broken config stops the run with the reason');
}

console.log('  config suite passed');

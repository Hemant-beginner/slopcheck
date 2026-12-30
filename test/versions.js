'use strict';
// 1.8.0: an exact pinned version is checked against the registry. A version that
// was never published fails an install just as surely as a name that does not
// exist, and only an exact pin can be checked at all.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { extract } = require('../src/extract.js');
const { applyPin, judgeNpm } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const PINS = path.join(ROOT, 'fixtures', 'pins');

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-pin-'));
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return dir;
}

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

function versionOf(dir, ecosystem, name) {
  const pkg = extract(dir).packages.find((p) => p.ecosystem === ecosystem && p.name === name);
  return pkg ? pkg.version || null : undefined;
}

// 1. Only an exact pin is a pin. Everything else is a range with more than one
// right answer, and guessing one would be a false positive waiting to happen.
{
  const dir = project({
    'package.json': JSON.stringify({
      name: 'x',
      dependencies: {
        exact: '4.17.21',
        prerelease: '2.0.0-beta.1',
        caret: '^4.17.21',
        tilde: '~4.17.21',
        star: '*',
        range: '>=1.0.0 <2.0.0',
        partial: '4.17'
      }
    })
  });
  assert.strictEqual(versionOf(dir, 'npm', 'exact'), '4.17.21');
  assert.strictEqual(versionOf(dir, 'npm', 'prerelease'), '2.0.0-beta.1');
  for (const name of ['caret', 'tilde', 'star', 'range', 'partial']) {
    assert.strictEqual(versionOf(dir, 'npm', name), null, name + ' is a range, not a pin');
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   npm: an exact version is read, a range is not');
}

// 2. Python: == pins one version, >= < and ==1.2.* do not.
{
  const dir = project({
    'requirements.txt': [
      'requests==2.31.0',
      'flask===3.0.0',
      'django>=4.2,<5',
      'numpy==1.26.*',
      'boto3==1.34',
      'click [extra]==8.1.7',
      'pyyaml~=6.0'
    ].join('\n'),
    'pyproject.toml': [
      '[project]',
      'dependencies = [',
      '  "httpx==0.27.2",',
      '  "rich>=13",',
      ']',
      '',
      '[tool.poetry.dependencies]',
      'python = "^3.11"',
      'typer = "0.12.5"',
      'click = "^8.1.7"'
    ].join('\n'),
    'Pipfile': ['[packages]', 'requests = "==2.31.0"', 'flask = "*"'].join('\n')
  });
  assert.strictEqual(versionOf(dir, 'pypi', 'requests'), '2.31.0');
  assert.strictEqual(versionOf(dir, 'pypi', 'flask'), '3.0.0', '=== is the arbitrary-equality pin');
  assert.strictEqual(versionOf(dir, 'pypi', 'django'), null, 'a >= < range is not a pin');
  assert.strictEqual(versionOf(dir, 'pypi', 'numpy'), null, 'a wildcard is not a pin');
  assert.strictEqual(versionOf(dir, 'pypi', 'boto3'), null, 'a partial version is not a pin');
  assert.strictEqual(versionOf(dir, 'pypi', 'click'), '8.1.7', 'extras do not hide the pin');
  assert.strictEqual(versionOf(dir, 'pypi', 'httpx'), '0.27.2');
  assert.strictEqual(versionOf(dir, 'pypi', 'typer'), '0.12.5', 'a poetry bare version is exact');
  assert.strictEqual(versionOf(dir, 'pypi', 'rich'), null);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   python: == and a poetry bare version are pins, ranges are not');
}

// 3. Cargo: "=1.2.3" is exact, "1.2.3" means ^1.2.3 and is not.
{
  const dir = project({
    'Cargo.toml': [
      '[dependencies]',
      'serde = "=1.0.215"',
      'anyhow = "1"',
      'tokio = { version = "=1.40.0", features = ["full"] }',
      'reqwest = { version = "0.12", features = ["json"] }'
    ].join('\n')
  });
  assert.strictEqual(versionOf(dir, 'cargo', 'serde'), '1.0.215');
  assert.strictEqual(versionOf(dir, 'cargo', 'tokio'), '1.40.0');
  assert.strictEqual(versionOf(dir, 'cargo', 'anyhow'), null);
  assert.strictEqual(versionOf(dir, 'cargo', 'reqwest'), null);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   cargo: =1.2.3 is a pin, a bare version is a caret range');
}

// 4. A lock file records what was installed, which came from a registry, so it
// is not a pin to check. A manifest pin still wins over it.
{
  const dir = project({
    'package.json': JSON.stringify({ name: 'x', dependencies: { lodash: '4.17.21' } }),
    'package-lock.json': JSON.stringify({
      name: 'x',
      lockfileVersion: 3,
      packages: { 'node_modules/lodash': { version: '4.17.21' } }
    })
  });
  const pkg = extract(dir).packages.find((p) => p.ecosystem === 'npm' && p.name === 'lodash');
  assert.strictEqual(pkg.version, '4.17.21', 'the manifest pin is the one that survives dedupe');
  assert.ok(pkg.occurrences.length >= 2, 'both the manifest and the lock are still reported');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a manifest pin survives dedupe against the lock file');
}

// 5. The verdict, on its own.
{
  const base = { verdict: 'ok', rule: 'clean', reason: 'well known package' };
  const missing = applyPin(base, { status: 404, body: null }, '9.9.9', 'npm');
  assert.strictEqual(missing.verdict, 'block');
  assert.match(missing.reason, /version 9\.9\.9 is not published on npm/);

  const published = applyPin(base, { status: 200, body: { version: '4.17.21' } }, '4.17.21', 'npm');
  assert.strictEqual(published.verdict, 'ok');
  assert.match(published.reason, /version 4\.17\.21 published/);

  const unchecked = applyPin(base, null, '4.17.21', 'npm');
  assert.strictEqual(unchecked.verdict, 'unknown', 'a pin nobody checked is not a pass');
  assert.match(unchecked.reason, /was not checked/);

  const already = applyPin({ verdict: 'block', rule: 'not-on-registry', reason: 'not on npm' }, null, '1.0.0', 'npm');
  assert.strictEqual(already.reason, 'not on npm', 'a missing name stays the headline finding');

  const range = applyPin(base, null, null, 'npm');
  assert.strictEqual(range.verdict, 'ok', 'no pin, nothing to say');
  console.log('  ok   verdicts: missing blocks, published passes, unchecked is unknown');
}

// 6. End to end, offline, from the recorded answers: one real pin and one
// invented pin in each of the three registries.
{
  const res = run(['check', PINS, '--offline', '--cache', path.join(os.tmpdir(), 'slopwright-pins-cold.json'), '--ci']);
  assert.strictEqual(res.status, 1, 'an invented pin should block, got ' + res.status + ': ' + res.stdout);
  assert.match(res.stdout, /version 9\.9\.9 is not published on npm/);
  assert.match(res.stdout, /version 9\.9\.9 is not published on PyPI/);
  assert.match(res.stdout, /version 9\.9\.9 is not published on crates\.io/);
  assert.match(res.stdout, /4\.17\.21 published/);
  assert.match(res.stdout, /2\.31\.0 published/);
  assert.match(res.stdout, /1\.0\.215 published/);
  assert.match(res.stdout, /3 blocked/);
  console.log('  ok   offline: an invented pin in each registry blocks, a real one passes');
}

// 7. Offline with nothing recorded: the pin is unknown, and the run says so with
// exit 2 rather than claiming a pass.
{
  const dir = project({
    'package.json': JSON.stringify({ name: 'x', dependencies: { lodash: '4.17.20' } })
  });
  const res = run(['check', dir, '--offline', '--cache', path.join(os.tmpdir(), 'slopwright-pins-empty.json'), '--ci']);
  assert.strictEqual(res.status, 2, 'an unrecorded pin offline must exit 2, got ' + res.status + ': ' + res.stdout);
  assert.match(res.stdout, /was not checked/);
  assert.match(res.stdout, /unchecked/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an unrecorded pin offline is unknown, exit 2');
}

// 8. The recorded answers the offline path replays are shipped in the snapshot.
{
  const snap = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'snapshot.json'), 'utf8')).entries;
  for (const key of ['npmv:lodash@4.17.21', 'npmv:express@9.9.9', 'pypiv:requests@2.31.0',
    'pypiv:flask@9.9.9', 'cargov:serde@1.0.215', 'cargov:tokio@9.9.9']) {
    assert.ok(snap[key], 'the snapshot should carry ' + key);
    assert.ok(snap[key].status === 200 || snap[key].status === 404, key + ' needs a status');
  }
  console.log('  ok   the snapshot carries the pin answers the offline run replays');
}

// 9. A name that is not on the registry is not asked about its version: there is
// nothing to ask. The name finding is the one reported.
{
  const info = { status: 404, body: null };
  const verdict = judgeNpm('notapackagethatanyonehaseverpublished', info, { popular: [], topNames: new Set() });
  const pinned = applyPin(verdict, null, '1.0.0', 'npm');
  assert.strictEqual(pinned.verdict, 'block');
  assert.match(pinned.reason, /not on npm/);
  assert.doesNotMatch(pinned.reason, /version 1\.0\.0/);
  console.log('  ok   a missing name is not also reported as a missing version');
}

console.log('versions suite passed');

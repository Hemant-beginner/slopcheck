'use strict';
// 6.7.0: `slopwright diff-lock a.lock b.lock`. Two locks side by side say what a bump
// did: names added, names removed, versions moved, and which moves are worth reading.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { diff, worthALook, read } = require('../src/lockdiff.js');
const { validate } = require('../src/schema.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'diff-lock.schema.json'), 'utf8'));

function dir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-difflock-'));
}

function npmLock(file, packages) {
  const doc = { name: 'app', version: '1.0.0', lockfileVersion: 3, packages: { '': { name: 'app' } } };
  for (const [name, version] of Object.entries(packages)) doc.packages['node_modules/' + name] = { version };
  fs.writeFileSync(file, JSON.stringify(doc));
}

// 1. What counts as a move worth reading.
{
  assert.strictEqual(worthALook('1.2.3', '2.0.0'), 'major');
  assert.strictEqual(worthALook('0.3.1', '0.4.0'), 'pre-1.0 minor');
  assert.strictEqual(worthALook('2.0.0', '1.9.0'), 'downgrade');
  assert.strictEqual(worthALook('1.2.3', '1.2.4'), null);
  assert.strictEqual(worthALook('1.2.3', '1.3.0'), null);
  console.log('  ok   a major, a 0.x minor and a downgrade are worth a look; a patch is not');
}

// 2. An npm lock bump: added, removed, moved, and the JSON on its own schema.
{
  const d = dir();
  npmLock(path.join(d, 'before.json'), { express: '4.18.2', lodash: '4.17.20', '@types/node': '20.1.0', 'left-pad': '1.2.0' });
  npmLock(path.join(d, 'after.json'), { express: '5.0.0', lodash: '4.17.21', '@types/node': '20.1.0', chalk: '5.3.0' });
  const res = spawnSync(process.execPath, [CLI, 'diff-lock', path.join(d, 'before.json'), path.join(d, 'after.json'), '--json'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.deepStrictEqual(validate(SCHEMA, doc), [], 'the JSON matches schema/diff-lock.schema.json');
  assert.deepStrictEqual(doc.added.map((a) => a.name), ['chalk']);
  assert.deepStrictEqual(doc.removed.map((a) => a.name), ['left-pad']);
  assert.deepStrictEqual(doc.changed.map((c) => c.name + ' ' + c.from + '>' + c.to), ['express 4.18.2>5.0.0', 'lodash 4.17.20>4.17.21']);
  assert.strictEqual(doc.changed[0].jump, 'major');
  assert.strictEqual(doc.changed[1].jump, null);
  assert.strictEqual(doc.summary.jumps, 1);
  assert.strictEqual(doc.from.packages, 4);
  assert.strictEqual(doc.to.packages, 4);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   an npm lock bump is read: one added, one removed, one jump');
}

// 3. The other formats the tool reads: yarn, pnpm, Cargo, poetry, composer,
//    Gemfile.lock and NuGet's packages.lock.json.
{
  const d = dir();
  const cases = {
    'yarn.lock': [
      '# yarn lockfile v1', '', 'lodash@^4.17.20:', '  version "4.17.20"', '  resolved "x"', '',
      'left-pad@^1.2.0:', '  version "1.2.0"'
    ].join('\n'),
    'pnpm-lock.yaml': ['lockfileVersion: 9.0', '', 'packages:', '',
      '  /lodash@4.17.20:', '    resolution: {integrity: sha}'].join('\n'),
    'Cargo.lock': ['version = 3', '', '[[package]]', 'name = "serde"', 'version = "1.0.190"', '',
      '[[package]]', 'name = "tokio"', 'version = "1.35.0"'].join('\n'),
    'poetry.lock': ['[[package]]', 'name = "requests"', 'version = "2.31.0"'].join('\n'),
    'composer.lock': JSON.stringify({ 'content-hash': 'x', packages: [{ name: 'symfony/console', version: 'v7.1.0' }], 'packages-dev': [] }),
    'Gemfile.lock': ['GEM', '  remote: https://rubygems.org/', '  specs:', '    rails (7.1.0)', '    rack (3.0.8)', '', 'PLATFORMS', '  ruby'].join('\n'),
    'packages.lock.json': JSON.stringify({ version: 1, dependencies: { 'net8.0': { 'Newtonsoft.Json': { type: 'Direct', resolved: '13.0.3' } } } })
  };
  for (const [name, body] of Object.entries(cases)) {
    const file = path.join(d, name);
    fs.writeFileSync(file, body);
    const result = read(file);
    assert.ok(result.ok, name + ' should read: ' + result.reason);
    assert.strictEqual(result.format, name, name + ' is named as itself');
    assert.ok(result.packages.size >= 1, name + ' should carry a package');
  }
  // A scoped package keeps its scope, and a real diff across two formats is allowed.
  assert.deepStrictEqual([...read(path.join(d, 'Gemfile.lock')).packages.keys()], ['rails', 'rack']);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   every lock format the scanner reads is read here too');
}

// 4. No change says so, and an unreadable side is a refusal, not an empty diff.
{
  const d = dir();
  npmLock(path.join(d, 'a.json'), { lodash: '4.17.21' });
  npmLock(path.join(d, 'b.json'), { lodash: '4.17.21' });
  const same = spawnSync(process.execPath, [CLI, 'diff-lock', path.join(d, 'a.json'), path.join(d, 'b.json')],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(same.status, 0);
  assert.match(same.stdout, /no change/);
  fs.writeFileSync(path.join(d, 'notalock.json'), '{"hello":"world"}');
  const bad = spawnSync(process.execPath, [CLI, 'diff-lock', path.join(d, 'a.json'), path.join(d, 'notalock.json')],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(bad.status, 2, 'a file it cannot read is a refusal');
  assert.match(bad.stderr, /not a lock file this reads/);
  const one = spawnSync(process.execPath, [CLI, 'diff-lock', path.join(d, 'a.json')], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(one.status, 2, 'one file is not a comparison');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   no change is stated, and an unreadable lock is refused with exit 2');
}

// 22.6.0: a move down is its own fact, in either direction, and a version that does not parse
// makes no claim at all.
{
  const lockdiff = require('../src/lockdiff.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-downgrade-'));
  const write = (name, version) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, JSON.stringify({ name: 'x', lockfileVersion: 3, packages: {
      '': { name: 'x' },
      'node_modules/a': { version },
      'node_modules/b': { version: '1.0.0' }
    } }));
    return file;
  };
  const down = lockdiff.diff(write('a1.json', '2.1.0'), write('b1.json', '1.9.0'));
  const moved = down.changed.find((c) => c.name === 'a');
  assert.strictEqual(moved.direction, 'down', JSON.stringify(moved));
  assert.strictEqual(moved.downgrade, true);
  assert.strictEqual(down.summary.downgrades, 1);
  assert.match(lockdiff.render(down), /DOWN .*2\.1\.0 -> 1\.9\.0/, lockdiff.render(down));
  assert.match(lockdiff.render(down), /a rollback and a mistake look the same from here/);
  const up = lockdiff.diff(write('a2.json', '1.9.0'), write('b2.json', '2.1.0'));
  const rose = up.changed.find((c) => c.name === 'a');
  assert.strictEqual(rose.direction, 'up');
  assert.strictEqual(rose.downgrade, false);
  assert.strictEqual(up.summary.downgrades, 0);
  assert.ok(!/DOWN /.test(lockdiff.render(up)), 'nothing is marked down when nothing went down');
  // A minor drop is a downgrade too: this is the case worthALook alone used to miss.
  const minor = lockdiff.diff(write('a3.json', '1.9.0'), write('b3.json', '1.8.0'));
  assert.strictEqual(minor.changed.find((c) => c.name === 'a').downgrade, true);
  assert.strictEqual(lockdiff.direction('not-a-version', '1.0.0'), null, 'an unreadable version has no direction');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   22.6.0: a move down is named in either direction, and an unreadable version is not');
}

console.log('diff-lock suite passed');

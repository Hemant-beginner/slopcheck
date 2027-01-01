'use strict';
// 22.5.0: the nearest usable version. A pin that is too new has a right answer only
// sometimes - the newest version that both falls in the range and has been out long enough -
// and this names it. Nothing is written: a version suggestion is not a fix.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { nearestUsable } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();

// 1. Three versions satisfy the range and only one is old enough: that one is named, even
//    though a newer one also satisfies it.
{
  const versions = ['1.0.0', '1.0.1', '1.1.0', '1.2.0', '2.0.0'];
  const times = {
    '1.0.0': daysAgo(400),
    '1.0.1': daysAgo(2),
    '1.1.0': daysAgo(5),
    '1.2.0': daysAgo(40),
    '2.0.0': daysAgo(90)
  };
  const found = nearestUsable('1.0.1', '^1.0.0', versions, times, 7);
  assert.strictEqual(found.version, '1.2.0', 'the newest satisfying version that is old enough: ' + JSON.stringify(found));
  assert.strictEqual(found.age, 40);
  assert.strictEqual(nearestUsable('1.0.1', '^1.0.0', versions, times, 7).version, '1.2.0',
    'and 2.0.0 is outside the range however old it is');
  console.log('  ok   the suggestion is the newest satisfying version that is old enough');
}

// 2. A lower minimum age reaches a younger version, and the pinned one is never suggested back.
{
  const versions = ['1.0.0', '1.0.1', '1.1.0', '1.2.0'];
  const times = { '1.0.0': daysAgo(400), '1.0.1': daysAgo(2), '1.1.0': daysAgo(5), '1.2.0': daysAgo(40) };
  assert.strictEqual(nearestUsable('1.0.1', '^1.0.0', versions, times, 3).version, '1.2.0');
  const pinnedItself = nearestUsable('1.2.0', '^1.0.0', ['1.0.0', '1.2.0'], { '1.0.0': daysAgo(400), '1.2.0': daysAgo(40) }, 7);
  assert.strictEqual(pinnedItself.version, '1.0.0', 'the version already pinned is not suggested back');
  console.log('  ok   a lower window reaches a younger version, and the pinned one is never suggested');
}

// 3. Nothing to suggest says why, in one clause. A wrong suggestion is worse than none.
{
  const fresh = nearestUsable('1.0.1', '^1.0.0', ['1.0.1', '1.1.0'], { '1.0.1': daysAgo(2), '1.1.0': daysAgo(3) }, 7);
  assert.strictEqual(fresh.version, undefined);
  assert.match(fresh.why, /old enough/, fresh.why);
  const noTimes = nearestUsable('1.0.1', '^1.0.0', ['1.0.1', '1.1.0'], null, 7);
  assert.match(noTimes.why, /per-version dates/, noTimes.why);
  const off = nearestUsable('1.0.1', '^1.0.0', ['1.0.1', '1.1.0'], { '1.0.1': daysAgo(2), '1.1.0': daysAgo(40) }, 0);
  assert.match(off.why, /no minimum age/, off.why);
  const unreadable = nearestUsable('1.0.1', 'latest', ['1.0.1', '1.1.0'], { '1.1.0': daysAgo(40) }, 7);
  assert.strictEqual(unreadable.version, undefined, 'a tag is not a range: ' + JSON.stringify(unreadable));
  console.log('  ok   no suggestion is a sentence, not a guess');
}

// 4. End to end: a range whose newest version is too new names the version it should have
//    asked for, and nothing is written to the manifest.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-nearest-'));
  const manifest = JSON.stringify({ name: 'x', dependencies: { 'fresh-range': '^1.0.0' } }, null, 2);
  fs.writeFileSync(path.join(dir, 'package.json'), manifest);
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ minAgeDays: 7 }));
  const answer = {
    status: 200,
    body: {
      name: 'fresh-range',
      description: 'a small helper',
      created: daysAgo(400),
      modified: daysAgo(2),
      latest: '1.0.1',
      latestPublished: daysAgo(2),
      maintainers: ['one'],
      versionCount: 4,
      versions: ['1.0.0', '1.0.1', '1.1.0', '1.2.0'],
      versionTimes: { '1.0.0': daysAgo(400), '1.0.1': daysAgo(2), '1.1.0': daysAgo(5), '1.2.0': daysAgo(40) },
      distTags: { latest: '1.0.1' },
      hasInstallScript: false,
      repository: true
    }
  };
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({ version: 1, entries: { 'npm:fresh-range': { t: Date.now(), pinned: true, v: answer } } }));
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--cache', path.join(dir, 'cache.json'), '--json'],
    { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(res.stdout);
  const found = doc.packages[0];
  assert.strictEqual(found.rule, 'too-new', JSON.stringify(found));
  assert.ok(found.suggestion, 'the finding carries a suggestion: ' + JSON.stringify(found));
  assert.strictEqual(found.suggestion.version, '1.2.0', 'the newest satisfying version that is old enough: ' + JSON.stringify(found.suggestion));
  assert.strictEqual(found.suggestion.age, 40);
  assert.match(found.reason, /1\.2\.0 satisfies \^1\.0\.0 and is 40 days old/, found.reason);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'), manifest,
    'a suggestion is never written to the manifest');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a too-new range names the version to ask for, and writes nothing');
}

console.log('  nearest-usable suite passed');

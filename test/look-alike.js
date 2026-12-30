'use strict';
// 9.2.0: look-alike names. A name can be spelled in another alphabet and render the
// same: Cyrillic "о" is not Latin "o", and a registry treats them as two packages. The
// rule fires only when the name is not itself a package with an audience, because a
// package with users is a package, not a typo, however it is spelled.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { asciiSkeleton, lookAlike } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const LOOK = 'l\u043edash'; // Cyrillic о, so this renders as "lodash"
const FULLWIDTH = '\uff52\uff45\uff41\uff43\uff54'; // ｒｅａｃｔ

function pkg(name, weekly, status) {
  const now = Date.now();
  const cache = {};
  if (status === 404) {
    cache['npm:' + name] = { t: now, v: { status: 404, body: { error: 'Not found' } }, pinned: true };
    return cache;
  }
  cache['npm:' + name] = { t: now, v: { status: 200, body: { name, latest: '4.17.21', versions: ['4.17.21'], maintainers: ['x'], hasProjectUrls: true } }, pinned: true };
  cache['npmv:' + name + '@4.17.21'] = { t: now, v: { status: 200, body: { version: '4.17.21' } }, pinned: true };
  if (weekly !== null) cache['dl:' + name] = { t: now, v: { status: 200, body: { weekly } }, pinned: true };
  return cache;
}
function repo(deps, cache) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-look-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: deps }));
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify(cache));
  return dir;
}
function scan(dir, extra = []) {
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--json'].concat(extra),
    { cwd: ROOT, encoding: 'utf8' });
  return { status: res.status, doc: JSON.parse(res.stdout) };
}
const only = (doc) => doc.packages[0];

// 1. The skeleton is the ASCII the name reads as, and a pure ASCII name is not this
//    rule's business at all.
{
  assert.strictEqual(asciiSkeleton(LOOK).skeleton, 'lodash');
  assert.strictEqual(asciiSkeleton(FULLWIDTH).skeleton, 'react', 'NFKC folds a fullwidth name');
  assert.strictEqual(lookAlike('lodash', new Set(['lodash'])), null, 'an ASCII name is not a look-alike');
  assert.strictEqual(lookAlike(LOOK, new Set(['react'])), null, 'and it must read as a name on the list');
  assert.deepStrictEqual(lookAlike(LOOK, new Set(['lodash'])), { as: 'lodash' });
  console.log('  ok   the skeleton folds fullwidth and confusable letters, and leaves ASCII alone');
}

// 2. A name with its own audience is a package, not a typo, however it is spelled. This
//    is the line the rule must never cross.
{
  const dir = repo({ [LOOK]: '^4.17.21' }, pkg(LOOK, 500000));
  const { status, doc } = scan(dir);
  const p = only(doc);
  assert.strictEqual(p.verdict, 'ok', 'half a million downloads a week is an audience');
  assert.strictEqual(p.rule, 'clean', 'and the look-alike rule does not touch it');
  assert.strictEqual(status, 0);
  console.log('  ok   a look-alike with its own audience is never blocked or warned');
}

// 3. The same spelling with no audience is the shape of a typosquat, and it blocks with
//    the number in the reason rather than an accusation.
{
  const dir = repo({ [LOOK]: '^4.17.21' }, pkg(LOOK, 12));
  const { status, doc } = scan(dir);
  const p = only(doc);
  assert.strictEqual(p.rule, 'look-alike');
  assert.strictEqual(p.verdict, 'block');
  assert.match(p.reason, /reads as lodash in another alphabet/);
  assert.match(p.reason, /12 downloads a week/);
  assert.match(p.reason, /not an audience of its own/);
  assert.strictEqual(status, 1);
  console.log('  ok   a look-alike with no audience blocks, with its download count in the reason');
}

// 4. A look-alike nobody could check keeps exit 2 and says the interesting thing: it is
//    not a pass, and the reason is not "offline".
{
  const dir = repo({ [FULLWIDTH]: '^18.0.0' }, {});
  const { status, doc } = scan(dir);
  const p = only(doc);
  assert.strictEqual(p.verdict, 'unknown', 'unchecked stays unchecked');
  assert.strictEqual(p.rule, 'look-alike');
  assert.match(p.reason, /reads as react in another alphabet/);
  assert.match(p.reason, /nobody could check/);
  assert.strictEqual(status, 2, 'and the exit code still says the scan is incomplete');
  console.log('  ok   an unchecked look-alike stays exit 2 and explains itself');
}

// 5. A missing look-alike is the strongest case: nobody owns the name, and it reads as
//    one that everybody installs.
{
  const dir = repo({ [LOOK]: '^4.17.21' }, pkg(LOOK, null, 404));
  const { doc } = scan(dir);
  const p = only(doc);
  assert.strictEqual(p.rule, 'look-alike', 'the alphabet is the reason, not the 404');
  assert.strictEqual(p.verdict, 'block');
  assert.match(p.reason, /no package by this name exists/);
  console.log('  ok   a missing look-alike blocks with the alphabet as the reason');
}

// 6. An ASCII name is untouched: the edit-distance rules still own it, and the new rule
//    does not steal the finding.
{
  const dir = repo({ lodahs: '^1.0.0' }, pkg('lodahs', null, 404));
  const { doc } = scan(dir);
  const p = only(doc);
  assert.strictEqual(p.rule, 'not-on-registry', 'an ASCII typo keeps its own rule');
  assert.strictEqual(p.verdict, 'block');
  console.log('  ok   an ASCII typo keeps the rule that already covers it');
}

// 7. A policy can turn the rule off, and turning it off is counted, not hidden.
{
  const dir = repo({ [LOOK]: '^4.17.21' }, pkg(LOOK, 12));
  const policy = path.join(dir, 'policy.json');
  fs.writeFileSync(policy, JSON.stringify({ rules: { 'look-alike': 'off' } }));
  const { status, doc } = scan(dir, ['--policy-file', policy]);
  assert.strictEqual(doc.packages.length, 0, 'a finding the policy turned off is not a finding to fix');
  assert.strictEqual(doc.summary.silencedByPolicy, 1, 'and it is counted, not hidden');
  assert.strictEqual(status, 0, 'so the build passes, which is what "off" means');
  console.log('  ok   a policy can turn the rule off, and the report counts what it silenced');
}

console.log('look-alike suite passed');

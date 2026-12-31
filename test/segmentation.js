'use strict';
// 16.3.0: segmentation. Two popular names joined is not a typo of either, and one
// popular name with a word beside it is a warn at most. `lodashdebounce` is not
// lodash misspelled, and a tool that says it is earns a reputation for noise.
const assert = require('assert');
const { segment } = require('../src/segment.js');
const { judgeNpm, judgePypi } = require('../src/rules.js');

const POPULAR = [
  ['semver', 1186252916], ['minimatch', 975909839], ['lodash', 190000000],
  ['chalk', 90000000], ['commander', 75000000], ['axios', 50000000],
  ['express', 30000000], ['react', 25000000], ['validator', 8000000],
  ['node-fetch', 20000000]
];

function ctx(names = POPULAR) {
  const list = names.map(([name, weekly]) => ({ name, weekly }));
  return { popular: list, topNames: new Set(list.map((p) => p.name)) };
}

// 1. Two popular names joined is not a typo of either.
{
  const cases = [
    ['expressvalidator', ['express', 'validator']],
    ['chalkcommander', ['chalk', 'commander']],
    ['semverminimatch', ['semver', 'minimatch']],
    ['axiosreact', ['axios', 'react']]
  ];
  for (const [typed, parts] of cases) {
    const found = segment(typed, ctx().popular);
    assert.ok(found, typed + ' should read as words');
    assert.strictEqual(found.shape, 'joined', typed + ' is two names joined');
    assert.deepStrictEqual(found.parts, parts, typed + ' should split into ' + parts.join(' + '));
    const verdict = judgeNpm(typed, { status: 404, body: null }, ctx());
    assert.strictEqual(verdict.rule, 'segmented-name', typed + ' should be a segmentation finding, got ' + verdict.rule);
    assert.strictEqual(verdict.verdict, 'block', 'a name that is not on the registry cannot install');
    assert.ok(verdict.reason.includes('joined'), 'the reason names the shape: ' + verdict.reason);
    for (const part of parts) assert.ok(verdict.reason.includes(part), 'and both words: ' + verdict.reason);
    assert.strictEqual(verdict.near, null, 'there is nothing to rename it to');
  }
  console.log('  ok   two popular names joined is its own finding, not a typo of either');
}

// 2. One popular name with a word after it, which is the case the plan names.
{
  for (const [typed, base, extra] of [
    ['lodashdebounce', 'lodash', 'debounce'],
    ['axiosretry', 'axios', 'retry'],
    ['chalkanimation', 'chalk', 'animation'],
    ['yamljs', 'yaml', 'js']
  ]) {
    const names = ctx().popular.concat([{ name: 'yaml', weekly: 40000000 }]);
    const found = segment(typed, names);
    assert.ok(found, typed + ' should read as a name with a word on it');
    assert.strictEqual(found.shape, 'suffix', typed + ' has the word after the name');
    assert.strictEqual(found.base, base);
    assert.strictEqual(found.extra, extra);
    const verdict = judgeNpm(typed, { status: 404, body: null }, { popular: names, topNames: new Set(names.map((p) => p.name)) });
    assert.strictEqual(verdict.rule, 'segmented-name', typed + ' should be a segmentation finding, got ' + verdict.rule);
    assert.ok(verdict.reason.includes(base), 'naming the name it is built on: ' + verdict.reason);
    assert.ok(verdict.reason.includes('a word after it'), 'and what was added: ' + verdict.reason);
    assert.ok(!/did you mean/.test(verdict.reason), 'and it does not tell anyone to rename it: ' + verdict.reason);
  }
  console.log('  ok   one popular name with a word after it is a segmentation, and no suggestion');
}

// 3. A word in front of the name is the same shape, read the other way.
{
  const found = segment('mylodash', ctx().popular);
  assert.ok(found, 'mylodash should read as a name with a word on it');
  assert.strictEqual(found.shape, 'prefix');
  assert.strictEqual(found.base, 'lodash');
  assert.strictEqual(found.extra, 'my');
  console.log('  ok   a word in front of the name is read as the same shape');
}

// 4. On the registry with a small audience: a warn at most, never a block, because
// the name is its own package and not a typosquat of the name inside it. `chalkjs`
// is the reachable case: the plural fold makes it one edit from chalk, so 16.2.0
// blocked it, and it is chalk with a word on the end.
{
  const info = { status: 200, body: { description: 'chalk for scripts', created: '2020-01-01T00:00:00Z', maintainers: [{}, {}] }, downloads: { weekly: 500 } };
  const { nearest } = require('../src/distance.js');
  assert.strictEqual(nearest('chalkjs', ctx().popular, 2).distance, 1, 'chalkjs is one edit from chalk under the plural fold');
  const verdict = judgeNpm('chalkjs', info, ctx());
  assert.strictEqual(verdict.verdict, 'warn', 'a name of its own is a warn at most: ' + verdict.verdict + ' / ' + verdict.reason);
  assert.strictEqual(verdict.rule, 'segmented-name', 'and the reason is the segmentation, not a near name: ' + verdict.rule);
  assert.ok(verdict.reason.includes('chalk'), verdict.reason);
  assert.ok(verdict.reason.includes('a word after it'), verdict.reason);
  assert.strictEqual(verdict.near, null, 'and nothing for --fix to write');

  // A compound with a real audience of its own is not flagged at all.
  const big = judgeNpm('chalkjs', { status: 200, body: { description: 'x' }, downloads: { weekly: 200000 } }, ctx());
  assert.strictEqual(big.verdict, 'ok', 'a real audience is the end of it: ' + big.verdict);
  console.log('  ok   a segmented name that exists is a warn at most, and is never rewritten');
}

// 5. Ten real typos still fire, and still come with the name that was meant.
{
  const typos = [
    ['reqeusts', 'requests'], ['lodahs', 'lodash'], ['expresss', 'express'],
    ['axio', 'axios'], ['chalks', 'chalk'], ['requsts', 'requests'],
    ['expres', 'express'], ['minimatc', 'minimatch'], ['semvr', 'semver'],
    ['validatr', 'validator']
  ];
  const names = ctx().popular.concat([{ name: 'requests', weekly: 60000000 }]);
  const context = { popular: names, topNames: new Set(names.map((p) => p.name)) };
  for (const [typed, real] of typos) {
    const verdict = judgeNpm(typed, { status: 404, body: null }, context);
    assert.notStrictEqual(verdict.rule, 'segmented-name', typed + ' is a typo, not a segmentation');
    assert.ok(verdict.near && verdict.near.name, typed + ' should still suggest a name: ' + JSON.stringify(verdict.near));
    assert.strictEqual(verdict.near.name, real, typed + ' should point at ' + real + ', got ' + verdict.near.name);
  }
  console.log('  ok   ten real typos are still typos, with the name that was meant');
}

// 6. A doubled last letter is a keystroke, not a two-letter word.
{
  const names = ctx().popular.concat([{ name: 'requests', weekly: 60000000 }]);
  for (const typed of ['requestss', 'lodashh', 'ssrequests']) {
    assert.strictEqual(segment(typed, names), null, typed + ' is a doubled letter, not a compound');
  }
  console.log('  ok   a doubled letter is a keystroke, not a word');
}

// 7. Nothing to segment: the popular name itself, a short name, and a list with no
// name long enough to be a part.
{
  assert.strictEqual(segment('lodash', ctx().popular), null, 'a popular name is itself');
  assert.strictEqual(segment('lodashjs', []), null, 'with no popular list there is nothing to split against');
  assert.strictEqual(segment('msx', ctx().popular), null, 'a three-letter name is too short to split');
  console.log('  ok   a popular name, a short name and an empty list are not segmented');
}

// 8. PyPI reads the same way, because the shape of a name is not a registry fact.
{
  const names = [{ name: 'requests', weekly: 0 }, { name: 'dateutil', weekly: 0 }];
  const context = { popular: names, topNames: new Set(names.map((p) => p.name)) };
  const verdict = judgePypi('requestsdateutil', { status: 404, body: null }, context);
  assert.strictEqual(verdict.rule, 'segmented-name', 'PyPI gets the same finding: ' + verdict.rule);
  assert.strictEqual(verdict.verdict, 'block');
  assert.ok(verdict.reason.includes('requests') && verdict.reason.includes('dateutil'), verdict.reason);
  console.log('  ok   PyPI reads the same shape the same way');
}

// 9. Against the list the tool actually ships, so this is not only a fixture story.
{
  const data = require('../data/top-npm.json');
  const shipped = { popular: data.packages, topNames: new Set(data.packages.map((p) => p.name)) };
  const joined = judgeNpm('expressvalidator', { status: 404, body: null }, shipped);
  assert.strictEqual(joined.rule, 'segmented-name', 'expressvalidator against the shipped list: ' + joined.reason);
  assert.ok(/express/.test(joined.reason) && /validator/.test(joined.reason), joined.reason);
  const suffix = judgeNpm('chalkanimation', { status: 404, body: null }, shipped);
  assert.strictEqual(suffix.rule, 'segmented-name', 'chalkanimation against the shipped list: ' + suffix.reason);
  assert.ok(suffix.reason.includes('chalk'), suffix.reason);
  // lodashdebounce is not segmented, and for the better reason: it flattens to
  // lodash.debounce, which the shipped list carries as a package of its own, so the
  // typo rule points at the real name rather than inventing a word split.
  assert.strictEqual(segment('lodashdebounce', shipped.popular), null, 'lodashdebounce is lodash.debounce without its dot');
  const missing = judgeNpm('lodashdebounce', { status: 404, body: null }, shipped);
  assert.strictEqual(missing.rule, 'not-on-registry', 'so it is a name to correct, not a compound: ' + missing.rule);
  assert.strictEqual(missing.near && missing.near.name, 'lodash.debounce', 'and the correction is the real name');
  console.log('  ok   the shapes hold against the popular list the tool ships');
}

console.log('segmentation suite passed');

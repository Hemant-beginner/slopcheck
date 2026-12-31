'use strict';
// 16.4.0: the confusable table is data with a source. The look-alike rule already
// existed; the table behind it did not say where it came from, which is the
// difference between evidence and folklore. This test audits the data: every letter
// traces to a citation, every script has a name that fires, and the letters that
// NFKC already folds are not duplicated by hand.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { asciiSkeleton, lookAlike } = require('../src/rules.js');

const DOC = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'confusables.json'), 'utf8'));

// One name per script, written the way a squatter writes it, and the ASCII it reads as.
const FIXTURES = {
  cyrillic: ['l\u043edash', 'lodash'],
  greek: ['re\u03b1ct', 'react'],
  'latin-extended': ['\u0280eact', 'react'],
  armenian: ['\u0585ptimist', 'optimist'],
  cherokee: ['\u13f4abel', 'babel']
};

// 1. Every letter traces to a citation that names the document, where to find it, and
// when it was read.
{
  assert.ok(Object.keys(DOC.sources).length > 0, 'the table carries at least one source');
  for (const [key, source] of Object.entries(DOC.sources)) {
    for (const field of ['name', 'version', 'date', 'url', 'table', 'retrieved']) {
      assert.ok(source[field] && String(source[field]).trim(), key + ' needs a ' + field);
    }
    assert.match(source.url, /^https:\/\//, key + ' cites a URL');
    assert.match(source.date, /^\d{4}-\d{2}-\d{2}$/, key + ' dates the version it read');
    assert.match(source.retrieved, /^\d{4}-\d{2}-\d{2}$/, key + ' dates when it was read');
  }
  assert.match(DOC.generated, /^\d{4}-\d{2}-\d{2}$/, 'the table says when it was generated');
  assert.ok(DOC.note && DOC.note.length > 40, 'and what it is');
  for (const block of DOC.scripts) {
    assert.ok(DOC.sources[block.source], block.script + ' names a source that exists');
    assert.ok(block.note && block.note.length > 20, block.script + ' says why its letters are in the table');
  }
  console.log('  ok   every script cites a source with a version, a URL and the dates');
}

// 2. The letters themselves: one non-ASCII letter in, one ASCII letter out, and no
// letter claimed by two scripts, because the map can only hold one answer.
{
  const seen = new Map();
  for (const block of DOC.scripts) {
    const letters = Object.entries(block.letters);
    assert.ok(letters.length > 0, block.script + ' carries letters');
    for (const [from, to] of letters) {
      assert.strictEqual([...from].length, 1, from + ' is one character');
      assert.ok(from.codePointAt(0) > 127, from + ' is not ASCII, or it would need no entry');
      assert.strictEqual([...to].length, 1, to + ' is one character');
      assert.match(to, /^[a-z0-9]$/, to + ' is a lowercase ASCII letter or digit');
      assert.ok(!seen.has(from), from + ' is claimed by ' + seen.get(from) + ' and ' + block.script);
      seen.set(from, block.script);
    }
  }
  console.log('  ok   ' + seen.size + ' letters, each mapping to one ASCII letter and claimed once');
}

// 3. Every script in the table has a name that fires, so a script added without a
// fixture fails here rather than shipping unaudited.
{
  const scripts = DOC.scripts.map((b) => b.script).sort();
  assert.deepStrictEqual(scripts, Object.keys(FIXTURES).sort(),
    'every script in the table has a fixture, and every fixture is a script');
  for (const [script, [typed, expected]] of Object.entries(FIXTURES)) {
    const { skeleton, mapped } = asciiSkeleton(typed);
    assert.strictEqual(skeleton, expected, script + ': ' + typed + ' should read as ' + expected + ', got ' + skeleton);
    assert.ok(mapped, script + ': the name should be recorded as mapped');
    assert.deepStrictEqual(lookAlike(typed, new Set([expected])), { as: expected },
      script + ': ' + typed + ' should be a look-alike of ' + expected);
  }
  console.log('  ok   every script in the table has a name that fires the rule');
}

// 4. The forms NFKC already folds need no entry, and the table does not carry them:
// fullwidth and the mathematical alphanumerics are folded before the map is read.
{
  const fullwidth = '\uff52\uff45\uff41\uff43\uff54';       // ｒｅａｃｔ
  const maths = '\ud835\udcfb\ud835\udcee\ud835\udcb6\ud835\udcb8\ud835\udcc9'; // 𝐫𝐞𝐚𝐜𝐭
  assert.strictEqual(asciiSkeleton(fullwidth).skeleton, 'react');
  assert.strictEqual(asciiSkeleton(maths).skeleton, 'react');
  const held = new Set();
  for (const block of DOC.scripts) for (const from of Object.keys(block.letters)) held.add(from);
  for (const ch of fullwidth + maths) assert.ok(!held.has(ch), ch + ' is folded by NFKC and needs no entry');
  console.log('  ok   the forms NFKC folds are not duplicated in the table');
}

// 5. An ASCII name is not this rule's business at all.
{
  assert.strictEqual(asciiSkeleton('lodash').mapped, false);
  assert.strictEqual(lookAlike('lodash', new Set(['lodash'])), null);
  console.log('  ok   an ASCII name is left to the spelling rules');
}

console.log('confusables suite passed');

'use strict';
// 16.9.0: rule precision. `corpus --precision` prints, per rule, how many findings the
// real names produced, so a noisy rule is visible before a user meets it. A rule that
// fires twice on the shipped projects is a rule that will fire on every project.
const assert = require('assert');
const path = require('path');
const { spawnSync } = require('child_process');
const { summarise, precision, renderPrecision } = require('../src/corpus.js');
const { RULES } = require('../src/rules.js');
const { nearest } = require('../src/distance.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. Every rule is listed, with its count, and nothing fires on real names.
{
  const res = run(['corpus', '--precision']);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  for (const id of Object.keys(RULES)) {
    assert.ok(new RegExp('^\\s+' + id + '\\s+\\d+$', 'm').test(res.stdout), id + ' should have a row:\n' + res.stdout);
  }
  assert.match(res.stdout, /0 finding\(s\) on \d+ real name\(s\)/);
  console.log('  ok   every rule has a row, and none of them fires on a real name');
}

// 2. The same numbers in JSON, so a CI job can read them.
{
  const doc = JSON.parse(run(['corpus', '--precision', '--json']).stdout);
  assert.strictEqual(doc.findings, 0);
  assert.strictEqual(doc.rows.length, Object.keys(RULES).length);
  for (const row of doc.rows) {
    assert.ok(RULES[row.rule], row.rule + ' is a rule');
    assert.strictEqual(typeof row.findings, 'number');
  }
  console.log('  ok   the counts are readable as JSON, one row per rule');
}

// 3. A finding is counted against the rule that produced it, which is the whole point:
// a noisy rule is named, not merely counted.
{
  const summary = summarise([
    { root: '/tmp/one', results: [
      { name: 'a', verdict: 'ok' },
      { name: 'b', verdict: 'warn', rule: 'near-name', reason: 'one keystroke from c' },
      { name: 'c', verdict: 'block', rule: 'near-name', reason: 'one keystroke from d' },
      { name: 'd', verdict: 'block', rule: 'look-alike', reason: 'reads as e' }
    ] }
  ]);
  const doc = precision(summary, Object.keys(RULES));
  const by = Object.fromEntries(doc.rows.map((r) => [r.rule, r.findings]));
  assert.strictEqual(by['near-name'], 2, 'two findings for the rule that made them');
  assert.strictEqual(by['look-alike'], 1);
  assert.strictEqual(by['clean'], 0, 'a rule that produced nothing reads zero');
  const text = renderPrecision(doc);
  assert.match(text, /near-name\s+2/);
  assert.match(text, /3 finding\(s\)/);
  console.log('  ok   a finding is counted against the rule that produced it');
}

// 4. The tie-break behind the count: the plural fold must not point a typo at the
// shorter name. `reqeusts` is one step from `requests` and two from `request`.
{
  const popular = [{ name: 'request', weekly: 11888411 }, { name: 'requests', weekly: 60000000 }];
  const found = nearest('reqeusts', popular, 2);
  assert.strictEqual(found.name, 'requests', 'the suggestion is the name that was meant: ' + found.name);
  assert.strictEqual(found.distance, 1);
  console.log('  ok   a folded distance still points at the name the person meant');
}

console.log('corpus-precision suite passed');

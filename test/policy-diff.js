'use strict';
// 9.4.0: `policy diff`. A policy lands on everyone's build at once, so what it changes is
// worth reading before it does: which rules got stricter or looser, which names were
// silenced, which settings moved.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function files(a, b) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-pdiff-'));
  const pa = path.join(dir, 'a.json');
  const pb = path.join(dir, 'b.json');
  fs.writeFileSync(pa, JSON.stringify(a));
  if (b !== null) fs.writeFileSync(pb, JSON.stringify(b));
  return { dir, pa, pb };
}
function run(...args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const BEFORE = { rules: { 'near-name': 'block', 'too-new': 'warn', 'near-name-two-edits': 'warn' }, ignore: ['npm:lodahs'], failOn: 'block' };
const AFTER = { rules: { 'near-name': 'warn', 'too-new': 'block', 'look-alike': 'block' }, ignore: ['npm:lodahs', 'npm:reactt'], failOn: 'warn', minAgeDays: 7 };

// 1. Every kind of move is named: a rule made looser, a rule added, a rule setting
//    removed, a name newly ignored, and a setting that moved.
{
  const { pa, pb } = files(BEFORE, AFTER);
  const res = run('policy', 'diff', pa, pb, '--json');
  assert.strictEqual(res.status, 0, res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.schemaVersion, SCHEMA_VERSION);
  const find = (pred) => doc.changes.find(pred);
  assert.ok(find((c) => c.rule === 'near-name' && c.direction === 'looser'), 'block -> warn is looser');
  assert.ok(find((c) => c.rule === 'look-alike' && c.direction === 'added'), 'a new rule setting is added');
  assert.ok(find((c) => c.rule === 'too-new' && c.direction === 'stricter'), 'warn -> block is stricter');
  assert.ok(find((c) => c.rule === 'near-name-two-edits' && c.direction === 'removed'), 'a removed setting is named');
  assert.ok(find((c) => c.key === 'ignore' && c.entry === 'npm:reactt' && c.direction === 'added'), 'a newly ignored name is named, not the whole list');
  assert.ok(find((c) => c.key === 'failOn' && c.from === 'block' && c.to === 'warn'), 'a moved setting shows both sides');
  assert.strictEqual(doc.counts.stricter, 1, 'one rule got stricter');
  assert.strictEqual(doc.counts.looser, 1, 'and one got looser');
  assert.strictEqual(doc.counts.silenced, 1, 'one name was newly silenced');
  console.log('  ok   every kind of policy move is named, rule by rule');
}

// 2. The same policy against itself changes nothing, and says so rather than printing an
//    empty table.
{
  const { pa, pb } = files(BEFORE, BEFORE);
  const res = run('policy', 'diff', pa, pb);
  assert.strictEqual(res.status, 0);
  assert.match(res.stdout, /the two policies say the same thing/);
  const doc = JSON.parse(run('policy', 'diff', pa, pb, '--json').stdout);
  assert.deepStrictEqual(doc.changes, []);
  assert.strictEqual(doc.summary, 'the two policies say the same thing');
  console.log('  ok   the same policy twice is no change, said in words');
}

// 3. A policy that will not load is a refusal before anything is compared: a diff against
//    a file the tool cannot read would be a guess.
{
  const { dir, pa } = files(BEFORE, null);
  const missing = path.join(dir, 'nope.json');
  const res = run('policy', 'diff', pa, missing);
  assert.strictEqual(res.status, 2, 'a missing file is exit 2');
  assert.match(res.stderr, /no policy file at/);
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, JSON.stringify({ rules: { 'no-such-rule': 'warn' } }));
  const badRes = run('policy', 'diff', pa, bad);
  assert.strictEqual(badRes.status, 2, 'an unknown rule is exit 2');
  assert.match(badRes.stderr, /unknown rule/);
  console.log('  ok   a policy that will not load is refused before anything is compared');
}

// 4. One file is not a diff.
{
  const { pa } = files(BEFORE, AFTER);
  const res = run('policy', 'diff', pa);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /give two policy files/);
  console.log('  ok   one file is not a diff');
}

console.log('policy-diff suite passed');

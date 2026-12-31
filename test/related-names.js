'use strict';
// 16.5.0: related names. `colors` and `color`, `lodash` and `lodash-es`: the same name
// with a variant marker on it. These are the most common false positive in the tool's
// own corpus, and a note is the honest answer. The note never changes a verdict and
// never becomes a finding, so it cannot count against a project.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { related } = require('../src/related.js');
const { judgeNpm, judgePypi, RULE_META, RULES, catalogue } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

const POPULAR = [{ name: 'colors', weekly: 30000000 }, { name: 'lodash', weekly: 190000000 },
  { name: 'chalk', weekly: 90000000 }, { name: 'react', weekly: 25000000 }];
function ctx() { return { popular: POPULAR, topNames: new Set(POPULAR.map((p) => p.name)) }; }
function info(weekly, over = {}) {
  return { status: 200, body: { description: 'a package', created: '2019-01-01T00:00:00Z', maintainers: [{}, {}], ...over }, downloads: { weekly } };
}

// 1. The two pairs the plan names are read as variants, in both directions.
{
  assert.deepStrictEqual(related('color', POPULAR), { base: 'colors', marker: 's', shape: 'base' });
  assert.deepStrictEqual(related('lodash-es', POPULAR), { base: 'lodash', marker: 'es', shape: 'suffix' });
  assert.deepStrictEqual(related('chalkjs', POPULAR), { base: 'chalk', marker: 'js', shape: 'suffix' });
  assert.strictEqual(related('lodahs', POPULAR), null, 'a misspelling is not a variant');
  assert.strictEqual(related('react', POPULAR), null, 'the popular name itself is not a variant');
  console.log('  ok   the named pairs are variants, and a misspelling is not');
}

// 2. The pair produces a note, and the note names both spellings.
{
  const result = judgeNpm('color', info(20000000), ctx());
  assert.strictEqual(result.verdict, 'ok', 'a name with an audience is ok: ' + result.verdict);
  assert.ok(result.note, 'and it carries a note');
  assert.ok(result.note.includes('colors') && result.note.includes('color'), result.note);
  assert.strictEqual(result.rule, 'clean', 'the rule is still the one that decided the verdict');
  console.log('  ok   a related pair produces a note that names both spellings');
}

// 3. The note never changes a verdict. A name that blocked still blocks, a name that
// warned still warns, and a name that was clean is still clean.
{
  const blocked = judgeNpm('chalks', info(500), ctx());
  assert.strictEqual(blocked.verdict, 'block', 'a plural typosquat still blocks: ' + blocked.verdict);
  assert.strictEqual(blocked.rule, 'near-name', 'and the finding is the one it earned: ' + blocked.rule);
  assert.ok(blocked.note, 'with the variant note beside it');
  assert.strictEqual(blocked.near.name, 'chalk', 'and the suggestion is unchanged');

  const missing = judgeNpm('lodash-es', { status: 404, body: null }, ctx());
  assert.strictEqual(missing.verdict, 'block', 'a name that is not on the registry still blocks');
  assert.ok(missing.note, 'and carries the note');

  const clean = judgeNpm('reactjs', info(400000), ctx());
  assert.strictEqual(clean.verdict, 'ok', 'a real package with an audience stays ok');
  assert.ok(clean.note, 'with its note');
  console.log('  ok   the note never changes a verdict, in either direction');
}

// 4. `related-name` is a note-only rule: no verdict, no finding, and it is in the
// catalogue so a policy can read it.
{
  assert.strictEqual(RULE_META['related-name'].severity, 'ok', 'the rule carries no severity of its own');
  assert.ok(RULES['related-name'], 'and it has a sentence');
  assert.ok(catalogue().some((r) => r.id === 'related-name'), 'and it is in the catalogue');
  for (const verdict of ['block', 'warn', 'unknown']) {
    const result = judgeNpm('chalks', verdict === 'block' ? info(500) : info(500), ctx());
    assert.notStrictEqual(result.rule, 'related-name', 'the note is never the rule that decided a verdict');
  }
  console.log('  ok   related-name is a note-only rule, and never a finding');
}

// 5. A scan carries the note in its report, and the note does not turn a clean scan
// into a failing one.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-related-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: { color: '^4.0.0' } }));
  const cache = {
    'npm:color': { t: Date.now(), v: { status: 200, body: { name: 'color', latest: '4.2.3', versions: ['4.2.3'], maintainers: ['x', 'y'], hasProjectUrls: true, created: '2019-01-01T00:00:00Z' } }, pinned: true },
    'npmv:color@4.2.3': { t: Date.now(), v: { status: 200, body: { version: '4.2.3' } }, pinned: true },
    'dl:color': { t: Date.now(), v: { status: 200, body: { weekly: 20000000 } }, pinned: true }
  };
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify(cache));
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--json'],
    { cwd: ROOT, encoding: 'utf8' });
  const doc = JSON.parse(res.stdout);
  const pkg = doc.packages[0];
  assert.strictEqual(pkg.verdict, 'ok', 'the scan verdict is the registry answer: ' + pkg.verdict);
  assert.ok(pkg.note && pkg.note.includes('colors'), 'and the note rides in the report: ' + JSON.stringify(pkg.note));
  assert.strictEqual(res.status, 0, 'a note does not fail the run: ' + res.status);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a scan carries the note, and the note does not fail the run');
}

console.log('related-names suite passed');

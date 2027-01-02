'use strict';
// 26.7.0: the digest. One paragraph a lead can read: what changed since last time, what needs a
// person, and what was accepted. It is the only part of the output a manager reads, so it is
// checked against the report rather than trusted.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function fleet() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-digest-'));
  for (const [name, deps] of [['a', { expresss: '^4.0.0', lodahs: '^4.0.0' }], ['b', { reqeusts: '^2.0.0' }]]) {
    fs.mkdirSync(path.join(dir, name));
    fs.writeFileSync(path.join(dir, name, 'package.json'), JSON.stringify({ name, version: '1.0.0', dependencies: deps }, null, 2));
  }
  fs.writeFileSync(path.join(dir, 'a', 'CODEOWNERS'), '* @acme/core\n');
  fs.writeFileSync(path.join(dir, 'fleet.json'), JSON.stringify({ roots: ['a', 'b'] }));
  return dir;
}

const digest = (dir, extra = []) => run(['digest', '--fleet', path.join(dir, 'fleet.json'), '--offline', '--cache', CACHE].concat(extra));

// 1. A fleet run gives one paragraph, and its numbers are the report's numbers.
{
  const dir = fleet();
  const res = digest(dir);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const paragraph = res.stdout.trim();
  assert.ok(!paragraph.includes('\n'), 'the digest is one paragraph, not a table:\n' + paragraph);
  assert.match(paragraph, /^First digest: across 2 repositories, 3 names need a person \(2 blocked, 0 warned, 1 unchecked\)/);
  // The same facts, from the report the tool already writes for the same roots.
  let blocked = 0;
  let warned = 0;
  let unchecked = 0;
  for (const name of ['a', 'b']) {
    const scan = JSON.parse(run(['check', path.join(dir, name), '--offline', '--cache', CACHE, '--ci', '--json']).stdout);
    blocked += scan.summary.blocked;
    warned += scan.summary.warned;
    unchecked += scan.summary.unknown;
  }
  assert.match(paragraph, new RegExp('\\(' + blocked + ' blocked, ' + warned + ' warned, ' + unchecked + ' unchecked\\)'),
    'the paragraph counts what the report counts:\n' + paragraph);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a fleet run becomes one paragraph whose numbers are the report\'s numbers');
}

// 2. What changed since last time, and what still needs a person, after a fix.
{
  const dir = fleet();
  digest(dir);
  fs.writeFileSync(path.join(dir, 'a', 'package.json'),
    JSON.stringify({ name: 'a', version: '1.0.0', dependencies: { expresss: '^4.0.0' } }, null, 2));
  const res = digest(dir);
  const paragraph = res.stdout.trim();
  assert.match(paragraph, /^Since the last digest on \d{4}-\d{2}-\d{2}, 1 name was fixed across 2 repositories\./);
  assert.match(paragraph, /2 names need a person \(1 blocked, 0 warned, 1 unchecked\)/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the next digest says what was fixed and what still needs a person');
}

// 3. A new finding is named as new, and the owners carry the work when the trees know them.
{
  const dir = fleet();
  digest(dir);
  fs.writeFileSync(path.join(dir, 'b', 'package.json'),
    JSON.stringify({ name: 'b', version: '1.0.0', dependencies: { reqeusts: '^2.0.0', chalkk: '^5.0.0' } }, null, 2));
  const paragraph = digest(dir).stdout.trim();
  assert.match(paragraph, /1 name is new/, paragraph);
  assert.match(paragraph, /The work sits with @acme\/core/, 'a lead reads a team name faster than a count:\n' + paragraph);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a new finding is named as new, and the paragraph names who has the work');
}

// 4. The memory of the last digest lives beside the fleet file, and --state moves it.
{
  const dir = fleet();
  digest(dir);
  const state = JSON.parse(fs.readFileSync(path.join(dir, '.slopwright-digest.json'), 'utf8'));
  assert.match(state.at, /^\d{4}-\d{2}-\d{2}$/);
  assert.strictEqual(state.findings.length, 3);
  assert.deepStrictEqual(state.findings.map((f) => f.name).sort(), ['expresss', 'lodahs', 'reqeusts']);
  const moved = digest(dir, ['--state', path.join(dir, 'elsewhere.json')]);
  assert.strictEqual(moved.status, 0, moved.stdout + moved.stderr);
  assert.ok(fs.existsSync(path.join(dir, 'elsewhere.json')), '--state puts the memory where it is asked for');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the last digest is remembered beside the fleet file, and --state can move it');
}

// 5. One tree, one paragraph, and it says so in the singular.
{
  const dir = fleet();
  const res = run(['digest', path.join(dir, 'a'), '--offline', '--cache', CACHE]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout.trim(), /^First digest: across this repository, 2 names need a person/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a single tree gives the same paragraph in the singular');
}

console.log('digest suite passed');

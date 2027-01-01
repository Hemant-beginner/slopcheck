'use strict';
// 21.3.0: the allow file. `.slopwright/allow` is read by the gate and not by check, so
// the two audiences get the two answers they want: an install proceeds past what the
// repository already decided, and a reviewer still sees the name in the report.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const { validate } = require(path.join(ROOT, 'src', 'schema.js'));
const ADD_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'add.schema.json'), 'utf8'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-allow-'));
const CACHE = path.join(dir, 'cache.json');
const now = Date.now();
const notFound = { t: now, pinned: true, v: { status: 404, body: null } };
fs.writeFileSync(CACHE, JSON.stringify({
  'npm:lodahs': { t: now, pinned: true, v: { status: 200, body: { name: 'lodahs', latest: '0.0.1-security',
    versions: ['0.0.1-security'], created: '2019-11-25T00:00:00Z', maintainers: ['x'], hasProjectUrls: false } } },
  'npm:expresss': notFound,
  'npm:express': { t: now, pinned: true, v: { status: 200, body: { name: 'express', latest: '5.0.0',
    versions: ['5.0.0'], created: '2010-01-01T00:00:00Z', maintainers: ['x'], hasProjectUrls: true } } },
  'dl:express': { t: now, pinned: true, v: { status: 200, body: { weekly: 200000000 } } }
}));
const offline = ['--offline', '--cache', CACHE];

function tree(files) {
  const made = fs.mkdtempSync(path.join(dir, 't-'));
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(made, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return made;
}
function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}
const manifest = JSON.stringify({ name: 'd', version: '1.0.0', dependencies: { lodahs: '^1.0.0', expresss: '^1.0.0' } }, null, 2) + '\n';

// 1. A name the file accepts passes the gate, and the document still says what the name is.
{
  const made = tree({
    'package.json': manifest,
    '.slopwright/allow': '# decisions\nnpm:lodahs 2027-06-01 security-holding placeholder, vendored tree only\n'
  });
  const res = run(['add', 'npm', 'lodahs'].concat(offline, ['--json']), made);
  assert.strictEqual(res.status, 0, 'an accepted name passes the gate: ' + res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.verdict, 'block', 'the verdict is still what the name is');
  assert.deepStrictEqual(validate(ADD_SCHEMA, doc), [], 'and the document still matches its schema');
  assert.strictEqual(doc.allow.state, 'active');
  assert.strictEqual(doc.allow.until, '2027-06-01');
  assert.match(doc.allow.reason, /security-holding placeholder/, 'the reason is carried, not just the name');
  assert.ok(doc.allow.file.endsWith(path.join('.slopwright', 'allow')), 'and the file it came from: ' + doc.allow.file);
  const text = run(['add', 'npm', 'lodahs'].concat(offline), made).stdout;
  assert.match(text, /allow\s+.*until 2027-06-01: security-holding placeholder/, 'the person sees why it passed: ' + text);
  console.log('  ok   an accepted name passes the gate, and the verdict is still block');
}

// 2. The scan does not read the file: the reviewer still sees the name.
{
  const made = tree({
    'package.json': manifest,
    '.slopwright/allow': 'npm:lodahs never security-holding placeholder\nnpm:expresss never accepted for now\n'
  });
  const scan = run(['check', made].concat(offline, ['--json']), made);
  assert.strictEqual(scan.status, 1, 'the scan still fails on the names the gate accepts: ' + scan.stderr);
  const doc = JSON.parse(scan.stdout);
  const names = doc.packages.map((p) => p.name);
  assert.ok(names.includes('lodahs') && names.includes('expresss'),
    'both accepted names are still in the report: ' + names.join(', '));
  console.log('  ok   the scan reports what the gate accepts');
}

// 3. An acceptance expires: the gate refuses again, and says when it lapsed.
{
  const made = tree({
    'package.json': manifest,
    '.slopwright/allow': 'npm:expresss 2020-01-01 a decision that has lapsed\n'
  });
  const res = run(['add', 'npm', 'expresss', '--write'].concat(offline), made);
  assert.strictEqual(res.status, 1, 'an expired acceptance refuses the name: ' + res.stdout);
  assert.match(res.stdout, /the acceptance for this name expired on 2020-01-01/, 'and names the date: ' + res.stdout);
  assert.match(res.stdout, /not written: the acceptance for this name expired on 2020-01-01/, 'and the write is refused too');
  console.log('  ok   an acceptance lapses on its date and the gate refuses again');
}

// 4. never never expires.
{
  const made = tree({ 'package.json': manifest, '.slopwright/allow': 'npm:expresss never accepted for good\n' });
  assert.strictEqual(run(['add', 'npm', 'expresss'].concat(offline), made).status, 0, 'never does not expire');
  console.log('  ok   never does not expire');
}

// 5. --write follows the gate: accepted is written, refused is not.
{
  const made = tree({
    'package.json': '{\n  "name": "d",\n  "dependencies": {\n    "express": "^5.0.0"\n  }\n}\n',
    '.slopwright/allow': 'npm:lodahs never security-holding placeholder\n'
  });
  const res = run(['add', 'npm', 'lodahs', '--write'].concat(offline), made);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.ok(fs.readFileSync(path.join(made, 'package.json'), 'utf8').includes('"lodahs"'), 'the accepted name is written');
  const refused = run(['add', 'npm', 'expresss', '--write'].concat(offline), made);
  assert.strictEqual(refused.status, 1);
  assert.ok(!fs.readFileSync(path.join(made, 'package.json'), 'utf8').includes('"expresss"'), 'the refused name is not');
  console.log('  ok   --write follows the gate, not the name');
}

// 6. A file this cannot read is a refusal, not an empty file.
{
  const cases = [
    ['npm:lodahs 2027-06-01', /missing its reason/],
    ['npm:lodahs tomorrow a reason', /is neither/],
    ['npm lodahs 2027-06-01 a reason', /ecosystem:name/],
    ['rubies:rails never a reason', /not an ecosystem this tool knows/]
  ];
  for (const [line, expected] of cases) {
    const made = tree({ 'package.json': manifest, '.slopwright/allow': line + '\n' });
    const res = run(['add', 'npm', 'lodahs'].concat(offline), made);
    assert.strictEqual(res.status, 2, 'a line it cannot read refuses the gate: ' + line + ' -> ' + res.status);
    assert.match(res.stderr, expected, 'and says what is wrong with it: ' + res.stderr);
    assert.match(res.stderr, /:1:/, 'and which line: ' + res.stderr);
  }
  console.log('  ok   a file it cannot read fails closed and names the line');
}

// 7. The reviewer's view, and the nearest file wins.
{
  const made = tree({
    'package.json': manifest,
    '.slopwright/allow': 'npm:lodahs 2027-06-01 placeholder\nnpm:expresss 2020-01-01 lapsed\n'
  });
  const listed = run(['allow'], made);
  assert.strictEqual(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, /npm:lodahs\s+2027-06-01\s+accepted\s+placeholder/, 'the entry and its state: ' + listed.stdout);
  assert.match(listed.stdout, /npm:expresss\s+2020-01-01\s+expired\s+lapsed/, 'the lapsed one is marked: ' + listed.stdout);
  assert.match(listed.stdout, /1 expired: the gate refuses those again/, 'and the count is said out loud');
  // From a subdirectory the repository's decision is still found.
  fs.mkdirSync(path.join(made, 'src', 'deep'), { recursive: true });
  const deep = run(['add', 'npm', 'lodahs'].concat(offline), path.join(made, 'src', 'deep'));
  assert.strictEqual(deep.status, 0, 'the file is found from a subdirectory: ' + deep.stdout + deep.stderr);
  const empty = tree({ 'package.json': manifest });
  assert.match(run(['allow'], empty).stdout, /no \.slopwright\/allow in this tree/, 'and a tree with none says so');
  console.log('  ok   the reviewer sees every acceptance, and the file is found from a subdirectory');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('  allow suite passed');

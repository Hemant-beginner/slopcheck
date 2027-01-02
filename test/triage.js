'use strict';
// 27.0.0: triage. One command turns a scan into a queue with owners, decisions and a ledger, as a
// single schema-pinned document. Proved by a fixture of forty findings across six files and two
// owners, where the document matches a checked-in expected one, and by a second run after fixes
// that shrinks the queue by exactly the number fixed.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const EXPECTED = path.join(ROOT, 'test', 'fixtures', 'triage-expected.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// Six files, two owners, forty findings: four names held by the registry's security, four ranges
// the tool cannot satisfy, and thirty-two names nobody has answered for.
const FILES = {
  'src/api/a.js': ['expresss', 'chalkk', 'accepts', 'after', 'array-flatten', 'body-parser', 'chalk'],
  'src/api/b.js': ['lodahs', 'prettierr', 'connect-redis', 'content-disposition', 'content-type', 'cookie', 'cookie-parser'],
  'src/web/c.js': ['ghostone', 'ghosttwo', 'ghostthree', 'ghostfour', 'ghostfive', 'ghostsix', 'ghostseven'],
  'src/web/d.js': ['ghosteight', 'ghostnine', 'ghosten', 'ghosteleven', 'ghosttwelve', 'ghostthirteen', 'ghostfourteen'],
  'src/db/e.js': ['ghostfifteen', 'ghostsixteen', 'ghostseventeen', 'ghosteighteen', 'ghostnineteen', 'ghosttwenty', 'ghosttwentyone'],
  'src/db/f.js': ['ghosttwentytwo', 'ghosttwentythree', 'ghosttwentyseven', 'ghosttwentyeight', 'ghosttwentynine',
    'ghostthirty', 'ghostthirtyone', 'ghostthirtytwo', 'ghostthirtythree', 'ghostthirtyfour', 'ghostthirtyfive', 'ghostthirtysix'],
};
const RANGES = { accepts: 'latest', after: '>=', 'array-flatten': 'x.y', 'body-parser': 'latest', chalk: '>=', 'connect-redis': 'x.y' };

function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-triage-'));
  const deps = {};
  for (const [file, names] of Object.entries(FILES)) {
    fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), names.map((n) => "import x from '" + n + "';\n").join(''));
    for (const name of names) deps[name] = RANGES[name] || '^1.0.0';
  }
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'triage-app', version: '1.0.0', dependencies: deps }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'CODEOWNERS'), '* @acme/web\n/src/api/ @acme/platform\n');
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({
    ignore: [{ name: 'ghostone', reason: 'audited by hand', owner: '@hemant', decided: '2026-12-20' }],
  }, null, 2) + '\n');
  return dir;
}

// The document carries the tree's path and the day it was made; everything else is the record.
function normalise(doc) {
  const copy = JSON.parse(JSON.stringify(doc));
  copy.root = '<root>';
  copy.generated = '<date>';
  return copy;
}

const triage = (dir, extra = []) => {
  const res = run(['triage', dir, '--offline', '--cache', CACHE, '--json'].concat(extra));
  return { res, doc: res.status === 0 ? JSON.parse(res.stdout) : null };
};

// 1. Forty findings, six files, two owners - and the document matches the one checked in.
{
  const dir = tree();
  const { res, doc } = triage(dir);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const total = doc.counts.mustFix + doc.counts.accept + doc.counts.ask;
  assert.strictEqual(total, 40, 'forty findings: ' + JSON.stringify(doc.counts));
  assert.deepStrictEqual(doc.owners.map((o) => o.owner).sort(), ['@acme/platform', '@acme/web'],
    'two owners, from the CODEOWNERS file');
  const actual = normalise(doc);
  if (process.env.TRIAGE_WRITE === '1') fs.writeFileSync(EXPECTED, JSON.stringify(actual, null, 2) + '\n');
  const expected = JSON.parse(fs.readFileSync(EXPECTED, 'utf8'));
  assert.deepStrictEqual(actual, expected, 'the document matches the checked-in expected document');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   forty findings across six files and two owners match the checked-in document');
}

// 2. A second run after fixes shrinks the queue by exactly the number fixed, and the decisions
//    and the ledger are still there - a proof document is not a snapshot of the findings alone.
{
  const dir = tree();
  const first = triage(dir).doc;
  const before = first.counts.mustFix + first.counts.accept + first.counts.ask;
  // Fix five: two typos and three names nobody had answered for.
  const deps = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).dependencies;
  for (const gone of ['expresss', 'lodahs', 'ghostthree', 'ghostfour', 'ghostfive']) delete deps[gone];
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'triage-app', version: '1.0.0', dependencies: deps }, null, 2) + '\n');
  for (const [file, names] of Object.entries(FILES)) {
    const keep = names.filter((n) => !['expresss', 'lodahs', 'ghostthree', 'ghostfour', 'ghostfive'].includes(n));
    fs.writeFileSync(path.join(dir, file), keep.map((n) => "import x from '" + n + "';\n").join(''));
  }
  const second = triage(dir).doc;
  const after = second.counts.mustFix + second.counts.accept + second.counts.ask;
  assert.strictEqual(before - after, 5, 'the queue shrank by exactly the number fixed: ' + before + ' -> ' + after);
  assert.strictEqual(second.counts.decisions, first.counts.decisions, 'the decisions are unchanged');
  assert.deepStrictEqual(second.decisions, first.decisions, 'and they say the same thing');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a second run after fixes shrinks the queue by exactly the number fixed');
}

// 3. The same document as a page a person reads, with the same counts and the owners named.
{
  const dir = tree();
  const res = run(['triage', dir, '--offline', '--cache', CACHE]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const page = fs.readFileSync(path.join(dir, 'triage.md'), 'utf8');
  assert.match(page, /^# Triage$/m);
  assert.match(page, /\*\*8 must fix, 0 accept, 32 ask\*\*/, page.split('\n').slice(0, 8).join('\n'));
  assert.match(page, /## Owners/);
  assert.match(page, /- @acme\/platform: \d+ finding\(s\), \d+ blocked/);
  assert.match(page, /## Must fix \(8\)/);
  assert.match(page, /## Ask \(32\)/);
  assert.match(page, /## Decisions/);
  assert.match(page, /audited by hand/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the page says the same thing, with the owners and the decisions');
}

// 4. The document is schema-pinned like every other document this tool writes.
{
  const dir = tree();
  const { doc } = triage(dir);
  const errors = require('../src/schema.js').validate(doc, require('../schema/triage.schema.json'));
  assert.deepStrictEqual(errors, [], 'triage --json matches schema/triage.schema.json: ' + errors.join('; '));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   triage --json matches schema/triage.schema.json');
}

console.log('triage suite passed');

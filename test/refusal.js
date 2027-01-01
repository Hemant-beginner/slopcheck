'use strict';
// 21.4.0: the refusal document. The test is a consumer: it reads the document the gate
// wrote, applies the fix it names without a person in the loop, and re-runs to a pass.
// That is the whole claim - an agent handed an exit code guesses, an agent handed this
// document fixes the tree.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const { validate } = require(path.join(ROOT, 'src', 'schema.js'));
const REFUSAL_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'refusal.schema.json'), 'utf8'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-refusal-'));
const CACHE = path.join(dir, 'cache.json');
const now = Date.now();
const notFound = { t: now, pinned: true, v: { status: 404, body: null } };
fs.writeFileSync(CACHE, JSON.stringify({
  'npm:lodahs': { t: now, pinned: true, v: { status: 200, body: { name: 'lodahs', latest: '0.0.1-security',
    versions: ['0.0.1-security'], created: '2019-11-25T00:00:00Z', maintainers: ['x'], hasProjectUrls: false } } },
  'npm:lodash': { t: now, pinned: true, v: { status: 200, body: { name: 'lodash', latest: '4.18.1',
    versions: ['4.18.1'], created: '2012-04-23T00:00:00Z', maintainers: ['x'], hasProjectUrls: true } } },
  'dl:lodash': { t: now, pinned: true, v: { status: 200, body: { weekly: 190000000 } } },
  'npm:qqqqzzzz': notFound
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

// 1. The consumer: read the refusal, apply the fix it names, re-run to a pass.
{
  const made = tree({ 'package.json': '{\n  "name": "d",\n  "version": "1.0.0",\n  "dependencies": {\n    "lodahs": "^4.0.0"\n  }\n}\n' });
  const refused = run(['add', 'npm', 'lodahs'].concat(offline, ['--json']), made);
  assert.strictEqual(refused.status, 1, 'the gate refuses: ' + refused.stdout + refused.stderr);
  const doc = JSON.parse(refused.stdout);
  assert.deepStrictEqual(validate(REFUSAL_SCHEMA, doc.refusal), [], 'the refusal matches its schema');
  assert.strictEqual(doc.refusal.fix.kind, 'rename');
  assert.strictEqual(doc.refusal.fix.to, 'lodash');
  assert.strictEqual(doc.refusal.fix.edits.length, 1, 'the wrong name is written in one place: ' + JSON.stringify(doc.refusal.fix.edits));
  const edit = doc.refusal.fix.edits[0];
  assert.strictEqual(edit.file, 'package.json');
  assert.strictEqual(edit.line, 5);
  assert.strictEqual(edit.from, 'lodahs');
  assert.strictEqual(edit.to, 'lodash');

  // The consumer, applying nothing but the document.
  const file = path.join(made, edit.file);
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  assert.ok(lines[edit.line - 1].includes(edit.from), 'the edit points at the line it says it does');
  lines[edit.line - 1] = lines[edit.line - 1].split(edit.from).join(edit.to);
  fs.writeFileSync(file, lines.join('\n'));

  const again = run(['add', 'npm', edit.to].concat(offline, ['--json']), made);
  assert.strictEqual(again.status, 0, 'the fixed name passes the gate: ' + again.stdout);
  assert.strictEqual(JSON.parse(again.stdout).refusal, null, 'and there is nothing left to refuse');
  const scan = run(['check', made].concat(offline), made);
  assert.strictEqual(scan.status, 0, 'and the tree scans clean: ' + scan.stdout);
  console.log('  ok   a consumer reads the refusal, applies the fix and re-runs to a pass');
}

// 2. The command in the document is the command that works.
{
  const made = tree({ 'package.json': '{\n  "name": "d",\n  "dependencies": {\n    "lodahs": "^4.0.0"\n  }\n}\n' });
  const doc = JSON.parse(run(['add', 'npm', 'lodahs'].concat(offline, ['--json']), made).stdout);
  const command = doc.refusal.fix.command.split(' ').slice(1); // drop `slopwright`
  const ran = run(command.concat(offline), made);
  assert.strictEqual(ran.status, 0, 'the named command runs: ' + ran.stdout + ran.stderr);
  assert.ok(fs.readFileSync(path.join(made, 'package.json'), 'utf8').includes('"lodash"'), 'and writes the right name');
  console.log('  ok   the command the document names is the command that writes the fix');
}

// 3. No rename to make: the document says so instead of guessing.
{
  const made = tree({ 'package.json': '{\n  "dependencies": {\n    "qqqqzzzz": "^1.0.0"\n  }\n}\n' });
  const doc = JSON.parse(run(['add', 'npm', 'qqqqzzzz'].concat(offline, ['--json']), made).stdout);
  assert.deepStrictEqual(validate(REFUSAL_SCHEMA, doc.refusal), []);
  assert.strictEqual(doc.refusal.fix.kind, 'none');
  assert.match(doc.refusal.fix.why, /close enough/, 'and says why there is none: ' + JSON.stringify(doc.refusal.fix));
  assert.ok(!doc.refusal.fix.edits, 'no edits are invented');
  console.log('  ok   a name that is not a typo gets a refusal with no rename and a reason');
}

// 4. A pass is not a refusal, and neither is an accepted name.
{
  const clean = tree({ 'package.json': '{\n  "dependencies": {\n    "lodash": "^4.0.0"\n  }\n}\n' });
  const ok = JSON.parse(run(['add', 'npm', 'lodash'].concat(offline, ['--json']), clean).stdout);
  assert.strictEqual(ok.refusal, null, 'a clean name has nothing to refuse');
  const accepted = tree({
    'package.json': '{\n  "dependencies": {\n    "lodahs": "^4.0.0"\n  }\n}\n',
    '.slopwright/allow': 'npm:lodahs never this repository decided to keep it\n'
  });
  const allowed = run(['add', 'npm', 'lodahs'].concat(offline, ['--json']), accepted);
  assert.strictEqual(allowed.status, 0, 'the acceptance passes the gate');
  assert.strictEqual(JSON.parse(allowed.stdout).refusal, null, 'and there is nothing to refuse');
  console.log('  ok   a pass and an accepted name carry no refusal');
}

// 5. The document is written as one thing: the refusal inside the verdict document, and
// the schema that describes it is the one it is checked against.
{
  const made = tree({ 'package.json': '{\n  "dependencies": {\n    "lodahs": "^4.0.0"\n  }\n}\n' });
  const doc = JSON.parse(run(['add', 'npm', 'lodahs'].concat(offline, ['--json']), made).stdout);
  const addSchema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'add.schema.json'), 'utf8'));
  assert.ok(addSchema.properties.refusal, 'the verdict document documents the refusal field');
  assert.strictEqual(doc.schemaVersion, require(path.join(ROOT, 'test', 'schema-version.js')).SCHEMA_VERSION);
  assert.strictEqual(doc.refusal.name, 'lodahs');
  assert.strictEqual(doc.refusal.rule, doc.rule, 'the refusal names the rule that refused it');
  console.log('  ok   the refusal is part of the verdict document, under its own schema');
}

// 6. 21.5.0: --require-verified makes a name nobody could check a refusal. The offline run
// blocks; the same name with an answer behind it passes.
{
  const made = tree({ 'package.json': '{\n  "dependencies": {\n    "qqqqzzzz": "^1.0.0"\n  }\n}\n' });
  const empty = path.join(dir, 'empty-cache.json');
  const strict = run(['add', 'npm', 'qqqqzzzz', '--require-verified', '--offline', '--cache', empty, '--json'], made);
  assert.strictEqual(strict.status, 1, 'an unverified name blocks the gate when it is asked to: ' + strict.stdout + strict.stderr);
  const doc = JSON.parse(strict.stdout);
  assert.strictEqual(doc.verdict, 'unknown', 'the verdict is still unknown, because that is what it is');
  assert.deepStrictEqual(validate(REFUSAL_SCHEMA, doc.refusal), [], 'and the refusal matches its schema');
  assert.strictEqual(doc.refusal.fix.kind, 'none');
  assert.match(doc.refusal.fix.why, /nothing answered for this name/, 'with the reason it could not be checked: ' + JSON.stringify(doc.refusal.fix));
  const loose = run(['add', 'npm', 'qqqqzzzz', '--offline', '--cache', empty, '--json'], made);
  assert.strictEqual(loose.status, 2, 'without the flag it is still a cannot-check, not a refusal');
  assert.strictEqual(JSON.parse(loose.stdout).refusal, null);
  const answered = run(['add', 'npm', 'lodash', '--require-verified'].concat(offline, ['--json']), made);
  assert.strictEqual(answered.status, 0, 'a name with an answer behind it passes even when verification is required: ' + answered.stdout);
  assert.strictEqual(JSON.parse(answered.stdout).refusal, null);
  console.log('  ok   --require-verified blocks an unverified name and passes a verified one');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('  refusal suite passed');

'use strict';
// 22.0.0: the gate as one entry point. The block is proved two ways: three real package
// managers wrapped, and an agent-shaped consumer that reads the refusal document and
// applies the fix without a person in the loop.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const SHIMS = path.join(ROOT, 'bin', 'shims');
const { validate } = require(path.join(ROOT, 'src', 'schema.js'));
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'gate.schema.json'), 'utf8'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-gate-'));
const CACHE = path.join(dir, 'cache.json');
const now = Date.now();
const found = (name, latest) => ({ t: now, pinned: true, v: { status: 200, body: { name, latest,
  versions: [latest], created: '2012-04-23T00:00:00Z', maintainers: ['x'], hasProjectUrls: true } } });
fs.writeFileSync(CACHE, JSON.stringify({
  'npm:lodash': found('lodash', '4.18.1'),
  'dl:lodash': { t: now, pinned: true, v: { status: 200, body: { weekly: 190000000 } } },
  'npm:lodahs': { t: now, pinned: true, v: { status: 404, body: null } },
  'npm:express': found('express', '5.0.0'),
  'dl:express': { t: now, pinned: true, v: { status: 200, body: { weekly: 200000000 } } },
  'pypi:requests': { t: now, pinned: true, v: { status: 200, body: { name: 'requests', latest: '2.34.2',
    versions: ['2.34.2'], firstUpload: '2011-02-14T00:00:00Z' } } },
  'pypi:reqeusts': { t: now, pinned: true, v: { status: 404, body: null } },
  'cargo:serde': { t: now, pinned: true, v: { status: 200, body: { name: 'serde', downloads: 1, recent: 25000000,
    created: '2014-01-01T00:00:00Z', maxVersion: '1.0.219', versions: ['1.0.219'] } } },
  'cargo:serfee': { t: now, pinned: true, v: { status: 404, body: null } }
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

// 1. Three exit codes, one protocol.
{
  const clean = tree({ 'package.json': '{\n  "dependencies": {\n    "lodash": "^4.0.0"\n  }\n}\n' });
  const passed = run(['gate', clean].concat(offline, ['--json']), clean);
  assert.strictEqual(passed.status, 0, 'a clean tree passes: ' + passed.stdout + passed.stderr);
  const doc = JSON.parse(passed.stdout);
  assert.deepStrictEqual(validate(SCHEMA, doc), [], 'the document matches the gate schema');
  assert.strictEqual(doc.verdict, 'pass');
  assert.strictEqual(doc.exit, 0);
  assert.deepStrictEqual(doc.refusals, []);

  const bad = tree({ 'package.json': '{\n  "dependencies": {\n    "lodahs": "^4.0.0"\n  }\n}\n' });
  const refused = run(['gate', bad].concat(offline, ['--json']), bad);
  assert.strictEqual(refused.status, 1, 'a refused name exits 1: ' + refused.stdout);
  const refusedDoc = JSON.parse(refused.stdout);
  assert.deepStrictEqual(validate(SCHEMA, refusedDoc), []);
  assert.strictEqual(refusedDoc.verdict, 'refuse');
  assert.strictEqual(refusedDoc.exit, 1);
  assert.strictEqual(refusedDoc.refusals.length, 1);
  assert.strictEqual(refusedDoc.refusals[0].name, 'lodahs');
  assert.strictEqual(refusedDoc.refusals[0].fix.kind, 'rename');
  assert.strictEqual(refusedDoc.refusals[0].fix.to, 'lodash');
  assert.ok(refusedDoc.refusals[0].files.some((f) => f.endsWith('package.json')), 'and names the file it is in');

  // A name that is neither in the cache nor in the shipped lists, asked offline: nobody can
  // answer, and that is a 2 rather than a refusal.
  const empty = path.join(dir, 'empty-cache.json');
  const unchecked = tree({ 'package.json': '{\n  "dependencies": {\n    "zzz-not-a-real-package": "^1.0.0"\n  }\n}\n' });
  const unknown = run(['gate', unchecked, '--offline', '--cache', empty, '--json'], unchecked);
  assert.strictEqual(unknown.status, 2, 'a name nobody can check exits 2: ' + unknown.stdout);
  assert.strictEqual(JSON.parse(unknown.stdout).verdict, 'unknown');
  console.log('  ok   the three exit codes, and the document that goes with each');
}

// 2. The agent-shaped consumer: read the document, apply the fix, re-run to a pass.
{
  const made = tree({ 'package.json': '{\n  "name": "d",\n  "dependencies": {\n    "lodahs": "^4.0.0"\n  }\n}\n' });
  const first = JSON.parse(run(['gate', made].concat(offline, ['--json']), made).stdout);
  assert.strictEqual(first.verdict, 'refuse');
  const fix = first.refusals[0].fix;
  assert.strictEqual(fix.kind, 'rename');
  // Nothing but the document: no scan, no second opinion, no person.
  for (const edit of fix.edits) {
    const file = path.join(made, edit.file);
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    assert.ok(lines[edit.line - 1].includes(edit.from), 'the edit points where it says it does');
    lines[edit.line - 1] = lines[edit.line - 1].split(edit.from).join(edit.to);
    fs.writeFileSync(file, lines.join('\n'));
  }
  const second = run(['gate', made].concat(offline, ['--json']), made);
  assert.strictEqual(second.status, 0, 'the fixed tree passes: ' + second.stdout);
  assert.strictEqual(JSON.parse(second.stdout).verdict, 'pass');
  console.log('  ok   an agent-shaped consumer reads the document, applies the fix and re-runs to a pass');
}

// 3. Three package managers wrapped: npm, pip and cargo each refuse a typo before installing.
{
  const shimDir = path.join(dir, 'shim-bin');
  const stubDir = path.join(dir, 'stub-bin');
  const log = path.join(dir, 'calls.log');
  fs.mkdirSync(shimDir);
  fs.mkdirSync(stubDir);
  for (const name of fs.readdirSync(SHIMS)) {
    fs.copyFileSync(path.join(SHIMS, name), path.join(shimDir, name));
    fs.chmodSync(path.join(shimDir, name), 0o755);
  }
  for (const name of ['npm', 'pip', 'cargo']) {
    fs.writeFileSync(path.join(stubDir, name), '#!/bin/sh\necho "$*" >> "$SLOPWRIGHT_TEST_LOG"\nexit 0\n');
    fs.chmodSync(path.join(stubDir, name), 0o755);
  }
  const cases = [['npm', ['install', 'lodahs']], ['pip', ['install', 'reqeusts']], ['cargo', ['add', 'serfee']]];
  for (const [manager, argv] of cases) {
    fs.rmSync(log, { force: true });
    const res = spawnSync(path.join(shimDir, manager), argv, { encoding: 'utf8', cwd: dir,
      env: { PATH: shimDir + ':' + stubDir + ':/usr/bin:/bin', SLOPWRIGHT_TEST_LOG: log,
        SLOPWRIGHT_GATE: process.execPath + ' ' + CLI, SLOPWRIGHT_GATE_ARGS: '--offline --cache ' + CACHE } });
    assert.strictEqual(res.status, 1, manager + ': the typo is refused: ' + res.stdout + res.stderr);
    assert.ok(!fs.existsSync(log), manager + ': and the package manager was never called');
    assert.match(res.stderr, /was refused, so nothing was installed/, manager + ': and it says so');
  }
  console.log('  ok   npm, pip and cargo each refuse a typo before they install anything');
}

// 4. The acceptances the repository wrote down are honoured by the gate too.
{
  const made = tree({
    'package.json': '{\n  "dependencies": {\n    "lodahs": "^4.0.0"\n  }\n}\n',
    '.slopwright/allow': 'npm:lodahs never this repository decided to keep it\n'
  });
  const res = run(['gate', made].concat(offline), made);
  assert.strictEqual(res.status, 0, 'an accepted name passes the gate: ' + res.stdout);
  assert.match(res.stdout, /verdict\s+pass/, 'and the verdict says so');
  console.log('  ok   the gate honours what the repository decided to accept');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('  gate suite passed');

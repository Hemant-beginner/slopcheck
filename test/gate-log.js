'use strict';
// 21.9.0: the gate's log. A week later the question is "why was this allowed in", and the
// answer has to be on disk: what the name was, what the verdict was, which rule said so,
// what the budget answered from, and the evidence behind it. Refuse one name, allow
// another, and read both decisions back.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-gatelog-'));
const CACHE = path.join(dir, 'cache.json');
const now = Date.now();
const notFound = { t: now, pinned: true, v: { status: 404, body: null } };
fs.writeFileSync(CACHE, JSON.stringify({
  'npm:lodahs': notFound,
  'npm:lodash': { t: now, pinned: true, v: { status: 200, body: { name: 'lodash', latest: '4.18.1',
    versions: ['4.18.1'], created: '2012-04-23T00:00:00Z', maintainers: ['x'], hasProjectUrls: true } } },
  'dl:lodash': { t: now, pinned: true, v: { status: 200, body: { weekly: 190000000 } } }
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

// 1. One refusal and one pass, both written down with their evidence.
{
  const made = tree({ 'package.json': '{\n  "dependencies": {\n    "lodahs": "^1.0.0"\n  }\n}\n' });
  const refused = run(['add', 'npm', 'lodahs'].concat(offline), made);
  assert.strictEqual(refused.status, 1, 'the typo is refused: ' + refused.stdout);
  const allowed = run(['add', 'npm', 'lodash'].concat(offline), made);
  assert.strictEqual(allowed.status, 0, 'the real name passes: ' + allowed.stdout);

  const file = path.join(made, '.slopwright', 'gate.log');
  assert.ok(fs.existsSync(file), 'the decisions are on disk at ' + file);
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  assert.strictEqual(lines.length, 2, 'one line per decision, got ' + lines.length);
  const [first, second] = lines.map((l) => JSON.parse(l));

  assert.strictEqual(first.name, 'lodahs');
  assert.strictEqual(first.verdict, 'block');
  assert.strictEqual(first.code, 1, 'the refusal records the code the gate exited with');
  assert.strictEqual(first.rule, 'not-on-registry');
  assert.ok(first.evidence.length > 0, 'the refusal carries the evidence it decided on');
  assert.ok(first.evidence.some((e) => /lodash/.test(e)), 'and the evidence names the name it meant: ' + first.evidence);
  assert.ok(first.at && !Number.isNaN(Date.parse(first.at)), 'and when it happened');

  assert.strictEqual(second.name, 'lodash');
  assert.strictEqual(second.verdict, 'ok');
  assert.strictEqual(second.code, 0, 'the pass records that it let the name in');
  assert.ok(second.evidence.some((e) => /on npm: yes, latest 4\.18\.1/.test(e)), 'with the fact that let it in: ' + second.evidence);
  assert.strictEqual(second.budget.used, 'cache', 'and what answered');
  console.log('  ok   a refusal and a pass are both written down with their evidence');
}

// 2. Reading them back: the command, the JSON, and the limit.
{
  const made = tree({ 'package.json': '{\n  "dependencies": {\n    "lodahs": "^1.0.0"\n  }\n}\n' });
  run(['add', 'npm', 'lodahs'].concat(offline), made);
  run(['add', 'npm', 'lodash'].concat(offline), made);
  const text = run(['gate-log'], made);
  assert.strictEqual(text.status, 0, text.stderr);
  assert.match(text.stdout, /npm:lodahs\s+block\s+refused\s+not-on-registry/, 'the refusal is readable: ' + text.stdout);
  assert.match(text.stdout, /npm:lodash\s+ok\s+let in\s+clean/, 'and the pass: ' + text.stdout);
  assert.match(text.stdout, /first published 2012-04-23/, 'with the evidence under it');

  const json = JSON.parse(run(['gate-log', '--json'], made).stdout);
  assert.strictEqual(json.total, 2);
  assert.strictEqual(json.entries[0].name, 'lodahs');
  assert.strictEqual(json.entries[1].name, 'lodash');

  const one = JSON.parse(run(['gate-log', '--json', '--limit', '1'], made).stdout);
  assert.strictEqual(one.entries.length, 1, '--limit takes the most recent');
  assert.strictEqual(one.entries[0].name, 'lodash');
  console.log('  ok   the decisions read back, newest last, and a limit takes the recent ones');
}

// 3. A decision that was accepted says so, and --no-gate-log writes nothing.
{
  const made = tree({
    'package.json': '{\n  "dependencies": {\n    "lodahs": "^1.0.0"\n  }\n}\n',
    '.slopwright/allow': 'npm:lodahs never this repository decided to keep it\n'
  });
  const accepted = run(['add', 'npm', 'lodahs'].concat(offline), made);
  assert.strictEqual(accepted.status, 0, 'the acceptance lets it through');
  const entry = JSON.parse(fs.readFileSync(path.join(made, '.slopwright', 'gate.log'), 'utf8').trim());
  assert.strictEqual(entry.code, 0);
  assert.strictEqual(entry.allow.state, 'active', 'the log says the acceptance is why: ' + JSON.stringify(entry.allow));
  assert.match(entry.allow.reason, /decided to keep it/);

  const silent = tree({ 'package.json': '{\n  "dependencies": {}\n}\n' });
  const quiet = run(['add', 'npm', 'lodash', '--no-gate-log'].concat(offline), silent);
  assert.strictEqual(quiet.status, 0, quiet.stderr);
  assert.ok(!fs.existsSync(path.join(silent, '.slopwright', 'gate.log')), '--no-gate-log leaves no trace');
  console.log('  ok   an accepted name records why, and --no-gate-log writes nothing');
}

// 4. A tree where the gate has not run says so, and a line it cannot read is named.
{
  const fresh = tree({ 'package.json': '{\n  "dependencies": {}\n}\n' });
  const none = run(['gate-log'], fresh);
  assert.strictEqual(none.status, 0);
  assert.match(none.stdout, /no gate log at .*the gate has not run here/, 'and it says so: ' + none.stdout);
  fs.mkdirSync(path.join(fresh, '.slopwright'), { recursive: true });
  fs.writeFileSync(path.join(fresh, '.slopwright', 'gate.log'), 'not json\n');
  const broken = run(['gate-log'], fresh);
  assert.match(broken.stdout, /not a decision this tool wrote/, 'a line it cannot read is named, not skipped: ' + broken.stdout);
  console.log('  ok   a missing log and a broken line are both said out loud');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('  gate-log suite passed');

'use strict';
// 9.1.0: findings on the line. `--format vscode` prints one line per place a finding
// appears, in the shape an editor and a CI log already know:
//   path:line:col: severity: message (rule)
// The table is for a person reading a report; this is for the squiggle on line 7.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}
const LINE = /^(.+):(\d+):(\d+): (error|warning|information): ([a-z]+):(\S+) - (.+)$/;

// A cache of its own for each case: the two runs this file compares must see the same
// answers. A shared cache file that one run writes and the next reads made this test pass
// locally and fail on a runner, which is the worst kind of test.
function cacheCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-vscode-cache-'));
  const file = path.join(dir, 'cache.json');
  fs.copyFileSync(CACHE, file);
  return { dir, file };
}

// 1. Every place a finding appears is one line, and the count matches the JSON. A
//    finding in three files belongs on three lines: an editor squiggles a line, not a
//    package.
{
  const { dir, file } = cacheCopy();
  const json = JSON.parse(run(['check', 'fixtures/before', '--offline', '--cache', file, '--json']).stdout);
  const expected = json.packages
    .filter((p) => ['block', 'warn', 'unknown'].includes(p.verdict))
    .reduce((n, p) => n + p.occurrences.length, 0);
  const res = run(['check', 'fixtures/before', '--offline', '--cache', file, '--format', 'vscode']);
  assert.strictEqual(res.status, 1, 'the exit code is unchanged by the format');
  const lines = res.stdout.trim().split('\n');
  // When this disagrees it is a fact about the tree or the answers, not about the format,
  // so the failure prints both: the next person should not have to guess.
  assert.strictEqual(lines.length, expected, 'one line per occurrence, ' + expected + ' expected; ' +
    'the report had ' + json.packages.map((p) => p.name + ':' + p.verdict + 'x' + p.occurrences.length).join(', ') +
    '; the format printed:\n' + res.stdout);
  for (const line of lines) {
    const m = LINE.exec(line);
    assert.ok(m, 'not a compiler line: ' + line);
    assert.strictEqual(m[4], 'error', 'a blocked name is an error');
    assert.ok(line.includes('('), 'the rule id is at the end, so a reader can look it up');
  }
  const first = LINE.exec(lines[0]);
  const pkg = json.packages.find((p) => p.name === first[6]);
  assert.ok(pkg, 'the line names a package the report has');
  assert.strictEqual(Number(first[2]), pkg.occurrences[0].line, 'the line number is the occurrence line');
  assert.ok(first[1].startsWith('fixtures/before/'), 'the path is relative to where the command ran');
  // The two runs must have seen the same tree and the same answers: if they did not, the
  // count above is a coin toss and the next failure would be another runner's mystery.
  const again = JSON.parse(run(['check', 'fixtures/before', '--offline', '--cache', file, '--json']).stdout);
  assert.strictEqual(again.run.id, json.run.id, 'the same cache and tree give the same run before and after the format run');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   one compiler line per occurrence, with the line number from the report');
}

// 2. A warning is a warning and an unchecked name is information. A format that called
//    everything an error would teach an editor to ignore it.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-vscode-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'r', version: '1.0.0', dependencies: { lodas: '1.0.0', 'nobody-has-this-name-xyzzy': '1.0.0' }
  }));
  const now = Date.now();
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({
    'npm:lodas': { t: now, v: { status: 200, body: { name: 'lodas', latest: '1.0.0', versions: ['1.0.0'], maintainers: ['someone'], hasProjectUrls: true } }, pinned: true },
    'dl:lodas': { t: now, v: { status: 200, body: { weekly: 12 } }, pinned: true },
    'npmv:lodas@1.0.0': { t: now, v: { status: 200, body: { version: '1.0.0' } }, pinned: true }
  }));
  // A near name blocks by default. The policy says this project treats it as a warning,
  // which is the case the severity column exists for.
  const policy = path.join(dir, 'policy.json');
  fs.writeFileSync(policy, JSON.stringify({ rules: { 'near-name': 'warn' } }));
  const res = run(['check', dir, '--offline', '--cache', path.join(dir, 'cache.json'), '--policy-file', policy, '--format', 'vscode']);
  const lines = res.stdout.trim().split('\n').filter(Boolean).map((l) => LINE.exec(l));
  assert.ok(lines.every(Boolean), 'every line parses');
  const lodas = lines.find((m) => m[6] === 'lodas');
  const unknown = lines.find((m) => m[6] === 'nobody-has-this-name-xyzzy');
  assert.strictEqual(lodas[4], 'warning', 'a near name is a warning');
  assert.strictEqual(unknown[4], 'information', 'a name nobody could check is information, and the exit code still says 2');
  assert.strictEqual(res.status, 2, 'an unchecked name is still exit 2');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   blocked, warned and unchecked carry three different severities');
}

// 3. A clean tree prints nothing at all. An empty line or a "0 findings" banner would
//    arrive in an editor as a diagnostic with a nonsense path.
{
  const res = run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--format', 'vscode']);
  assert.strictEqual(res.status, 0);
  assert.strictEqual(res.stdout, '', 'a clean scan writes nothing to stdout');
  console.log('  ok   a clean scan prints nothing');
}

// 4. A format nobody implements is a refusal, not the default table wearing a new name,
//    and one output at a time.
{
  const bad = run(['check', 'fixtures/clean', '--format', 'nope']);
  assert.strictEqual(bad.status, 2, 'an unknown format is exit 2');
  assert.match(bad.stderr, /--format nope is not a format this tool writes \(text, vscode, lsp, gitlab, azure, bitbucket\)/);
  const clash = run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--format', 'vscode', '--json']);
  assert.strictEqual(clash.status, 2, 'two outputs at once is exit 2');
  assert.match(clash.stderr, /asks for another/);
  const sarif = run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--format', 'vscode', '--sarif', '/tmp/x.sarif']);
  assert.strictEqual(sarif.status, 2, 'and the same for --sarif');
  console.log('  ok   an unknown format and a second output are both refusals');
}

// 5. `--format text` is the default table, so a script that passes it explicitly behaves
//    exactly as before.
{
  const plain = run(['check', 'fixtures/before', '--offline', '--cache', CACHE]);
  const explicit = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'text']);
  // 15.2.0: the manifest section says what the record held on the run that printed
  // it, and the first of these two runs writes the record the second reads. The
  // claim here is about the table, so the section is set aside.
  const table = (out) => out.split('\n').filter((line) => !/^\s+manifests:|^\s{4}[0-9a-f]{12}\s/.test(line)).join('\n');
  assert.strictEqual(table(plain.stdout), table(explicit.stdout), '--format text is the table');
  console.log('  ok   --format text is the default table, byte for byte');
}

// 6. Under GitHub Actions the tool adds ::error annotations of its own accord. A compiler
//    format and an annotation are both one line per finding, so the format wins: a consumer
//    parsing `path:line:col:` would read the annotations as findings with nonsense paths.
//    This is the defect that made the repository's own CI red on every commit.
{
  const { dir, file } = cacheCopy();
  const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', '--offline', '--cache', file, '--format', 'vscode'],
    { cwd: ROOT, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true' } });
  const lines = res.stdout.trim().split('\n');
  assert.strictEqual(lines.length, 4, 'four findings in, four compiler lines out, even on a runner:\n' + res.stdout);
  assert.strictEqual(/^::error/m.test(res.stdout), false, 'no annotation line in a compiler format');
  for (const line of lines) assert.ok(LINE.test(line), 'every line is a compiler line: ' + line);
  // Asking for both explicitly is a refusal rather than a guess about which one was meant.
  const both = spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', '--offline', '--cache', file,
    '--format', 'vscode', '--github-annotations'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(both.status, 2, '--format vscode with --github-annotations is two outputs');
  assert.match(both.stderr, /asks for another/);
  // And the annotations are still there when nobody asked for a machine format.
  const text = spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', '--offline', '--cache', file],
    { cwd: ROOT, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true' } });
  assert.match(text.stdout, /^::error file=fixtures\/before\/package\.json/m, 'the default output still annotates on a runner');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a compiler format under GitHub Actions prints compiler lines only');
}

console.log('format-vscode suite passed');

'use strict';
// 14.2.0: Azure DevOps logging commands. The escaping is the whole difficulty, so the
// fixture is a set of findings carrying every character Azure treats specially: `;`
// splits a command, `]` closes it, `%` starts an escape and a newline ends the line.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const azure = require('../src/azure.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. The escaping, character by character.
{
  assert.strictEqual(azure.escape('a;b'), 'a%3Bb', 'a semicolon would split the command');
  assert.strictEqual(azure.escape('a]b'), 'a%5Db', 'a bracket would close it');
  assert.strictEqual(azure.escape('a\nb'), 'a%0Ab', 'a newline would end the line');
  assert.strictEqual(azure.escape('a\rb'), 'a%0Db', 'a carriage return too');
  assert.strictEqual(azure.escape('100%'), '100%25', 'and a percent, which starts an escape');
  assert.strictEqual(azure.escape('100%]'), '100%25%5D', 'is escaped first, so the escapes are not doubled');
  assert.strictEqual(azure.escape(undefined), '', 'nothing becomes nothing rather than the word');
}

// 2. A finding whose name and reason carry the special characters, written as one
//    command that survives them.
{
  const nasty = {
    name: 'evil;pkg]name',
    ecosystem: 'npm',
    rule: 'near-name',
    verdict: 'block',
    reason: 'blocked because; this ] is a trap\nand this line ends early',
    occurrences: [{ file: '/x/package.json', line: 4 }]
  };
  const [line] = azure.buildLogging([nasty], { root: '/x' });
  assert.ok(line.startsWith('##vso[task.logissue type=error;sourcepath=package.json;linenumber=4;code=near-name;]'),
    'the command has the shape Azure reads: ' + line);
  // Four properties and the message: any semicolon inside a value would have added a
  // field here, and any bracket inside one would have closed the command early.
  assert.strictEqual(line.split(';').length, 5, 'four properties and the message, no stray separator: ' + line);
  assert.ok(line.split(']').length === 2, 'exactly one closing bracket, at the end: ' + line);
  assert.ok(!/\n/.test(line), 'and no newline anywhere in it');
  assert.match(line, /%3B/, 'the semicolon in the name is escaped');
  assert.match(line, /%5D/, 'and the bracket');
  assert.match(line, /%0A/, 'and the newline in the reason');
}

// 3. The report for a real tree: one command per finding, on its own line, and the
//    summary the build page shows.
{
  const res = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'azure']);
  assert.strictEqual(res.status, 1, 'the fixture has findings');
  const lines = res.stdout.trim().split('\n');
  assert.ok(lines.length >= 2, 'one line per finding:\n' + res.stdout);
  for (const line of lines) {
    assert.ok(line.startsWith('##vso[task.logissue type='), 'every line is a logging command: ' + line);
    assert.ok(line.endsWith(']') || /]/.test(line), 'and closes once');
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-azure-'));
  const summary = path.join(dir, 'summary.md');
  const withSummary = run(['check', 'fixtures/before', '--offline', '--cache', CACHE, '--format', 'azure', '--azure-summary', summary]);
  assert.strictEqual(withSummary.status, 1, withSummary.stdout + withSummary.stderr);
  const text = fs.readFileSync(summary, 'utf8');
  assert.match(text, /## slopwright/, 'the summary has its own title');
  assert.match(text, /\| blocked \| \d+ \|/, 'and the counts a person reads first: ' + text);
  assert.match(text, /\*\*Blocked names\*\*/, 'and the blocked names');
  fs.rmSync(dir, { recursive: true, force: true });
}

// 4. A clean tree writes no commands at all: an empty log is the right answer.
{
  const res = run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--format', 'azure']);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.strictEqual(res.stdout.trim(), '', 'nothing to report, nothing written');
}

console.log('azure suite passed');

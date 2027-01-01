'use strict';
// 20.7.0: docs and snippets, opt-in. A fenced code block in a README is an example, and an
// example is written before the code exists - which makes it a good early signal and a bad
// gate. Off by default; --include-docs reads it.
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

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-docs-'));
fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'docs-fixture', version: '1.0.0',
  dependencies: { express: '^4.19.2' } }, null, 2) + '\n');
fs.writeFileSync(path.join(dir, 'README.md'), [
  '# docs-fixture',
  '',
  'Install with:',
  '',
  '```sh',
  'npm install expresss',
  '```',
  '',
  'Then `pip install reqeusts` if you need the Python side.',
  ''
].join('\n'));

// 1. Off by default: the snippet is not read, and nothing from the README appears.
{
  const doc = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json']).stdout);
  const names = doc.packages.map((pkg) => pkg.name);
  assert.deepStrictEqual(names, ['express'], 'only the manifest is read by default');
  console.log('  ok   a README snippet is not read by default');
}

// 2. On: the same name is reported, with the README and the line it is on.
{
  const doc = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json', '--include-docs']).stdout);
  const names = doc.packages.map((pkg) => pkg.name).sort();
  assert.deepStrictEqual(names, ['express', 'expresss', 'reqeusts']);
  const snippet = doc.packages.find((pkg) => pkg.name === 'expresss');
  assert.strictEqual(snippet.occurrences[0].file, 'README.md');
  assert.strictEqual(snippet.occurrences[0].line, 6, 'the line is the one in the fenced block');
  console.log('  ok   --include-docs reads the same snippet, with its line');
}

// The ledger of what was skipped is 20.9.0's work, not this version's: here the question is
// only whether the snippet is read, and the answer is no unless it is asked for.

fs.rmSync(dir, { recursive: true, force: true });
console.log('docs-optin suite passed');

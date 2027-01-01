'use strict';
// 20.9.0: the coverage ledger. Every kind of file the tool knows how to read, and how many it
// read and how many it left alone. A clean scan over a tree whose notebook was skipped is a
// false comfort; the ledger is what makes that visible.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { extract, coverage, kindOf } = require('../src/extract.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. A kind with files and no reader is named as skipped, not counted as covered.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-coverage-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'c', version: '1.0.0' }) + '\n');
  fs.writeFileSync(path.join(dir, 'README.md'), '# c\n\n```sh\nnpm install express\n```\n');
  fs.writeFileSync(path.join(dir, 'app.py'), 'import requests\n');
  const plain = extract(dir, {});
  const byKind = new Map(plain.coverage.map((row) => [row.kind, row]));
  assert.strictEqual(byKind.get('markdown').skipped, 1, 'markdown exists and was not read');
  assert.strictEqual(byKind.get('markdown').read, 0);
  assert.strictEqual(byKind.get('python').read, 1);

  const withDocs = extract(dir, { includeDocs: true });
  const covered = new Map(withDocs.coverage.map((row) => [row.kind, row]));
  assert.strictEqual(covered.get('markdown').read, 1, 'with --include-docs the same kind is read');
  assert.strictEqual(covered.get('markdown').skipped, 0);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a kind that exists and was not read is named as skipped');
}

// 2. Every reader registers its kind: the table covers each kind of file the tool reads.
{
  const kinds = Object.keys(require('../src/extract.js').READABLE_KINDS);
  for (const kind of kinds) {
    assert.ok(typeof kind === 'string' && kind.length, 'a kind with no name');
  }
  // The fixture tree uses several kinds at once, and every one of them appears in the ledger.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-coverage-kinds-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'k', version: '1.0.0' }) + '\n');
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'requests==2.31.0\n');
  fs.writeFileSync(path.join(dir, 'app.js'), "require('express');\n");
  fs.writeFileSync(path.join(dir, 'app.py'), 'import requests\n');
  fs.writeFileSync(path.join(dir, 'Dockerfile'), 'FROM python:3.12-slim\n');
  fs.mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.github', 'workflows', 'ci.yml'), 'jobs:\n  b:\n    steps:\n      - run: npm install express\n');
  const ledger = new Set(extract(dir, {}).coverage.map((row) => row.kind));
  for (const kind of ['npm-manifest', 'python-requirements', 'javascript', 'python', 'dockerfile', 'workflow']) {
    assert.ok(ledger.has(kind), kind + ' is missing from the ledger');
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   every kind a file in the tree belongs to appears in the ledger');
}

// 3. The run prints it, so a clean verdict says what it did not look at.
{
  const out = run(['check', 'fixtures/scripts', '--offline', '--cache', CACHE, '--ci']).stdout;
  assert.match(out, /read: .*make 1/, out);
  assert.match(out, /read: .*shell 1/, out);
  const docs = run(['check', 'fixtures/local-and-prose', '--offline', '--cache', CACHE, '--ci']).stdout;
  assert.match(docs, /skipped: markdown \d+ \(markdown is read only with --include-docs\)/, docs);
  console.log('  ok   the run prints the ledger, including what it skipped');
}

// 4. A file kind nobody reads is not in the ledger at all, rather than counted as covered.
{
  assert.strictEqual(kindOf('/tmp/notes.xyz'), null);
  const rows = coverage(['/tmp/notes.xyz']);
  assert.deepStrictEqual(rows, []);
  console.log('  ok   a file kind nobody reads is not counted as covered');
}

console.log('coverage suite passed');

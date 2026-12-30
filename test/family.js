'use strict';
// 13.0.0: the twenty golden pages. Each page is rendered from the JSON document for
// the same name, and every claim on a page names the field it came from: this test
// checks the field by field, so a sentence that is not a field in the JSON cannot
// reach a page, and a page that drifts from the document fails.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const family = require('../src/family.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const PAGES = path.join(ROOT, 'test', 'fixtures', 'pages');
const NAMES = [
  ['next', 'npm'], ['react', 'npm'], ['react-dom', 'npm'], ['swr', 'npm'], ['zod', 'npm'],
  ['typescript', 'npm'], ['jest', 'npm'], ['eslint', 'npm'], ['prettier', 'npm'],
  ['Django', 'pypi'], ['djangorestframework', 'pypi'], ['psycopg2-binary', 'pypi'],
  ['gunicorn', 'pypi'], ['celery', 'pypi'], ['redis', 'pypi'],
  ['express', 'npm'], ['lodash', 'npm'], ['chalk', 'npm'], ['uuid', 'npm'], ['commander', 'npm']
];

function doc(name, ecosystem) {
  const res = spawnSync(process.execPath, [CLI, 'explain', '--family', name, '--registry', ecosystem, '--offline', '--json'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.ok(res.stdout, 'explain --family ' + name + ' answered: ' + res.stderr);
  return JSON.parse(res.stdout);
}

function page(name, ecosystem) {
  return spawnSync(process.execPath, [CLI, 'explain', '--family', name, '--registry', ecosystem, '--offline'],
    { cwd: ROOT, encoding: 'utf8' }).stdout;
}

assert.strictEqual(fs.readdirSync(PAGES).filter((f) => f.endsWith('.md')).length, 20, 'twenty golden pages are checked in');

let checked = 0;
for (const [name, ecosystem] of NAMES) {
  const golden = fs.readFileSync(path.join(PAGES, name.toLowerCase() + '.md'), 'utf8');
  const doc_ = doc(name, ecosystem);

  // 1. The page is the golden page: rendering is stable and the page in the tree is
  //    the page the tool produces today.
  assert.strictEqual(page(name, ecosystem), golden, 'the page for ' + name + ' is the checked-in page');
  assert.strictEqual(family.render(doc_), golden, 'and it is rendered from the JSON document for the same name');

  // 2. Every claim on the page matches a field in the JSON. Each claim line carries
  //    the path it was read from, and the value at that path is the value printed.
  const claimLines = golden.split('\n').filter((line) => /^- .*  \(`[A-Za-z0-9.]+`\)$/.test(line));
  assert.ok(claimLines.length >= 7, name + ' has claims on its page');
  for (const line of claimLines) {
    const field = /\(`([A-Za-z0-9.]+)`\)$/.exec(line)[1];
    const value = /^- [^:]+: (.*)  \(`/.exec(line)[1];
    const inDoc = family.valueAt(doc_, field);
    assert.ok(inDoc !== undefined, name + ': the claim names a field the JSON has (' + field + ')');
    const expected = Array.isArray(inDoc) ? (inDoc.join(', ') || 'none recorded')
      : inDoc === null || inDoc === undefined ? '(not recorded)' : String(inDoc);
    assert.strictEqual(expected, value, name + ': the claim "' + value + '" is the value of ' + field);
  }

  // 3. A page cannot claim something the document does not hold: drop a field and the
  //    page changes with it, rather than printing the old sentence.
  const stripped = JSON.parse(JSON.stringify(doc_));
  delete stripped.reason;
  assert.notStrictEqual(family.render(stripped), golden, name + ': a claim with no field behind it does not survive');
  checked++;
}

// 4. The page says what it cannot do, and it does not say the one thing no page may say.
{
  const text = page('express', 'npm');
  assert.match(text, /## What this page cannot say/, 'the page names its own limits');
  assert.match(text, /does not scan code/, 'and says what this tool does not do');
  assert.ok(!/\b(safe|malicious|trustworthy)\b/.test(text.replace(/Whether the package is safe to install\./g, '')),
    'and makes no claim about safety or intent');
}

console.log('family suite passed (' + checked + ' golden pages)');

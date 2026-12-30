'use strict';
// 14.3.1: a document must not name a version of this tool that is not this tool's
// version. The front page once said four registries while the tool read sixteen, and
// PERFORMANCE.md cited 4.0.0 and 8.7.0 on a 10.0.1 package. Numbers in prose drift
// because nothing fails when they do; this is the thing that fails.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

function docs() {
  const files = ['README.md', 'CONTRIBUTING.md', 'CHANGELOG.md'];
  for (const name of fs.readdirSync(path.join(ROOT, 'docs'))) {
    if (name.endsWith('.md')) files.push(path.join('docs', name));
  }
  return files.map((file) => ({ file, text: fs.readFileSync(path.join(ROOT, file), 'utf8') }));
}

// The claim a document makes about which release it describes. Only these shapes are
// checked: an example package version like "4.17.21" is not a claim about this tool.
const CLAIMS = [
  /(?:release this ships in|ships in|this release is|slopwright)\s+\(?v?(\d+\.\d+\.\d+)/gi
];

// 1. Every version a document claims for this tool is the version in package.json.
{
  const wrong = [];
  for (const { file, text } of docs()) {
    if (file === 'CHANGELOG.md') continue; // the changelog names every past version, on purpose
    // A line that is a shell command is an example of what to type, not a claim about
    // which release this is: `git commit -m "slopwright 1.0.0"` is a placeholder.
    const prose = text.split('\n').filter((line) => !/^\s*(\$|git |npm |npx )/.test(line)).join('\n');
    for (const pattern of CLAIMS) {
      for (const match of prose.matchAll(pattern)) {
        if (match[1] !== VERSION) wrong.push(file + ': "' + match[0].trim() + '" but this is ' + VERSION);
      }
    }
  }
  assert.deepStrictEqual(wrong, [], 'a document names a version that is not this one: ' + wrong.join('; '));
  console.log('  ok   no document claims a version other than ' + VERSION);
}

// 2. The check is not a rubber stamp: a stale claim in a temporary copy is caught.
{
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'slopwright-doc-'));
  const stale = path.join(dir, 'README.md');
  fs.writeFileSync(stale, 'Measured with the release this ships in (4.0.0), three runs.\n');
  const text = fs.readFileSync(stale, 'utf8');
  const found = [];
  for (const pattern of CLAIMS) for (const match of text.matchAll(pattern)) if (match[1] !== VERSION) found.push(match[1]);
  assert.deepStrictEqual(found, ['4.0.0'], 'a stale version in the same shape is caught');
  fs.rmSync(dir, { recursive: true, force: true });
}

// 3. The front page counts the registries the tool actually reads.
{
  const text = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const ecosystems = require('../src/ecosystems.js');
  const count = Object.keys(ecosystems.ECOSYSTEMS || ecosystems).length;
  const words = { 12: 'twelve', 13: 'thirteen', 14: 'fourteen', 15: 'fifteen', 16: 'sixteen', 17: 'seventeen', 18: 'eighteen' };
  const spelled = words[count] || String(count);
  assert.ok(new RegExp('reads (' + count + '|' + spelled + ')\\b').test(text),
    'the front page says how many registries the tool reads, and it is ' + count + ' (' + spelled + ')');
}

console.log('doc-versions suite passed');

#!/usr/bin/env node
'use strict';
// Writes the worked-examples table into docs/RULES.md from data/examples.json, so
// the docs and the rules cannot drift apart without a test noticing.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DOC = path.join(ROOT, 'docs', 'RULES.md');
const START = '<!-- examples:start -->';
const END = '<!-- examples:end -->';

function table(examples) {
  const lines = [START, '', '| Rule | What it looks like | Verdict |', '| --- | --- | --- |'];
  for (const [id, example] of Object.entries(examples)) {
    lines.push('| `' + id + '` | `' + example.name + '` (' + example.ecosystem + ') - ' +
      example.why.replace(/\|/g, '\\|') + ' | ' + example.verdict + ' |');
  }
  lines.push('', END);
  return lines.join('\n');
}

function main() {
  const examples = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'examples.json'), 'utf8')).examples;
  const doc = fs.readFileSync(DOC, 'utf8');
  const block = table(examples);
  let next;
  if (doc.includes(START) && doc.includes(END)) {
    next = doc.slice(0, doc.indexOf(START)) + block + doc.slice(doc.indexOf(END) + END.length);
  } else {
    next = doc.replace(/\n## What these rules do not do/, '\n' + block + '\n\n## What these rules do not do');
  }
  fs.writeFileSync(DOC, next);
  console.log('wrote ' + Object.keys(examples).length + ' examples into docs/RULES.md');
}

if (require.main === module) main();
module.exports = { table, START, END };

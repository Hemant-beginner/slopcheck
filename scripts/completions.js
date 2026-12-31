#!/usr/bin/env node
'use strict';
// Writes the three completion files from the flag tables. The suite rebuilds them and
// compares, so a flag added to the parser and not to the files fails before it ships.
const fs = require('fs');
const path = require('path');
const { BOOLEAN, VALUED } = require('../src/cli.js');
const { build } = require('../src/completions.js');

const DIR = path.join(__dirname, '..', 'completions');

function main() {
  fs.mkdirSync(DIR, { recursive: true });
  const files = build({ BOOLEAN, VALUED });
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(DIR, name), body);
  console.log('wrote ' + Object.keys(files).length + ' completion files into completions/');
}

if (require.main === module) main();
module.exports = { DIR };

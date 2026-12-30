'use strict';
// The schema number, read from the one place the tool sets it. A test that repeats the
// number has to be edited on every major, and a test edited in a hurry is a test that
// stops noticing.
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'cli.js'), 'utf8');
const match = /const SCHEMA_VERSION = (\d+);/.exec(source);
if (!match) throw new Error('src/cli.js no longer sets SCHEMA_VERSION in a form this test can read');

module.exports = { SCHEMA_VERSION: Number(match[1]) };

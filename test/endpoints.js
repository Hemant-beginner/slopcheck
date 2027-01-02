'use strict';
// 24.8.0: the endpoint table. Every endpoint the tool calls lives in one data file with what
// it serves and where that is documented. The offline half proves the table is complete and
// documented, and that removing an entry makes this test fail - which is the block's own way
// of checking the check.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TABLE = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'endpoints.json'), 'utf8'));

// What is wrong with a table, as a list. Written as a function so the test can hand it a
// table with an entry removed and see it complain: a check nobody has watched fail is a
// check nobody knows works.
function problems(table, used) {
  const out = [];
  const endpoints = (table && table.endpoints) || {};
  for (const [name, entry] of Object.entries(endpoints)) {
    if (!entry || typeof entry !== 'object') { out.push(name + ' has no entry'); continue; }
    if (!/^https?:\/\/\S+$/.test(String(entry.url || ''))) out.push(name + ' has no http(s) url');
    if (!entry.ecosystem) out.push(name + ' does not say which ecosystem moves it');
    if (!entry.serves || String(entry.serves).length < 15) out.push(name + ' does not say what it serves');
    if (!/^https?:\/\/\S+$/.test(String(entry.documented || ''))) out.push(name + ' is not documented anywhere');
  }
  for (const name of used || []) {
    if (!endpoints[name]) out.push(name + ' is used in src/ but not in the table');
  }
  return out;
}

// The endpoint names the code actually reaches for: `this.endpoints.<name>`,
// `endpoints['<name>']` and `this.endpoints[name]` with a literal key.
function usedInSource() {
  const names = new Set();
  for (const file of fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(ROOT, 'src', file), 'utf8');
    for (const m of text.matchAll(/\.endpoints\.([A-Za-z][A-Za-z0-9]*)/g)) {
      // `endpoints.map(...)` is a method on the object, not an endpoint name.
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 1);
      if (after !== '(') names.add(m[1]);
    }
    for (const m of text.matchAll(/\.endpoints\[['"]([A-Za-z][A-Za-z0-9]*)['"]\]/g)) names.add(m[1]);
    for (const m of text.matchAll(/ECOSYSTEM_ENDPOINTS|DEFAULT_ENDPOINTS/g)) names.add(m[0]);
  }
  names.delete('ECOSYSTEM_ENDPOINTS');
  names.delete('DEFAULT_ENDPOINTS');
  return [...names];
}

const used = usedInSource();
assert.deepStrictEqual(problems(TABLE, used), [], 'the shipped table is complete and documented');
assert.ok(Object.keys(TABLE.endpoints).length >= 15, 'the table carries every ecosystem the tool reads');

// The block's verification: take an entry away and the check has to notice.
const without = JSON.parse(JSON.stringify(TABLE));
delete without.endpoints.npm;
assert.ok(problems(without, used).some((p) => p.includes('npm')), 'removing npm from the table fails the check');
// And a table that has the entry but not its documentation fails too.
const undocumented = JSON.parse(JSON.stringify(TABLE));
delete undocumented.endpoints.pypi.documented;
assert.ok(problems(undocumented, used).some((p) => p.includes('pypi') && p.includes('documented')),
  'an endpoint with no documentation fails the check');

// The registry reads its defaults from the table rather than carrying a second copy.
const { DEFAULT_ENDPOINTS, ECOSYSTEM_ENDPOINTS } = require('../src/registry.js');
for (const [name, entry] of Object.entries(TABLE.endpoints)) {
  assert.strictEqual(DEFAULT_ENDPOINTS[name], entry.url, name + ' is read from the table');
  assert.ok((ECOSYSTEM_ENDPOINTS[entry.ecosystem] || []).includes(name),
    name + ' moves with ' + entry.ecosystem);
}

console.log('endpoints suite passed');

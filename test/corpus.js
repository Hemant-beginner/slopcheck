'use strict';
// Twelve real typosquat incidents, replayed through the rules with the registry
// shape each one actually had. The point is not that these names are blocked
// today (they are not on the registry any more, or they are taken over); the
// point is that a name shaped like them is blocked, and a real package next to
// it is not.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { judgeNpm, judgePypi } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const npmData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'top-npm.json'), 'utf8'));
const pypiData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'top-pypi.json'), 'utf8'));

const npmPopular = npmData.packages;
const npmTop = new Set(npmData.packages.map((p) => p.name));
const pypiPopular = pypiData.names.map((name, i) => ({ name, weekly: 0, rank: i }));
const pypiTop = new Set(pypiData.names.map((n) => n.toLowerCase().replace(/[._-]+/g, '-')));

function npmBody(over = {}) {
  return { name: 'x', description: 'a package', latest: '1.0.0', maintainers: ['someone'],
    created: '2018-01-01T00:00:00Z', versionCount: 3, hasInstallScript: false, repository: true, ...over };
}

// npm: name, registry answer, expected verdict, and the rule that should fire.
const NPM_CASES = [
  ['lodahs', { status: 200, body: npmBody({ description: 'security holding package', latest: '0.0.1-security' }) },
    'block', 'security-holding'],
  ['crossenv', { status: 200, body: npmBody({ description: 'Run scripts that set cross-platform environment variables' }), downloads: { weekly: 200 } },
    'block', 'near-name'],
  ['@tyeps/lodash', { status: 200, body: npmBody({ description: 'The modern build of lodash' }) },
    'block', 'scope-typo'],
  ['expres', { status: 404, body: null }, 'block', 'not-on-registry'],
  ['chalkk', { status: 200, body: npmBody(), downloads: { weekly: 40 } }, 'block', 'near-name'],
  // Real packages with their own audience must never be blocked.
  ['express', { status: 200, body: npmBody() }, 'ok', 'clean'],
  ['safe-buffer', { status: 200, body: npmBody({ description: 'Safer Node.js Buffer API' }), downloads: { weekly: 20000000 } },
    'ok', 'clean'],
  ['cross-spawn', { status: 200, body: npmBody(), downloads: { weekly: 90000000 } }, 'ok', 'clean']
];

// PyPI: same idea, with the shape a typosquat has there - one file, no links.
const PYPI_CASES = [
  ['reqeusts', { status: 404, body: null }, 'block', 'not-on-registry'],
  ['python3-dateutil', { status: 200, body: { name: 'python3-dateutil', latest: '1.0.0', summary: 'date util',
    firstUpload: '2019-11-01T00:00:00Z', fileCount: 1, hasProjectUrls: false } }, 'block', 'near-name'],
  ['colourama', { status: 200, body: { name: 'colourama', latest: '0.1.0', summary: 'colour text',
    firstUpload: '2022-06-01T00:00:00Z', fileCount: 1, hasProjectUrls: false } }, 'block', 'near-name'],
  ['b0to3', { status: 200, body: { name: 'b0to3', latest: '1.0.0', summary: 'aws sdk',
    firstUpload: '2021-03-01T00:00:00Z', fileCount: 2, hasProjectUrls: false } }, 'block', 'near-name'],
  ['requests', { status: 200, body: { name: 'requests', latest: '2.31.0', summary: 'http',
    firstUpload: '2011-02-14T00:00:00Z', fileCount: 40, hasProjectUrls: true } }, 'ok', 'clean'],
  ['python-dateutil', { status: 200, body: { name: 'python-dateutil', latest: '2.9.0', summary: 'dates',
    firstUpload: '2007-01-01T00:00:00Z', fileCount: 12, hasProjectUrls: true } }, 'ok', 'clean']
];

let failures = 0;

for (const [name, info, verdict, rule] of NPM_CASES) {
  const got = judgeNpm(name, info, { popular: npmPopular, topNames: npmTop });
  if (got.verdict !== verdict || got.rule !== rule) {
    failures++;
    console.log('  FAIL  ' + name + ': expected ' + verdict + '/' + rule + ', got ' + got.verdict + '/' + got.rule + ' - ' + got.reason);
  }
}

for (const [name, info, verdict, rule] of PYPI_CASES) {
  const got = judgePypi(name, info, { popular: pypiPopular, topNames: pypiTop });
  if (got.verdict !== verdict || got.rule !== rule) {
    failures++;
    console.log('  FAIL  ' + name + ': expected ' + verdict + '/' + rule + ', got ' + got.verdict + '/' + got.rule + ' - ' + got.reason);
  }
}

assert.strictEqual(failures, 0, failures + ' incident(s) judged wrongly');

// Every block in the corpus names something to fix it.
for (const [name, info] of NPM_CASES.filter((c) => c[2] === 'block')) {
  const got = judgeNpm(name, info, { popular: npmPopular, topNames: npmTop });
  assert.ok(got.near && got.near.name, name + ' should name the package it probably meant');
  assert.notStrictEqual(got.near.name, name, name + ' should not suggest itself');
}
for (const [name, info] of PYPI_CASES.filter((c) => c[2] === 'block')) {
  const got = judgePypi(name, info, { popular: pypiPopular, topNames: pypiTop });
  assert.ok(got.near && got.near.name, name + ' should name the package it probably meant');
}

console.log('  ' + (NPM_CASES.length + PYPI_CASES.length) + ' incidents replayed: ' +
  NPM_CASES.concat(PYPI_CASES).filter((c) => c[2] === 'block').length + ' blocked, ' +
  NPM_CASES.concat(PYPI_CASES).filter((c) => c[2] === 'ok').length + ' real packages left alone');
console.log('  corpus suite passed');

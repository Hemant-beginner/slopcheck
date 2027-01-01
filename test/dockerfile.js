'use strict';
// 20.4.0: container files. A Dockerfile is where a build pins a name no manifest mentions.
// An install line in a RUN is a location for the names the rest of the scan judges, a FROM
// is an image reference and not a package, and an apt name belongs to a namespace this tool
// does not check.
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

// 1. pip and npm lines in a RUN are read as locations for those names.
{
  const doc = JSON.parse(run(['check', 'fixtures/dockerfile', '--offline', '--cache', CACHE, '--json']).stdout);
  const names = doc.packages.map((pkg) => pkg.ecosystem + ':' + pkg.name).sort();
  assert.deepStrictEqual(names, ['npm:express', 'npm:left-pad', 'pypi:reqeusts', 'pypi:requests']);
  const typo = doc.packages.find((pkg) => pkg.name === 'reqeusts');
  assert.strictEqual(typo.verdict, 'block', 'a typo in a Dockerfile blocks like one in a manifest');
  assert.strictEqual(typo.occurrences[0].line, 6, 'and points at the line it is on');
  console.log('  ok   pip and npm installs in a RUN are read, with their line');
}

// 2. apt names are left alone: they are a different namespace, not a typo.
{
  const doc = JSON.parse(run(['check', 'fixtures/dockerfile', '--offline', '--cache', CACHE, '--json']).stdout);
  for (const name of ['curl', 'git', 'ca-certificates', 'apt-get', 'apt']) {
    assert.ok(!doc.packages.some((pkg) => pkg.name === name), name + ' should not be judged as a package');
  }
  console.log('  ok   apt names are not judged as npm or PyPI names');
}

// 3. An image reference is its own kind: said out loud, never looked up.
{
  const out = run(['check', 'fixtures/dockerfile', '--offline', '--cache', CACHE, '--ci']).stdout;
  assert.match(out, /2 image reference\(s\), not checked as packages: node:20-bookworm, python:3\.12-slim/, out);
  const doc = JSON.parse(run(['check', 'fixtures/dockerfile', '--offline', '--cache', CACHE, '--json']).stdout);
  assert.ok(!doc.packages.some((pkg) => /node:20|python:3\.12/.test(pkg.name)), 'an image is not a package');
  console.log('  ok   an image reference is reported as an image, not checked as a package');
}

// 4. A commented-out install is not read.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-docker-'));
  fs.writeFileSync(path.join(dir, 'Dockerfile'), [
    'FROM alpine:3.20',
    '# RUN pip install reqeusts',
    'RUN pip install requests'
  ].join('\n') + '\n');
  const doc = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json']).stdout);
  const names = doc.packages.map((pkg) => pkg.name);
  assert.deepStrictEqual(names, ['requests'], 'a commented-out install is not read');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a commented-out install is not read');
}

// 5. A line continued with a backslash is one command, and the names on the second line are
// read at the line the command starts on.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-docker-cont-'));
  fs.writeFileSync(path.join(dir, 'Dockerfile'), [
    'FROM python:3.12-slim',
    'RUN pip install \\',
    '    requests reqeusts'
  ].join('\n') + '\n');
  const doc = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--json']).stdout);
  const typo = doc.packages.find((pkg) => pkg.name === 'reqeusts');
  assert.ok(typo, 'a continued install line is read');
  assert.strictEqual(typo.occurrences[0].line, 2, 'and points at the line the command starts on');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a continued RUN line is one command, at the line it starts on');
}

console.log('dockerfile suite passed');

'use strict';
// 6.1.0: Maven. A pom names groupId:artifactId coordinates, and the parent is an
// artifact too - a made-up parent breaks the build before any dependency resolves.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { fromPom, mavenCoordinate } = require('../src/extract.js');
const { judgeMaven } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function write(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-maven-'));
  const file = path.join(dir, 'pom.xml');
  fs.writeFileSync(file, body);
  return file;
}

// 1. A pom: dependencies, the parent, test scope marked dev, system scope skipped.
{
  const file = write([
    '<project>',
    '  <parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId><version>3.2.0</version></parent>',
    '  <dependencies>',
    '    <dependency><groupId>org.springframework</groupId><artifactId>spring-core</artifactId></dependency>',
    '    <dependency><groupId>junit</groupId><artifactId>junit</artifactId><scope>test</scope><version>4.13.2</version></dependency>',
    '    <dependency><groupId>com.example</groupId><artifactId>local-lib</artifactId><scope>system</scope></dependency>',
    '    <dependency><groupId>${project.groupId}</groupId><artifactId>inherited</artifactId></dependency>',
    '  </dependencies>',
    '</project>'
  ].join('\n'));
  const pkgs = fromPom(file);
  assert.deepStrictEqual(pkgs.map((p) => p.name), [
    'org.springframework:spring-core', 'junit:junit', 'org.springframework.boot:spring-boot-starter-parent'
  ]);
  assert.strictEqual(pkgs[1].dev, true, 'test scope is marked dev');
  assert.strictEqual(pkgs[2].source, 'parent');
  assert.strictEqual(pkgs[0].line, 4, 'the line is the artifactId line');
  assert.strictEqual(mavenCoordinate('${x}', 'y'), null, 'a property placeholder is not a coordinate');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   a pom is read: dependencies, the parent, dev scope, and no placeholders');
}

// 2. Two dependency blocks never share a groupId: each is read on its own.
{
  const file = write([
    '<project><dependencies>',
    '  <dependency><groupId>a</groupId><artifactId>one</artifactId></dependency>',
    '  <dependency><artifactId>two</artifactId></dependency>',
    '</dependencies></project>'
  ].join('\n'));
  const pkgs = fromPom(file);
  assert.deepStrictEqual(pkgs.map((p) => p.name), ['a:one'], 'a block with no groupId contributes nothing');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   a dependency block without a groupId contributes nothing');
}

// 3. The rules: a missing coordinate blocks and suggests, a near one warns.
{
  const ctx = { popular: [{ name: 'org.springframework:spring-core', weekly: 0 }], topNames: new Set(['junit:junit']) };
  const missing = judgeMaven('org.springframework:spring-corre', { status: 404, body: null }, ctx);
  assert.strictEqual(missing.verdict, 'block');
  assert.match(missing.reason, /not on Maven Central - did you mean org\.springframework:spring-core\?/);
  const known = judgeMaven('junit:junit', null, ctx);
  assert.strictEqual(known.verdict, 'ok', 'a coordinate in the popular list needs no request');
  const unchecked = judgeMaven('x:y', null, ctx);
  assert.strictEqual(unchecked.verdict, 'unknown');
  const timedOut = judgeMaven('x:y', { timedOut: true }, ctx);
  assert.match(timedOut.reason, /not reached within the --timeout budget/);
  console.log('  ok   the rules read a missing coordinate, a known one and an unchecked one');
}

// 4. End to end, offline: the fixture scans with the typo blocked.
{
  const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/maven', '--offline', '--cache', CACHE, '--ci'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+org\.springframework:spring-corre\s+maven/);
  assert.match(res.stdout, /did you mean org\.springframework:spring-core\?/);
  assert.doesNotMatch(res.stdout, /local-lib/, 'a system-scope dependency is not an artifact');
  for (const name of ['junit:junit', 'org.springframework.boot:spring-boot-starter-web', 'org.springframework.boot:spring-boot-starter-parent']) {
    assert.match(res.stdout, new RegExp('ok\\s+[0-9a-f]{7}\\s+' + name.replace(/[.]/g, '\\.') + '\\s+maven'), name + ' is clean');
  }
  console.log('  ok   the Maven fixture scans: one blocked coordinate, the rest clean');
}

// 5. A coordinate outside the popular list is judged on Maven Central's answer.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-maven-scan-'));
  fs.writeFileSync(path.join(dir, 'pom.xml'), [
    '<project><dependencies>',
    '  <dependency><groupId>io.projectreactor</groupId><artifactId>reactor-core</artifactId></dependency>',
    '  <dependency><groupId>com.google.guava</groupId><artifactId>guavaa</artifactId></dependency>',
    '</dependencies></project>'
  ].join('\n'));
  const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--ci'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, res.stdout);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+io\.projectreactor:reactor-core/);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+com\.google\.guava:guavaa/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a coordinate outside the popular list is judged on the registry answer');
}

console.log('maven suite passed');

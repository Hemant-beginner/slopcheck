'use strict';
// 6.2.0: Gradle. A build file names coordinates as strings, in Groovy's two forms
// and Kotlin's call form, and a version catalog does the same from a TOML file.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { fromGradle, fromVersionCatalog } = require('../src/extract.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const CHECK_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'check.schema.json'), 'utf8'));

function write(name, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-gradle-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  return file;
}

// 1. Groovy: a quoted coordinate and the map form, test configs marked dev.
{
  const file = write('build.gradle', [
    'dependencies {',
    "    implementation 'org.springframework.boot:spring-boot-starter-web'",
    "    implementation project(':local-module')",
    "    testImplementation 'junit:junit:4.13.2'",
    "    runtimeOnly group: 'com.google.guava', name: 'guava', version: '32.1.0-jre'",
    "    implementation \"com.example:variable:\\${version}\"",
    '}'
  ].join('\n'));
  const pkgs = fromGradle(file);
  assert.deepStrictEqual(pkgs.map((p) => p.name), [
    'org.springframework.boot:spring-boot-starter-web', 'junit:junit', 'com.google.guava:guava',
    // The group and artifact are real and the version is a variable, so the name
    // is checked and the version is simply not claimed.
    'com.example:variable'
  ]);
  assert.strictEqual(pkgs[3].version, null, 'a variable version is not claimed');
  assert.strictEqual(pkgs[1].dev, true, 'testImplementation is dev');
  assert.strictEqual(pkgs[2].version, '32.1.0-jre', 'the map form carries its version');
  assert.strictEqual(pkgs[0].line, 2);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   a Groovy build file is read in both forms, and a local project is not');
}

// 2. Kotlin: the call form, and a coordinate with a variable left alone.
{
  const file = write('build.gradle.kts', [
    'dependencies {',
    '    implementation("io.projectreactor:reactor-core:3.6.0")',
    '    testImplementation("org.mockito:mockito-core:5.7.0")',
    '    implementation("com.example:\${name}:1.0")',
    '}'
  ].join('\n'));
  const pkgs = fromGradle(file);
  assert.deepStrictEqual(pkgs.map((p) => p.name), ['io.projectreactor:reactor-core', 'org.mockito:mockito-core']);
  assert.strictEqual(pkgs[1].dev, true);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   a Kotlin build file is read, and a variable is not guessed at');
}

// 3. A version catalog: the one-string form and the module form.
{
  const file = write('libs.versions.toml', [
    '[versions]',
    'jackson = "2.16.0"',
    '',
    '[libraries]',
    'guava = "com.google.guava:guava:32.1.0-jre"',
    'jackson-databind = { module = "com.fasterxml.jackson.core:jackson-databind", version.ref = "jackson" }',
    '',
    '[plugins]',
    'spring = "org.springframework.boot:3.2.0"'
  ].join('\n'));
  const pkgs = fromVersionCatalog(file);
  assert.deepStrictEqual(pkgs.map((p) => p.name), [
    'com.google.guava:guava', 'com.fasterxml.jackson.core:jackson-databind'
  ], 'a plugin id is not a library');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   a version catalog is read, and a plugin is not a library');
}

// 4. End to end, offline: the fixture scans, the typo blocks, the rest are clean.
{
  const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/gradle', '--offline', '--cache', CACHE, '--ci'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+org\.springframework:spring-corre\s+maven/);
  for (const name of ['org.springframework.boot:spring-boot-starter-web', 'junit:junit', 'com.google.guava:guava',
    'io.projectreactor:reactor-core', 'com.fasterxml.jackson.core:jackson-databind']) {
    assert.match(res.stdout, new RegExp('ok\\s+[0-9a-f]{7}\\s+' + name.replace(/[.]/g, '\\.') + '\\s+maven'), name + ' is clean');
  }
  assert.doesNotMatch(res.stdout, /local-module/, 'a local project is not an artifact');
  // The JSON must match the schema this version ships, ecosystem list included.
  const { validate } = require('../src/schema.js');
  const json = spawnSync(process.execPath, [CLI, 'check', 'fixtures/gradle', '--offline', '--cache', CACHE, '--ci', '--json'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.deepStrictEqual(validate(CHECK_SCHEMA, JSON.parse(json.stdout)), [], 'the maven JSON matches the schema');
  console.log('  ok   the Gradle fixture scans: one blocked coordinate, the rest clean');
}

console.log('gradle suite passed');

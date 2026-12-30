'use strict';
// 7.7.0: --fix in a JVM pom and a .NET project. A Maven coordinate is two elements in
// one <dependency> block and a NuGet id is an attribute value, so neither is a plain
// text replacement of "group:artifact".
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function dir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fix-jvm-'));
}

function run(cwd, ...args) {
  return spawnSync(process.execPath, [CLI, 'check', '.', '--offline', '--cache', CACHE, ...args],
    { cwd, encoding: 'utf8' });
}

const POM = `<?xml version="1.0" encoding="UTF-8"?>
<project>
  <dependencies>
    <dependency>
      <groupId>org.springframework</groupId>
      <artifactId>spring-corre</artifactId>
      <version>6.1.0</version>
    </dependency>
    <dependency>
      <groupId>com.example</groupId>
      <artifactId>spring-corre</artifactId>
      <version>1.0</version>
    </dependency>
  </dependencies>
</project>
`;

// 1. Dry run shows the change and writes nothing; the fix touches only the block whose
//    group is the one the finding named, not a same-named artifact in another group.
{
  const d = dir();
  fs.writeFileSync(path.join(d, 'pom.xml'), POM);
  const dry = run(d, '--fix', '--dry-run');
  assert.strictEqual(dry.status, 1, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /would fix\s+pom\.xml:6\s+org\.springframework:spring-corre -> org\.springframework:spring-core/);
  assert.match(dry.stdout, /- <artifactId>spring-corre<\/artifactId>/);
  assert.match(dry.stdout, /\+ <artifactId>spring-core<\/artifactId>/);
  assert.match(dry.stdout, /nothing written/);
  assert.strictEqual(fs.readFileSync(path.join(d, 'pom.xml'), 'utf8'), POM, 'a dry run writes nothing');

  const applied = run(d, '--fix');
  assert.match(applied.stdout, /fixed|1 change/);
  const after = fs.readFileSync(path.join(d, 'pom.xml'), 'utf8');
  assert.match(after, /<groupId>org\.springframework<\/groupId>\s*<artifactId>spring-core<\/artifactId>/,
    'the coordinate the finding named is repaired');
  assert.match(after, /<groupId>com\.example<\/groupId>\s*<artifactId>spring-corre<\/artifactId>/,
    'the same artifact under another group is left alone');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a pom coordinate is repaired inside its own block, and no other block');
}

// 2. A NuGet id is repaired in the attribute, and its version is left as it was.
{
  const d = dir();
  const csproj = [
    '<Project Sdk="Microsoft.NET.Sdk">',
    '  <ItemGroup>',
    '    <PackageReference Include="Microsoft.Extensions.Loggin" Version="8.0.0" />',
    '  </ItemGroup>',
    '</Project>'
  ].join('\n');
  fs.writeFileSync(path.join(d, 'App.csproj'), csproj);
  const dry = run(d, '--fix', '--dry-run');
  assert.match(dry.stdout, /Microsoft\.Extensions\.Loggin -> Microsoft\.Extensions\.Logging/);
  assert.strictEqual(fs.readFileSync(path.join(d, 'App.csproj'), 'utf8'), csproj);
  run(d, '--fix');
  const after = fs.readFileSync(path.join(d, 'App.csproj'), 'utf8');
  assert.match(after, /Include="Microsoft\.Extensions\.Logging" Version="8\.0\.0"/,
    'the id is repaired and the version is not touched');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a NuGet id is repaired in its attribute, with the version left alone');
}

// 3. A range finding is never repaired by the name path, and a name with no suggestion
//    is never repaired at all.
{
  const d = dir();
  fs.writeFileSync(path.join(d, 'pom.xml'), POM.replace('spring-corre', 'spring-nonsense-entirely'));
  const res = run(d, '--fix', '--dry-run');
  assert.match(res.stdout, /nothing to fix|no fix/i);
  assert.strictEqual(fs.readFileSync(path.join(d, 'pom.xml'), 'utf8'),
    POM.replace('spring-corre', 'spring-nonsense-entirely'), 'a name with no suggestion is left alone');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a name with no suggestion is left alone');
}

console.log('fix-jvm-dotnet suite passed');

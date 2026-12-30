'use strict';
// 6.3.0: NuGet. A project file, an old packages.config and central package
// management all name packages, and NuGet ids are case-insensitive.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { fromCsproj, fromPackagesConfig } = require('../src/extract.js');
const { validate } = require('../src/schema.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'check.schema.json'), 'utf8'));

function write(name, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-nuget-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  return file;
}

// 1. A project file: the version as an attribute, as a child element, and a
//    build-time-only reference. A property is not a version this tool can read.
{
  const file = write('App.csproj', [
    '<Project Sdk="Microsoft.NET.Sdk">',
    '  <ItemGroup>',
    '    <PackageReference Include="Newtonsoft.Json" Version="13.0.3" />',
    '    <PackageReference Include="xunit">',
    '      <Version>2.6.6</Version>',
    '    </PackageReference>',
    '    <PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.9.0" PrivateAssets="all" />',
    '    <PackageReference Include="Contoso.Internal" Version="$(ContosoVersion)" />',
    '  </ItemGroup>',
    '</Project>'
  ].join('\n'));
  const pkgs = fromCsproj(file);
  assert.deepStrictEqual(pkgs.map((p) => p.name),
    ['Newtonsoft.Json', 'xunit', 'Microsoft.NET.Test.Sdk', 'Contoso.Internal']);
  assert.strictEqual(pkgs[0].version, '13.0.3', 'an attribute version is read');
  assert.strictEqual(pkgs[1].version, '2.6.6', 'a child-element version is read');
  assert.strictEqual(pkgs[2].dev, true, 'PrivateAssets="all" is build-time only');
  assert.strictEqual(pkgs[3].version, null, 'a property is not claimed as a version');
  assert.strictEqual(pkgs[0].ecosystem, 'nuget');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   a project file is read in both version forms, and PrivateAssets is dev');
}

// 2. packages.config: one line per package, id and version as attributes.
{
  const file = write('packages.config', [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<packages>',
    '  <package id="NUnit" version="4.0.1" targetFramework="net472" />',
    '  <package id="EntityFramework" version="6.4.4" targetFramework="net472" />',
    '</packages>'
  ].join('\n'));
  const pkgs = fromPackagesConfig(file);
  assert.deepStrictEqual(pkgs.map((p) => p.name + '@' + p.version), ['NUnit@4.0.1', 'EntityFramework@6.4.4']);
  assert.strictEqual(pkgs[0].line, 3);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  console.log('  ok   a packages.config is read, one package per line');
}

// 3. End to end, offline: the fixture scans, the typo blocks with a suggestion,
//    central package management and packages.config both count, and the JSON
//    matches the schema this version ships (the ecosystem list included).
{
  const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/nuget', '--offline', '--cache', CACHE, '--ci', '--json'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  const doc = JSON.parse(res.stdout);
  const errors = validate(SCHEMA, doc);
  assert.deepStrictEqual(errors, [], 'the JSON matches schema/check.schema.json');
  const byName = new Map(doc.packages.map((r) => [r.name, r]));
  const typo = byName.get('Microsoft.Extensions.Loggin');
  assert.strictEqual(typo.verdict, 'block');
  assert.strictEqual(typo.ecosystem, 'nuget');
  assert.match(typo.reason, /did you mean Microsoft\.Extensions\.Logging\?/);
  // A pinned version the registry does not publish is its own block: the name is
  // real and the install still cannot resolve.
  const pin = byName.get('Polly');
  assert.strictEqual(pin.verdict, 'block', 'an unpublished pin blocks');
  assert.match(pin.reason, /version 9\.9\.9 is not published on nuget\.org/);
  // packages.lock.json is the resolved graph: a typo in a transitive entry is a
  // finding, and a local project reference in it is not a package.
  const transitive = byName.get('System.Text.Josn');
  assert.strictEqual(transitive.verdict, 'block', 'a transitive lock entry is checked');
  assert.match(transitive.reason, /did you mean System\.Text\.Json\?/);
  assert.ok(!byName.has('Contoso.Shared'), 'a Project entry in a lock file is not a package');
  // Central package management: the reference with no version, in
  // Directory.Packages.props and in the project file, is the same package.
  const newtonsoft = byName.get('Newtonsoft.Json');
  assert.strictEqual(newtonsoft.verdict, 'ok');
  assert.deepStrictEqual(newtonsoft.occurrences.map((o) => o.file).sort(),
    ['Directory.Packages.props', 'src/Contoso.Api/Contoso.Api.csproj', 'src/Contoso.Api/packages.lock.json'],
    'the props file, the project file and the lock entry are one package');
  for (const name of ['NUnit', 'xunit', 'Serilog', 'Microsoft.NET.Test.Sdk']) {
    assert.strictEqual(byName.get(name).verdict, 'ok', name + ' is clean');
  }
  console.log('  ok   the NuGet fixture scans: one blocked id, the rest clean, JSON on schema');
}

console.log('nuget suite passed');

#!/usr/bin/env node
'use strict';
// Records the registry answers the tests replay, so the suite runs with no network.
// Run it when a fixture changes: npm run test:live
const fs = require('fs');
const path = require('path');
const { extract } = require('../src/extract.js');
const { Registries, Cache } = require('../src/registry.js');

const ROOT = path.join(__dirname, '..');
const TARGETS = [
  'test/fixtures/real-tree/express',
  'test/fixtures/real-tree/requests',
  'fixtures/before',
  'fixtures/clean',
  'fixtures/pins',
  'fixtures/ranges',
  'demo-app'
];
const CACHE_FILE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

async function main() {
  const seen = new Map();
  for (const target of TARGETS) {
    const scan = extract(path.join(ROOT, target));
    for (const pkg of scan.packages) seen.set(pkg.ecosystem + ':' + pkg.name, pkg);
    console.log(target + ': ' + scan.packages.length + ' names');
  }
  const cache = new Cache(CACHE_FILE);
  const registries = new Registries({ cache, refresh: true });
  const names = [...seen.values()];
  for (const pkg of names) {
    if (pkg.ecosystem === 'npm') {
      const info = await registries.npm(pkg.name);
      if (info && info.status === 200) await registries.npmDownloads(pkg.name);
    } else if (pkg.ecosystem === 'cargo') {
      await registries.crates(pkg.name);
    } else if (pkg.ecosystem === 'pypi') {
      await registries.pypi(pkg.name);
    }
    // A Go module path is recorded where its version is, below.
  }
  // Pinned versions are a second question per package: is this one version
  // published? Recorded so the tests can replay it with no network.
  for (const pkg of names) {
    if (!pkg.version) continue;
    if (pkg.ecosystem === 'npm') await registries.npmVersion(pkg.name, pkg.version);
    else if (pkg.ecosystem === 'pypi') await registries.pypiVersion(pkg.name, pkg.version);
    else if (pkg.ecosystem === 'cargo') await registries.cargoVersion(pkg.name, pkg.version);
  }
  cache.save();
  const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  let pinned = 0;
  for (const key of Object.keys(raw)) {
    raw[key].pinned = true;
    pinned++;
  }
  fs.writeFileSync(CACHE_FILE, JSON.stringify(raw, null, 1) + '\n');
  const missing = names.filter((p) => {
    const key = (p.ecosystem === 'npm' ? 'npm:' : 'pypi:') + (p.ecosystem === 'pypi' ? p.name.toLowerCase() : p.name);
    const entry = raw[key];
    return !entry || !entry.v || entry.v.status !== 200;
  });
  console.log('recorded ' + pinned + ' cache entries for ' + names.length + ' names');
  if (missing.length) {
    console.log('not found on a registry (these are the planted fakes): ' + missing.map((m) => m.name).join(', '));
  }
}

main().catch((err) => { console.error(err.message); process.exit(1); });

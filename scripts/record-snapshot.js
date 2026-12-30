#!/usr/bin/env node
'use strict';
// Builds data/snapshot.json: recorded registry answers shipped with the tool so
// that --offline can give a verdict instead of "unknown".
//
// Seeded from the recorded answers in test/fixtures/cache.json, then anything
// named on the command line is fetched live. Re-run `slopwright update-db` to
// refresh every entry.
const fs = require('fs');
const path = require('path');
const { Registries, Cache } = require('../src/registry.js');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'snapshot.json');
const SEED = path.join(ROOT, 'test', 'fixtures', 'cache.json');

async function main() {
  const entries = {};
  try {
    const seed = JSON.parse(fs.readFileSync(SEED, 'utf8'));
    for (const [key, hit] of Object.entries(seed)) {
      if (hit && hit.v) entries[key] = hit.v;
    }
  } catch (e) {
    console.error('no seed cache at ' + SEED);
  }

  const wanted = process.argv.slice(2);
  const cache = new Cache(path.join(require('os').tmpdir(), 'slopwright-record.json'));
  const registries = new Registries({ cache, refresh: true });
  for (const name of wanted) {
    const isPypi = /^pypi:/.test(name);
    const bare = name.replace(/^(npm|pypi):/, '');
    if (isPypi) {
      const info = await registries.pypi(bare);
      if (info) entries['pypi:' + bare.toLowerCase()] = info;
    } else {
      const info = await registries.npm(bare);
      if (info) {
        entries['npm:' + bare] = info;
        if (info.status === 200) {
          const dl = await registries.npmDownloads(bare);
          if (dl) entries['dl:' + bare] = dl;
        }
      }
    }
  }

  const doc = {
    generated: new Date().toISOString().slice(0, 10),
    source: 'registry.npmjs.org and pypi.org, recorded answers',
    entries
  };
  fs.writeFileSync(OUT, JSON.stringify(doc, null, 0) + '\n');
  const bytes = fs.statSync(OUT).size;
  console.log('wrote ' + path.relative(ROOT, OUT) + ': ' + Object.keys(entries).length + ' entries, ' + Math.round(bytes / 1024) + ' KB');
}

main().catch((err) => { console.error(err); process.exit(1); });

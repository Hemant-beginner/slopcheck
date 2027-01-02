'use strict';
// 24.2.0: each registry's own rules for what counts as the same name, applied before the
// lookup and printed in the evidence. The registry is a stand-in that records what it was
// asked, so the test proves the fold reached the wire rather than only the code path.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const { foldName } = require('../src/namefold.js');

const ROOT = path.join(__dirname, '..');

function standIn(kind) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (kind === 'npm') {
      const name = decodeURIComponent(req.url.replace(/^\//, '').split('/')[0]);
      return json(200, {
        name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
        time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z' },
        maintainers: [{ name: 'owner' }]
      });
    }
    if (kind === 'pypi') {
      const name = decodeURIComponent(req.url.replace(/^\//, '').replace(/\/json$/, ''));
      return json(200, {
        info: { name, version: '1.0.0' },
        releases: { '1.0.0': [{ upload_time: '2020-01-01T00:00:00Z' }] }
      });
    }
    const name = decodeURIComponent(req.url.replace(/^\/api\/v1\/crates\//, ''));
    return json(200, {
      crate: { name, max_version: '1.0.0', downloads: 10, recent_downloads: 1,
        created_at: '2015-01-01T00:00:00Z', updated_at: '2020-01-01T00:00:00Z' },
      versions: [{ num: '1.0.0', created_at: '2020-01-01T00:00:00Z' }]
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, asked, url: 'http://127.0.0.1:' + server.address().port + '/' }));
  });
}

async function run(args) {
  const out = [];
  const write = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.stderr.write = () => true;
  process.exitCode = 0;
  const { main } = require('../src/cli.js');
  let status = 0;
  try {
    await main(args);
    status = process.exitCode || 0;
  } finally {
    process.stdout.write = write;
    process.stderr.write = errWrite;
    process.exitCode = 0;
  }
  return { status, stdout: out.join('') };
}

async function check(files, kind, extra) {
  const stand = await standIn(kind);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fold-'));
  try {
    for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
    const res = await run(['check', dir, '--cache', path.join(dir, 'cache.json'),
      '--registry', kind + '=' + stand.url].concat(extra || []).concat(['--json']));
    const doc = JSON.parse(res.stdout);
    return { doc, asked: stand.asked };
  } finally {
    stand.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  // The rules themselves, before any request.
  assert.deepStrictEqual(foldName('npm', 'Left_Pad'), { name: 'left-pad', applied: ['lowercased', 'underscores read as hyphens'] });
  assert.deepStrictEqual(foldName('npm', 'left-pad'), { name: 'left-pad', applied: [] });
  assert.deepStrictEqual(foldName('pypi', 'Foo..Bar__Baz').name, 'foo-bar-baz');
  assert.deepStrictEqual(foldName('pypi', 'foo-bar-baz'), { name: 'foo-bar-baz', applied: [] });
  // crates.io is case-sensitive: nothing is folded, so two spellings stay two names.
  assert.deepStrictEqual(foldName('cargo', 'Foo'), { name: 'Foo', applied: [] });

  // npm: two spellings, one answer, and the evidence says what was folded.
  const npmTree = { 'package.json': JSON.stringify({ name: 'f', version: '1.0.0', dependencies: { Left_Pad: '1.0.0' } }) };
  const npmRun = await check(npmTree, 'npm');
  assert.ok(npmRun.asked.some((u) => u.startsWith('/left-pad')), 'npm was asked for the folded name: ' + JSON.stringify(npmRun.asked));
  assert.ok(!npmRun.asked.some((u) => u.includes('Left_Pad')), 'npm was never asked for the manifest spelling: ' + JSON.stringify(npmRun.asked));
  const npmPkg = npmRun.doc.packages.find((p) => p.name === 'Left_Pad');
  assert.ok(npmPkg, 'the finding keeps the name the manifest used');
  assert.deepStrictEqual(npmPkg.evidence.normalisation, { from: 'Left_Pad', to: 'left-pad',
    applied: ['lowercased', 'underscores read as hyphens'] }, 'the evidence prints the fold');
  assert.strictEqual(npmPkg.verdict, 'ok', 'the folded name is the one that was answered: ' + JSON.stringify(npmPkg));

  // PyPI: case and runs of punctuation fold to one name.
  const pyTree = { 'requirements.txt': 'Foo..Bar__Baz==1.0.0\n' };
  const pyRun = await check(pyTree, 'pypi');
  assert.ok(pyRun.asked.some((u) => u.startsWith('/foo-bar-baz')), 'PyPI was asked for the folded name: ' + JSON.stringify(pyRun.asked));
  const pyPkg = pyRun.doc.packages.find((p) => p.name === 'Foo..Bar__Baz');
  assert.ok(pyPkg && pyPkg.evidence.normalisation && pyPkg.evidence.normalisation.to === 'foo-bar-baz', 'the PyPI fold is in the evidence');

  // crates.io: two spellings are two crates, and both are asked for as written.
  const cargoTree = { 'Cargo.toml': '[package]\nname = "f"\nversion = "1.0.0"\n\n[dependencies]\nFoo = "1.0.0"\nfoo = "1.0.0"\n' };
  const cargoRun = await check(cargoTree, 'cargo');
  assert.ok(cargoRun.asked.some((u) => u === '/Foo'), 'the upper-case crate is asked for as written: ' + JSON.stringify(cargoRun.asked));
  assert.ok(cargoRun.asked.some((u) => u === '/foo'), 'and the lower-case one separately, not folded into it');
  for (const p of cargoRun.doc.packages) {
    assert.strictEqual(p.evidence.normalisation, null, 'crates.io folds nothing, so nothing is claimed: ' + p.name);
  }

  console.log('name-fold suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

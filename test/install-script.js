'use strict';
// 12.6.0: install scripts. A recorded answer per case: npm with a script, npm
// without one, a crate whose version lists a build.rs, a crate whose answer carries
// no file list, and a PyPI name, where the registry publishes nothing and the only
// honest answer is unknown. No case changes a verdict.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function startServer() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url || '');
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url.startsWith('/npm/')) {
      const name = url.slice('/npm/'.length);
      const scripts = name === 'with-script' ? { install: 'node-gyp rebuild' } : {};
      return json(200, {
        name,
        'dist-tags': { latest: '1.0.0' },
        versions: { '1.0.0': { scripts } },
        time: { created: '2020-01-01T00:00:00.000Z', '1.0.0': '2020-01-01T00:00:00.000Z' },
        maintainers: [{ name: 'someone' }]
      });
    }
    if (url.startsWith('/cargo/')) {
      const name = url.slice('/cargo/'.length);
      const notable = name === 'with-build' ? { build: { path: 'build.rs' } } : (name === 'silent-crate' ? null : {});
      const version = { num: '1.0.0', created_at: '2020-01-01T00:00:00.000Z' };
      if (notable) version.notable_files = notable;
      return json(200, {
        crate: { name, created_at: '2020-01-01T00:00:00.000Z', max_version: '1.0.0', downloads: 100 },
        versions: [version]
      });
    }
    if (url.startsWith('/pypi/')) {
      const name = url.slice('/pypi/'.length).replace(/\/json$/, '');
      return json(200, {
        info: { name, version: '1.0.0', summary: '', author_email: 'someone@example.invalid' },
        releases: { '1.0.0': [{ upload_time_iso_8601: '2020-01-01T00:00:00.000Z' }] }
      });
    }
    return json(404, { message: 'not found' });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function run(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI].concat(args), { cwd: ROOT });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

(async () => {
  const server = await startServer();
  const base = 'http://127.0.0.1:' + server.address().port;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-scripts-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'demo', dependencies: { 'with-script': '^1.0.0', 'no-script': '^1.0.0' }
  }, null, 2));
  fs.writeFileSync(path.join(dir, 'Cargo.toml'), '[package]\nname = "demo"\nversion = "0.1.0"\n\n[dependencies]\nwith-build = "1.0.0"\nsilent-crate = "1.0.0"\n');
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'plain-pypi==1.0.0\n');
  const registries = ['--registry', 'npm=' + base + '/npm/', '--registry', 'cargo=' + base + '/cargo/',
    '--registry', 'pypi=' + base + '/pypi/'];

  const res = await run(['check', dir, '--json', '--cache', path.join(dir, 'cache.json')].concat(registries));
  const out = JSON.parse(res.stdout);
  const byName = new Map(out.packages.map((p) => [p.name, p]));
  const script = (name) => (byName.get(name) || { evidence: {} }).evidence.installScript;

  assert.strictEqual(script('with-script').status, 'present', 'npm publishes the script:\n' + JSON.stringify(script('with-script')));
  assert.match(script('with-script').where, /postinstall/, 'and the answer says which hook it is');
  assert.strictEqual(script('no-script').status, 'none', 'an npm package with no script is answered as none');
  assert.strictEqual(script('with-build').status, 'present', 'crates.io lists build.rs among the notable files');
  assert.strictEqual(script('silent-crate').status, 'unknown', 'a crate whose answer carries no file list is unknown, not none');
  assert.strictEqual(script('plain-pypi').status, 'unknown', 'PyPI publishes no such flag');
  assert.match(script('plain-pypi').why, /publishes no install-script flag/, 'and the answer says why');

  // Information, never a verdict: the package with the script is as clean as the one
  // without it, which is the whole point of the rule.
  assert.strictEqual(byName.get('with-script').verdict, 'ok', 'an install script does not make a package a finding');
  assert.strictEqual(byName.get('with-build').verdict, 'ok', 'nor does a build script');
  assert.strictEqual(out.summary.installScripts.present, 2, 'the summary counts what runs code at install time');
  assert.strictEqual(out.summary.installScripts.unknown, 2, 'and what nobody could answer');

  // The text report says both, in words.
  const text = await run(['check', dir, '--cache', path.join(dir, 'cache2.json')].concat(registries));
  assert.match(text.stdout, /2 package\(s\) run code at install time: .*with-build/, 'the report names them:\n' + text.stdout);
  assert.match(text.stdout, /2 name\(s\): whether they run code at install time is unknown/, 'and counts the unknowns:\n' + text.stdout);

  fs.rmSync(dir, { recursive: true, force: true });
  server.close();
  console.log('install-script suite passed');
})();

'use strict';
// 12.7.0: deprecation and yanks. A recorded answer per ecosystem, and one case where
// the registry does not know the name at all: the release rule must never appear
// there, because a rule about a version that does not exist would be a guess dressed
// as a fact.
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
      const rest = url.slice('/npm/'.length);
      const [name, version] = rest.split('/');
      if (name === 'gone') return json(404, { error: 'not found' });
      if (version) {
        const deprecated = name === 'old-thing' ? 'this version is unsupported, use 2.x' : undefined;
        return json(200, { name, version, deprecated, dist: { tarball: 'https://example.invalid/x.tgz' } });
      }
      return json(200, {
        name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
        time: { created: '2020-01-01T00:00:00.000Z', '1.0.0': '2020-01-01T00:00:00.000Z' },
        maintainers: [{ name: 'someone' }]
      });
    }
    if (url.startsWith('/pypi/')) {
      const rest = url.slice('/pypi/'.length);
      const parts = rest.split('/');
      const name = parts[0];
      if (parts[1] === 'json' && parts.length === 2) {
        return json(200, { info: { name, version: '1.0.0', summary: '' }, releases: { '1.0.0': [{ upload_time_iso_8601: '2020-01-01T00:00:00.000Z' }] } });
      }
      const version = parts[1];
      const yanked = name === 'pulled-pypi';
      return json(200, {
        info: { name, version, yanked, yanked_reason: yanked ? 'uploaded by mistake' : null },
        urls: [{ upload_time_iso_8601: '2026-02-03T00:00:00.000Z', yanked }]
      });
    }
    if (url.startsWith('/cargo/')) {
      const rest = url.slice('/cargo/'.length);
      const parts = rest.split('/');
      const name = parts[0];
      if (parts.length === 2) {
        const yanked = name === 'pulled-crate';
        return json(200, {
          version: {
            num: parts[1], yanked, created_at: '2026-01-05T00:00:00.000Z',
            audit_actions: yanked ? [{ action: 'yank', time: '2026-01-20T10:00:00.000Z' }] : []
          }
        });
      }
      return json(200, {
        crate: { name, created_at: '2020-01-01T00:00:00.000Z', max_version: '1.0.0', downloads: 100 },
        versions: [{ num: '1.0.0', created_at: '2020-01-01T00:00:00.000Z' }]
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-yank-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'demo', dependencies: { 'old-thing': '1.0.0', 'fine-thing': '1.0.0', gone: '1.0.0' }
  }, null, 2));
  fs.writeFileSync(path.join(dir, 'Cargo.toml'), '[package]\nname = "demo"\nversion = "0.1.0"\n\n[dependencies]\npulled-crate = "=1.0.0"\n');
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'pulled-pypi==1.0.0\n');
  const registries = ['--registry', 'npm=' + base + '/npm/', '--registry', 'cargo=' + base + '/cargo/',
    '--registry', 'pypi=' + base + '/pypi/'];
  const res = await run(['check', dir, '--json', '--cache', path.join(dir, 'cache.json')].concat(registries));
  const out = JSON.parse(res.stdout);
  const byName = new Map(out.packages.map((p) => [p.name, p]));

  const old = byName.get('old-thing');
  assert.strictEqual(old.verdict, 'warn', 'a deprecated version warns:\n' + JSON.stringify(old));
  assert.strictEqual(old.rule, 'deprecated-version', 'and it is a rule about the version');
  assert.match(old.reason, /this version is unsupported/, "the publisher's own words are carried:\n" + old.reason);
  assert.match(old.reason, /publishes no date for a deprecation/, 'and no date is invented:\n' + old.reason);

  const crate = byName.get('pulled-crate');
  assert.strictEqual(crate.verdict, 'warn', 'a yanked crate warns:\n' + JSON.stringify(crate));
  assert.strictEqual(crate.rule, 'yanked-release', 'and it is the yank rule');
  assert.match(crate.reason, /yanked 2026-01-20/, 'with the yank date crates.io publishes:\n' + crate.reason);

  const pypi = byName.get('pulled-pypi');
  assert.strictEqual(pypi.verdict, 'warn', 'a yanked PyPI release warns:\n' + JSON.stringify(pypi));
  assert.strictEqual(pypi.rule, 'yanked-release', 'and it is the yank rule');
  assert.match(pypi.reason, /uploaded by mistake/, 'with the reason the publisher gave:\n' + pypi.reason);
  assert.match(pypi.reason, /PyPI publishes no yank date/, 'and the date it does not publish is not claimed:\n' + pypi.reason);

  // A name the registry does not know is a name problem, and the release rules stay out
  // of it: there is no version to be wrong about.
  const gone = byName.get('gone');
  assert.strictEqual(gone.rule, 'not-on-registry', 'an unknown name is still a name finding:\n' + JSON.stringify(gone));
  for (const p of out.packages) {
    if (p.rule === 'deprecated-version' || p.rule === 'yanked-release') {
      assert.notStrictEqual(p.evidence.name, 'missing', 'a release rule never fires for a name nobody knows:\n' + JSON.stringify(p));
    }
  }
  assert.strictEqual(byName.get('fine-thing').verdict, 'ok', 'an ordinary pin is unaffected:\n' + JSON.stringify(byName.get('fine-thing')));

  fs.rmSync(dir, { recursive: true, force: true });
  server.close();
  console.log('deprecation suite passed');
})();

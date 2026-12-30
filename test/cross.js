'use strict';
// 12.5.0: cross-ecosystem squatting. Two recorded answers, one where the accounts
// match and one where they do not, asserting different verdicts: a name claimed
// recently in another registry by the same account is evidence and no warning, and
// the same shape with a different account is a warning that names both sets.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const DAY = 86400000;
const daysAgo = (n) => new Date(Date.now() - n * DAY).toISOString();

let otherRegistryHits = 0;

function startServer() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url || '');
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url.startsWith('/npm/')) {
      const name = url.slice('/npm/'.length);
      const maintainers = name === 'semver' ? ['alice'] : ['bob'];
      return json(200, {
        name,
        'dist-tags': { latest: '4.0.0' },
        versions: { '4.0.0': {} },
        time: { created: '2011-01-01T00:00:00.000Z', '4.0.0': '2024-01-01T00:00:00.000Z' },
        maintainers: maintainers.map((m) => ({ name: m }))
      });
    }
    if (url.startsWith('/pypi/')) {
      otherRegistryHits++;
      const name = url.slice('/pypi/'.length).replace(/\/json$/, '');
      // glob is claimed on PyPI five days ago by an author email: the date is
      // evidence, the account is not comparable to an npm login, so no warning.
      if (name === 'glob') {
        return json(200, {
          info: { name: 'glob', version: '1.0.0', summary: '', author_email: 'someone@example.invalid' },
          releases: { '1.0.0': [{ upload_time_iso_8601: daysAgo(5) }] }
        });
      }
      return json(404, { message: 'not found' });
    }
    if (url.startsWith('/cargo/')) {
      otherRegistryHits++;
      const rest = url.slice('/cargo/'.length);
      if (rest.endsWith('/owners')) {
        const name = rest.slice(0, -'/owners'.length);
        return json(200, { users: [{ login: name === 'semver' ? 'alice' : 'mallory' }] });
      }
      if (rest === 'semver' || rest === 'minimatch') {
        return json(200, {
          crate: { name: rest, created_at: daysAgo(rest === 'semver' ? 12 : 10), max_version: '1.0.0', downloads: 10 },
          versions: [{ num: '1.0.0', created_at: daysAgo(rest === 'semver' ? 12 : 10) }]
        });
      }
      return json(404, { errors: [{ detail: 'not found' }] });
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
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-cross-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'demo',
    dependencies: { semver: '^4.0.0', minimatch: '^4.0.0', glob: '^4.0.0' }
  }, null, 2));
  const registries = ['--registry', 'npm=' + base + '/npm/', '--registry', 'pypi=' + base + '/pypi/',
    '--registry', 'cargo=' + base + '/cargo/'];

  // 1. Not asked for: the other registries are never contacted and nothing is claimed.
  otherRegistryHits = 0;
  const quiet = await run(['check', dir, '--json', '--cache', path.join(dir, 'cache-a.json')].concat(registries));
  const quietOut = JSON.parse(quiet.stdout);
  assert.strictEqual(otherRegistryHits, 0, 'without the flag no other registry is asked:\n' + quiet.stderr);
  assert.ok(quietOut.packages.every((p) => p.evidence.crossEcosystem === null),
    'and no package carries a cross-ecosystem answer:\n' + quiet.stdout);

  // 2. Asked for: the same accounts on both sides is evidence and no warning.
  const asked = await run(['check', dir, '--json', '--cross-ecosystem', '--cache', path.join(dir, 'cache-b.json')].concat(registries));
  const out = JSON.parse(asked.stdout);
  const byName = new Map(out.packages.map((p) => [p.name, p]));
  const semver = byName.get('semver');
  assert.strictEqual(semver.verdict, 'ok', 'a name claimed by the same account is not a warning:\n' + JSON.stringify(semver));
  const semverCrate = (semver.evidence.crossEcosystem || []).find((e) => e.ecosystem === 'cargo');
  assert.ok(semverCrate, 'the crates.io answer is kept as evidence:\n' + JSON.stringify(semver));
  assert.strictEqual(semverCrate.sameAccount, true, 'and it says the accounts match');
  assert.match(semverCrate.sentence, /publishes both/, 'the sentence names the shared account:\n' + semverCrate.sentence);

  // 3. The same shape with a different account warns, and the warning names both sets.
  const minimatch = byName.get('minimatch');
  assert.strictEqual(minimatch.verdict, 'warn', 'a different account on a new claim is a warning:\n' + JSON.stringify(minimatch));
  assert.strictEqual(minimatch.rule, 'cross-ecosystem-squat', 'and it is its own rule');
  assert.match(minimatch.reason, /crates\.io 10 days ago/, 'the warning says when:\n' + minimatch.reason);
  assert.match(minimatch.reason, /npm publishes bob; crates\.io publishes mallory/, 'and names both accounts:\n' + minimatch.reason);
  assert.match(minimatch.reason, /intent is not observable/, 'and claims nothing about intent:\n' + minimatch.reason);

  // 4. A PyPI claim with an author email is evidence with no comparison and no warning:
  //    an email and a login are not the same kind of account, and guessing would be
  //    the one thing this rule must not do.
  const glob = byName.get('glob');
  assert.strictEqual(glob.verdict, 'ok', 'a PyPI email is not compared to an npm login:\n' + JSON.stringify(glob));
  const globPypi = (glob.evidence.crossEcosystem || []).find((e) => e.ecosystem === 'pypi');
  assert.ok(globPypi, 'the PyPI answer is still evidence:\n' + JSON.stringify(glob));
  assert.strictEqual(globPypi.sameAccount, null, 'and it is recorded as not comparable');
  assert.match(globPypi.sentence, /not compared/, 'the sentence says so:\n' + globPypi.sentence);

  fs.rmSync(dir, { recursive: true, force: true });
  server.close();
  console.log('cross-ecosystem suite passed');
})();

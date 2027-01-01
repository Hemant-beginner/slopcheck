'use strict';
// 21.2.0: the PATH shims. The stub package manager is the contract: it proves the gate
// refused, that nothing was installed, and that the shim fails closed when the gate
// cannot answer. The real install against a real registry is the sanity check, and it
// says out loud when it is skipped, because a test that skips silently is how a red
// suite looks green.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const SHIMS = path.join(ROOT, 'bin', 'shims');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-shims-'));
const shimDir = path.join(dir, 'shim-bin');
const stubDir = path.join(dir, 'stub-bin');
const LOG = path.join(dir, 'calls.log');
const CACHE = path.join(dir, 'cache.json');
const now = Date.now();
fs.mkdirSync(shimDir);
fs.mkdirSync(stubDir);
for (const name of fs.readdirSync(SHIMS)) {
  fs.copyFileSync(path.join(SHIMS, name), path.join(shimDir, name));
  fs.chmodSync(path.join(shimDir, name), 0o755);
}
const notFound = { t: now, pinned: true, v: { status: 404, body: null } };
const found = (name, latest) => ({ t: now, pinned: true, v: { status: 200,
  body: { name, latest, versions: [latest], created: '2015-01-01T00:00:00Z', maintainers: ['x'], hasProjectUrls: true } } });
fs.writeFileSync(CACHE, JSON.stringify({
  'npm:lodahs': notFound, 'npm:lodash': found('lodash', '4.18.1'),
  'dl:lodash': { t: now, pinned: true, v: { status: 200, body: { weekly: 190000000 } } },
  'pypi:reqeusts': notFound,
  'pypi:requests': { t: now, pinned: true, v: { status: 200, body: { name: 'requests', latest: '2.34.2', versions: ['2.34.2'], firstUpload: '2011-02-14T00:00:00Z' } } },
  'cargo:serfee': notFound,
  'cargo:serde': { t: now, pinned: true, v: { status: 200, body: { name: 'serde', downloads: 1, recent: 25000000, created: '2014-01-01T00:00:00Z', maxVersion: '1.0.219', versions: ['1.0.219'] } } }
}));
// The stub is the real package manager as far as the shim is concerned: it records what
// it was asked to do, and does nothing.
for (const name of ['npm', 'pip', 'cargo']) {
  fs.writeFileSync(path.join(stubDir, name),
    '#!/bin/sh\necho "' + name + ' $*" >> "$SLOPWRIGHT_TEST_LOG"\nexit 0\n');
  fs.chmodSync(path.join(stubDir, name), 0o755);
}

function run(args, env = {}) {
  fs.rmSync(LOG, { force: true });
  const res = spawnSync(path.join(shimDir, args[0]), args.slice(1), {
    encoding: 'utf8',
    cwd: dir,
    env: { PATH: shimDir + ':' + stubDir + ':/usr/bin:/bin', SLOPWRIGHT_TEST_LOG: LOG,
      SLOPWRIGHT_GATE: process.execPath + ' ' + CLI,
      SLOPWRIGHT_GATE_ARGS: '--offline --cache ' + CACHE, ...env }
  });
  const called = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim() : '';
  return { status: res.status, out: res.stdout, err: res.stderr, called };
}

// 1. A name the gate refuses never reaches the package manager.
{
  const res = run(['npm', 'install', 'lodahs']);
  assert.strictEqual(res.status, 1, 'a refused name exits 1: ' + res.out + res.err);
  assert.strictEqual(res.called, '', 'and the package manager was never called');
  assert.match(res.out, /verdict\s+block/, 'the verdict is printed: ' + res.out);
  assert.match(res.err, /lodahs was refused, so nothing was installed/, 'and the refusal says so');
  console.log('  ok   npm: a refused name exits 1 and installs nothing');
}

// 2. A name that is real goes through, with the command line unchanged.
{
  const res = run(['npm', 'install', 'lodash', '--save-dev']);
  assert.strictEqual(res.status, 0, 'a clean name exits 0: ' + res.out + res.err);
  assert.strictEqual(res.called, 'npm install lodash --save-dev', 'the real command ran with its own arguments');
  console.log('  ok   npm: a real name runs the install it was asked to run');
}

// 3. A version is not a name, and a scoped name keeps its scope.
{
  const res = run(['npm', 'install', 'lodash@4.17.21']);
  assert.strictEqual(res.status, 0, res.out + res.err);
  assert.strictEqual(res.called, 'npm install lodash@4.17.21', 'the version is passed through untouched');
  const scoped = run(['npm', 'i', '@scope/not-a-package@1.2.3'], { SLOPWRIGHT_GATE: 'true' });
  assert.strictEqual(scoped.status, 0, 'a scoped name with a version is not treated as a path: ' + scoped.err);
  assert.strictEqual(scoped.called, 'npm i @scope/not-a-package@1.2.3');
  console.log('  ok   npm: versions and scopes are not mistaken for names');
}

// 4. Not an install: nothing is judged, nothing is slowed down.
{
  const res = run(['npm', 'test']);
  assert.strictEqual(res.status, 0);
  assert.strictEqual(res.called, 'npm test', 'the command went straight through');
  console.log('  ok   npm: anything that is not an install goes straight through');
}

// 5. Failing closed: a gate that cannot answer is a refusal, not a pass.
{
  const broken = run(['npm', 'install', 'lodash'], { SLOPWRIGHT_GATE: '/nonexistent/slopwright-gate' });
  assert.strictEqual(broken.status, 2, 'a gate that cannot run exits 2: ' + broken.out + broken.err);
  assert.strictEqual(broken.called, '', 'and nothing is installed');
  assert.match(broken.err, /could not decide about lodash/, 'and it says which name it could not decide: ' + broken.err);
  // A name nobody can answer for: not in the snapshot, not in the cache, and the run is
  // offline, so the gate does not know and the shim must not guess.
  const unknown = run(['npm', 'install', 'zzz-not-a-real-package'], { SLOPWRIGHT_GATE_ARGS: '--offline --cache ' + path.join(dir, 'empty-cache.json') });
  assert.strictEqual(unknown.status, 2, 'a gate that cannot check the name exits 2: ' + unknown.out + unknown.err);
  assert.strictEqual(unknown.called, '', 'and nothing is installed for an unverified name either');
  assert.match(unknown.err, /could not decide about zzz-not-a-real-package/, 'and it names the one it could not decide: ' + unknown.err);
  console.log('  ok   npm: a gate that errors, or cannot check, fails closed');
}

// 6. pip and cargo: the same three outcomes.
{
  const refused = run(['pip', 'install', 'reqeusts']);
  assert.strictEqual(refused.status, 1, 'pip: a refused name exits 1: ' + refused.out + refused.err);
  assert.strictEqual(refused.called, '');
  const allowed = run(['pip', 'install', 'requests==2.34.2']);
  assert.strictEqual(allowed.status, 0, allowed.out + allowed.err);
  assert.strictEqual(allowed.called, 'pip install requests==2.34.2', 'the specifier is passed through');
  const requirements = run(['pip', 'install', '-r', 'requirements.txt']);
  assert.strictEqual(requirements.status, 0, 'a requirements file names no package here');
  assert.strictEqual(requirements.called, 'pip install -r requirements.txt', 'and it goes through');

  const crate = run(['cargo', 'add', 'serfee']);
  assert.strictEqual(crate.status, 1, 'cargo: a refused crate exits 1: ' + crate.out + crate.err);
  assert.strictEqual(crate.called, '');
  const okCrate = run(['cargo', 'add', 'serde@1.0.219']);
  assert.strictEqual(okCrate.status, 0, okCrate.out + okCrate.err);
  assert.strictEqual(okCrate.called, 'cargo add serde@1.0.219');
  console.log('  ok   pip and cargo behave the same as npm');
}

// 7. The shims ship as files, and install writes them executable.
{
  const list = spawnSync(process.execPath, [CLI, 'shims', 'list'], { encoding: 'utf8' });
  assert.strictEqual(list.status, 0);
  assert.match(list.stdout, /slopwright shims --install/, 'the instructions name the install command: ' + list.stdout);
  const one = spawnSync(process.execPath, [CLI, 'shims', 'pip'], { encoding: 'utf8' });
  assert.match(one.stdout, /exec "\$\(dirname -- "\$0"\)\/shim" pip/, 'the pip script is printed from the repository: ' + one.stdout);
  const into = path.join(dir, 'installed');
  const installed = spawnSync(process.execPath, [CLI, 'shims', '--install', into], { encoding: 'utf8' });
  assert.strictEqual(installed.status, 0, installed.stderr);
  for (const name of ['npm', 'pip', 'cargo', 'shim']) {
    const file = path.join(into, name);
    assert.ok(fs.existsSync(file), name + ' was written');
    assert.ok(fs.statSync(file).mode & 0o100, name + ' is executable');
  }
  assert.match(installed.stdout, new RegExp('export PATH="' + into), 'and it prints the PATH line: ' + installed.stdout);
  console.log('  ok   the shims ship as files and install executable');
}

// 8. The real install, against a real registry, when there is one. This is the sanity
// check and not the evidence: it says why it skipped when it skips.
function realInstall() {
  const realNpm = ['/usr/bin/npm', '/usr/local/bin/npm'].find((p) => fs.existsSync(p));
  if (!realNpm) {
    console.log('  skip  the real install: no npm on this machine (the stub above is the contract)');
    return;
  }
  const probe = spawnSync(process.execPath, ['-e', "fetch('https://registry.npmjs.org/lodash',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"], { timeout: 8000 });
  if (probe.status !== 0) {
    console.log('  skip  the real install: no registry reachable from here (the stub above is the contract)');
    return;
  }
  const project = path.join(dir, 'real-project');
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'real', version: '1.0.0', private: true }));
  const res = spawnSync(path.join(shimDir, 'npm'), ['install', 'lodahs'], {
    encoding: 'utf8', cwd: project, timeout: 60000,
    env: { PATH: shimDir + ':' + path.dirname(realNpm) + ':/usr/bin:/bin', HOME: dir,
      SLOPWRIGHT_GATE: process.execPath + ' ' + CLI, SLOPWRIGHT_GATE_ARGS: '--offline --cache ' + CACHE }
  });
  assert.strictEqual(res.status, 1, 'the real install of a known typo is refused: ' + res.out + res.err);
  assert.ok(!fs.existsSync(path.join(project, 'node_modules', 'lodahs')), 'and nothing was installed');
  console.log('  ok   the real install: npm never ran, and lodahs is not in node_modules');
}

realInstall();
fs.rmSync(dir, { recursive: true, force: true });
console.log('  shims suite passed');

'use strict';
// 8.8.0: `slopwright policy init`. The file it writes is drafted from the repository:
// the ecosystems it found, the package names it owns, and only the keys that mean
// something here. Two things must hold every time: the drafted file lints clean, and
// it never takes a key the repository's own config already sets, because a policy
// file wins over that config.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { validate } = require('../src/schema.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const INIT_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'policy-init.schema.json'), 'utf8'));

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}
function json(args) {
  const res = run(args);
  return { doc: JSON.parse(res.stdout), status: res.status, stderr: res.stderr };
}
function monorepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-init-'));
  fs.mkdirSync(path.join(dir, 'packages', 'a'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'packages', 'b'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: '@acme/root', version: '1.0.0', workspaces: ['packages/*'],
    dependencies: { '@acme/util': '^1.0.0', 'left-pad': '1.3.0' }
  }));
  fs.writeFileSync(path.join(dir, 'packages', 'a', 'package.json'), JSON.stringify({ name: '@acme/a', version: '1.0.0' }));
  fs.writeFileSync(path.join(dir, 'packages', 'b', 'package.json'), JSON.stringify({ name: '@acme-ui/b', version: '1.0.0' }));
  return dir;
}

// 1. A monorepo: the file is written, it names the ecosystems, and it lists the
//    scopes the project publishes - including the ones inside workspaces.
{
  const dir = monorepo();
  const res = run(['policy', 'init', dir]);
  assert.strictEqual(res.status, 0, 'policy init should succeed: ' + res.stderr);
  const file = path.join(dir, 'slopwright.policy.json');
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /Found here: npm/, 'the header names the ecosystems it found');
  assert.match(text, /"scopes": \["@acme","@acme-ui"\]/, 'both scopes the project publishes are in the file');
  assert.match(text, /Owned scope @acme, from package\.json/, 'and where each came from is written down');
  assert.match(text, /Owned scope @acme-ui, from packages\/b\/package\.json/, 'including the one only a workspace declares');
  const lint = run(['policy', 'lint', '--policy-file', file]);
  assert.strictEqual(lint.status, 0, 'a drafted policy lints clean: ' + lint.stderr);
  console.log('  ok   policy init drafts a monorepo policy that lints clean');
}

// 2. Running it twice does not overwrite a file someone has since edited.
{
  const dir = monorepo();
  run(['policy', 'init', dir]);
  const file = path.join(dir, 'slopwright.policy.json');
  const before = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, before + '// edited by a person\n');
  const edited = fs.readFileSync(file, 'utf8');
  const res = run(['policy', 'init', dir]);
  assert.strictEqual(res.status, 2, 'a second init without --force is a refusal');
  assert.match(res.stderr, /already exists/);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), edited, 'the edited file is untouched');
  console.log('  ok   policy init refuses to overwrite, and leaves the file alone');
}

// 3. --force overwrites, and --out writes somewhere else entirely.
{
  const dir = monorepo();
  run(['policy', 'init', dir]);
  const res = run(['policy', 'init', dir, '--force']);
  assert.strictEqual(res.status, 0, '--force overwrites: ' + res.stderr);
  const other = path.join(dir, 'team.policy.json');
  const out = run(['policy', 'init', dir, '--out', 'team.policy.json']);
  assert.strictEqual(out.status, 0, '--out writes: ' + out.stderr);
  assert.ok(fs.existsSync(other), '--out put the file where it was asked');
  assert.strictEqual(run(['policy', 'lint', '--policy-file', other]).status, 0, 'and it lints clean');
  console.log('  ok   --force overwrites, --out writes where it was told');
}

// 4. A key the repository's own config already sets is left out, because a policy
//    file wins over that config: writing it here would silently replace a decision
//    the repository made for itself.
{
  const dir = monorepo();
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ scopes: ['@mine'], minAgeDays: 7 }));
  const { doc, status } = json(['policy', 'init', dir, '--json']);
  assert.strictEqual(status, 0);
  assert.deepStrictEqual(validate(INIT_SCHEMA, doc), [], 'policy init --json matches its schema');
  assert.deepStrictEqual(doc.skipped.map((s) => s.key), ['scopes'], 'scopes is left to the local config');
  assert.ok(!('scopes' in doc.settings), 'and is not in the drafted settings');
  const text = fs.readFileSync(path.join(dir, 'slopwright.policy.json'), 'utf8');
  assert.match(text, /Left out scopes: \.slopwrightrc\.json already sets it/, 'the file says so where a person will read it');
  console.log('  ok   a key the local config sets is left out, and the file says why');
}

// 5. An empty directory still produces a valid file, and says what it found: no
//    manifests. A starter file that claims to know the repository would be a lie.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-init-empty-'));
  const { doc, status } = json(['policy', 'init', dir, '--json']);
  assert.strictEqual(status, 0);
  assert.strictEqual(doc.wrote, true);
  assert.deepStrictEqual(doc.detected.ecosystems, [], 'nothing was found, and nothing is claimed');
  assert.strictEqual(run(['policy', 'lint', '--policy-file', path.join(dir, 'slopwright.policy.json')]).status, 0);
  console.log('  ok   an empty directory still gets a valid policy, with no invented findings');
}

// 6. The file the tool drafted is the file the scan reads: a scan under it behaves
//    like the same policy written by hand, and the JSON says which policy was used.
{
  const dir = monorepo();
  run(['policy', 'init', dir]);
  const cache = path.join(dir, 'cache.json');
  const now = Date.now();
  fs.writeFileSync(cache, JSON.stringify({
    'npm:left-pad': { t: now, v: { status: 200, body: { name: 'left-pad', latest: '1.3.0', versions: ['1.3.0'], maintainers: ['someone'], hasProjectUrls: true } }, pinned: true },
    'dl:left-pad': { t: now, v: { status: 200, body: { weekly: 900000 } }, pinned: true },
    'npmv:left-pad@1.3.0': { t: now, v: { status: 200, body: { version: '1.3.0' } }, pinned: true }
  }));
  const res = run(['check', dir, '--offline', '--cache', cache, '--policy-file', path.join(dir, 'slopwright.policy.json'), '--json']);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.policyFile, path.join(dir, 'slopwright.policy.json'), 'the scan names the policy it used');
  assert.strictEqual(res.status, 0, 'a clean repository under its own drafted policy is exit 0: ' + res.stdout.slice(0, 200));
  console.log('  ok   a scan runs under the drafted policy and names it');
}

console.log('policy-init suite passed');

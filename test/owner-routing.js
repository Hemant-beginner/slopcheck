'use strict';
// 26.5.0: owner routing. A finding belongs to the owner of the file that asked for the name,
// so a large repository can hand each finding to the team that has to fix it. The fixture is
// the case block 17 names: two owners, two files, the same name asked for in both.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function tree({ codeowners = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-owners-'));
  fs.mkdirSync(path.join(dir, 'src', 'api'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src', 'web'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'owners-app', version: '1.0.0', dependencies: { expresss: '^4.0.0', lodahs: '^4.0.0' },
  }, null, 2));
  fs.writeFileSync(path.join(dir, 'src', 'api', 'a.js'), "import expresss from 'expresss';\n");
  fs.writeFileSync(path.join(dir, 'src', 'web', 'b.js'), "import expresss from 'expresss';\nimport lodahs from 'lodahs';\n");
  if (codeowners) {
    fs.writeFileSync(path.join(dir, 'CODEOWNERS'), [
      '* @acme/core',
      '/src/api/ @acme/platform',
      '/src/web/ @acme/web',
      '',
    ].join('\n'));
  }
  return dir;
}

const checkJson = (dir, extra = []) => {
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--ci', '--json'].concat(extra));
  return { res, doc: JSON.parse(res.stdout) };
};

// 1. The same name asked for by two owners is routed to both, and to neither of them twice.
{
  const dir = tree();
  const { doc } = checkJson(dir);
  const expresss = doc.packages.find((p) => p.name === 'expresss');
  assert.deepStrictEqual(expresss.owners, ['@acme/platform', '@acme/web'],
    'both owners of the files that asked for it, in a stable order: ' + JSON.stringify(expresss.owners));
  const lodahs = doc.packages.find((p) => p.name === 'lodahs');
  assert.deepStrictEqual(lodahs.owners, ['@acme/web'], 'and a name asked for in one tree goes to that owner only');
  const owners = doc.summary.owners;
  const platform = owners.find((row) => row.owner === '@acme/platform');
  const web = owners.find((row) => row.owner === '@acme/web');
  assert.strictEqual(platform.findings, 1, 'the platform owner has one finding to fix');
  assert.strictEqual(platform.blocked, 1);
  assert.strictEqual(web.findings, 2, 'the web owner has two: the shared name and its own');
  assert.ok(!owners.some((row) => row.owner === '@acme/core'), 'the broad rule owns nothing a specific rule covers');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   one name in two owners\' files routes to both owners, and to nobody twice');
}

// 2. The assignment is in the summary a person reads, not only in the JSON.
{
  const dir = tree();
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /owners: @acme\/web 2 \(2 blocked\), @acme\/platform 1 \(1 blocked\)/, res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the summary names the owners and what each one has to fix');
}

// 3. No CODEOWNERS means nothing to route by: no owner line, and no field pretending otherwise.
{
  const dir = tree({ codeowners: false });
  const { doc, res } = checkJson(dir);
  assert.ok(!doc.packages.some((p) => 'owners' in p), 'no owners field on any package');
  assert.ok(!('owners' in doc.summary), 'and none in the summary');
  const text = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  assert.ok(!/owners:/.test(text.stdout), 'and no line about owners:\n' + text.stdout);
  assert.strictEqual(res.status, 1);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   with no CODEOWNERS there is no routing, and nothing claims there is');
}

// 4. The queue carries the owner too, so the page says who fixes what as well as what to do.
{
  const dir = tree();
  const page = path.join(dir, 'queue.md');
  const res = run(['review', dir, '--queue', page, '--offline', '--cache', CACHE]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const text = fs.readFileSync(page, 'utf8');
  assert.match(text, /- owner: @acme\/platform @acme\/web/, 'the shared finding names both owners:\n' + text);
  assert.match(text, /- owner: @acme\/web/, 'and a single-owner finding names one');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the queue says who owns each finding, next to what to do about it');
}

// 5. Routing is a fact about the tree, not a verdict: it moves no count and no exit code.
{
  const dir = tree();
  const withOwners = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  fs.rmSync(path.join(dir, 'CODEOWNERS'));
  const without = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  const counts = (out) => (out.match(/ {2}\d+ blocked {2}· {2}\d+ warned {2}· {2}\d+ ok {2}· {2}\d+ unchecked/) || [])[0];
  assert.strictEqual(counts(withOwners.stdout), counts(without.stdout));
  assert.strictEqual(withOwners.status, without.status, 'and the exit code is the same either way');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   routing moves no count and no exit code');
}

console.log('owner-routing suite passed');

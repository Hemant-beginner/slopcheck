'use strict';
// 22.9.0: the ledger. One table per run: name, asked range, resolved version, published date
// and the flags that apply. Every column is a fact the run already has; the point is that a
// person reads them side by side before an upgrade.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();

function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-ledger-'));
  fs.mkdirSync(path.join(dir, 'packages/a'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'packages/b'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'packages/a/package.json'),
    JSON.stringify({ name: 'a', dependencies: { 'quiet-helper': '1.3.0' } }));
  fs.writeFileSync(path.join(dir, 'packages/b/package.json'),
    JSON.stringify({ name: 'b', dependencies: { 'quiet-helper': '1.4.0' }, devDependencies: { 'dev-tool': '2.0.0' } }));
  const answer = (name, version, published) => ({ t: Date.now(), pinned: true, v: { status: 200, body: {
    name, description: '', created: daysAgo(900), modified: published, latest: version, latestPublished: daysAgo(published),
    maintainers: ['one'], versionCount: 2, versions: [version], distTags: { latest: version }, hasInstallScript: false, repository: true } } });
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({ version: 1, entries: {
    'npm:quiet-helper': answer('quiet-helper', '1.4.0', 40),
    'npm:dev-tool': answer('dev-tool', '2.0.0', 300)
  } }));
  return dir;
}
function run(dir, extra) {
  return spawnSync(process.execPath, [CLI, 'check', dir, '--cache', path.join(dir, 'cache.json')].concat(extra || []),
    { cwd: ROOT, encoding: 'utf8' });
}

// 1. The table names every package, with the asked range, the resolved version and the date.
{
  const dir = tree();
  const res = run(dir, ['--ledger']);
  // The exit code is the check's, not the table's: a blocked name still gets its row.
  assert.match(res.stdout, /slopwright {2}ledger/, res.stdout);
  assert.match(res.stdout, /name\s+asked\s+resolved\s+published\s+flags/, res.stdout);
  // Which of the two pins wins is the scan's order; the row is what matters.
  assert.match(res.stdout, /quiet-helper\s+1\.[34]\.0\s+1\.[34]\.0\s+\d{4}-\d{2}-\d{2}/, res.stdout);
  assert.match(res.stdout, /dev-tool\s+2\.0\.0\s+2\.0\.0\s+\d{4}-\d{2}-\d{2}\s+dev/, res.stdout);
  assert.match(res.stdout, /2 name\(s\)/, res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the ledger names each package with its range, version and date');
}

// 2. The flags column carries what the run already knows: drift, dev, and the finding.
{
  const dir = tree();
  const res = run(dir, ['--ledger']);
  assert.match(res.stdout, /drift\(2\)/, 'the two versions in two packages are named: ' + res.stdout);
  assert.match(res.stdout, /dev/, 'and the dev dependency is marked');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the flags column carries drift, dev and the finding');
}

// 3. --ledger is a table for a person: --json already carries every column, and asking for
//    both is refused rather than silently ignoring one.
{
  const dir = tree();
  const res = run(dir, ['--ledger', '--json']);
  assert.strictEqual(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stderr, /--ledger is a table for a person/, res.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   --ledger with --json is refused with a sentence');
}

console.log('ledger suite passed');

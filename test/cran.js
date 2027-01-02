'use strict';
// 11.8.0: R and CRAN. An archived package still installs, from the archive, so it
// is reported as archived rather than missing: calling it missing would send
// somebody to fix something that is not broken.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache-cran.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. A current package passes, an archived one warns, an invented one blocks.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'renv-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+ggplot2\s+cran\s+real package/, res.stdout);
  assert.match(res.stdout, /WARN\s+[0-9a-f]{7}\s+RHive\s+cran\s+archived on CRAN/, 'an archived package is its own fact:\n' + res.stdout);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+notacranpkgxyz\s+cran\s+not on CRAN, and not in its archive either/, res.stdout);
  console.log('  ok   current, archived and invented CRAN names get three different answers');
}

// 2. A GitHub source is a place, not a CRAN name.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'renv-app'), '--offline', '--cache', CACHE, '--ci']);
  assert.ok(!/acmeTools/.test(res.stdout), 'a GitHub-sourced package is not looked up on CRAN:\n' + res.stdout);
  assert.match(res.stdout, /1 github source/, 'and it is counted as a source:\n' + res.stdout);
  console.log('  ok   a GitHub source in renv.lock is classified, not looked up');
}

// 3. The corpus R project is clean.
{
  const res = run(['check', path.join(ROOT, 'fixtures', 'corpus', 'r-analysis'), '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(res.status, 0, 'the corpus R project is clean:\n' + res.stdout + res.stderr);
  console.log('  ok   the corpus R project scans clean');
}

// 4. The archive is only asked about a name the index does not hold.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-cran-'));
  fs.writeFileSync(path.join(d, 'renv.lock'), JSON.stringify({ Packages: { ggplot2: { Package: 'ggplot2', Version: '3.4.4', Source: 'Repository' } } }));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /ok\s+[0-9a-f]{7}\s+ggplot2/, 'a current package is answered from the index:\n' + res.stdout);
  assert.ok(!/archive/i.test(res.stdout), 'and the archive is not mentioned for it');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   the archive is only consulted for a name the index does not hold');
}

console.log('cran suite passed');

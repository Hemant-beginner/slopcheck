'use strict';
// 23.3.0: one HTML page with a root selector that needs no script. A page per root is a folder
// nobody opens, and a page with one merged list cannot be routed to an owner.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function fleet() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fleetpage-'));
  const write = (where, body) => {
    const file = path.join(dir, where);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write('apps/a/package.json', JSON.stringify({ name: 'a', dependencies: { 'quiet-helper': '1.4.0' } }));
  write('apps/b/package.json', JSON.stringify({ name: 'b', dependencies: { 'quiet-helper': '1.4.0' } }));
  write('libs/c/package.json', JSON.stringify({ name: 'c', dependencies: { 'ghost-package': '1.0.0' } }));
  const answer = { t: Date.now(), pinned: true, v: { status: 200, body: {
    name: 'quiet-helper', description: '', created: '2020-01-01T00:00:00Z', modified: '2026-12-01T00:00:00Z',
    latest: '1.4.0', latestPublished: '2026-12-01T00:00:00Z', maintainers: ['one'], versionCount: 1,
    versions: ['1.4.0'], distTags: { latest: '1.4.0' }, hasInstallScript: false, repository: true } } };
  write('cache.json', JSON.stringify({ version: 1, entries: {
    'npm:quiet-helper': answer,
    'npmv:quiet-helper@1.4.0': { t: Date.now(), pinned: true, v: { status: 200, body: { version: '1.4.0' } } }
  } }));
  write('.slopwright-fleet.json', JSON.stringify({ roots: ['apps/a', 'apps/b', 'libs/c'] }));
  return { dir, page: path.join(dir, 'fleet.html') };
}
const render = (dir, page) => spawnSync(process.execPath, [CLI, 'fleet', path.join(dir, '.slopwright-fleet.json'),
  '--scan', '--cache', path.join(dir, 'cache.json'), '--offline', '--html', page], { cwd: ROOT, encoding: 'utf8' });

// 1. The page names every root and the merged verdict, and reads at both levels.
{
  const { dir, page } = fleet();
  const res = render(dir, page);
  assert.strictEqual(fs.existsSync(page), true, 'the page is written: ' + res.stdout + res.stderr);
  const html = fs.readFileSync(page, 'utf8');
  assert.match(html, /slopwright fleet/, html.slice(0, 200));
  for (const root of ['apps/a', 'apps/b', 'libs/c']) assert.ok(html.includes(root), 'the page names ' + root);
  assert.match(html, /Roots/, 'the merged summary comes first');
  assert.ok(html.indexOf('Roots') < html.indexOf('apps/a'), 'the summary is above the per-root sections');
  assert.match(html, /<details/, 'each root is a details element - a selector with no script');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the page reads at both levels, with a details element per root');
}

// 2. No script, and no external asset of any kind.
{
  const { dir, page } = fleet();
  render(dir, page);
  const html = fs.readFileSync(page, 'utf8');
  assert.ok(!/<script/i.test(html), 'the page holds no script');
  assert.ok(!/(src|href)\s*=\s*["']?(https?:)?\/\//i.test(html), 'the page loads nothing from anywhere');
  assert.ok(!/<link\b/i.test(html), 'no stylesheet link: the CSS is in the page');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the page holds no script and no external asset');
}

// 3. A root that is not there is shown, not hidden.
{
  const { dir, page } = fleet();
  fs.rmSync(path.join(dir, 'libs/c'), { recursive: true, force: true });
  render(dir, page);
  const html = fs.readFileSync(page, 'utf8');
  assert.ok(html.includes('libs/c'), 'the missing root is still named');
  assert.match(html, /not there|MISSING/i, 'and the page says it is not there');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a missing root is shown, not dropped');
}

console.log('fleet-report suite passed');

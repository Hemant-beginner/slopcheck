'use strict';
// 14.7.0: the HTML page. It is the one artifact a person opens on a laptop, and it now
// answers what is blocked in one file - filtered with :target in CSS, still with no
// scripts and no external assets, and with a print stylesheet because a page people
// open is a page people print.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-html-'));
const file = path.join(dir, 'report.html');
const res = spawnSync(process.execPath, [CLI, 'check', 'fixtures/before', '--offline', '--cache', CACHE, '--html', file],
  { cwd: ROOT, encoding: 'utf8' });
const html = fs.readFileSync(file, 'utf8');

// 1. No scripts, and no URL that is not the tool's own.
{
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  assert.ok(!/<script/i.test(html), 'no script tag anywhere');
  assert.ok(!/\son[a-z]+\s*=/i.test(html), 'and no inline event handler');
  const urls = [...html.matchAll(/(?:href|src|action)\s*=\s*"([^"]*)"/gi)].map((m) => m[1]);
  const external = urls.filter((u) => /^(https?:)?\/\//i.test(u));
  assert.deepStrictEqual(external, [], 'no URL that leaves the file: ' + external.join(', '));
  assert.ok(!/<link\b/i.test(html), 'and no stylesheet to fetch');
}

// 2. Every file with a finding has a section and a link, and the filter is :target.
{
  const sections = [...html.matchAll(/<section class="file" id="file-(\d+)">/g)].map((m) => m[1]);
  const links = [...html.matchAll(/href="#file-(\d+)"/g)].map((m) => m[1]);
  assert.ok(sections.length >= 2, 'the fixture has findings in more than one file: ' + sections.length);
  assert.deepStrictEqual(links, sections, 'every section has a link, in the same order');
  assert.match(html, /section\.file:target \{ display:block; \}/, 'the filter is :target in CSS');
  assert.match(html, /body:not\(:has\(section\.file:target\)\) section\.file \{ display:block; \}/,
    'and everything shows when nothing is targeted');
}

// 3. A print stylesheet that undoes the filtering: on paper every section is shown.
{
  assert.match(html, /@media print \{/, 'there is a print stylesheet');
  const print = html.slice(html.indexOf('@media print'), html.indexOf('@media print') + 400);
  assert.match(print, /section\.file \{ display:block !important/, 'which shows every file section: ' + print);
  assert.match(print, /ul\.index, \.bar \{ display:none; \}/, 'and drops the screen-only index');
}

// 4. The page says what it is: the blocked names, their file, and the footer that says
//    no scripts and no external assets.
{
  assert.match(html, /<span class="tag">BLOCK<\/span> <span class="name">lodahs<\/span>/, 'a blocked name is on the page');
  assert.match(html, /<h2>fixtures\/before\/package\.json<\/h2>/, 'under the file it is in');
  assert.match(html, /no scripts and no external assets/, 'and the footer says so');
}

// 5. A clean tree still renders a page, with the by-file section saying there is nothing.
{
  const clean = path.join(dir, 'clean.html');
  const ok = spawnSync(process.execPath, [CLI, 'check', 'fixtures/clean', '--offline', '--cache', CACHE, '--html', clean],
    { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(ok.status, 0, ok.stdout + ok.stderr);
  const text = fs.readFileSync(clean, 'utf8');
  assert.match(text, /nothing blocked or warned|No blocked or warned names/, 'a clean page says there is nothing to show');
  assert.ok(!/<script/i.test(text), 'and is still script-free');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('html-page suite passed');

'use strict';
// 12.1.0: dependency confusion. A private scope is only private if the public
// registry does not also hold the name. The stand-in server answers for both a
// private and a public endpoint, so the test proves the second question is asked
// and that both sources are named in the finding.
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
    // The private feed: only the internal package exists there.
    if (url.startsWith('/private/')) {
      if (url.includes('@acme/ui')) return json(200, { name: '@acme/ui', 'dist-tags': { latest: '2.0.0' }, versions: { '2.0.0': {} }, time: { created: '2025-01-01T00:00:00.000Z' } });
      if (url.includes('@acme/internal-only')) return json(200, { name: '@acme/internal-only', 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} } });
      return json(404, { error: 'not found' });
    }
    // The public registry: @acme/ui was claimed there too, internal-only was not.
    if (url.startsWith('/public/')) {
      if (url.includes('@acme/ui')) return json(200, { name: '@acme/ui', 'dist-tags': { latest: '0.0.1' }, versions: { '0.0.1': {} }, time: { created: '2026-02-02T00:00:00.000Z' }, maintainers: [{ name: 'someone-else' }] });
      return json(404, { error: 'not found' });
    }
    return json(404, { error: 'not found' });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// The stand-in server lives in this process, so the CLI has to run as a child
// without blocking the event loop: spawnSync would deadlock the server.
function run(args, cwd = ROOT) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI].concat(args), { cwd });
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-confusion-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'demo',
    dependencies: { '@acme/ui': '^2.0.0', '@acme/internal-only': '^1.0.0' }
  }, null, 2));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({
    scopes: ['@acme'],
    feeds: { scopes: { '@acme': base + '/private/' } }
  }, null, 2));

  // 1. The name that exists on both sides blocks, and both sources are named.
  const res = await run(['check', dir, '--ci', '--registry', 'npm=' + base + '/public/', '--cache', path.join(dir, 'cache.json')]);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+@acme\/ui[\s\S]*declared private[\s\S]*also exists on the public npm registry/,
    'the finding names both sources:\n' + res.stdout + res.stderr);
  assert.match(res.stdout, /first published 2026-02-02/, 'and says when the public name was claimed:\n' + res.stdout);

  // 2. The name that is private on both sides is not a finding: it is not judged
  //    as a public package at all.
  assert.ok(!/@acme\/internal-only\s+npm\s+not on/.test(res.stdout), 'a private-only name is not reported as missing:\n' + res.stdout);
  assert.ok(!/BLOCK\s+[0-9a-f]{7}\s+@acme\/internal-only/.test(res.stdout), 'and is not blocked by the confusion rule either:\n' + res.stdout);

  // 3. With no private scope declared, nothing is claimed.
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ feeds: { scopes: { '@acme': base + '/private/' } } }, null, 2));
  const noScope = await run(['check', dir, '--ci', '--registry', 'npm=' + base + '/public/', '--cache', path.join(dir, 'cache2.json')]);
  assert.ok(!/dependency-confusion|declared private/.test(noScope.stdout), 'without a declared scope the rule stays quiet:\n' + noScope.stdout);

  fs.rmSync(dir, { recursive: true, force: true });
  server.close();
  console.log('confusion suite passed');
})();

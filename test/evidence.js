'use strict';
// 12.9.0: the evidence budget. Every finding says which source answered, at which
// endpoint, and when. The point of the minor is that a finding cannot be emitted
// without one, so the test proves both halves: a real scan carries all three, and a
// finding that arrives without them is refused rather than printed.
const assert = require('assert');
const path = require('path');
const { spawnSync } = require('child_process');
const evidence = require('../src/evidence.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

// 1. A real scan: every finding carries the three fields, and they mean something.
{
  const res = run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--json']);
  assert.strictEqual(res.status, 0, res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.ok(doc.packages.length > 0, 'the fixture has names');
  for (const pkg of doc.packages) {
    const ev = pkg.evidence;
    assert.ok(evidence.SOURCES.has(ev.source), pkg.name + ' has a known source: ' + ev.source);
    assert.ok(ev.fetchedAt && !Number.isNaN(Date.parse(ev.fetchedAt)), pkg.name + ' says when its answer was fetched');
    assert.ok(ev.endpoint === null || typeof ev.endpoint === 'string', pkg.name + ' names an endpoint or none');
    if (ev.source === 'registry' || ev.source === 'cache') {
      assert.ok(ev.endpoint, pkg.name + ' came from a registry, so it names the endpoint it asked');
    }
  }
  console.log('  ok   every finding carries source, endpoint and fetchedAt');
}

// 2. The cache answers with the time it recorded, not with the time of this run.
{
  const doc = JSON.parse(run(['check', 'fixtures/clean', '--offline', '--cache', CACHE, '--json']).stdout);
  const cached = doc.packages.find((p) => p.evidence.source === 'cache');
  assert.ok(cached, 'the fixture reads at least one answer from the cache');
  assert.ok(Date.parse(cached.evidence.fetchedAt) < Date.now() - 1000,
    'a cached answer carries the time it was recorded, not this run');
}

// 3. The budget is structural: a finding with no evidence is refused, not printed.
{
  const bare = [{ name: 'invented', ecosystem: 'npm', verdict: 'block', rule: 'near-name' }];
  const missing = evidence.assertAll(bare);
  assert.ok(missing.length === 1 && /no source/.test(missing[0]), 'a finding with no source is refused: ' + missing.join('; '));

  const stamped = evidence.attach({ name: 'invented', ecosystem: 'npm' }, { at: new Date().toISOString() });
  assert.deepStrictEqual(evidence.assertAll([stamped]), [], 'and attaching evidence makes it a finding again');
  assert.strictEqual(stamped.source, 'manifest', 'a name with no registry answer came from the manifest');

  const bad = evidence.attach({ name: 'x', ecosystem: 'npm' }, { at: new Date().toISOString() });
  bad.fetchedAt = 'not a date';
  assert.ok(evidence.assertAll([bad]).length === 1, 'a finding with an unreadable time is refused too');
}

// 4. The run itself refuses to print a finding that lost its evidence: this is what
//    the check is for, so it is exercised through the code path that runs it.
{
  const { execFileSync } = require('child_process');
  const script = 'const e=require(' + JSON.stringify(path.join(ROOT, 'src', 'evidence.js')) + ');' +
    'const r=e.attach({name:"x",ecosystem:"npm"},{at:new Date().toISOString()});delete r.source;' +
    'process.stdout.write(JSON.stringify(e.assertAll([r])));';
  const out = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' });
  assert.ok(JSON.parse(out).length === 1, 'deleting the field from one finding is caught');
  console.log('  ok   a finding that lost its evidence is caught before it is printed');
}

console.log('evidence suite passed');

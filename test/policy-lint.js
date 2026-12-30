'use strict';
// 3.8.0: `slopwright policy lint` reads what the tool would believe - config,
// ignores, rule policy, baseline - and judges it without scanning or asking.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { parseBaseline } = require('../src/policy.js');
const { SCHEMA_VERSION } = require('./schema-version.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: cwd || ROOT, encoding: 'utf8' });
}

function dir(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-lint-'));
  for (const [name, body] of Object.entries(files || {})) fs.writeFileSync(path.join(d, name), body);
  return d;
}

const FUTURE = '2099-01-01';
const PAST = '2020-01-01';

// 1. A policy that reads clean exits 0 and says nothing was scanned.
{
  const d = dir({ '.slopwrightrc.json': JSON.stringify({ scopes: ['@acme'], minAgeDays: 7, rules: { 'too-new': 'warn' } }) });
  const res = run(['policy', 'lint', d]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /The policy reads: nothing is expired, duplicated, or unknown/);
  assert.match(res.stdout, /nothing was scanned, and no registry was asked/);
  assert.match(res.stdout, /1 scope\(s\), minAgeDays 7/);
  assert.match(res.stdout, /too-new=warn/);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a clean policy exits 0 and says nothing was scanned');
}

// 2. Things that have lapsed are warnings, not silence.
{
  const d = dir({
    '.slopwrightrc.json': JSON.stringify({ ignore: [
      { name: 'npm:lodahs', until: PAST, reason: 'fixture', owner: 'team', ticket: 'X-1' },
      { name: 'npm:reqeusts', until: FUTURE, reason: 'fixture', owner: 'team', ticket: 'X-2' }
    ] }),
    'baseline.json': JSON.stringify({ saved: '2026-12-30', names: [{ name: 'pypi:reqeusts', until: PAST }] })
  });
  const res = run(['policy', 'lint', d, '--baseline', path.join(d, 'baseline.json')]);
  assert.strictEqual(res.status, 1, 'an expired decision is worth a warning');
  assert.match(res.stdout, /1 ignore\(s\) expired and no longer apply: npm:lodahs \(until 2020-01-01\)/);
  assert.match(res.stdout, /1 acceptance\(s\) expired and no longer apply: pypi:reqeusts \(until 2020-01-01\)/);
  assert.match(res.stdout, /The policy reads, with 2 thing\(s\) to fix/);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   an expired ignore and an expired acceptance are both named');
}

// 3. A duplicate in either list is worth knowing about.
{
  const d = dir({ '.slopwrightrc.json': JSON.stringify({ ignore: ['npm:a', 'npm:a'] }) });
  const res = run(['policy', 'lint', d]);
  assert.strictEqual(res.status, 1);
  assert.match(res.stdout, /listed twice: npm:a/);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a name listed twice is reported');
}

// 4. A config or a baseline nobody can read is a failure, with the reason.
{
  const broken = dir({ '.slopwrightrc.json': '{"minAgeDays": "seven"}' });
  const res = run(['policy', 'lint', broken]);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr + res.stdout, /minAgeDays/);
  fs.rmSync(broken, { recursive: true, force: true });

  const missing = dir({});
  const gone = run(['policy', 'lint', missing, '--baseline', path.join(missing, 'nope.json')]);
  assert.strictEqual(gone.status, 2);
  assert.match(gone.stdout, /cannot read the baseline/);
  fs.rmSync(missing, { recursive: true, force: true });
  console.log('  ok   an unreadable config and a missing baseline are failures');
}

// 5. One reader for baseline entries, shared by the scan and the linter.
{
  const ok = parseBaseline({ names: ['npm:a', { name: 'npm:b', reason: 'why', until: FUTURE }] }, 'f.json');
  assert.strictEqual(ok.error, null);
  assert.strictEqual(ok.entries.size, 2);
  assert.deepStrictEqual(ok.entries.get('npm:b'), { name: 'npm:b', reason: 'why', until: FUTURE });
  assert.deepStrictEqual(ok.entries.get('npm:a'), { name: 'npm:a', reason: null, until: null });
  assert.match(parseBaseline({ names: [{ name: 'npm:a', until: 'soon' }] }, 'f.json').error, /"until" must be a date/);
  assert.match(parseBaseline({}, 'f.json').error, /"names" must be a list/);
  const dup = parseBaseline({ names: ['npm:a', 'npm:a'] }, 'f.json');
  assert.deepStrictEqual(dup.duplicates, ['npm:a']);
  console.log('  ok   the linter and the scan share one baseline reader');
}

// 6. It really does not scan: a folder with a broken dependency in it lints clean.
{
  const d = dir({
    'package.json': JSON.stringify({ name: 'x', dependencies: { lodahs: '^1.0.0' } }),
    '.slopwrightrc.json': '{}'
  });
  const res = run(['policy', 'lint', d]);
  assert.strictEqual(res.status, 0, 'the linter judges policy, not dependencies: ' + res.stdout);
  const json = JSON.parse(run(['policy', 'lint', d, '--json']).stdout);
  assert.strictEqual(json.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(json.exitCode, 0);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   a broken dependency in the folder does not affect the lint');
}

console.log('policy-lint suite passed');

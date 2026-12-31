'use strict';
// 17.1.0: why <name>. explain prints everything the tool knows, which is right for a
// review and too much at a prompt. why prints the verdict, the rule, the evidence and the
// command that fixes it - and every line it prints is a field of explain --json for the
// same name, so the two can never become different answers.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-why-'));
const CACHE = path.join(dir, 'cache.json');
const now = Date.now();
fs.writeFileSync(CACHE, JSON.stringify({
  'npm:lodahs': { t: now, v: { status: 404, body: { error: 'Not found' } }, pinned: true },
  'npm:chalk': { t: now, v: { status: 200, body: { name: 'chalk', latest: '5.0.0', versions: ['5.0.0'], maintainers: ['x', 'y'], created: '2015-01-01T00:00:00Z', hasProjectUrls: true } }, pinned: true },
  'npmv:chalk@5.0.0': { t: now, v: { status: 200, body: { version: '5.0.0' } }, pinned: true },
  'dl:chalk': { t: now, v: { status: 200, body: { weekly: 90000000 } }, pinned: true },
  'npm:chalks': { t: now, v: { status: 200, body: { name: 'chalks', latest: '1.0.0', versions: ['1.0.0'], maintainers: ['x'], created: '2024-12-01T00:00:00Z', hasProjectUrls: false } }, pinned: true },
  'npmv:chalks@1.0.0': { t: now, v: { status: 200, body: { version: '1.0.0' } }, pinned: true },
  'dl:chalks': { t: now, v: { status: 200, body: { weekly: 40 } }, pinned: true }
}));

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}
const common = ['--offline', '--cache', CACHE];

// 1. A blocked name: the verdict, the rule, the evidence and the fix, in one screen.
{
  const res = run(['why', 'lodahs'].concat(common));
  assert.strictEqual(res.status, 1, 'a blocked name exits 1: ' + res.stdout + res.stderr);
  const text = res.stdout;
  assert.match(text, /verdict\s+block/, 'the verdict is on the first line: ' + text);
  assert.match(text, /rule\s+not-on-registry/, 'the rule is named: ' + text);
  assert.match(text, /evidence\s+lodash, 190\.6M downloads a week, 1 edit away/, 'the evidence names the name and the distance: ' + text);
  assert.match(text, /fix\s+slopwright check --fix\s+\(writes lodash\)/, 'and the fix is the command and the name: ' + text);
  assert.ok(text.split('\n').filter(Boolean).length <= 8, 'and it fits on one screen: ' + text);
  console.log('  ok   a blocked name prints the verdict, the rule, the evidence and the fix');
}

// 2. Every line it prints comes from a field of explain --json for the same name. The
// projection formats what it prints - 190552547 reads as 190.6M - so the check is that
// each value's identifying part, and every whole number on the line, is in the document.
{
  for (const name of ['lodahs', 'chalk', 'chalks']) {
    const explained = run(['explain', name].concat(common, ['--json']));
    const doc = JSON.parse(explained.stdout);
    const json = JSON.stringify(doc);
    const why = run(['why', name].concat(common));
    const lines = why.stdout.split('\n').filter((l) => /^\s{2}(verdict|rule|evidence|fix)\s/.test(l));
    assert.ok(lines.length >= 3, name + ': why should print at least three lines: ' + why.stdout);
    for (const line of lines) {
      const value = line.trim().replace(/^(verdict|rule|evidence|fix)\s+/, '');
      // "none: ..." is the projection saying there is no command, not a field: there is
      // no fix field in explain to point at, and that is the point.
      if (value.startsWith('none: ')) continue;
      let parts;
      const verdictMatch = /^(block|warn|ok|unknown)\s+(.*)$/.exec(value);
      const fixMatch = /^slopwright check --fix\s+\(writes (\S+)\)$/.exec(value);
      const ruleMatch = /^(\S+)\s{2,}(.+)$/.exec(value);
      const evidenceMatch = /^([^:]+): (.+)$/.exec(value);
      if (verdictMatch) parts = [verdictMatch[1], verdictMatch[2]];
      else if (fixMatch) parts = [fixMatch[1]];
      else if (ruleMatch) parts = [ruleMatch[1], ruleMatch[2]];
      else if (evidenceMatch) parts = [evidenceMatch[1], evidenceMatch[2]];
      // A composed line (the nearest name and its numbers): its first token is the name
      // from `nearest`, and the numbers are checked below.
      else parts = [value.split(',')[0].trim()];
      for (const part of parts) {
        assert.ok(json.includes(part), name + ': "' + part + '" is not in explain --json:\n' + why.stdout);
      }
      // Every whole number on the line is a number in the document.
      for (const number of value.match(/\d+/g) || []) {
        assert.ok(json.includes(number), name + ': the number ' + number + ' is not in explain --json:\n' + why.stdout);
      }
    }
  }
  console.log('  ok   every line why prints comes from a field of explain --json for the same name');
}

// 3. The same projection as JSON, for a script or an editor.
{
  const doc = JSON.parse(run(['why', 'lodahs'].concat(common, ['--json'])).stdout);
  assert.strictEqual(doc.verdict, 'block');
  assert.strictEqual(doc.rule, 'not-on-registry');
  assert.ok(doc.ruleText, 'the rule sentence travels with it');
  assert.ok(Array.isArray(doc.evidence) && doc.evidence.length >= 1);
  assert.strictEqual(doc.fix.command, 'slopwright check --fix');
  assert.strictEqual(doc.fix.writes, 'lodash');
  console.log('  ok   why --json is the same projection, as an object');
}

// 4. A clean name has nothing to fix, and says so instead of inventing a command.
{
  const res = run(['why', 'chalk'].concat(common));
  assert.strictEqual(res.status, 0, 'a clean name exits 0: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /fix\s+none: nothing to fix/, res.stdout);
  assert.match(res.stdout, /verdict\s+ok/, res.stdout);
  console.log('  ok   a clean name says there is nothing to fix');
}

// 5. A name nobody could check exits 2, and the fix line says why rather than guessing.
{
  const res = run(['why', 'not-in-any-cache'] .concat(common));
  assert.strictEqual(res.status, 2, 'unknown exits 2: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /fix\s+none: nothing to fix until the registry answers/, res.stdout);
  console.log('  ok   an unknown name exits 2 and says why there is no fix');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('why suite passed');

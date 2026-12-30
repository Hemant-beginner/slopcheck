'use strict';
// 10.1.0: a repair is written only when the evidence proves the intent.
// The ten names here are the ones a competitor teardown reproduced wrong
// repairs on, so each one is a regression the product cannot afford.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache-guard.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-guard-'));
for (const file of ['requirements.txt', 'package.json']) {
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'fix-guard', file), path.join(tmp, file));
}

const scan = run(['check', tmp, '--offline', '--cache', CACHE, '--ci']);
assert.strictEqual(scan.status, 1, 'the fixture must be blocked before any fix, got ' + scan.status + '\n' + scan.stdout);

const dry = run(['check', tmp, '--fix', '--dry-run', '--offline', '--cache', CACHE, '--ci']);
assert.strictEqual(dry.status, 1, 'a dry run still exits 1 while something is blocked');
const out = dry.stdout;

// 1. The import names resolve to the distribution, never to a similar word.
for (const [from, to] of [
  ['yaml', 'PyYAML'],
  ['cv2', 'opencv-python'],
  ['PIL', 'Pillow'],
  ['sklearn', 'scikit-learn'],
  ['bs4', 'beautifulsoup4'],
  ['dateutil', 'python-dateutil']
]) {
  assert.ok(new RegExp(from + ' -> ' + to + '\\b').test(out), from + ' should be repaired to ' + to + ':\n' + out);
}
for (const wrong of ['yarl', 'uv', 'h11']) {
  assert.ok(!new RegExp('-> ' + wrong + '\\b').test(out), 'the tool must never write ' + wrong + ':\n' + out);
}

// 2. A real typo, proved by one edit and a real audience, is still repaired.
assert.ok(/djangoo -> django\b/.test(out), 'djangoo -> django should survive the guard:\n' + out);
assert.ok(/reqeusts -> requests\b/.test(out), 'reqeusts -> requests should survive the guard:\n' + out);

// 3. A name that exists is never rewritten: expresss is a package of its own.
assert.ok(/NO FIX\s+expresss\s+needs a human/.test(out), 'expresss must be refused out loud:\n' + out);
assert.ok(!/expresss -> express\b/.test(out), 'expresss must never be rewritten to express:\n' + out);

// 4. A name that exists is not blocked at all by the typo rules: the review's
//    react-codeshift is a placeholder package, not a misspelling, and the guard
//    has nothing to say about it.
assert.ok(!/react-codeshift -> /.test(out), 'react-codeshift must not be rewritten:\n' + out);

// 5. The refusals are data too, so a bot reading --json sees the same decision.
const json = run(['check', tmp, '--fix', '--dry-run', '--json', '--offline', '--cache', CACHE]);
assert.strictEqual(json.status, 1);
const doc = JSON.parse(json.stdout);
const refused = doc.refused.find((r) => r.name === 'expresss');
assert.ok(refused, 'the JSON plan carries the refusal: ' + JSON.stringify(doc.refused));
assert.strictEqual(refused.fixable, false, 'a refusal is marked not fixable');
assert.ok(refused.why.length > 10, 'and says why');
const names = doc.plan.map((p) => p.from + '->' + p.to);
assert.deepStrictEqual(names.sort(), [
  'PIL->Pillow', 'bs4->beautifulsoup4', 'cv2->opencv-python', 'dateutil->python-dateutil',
  'djangoo->django', 'reqeusts->requests', 'sklearn->scikit-learn', 'yaml->PyYAML'
].sort(), 'the plan is exactly the eight proved repairs: ' + names.join(', '));

// 6. A dry run writes nothing.
assert.ok(fs.readFileSync(path.join(tmp, 'requirements.txt'), 'utf8').includes('yaml==6.0.1'), 'nothing was written');

// 7. The write path agrees with the plan: after --fix the aliases are the names
//    on disk, and the refused name is untouched.
const fixed = run(['check', tmp, '--fix', '--offline', '--cache', CACHE, '--ci']);
const reqs = fs.readFileSync(path.join(tmp, 'requirements.txt'), 'utf8');
assert.ok(reqs.includes('PyYAML==6.0.1'), 'yaml becomes PyYAML on disk:\n' + reqs);
assert.ok(reqs.includes('opencv-python==1.0.0'), 'cv2 becomes opencv-python on disk');
assert.ok(!/^yaml==/m.test(reqs) && !/^cv2==/m.test(reqs), 'and the import names are gone');
const pkg = JSON.parse(fs.readFileSync(path.join(tmp, 'package.json'), 'utf8'));
assert.ok(pkg.dependencies.expresss === '^4.18.2', 'the refused name is left exactly as it was');
assert.ok(fixed.status === 1, 'the refused name still blocks, so the exit code says so, got ' + fixed.status);

console.log('fix-guard suite passed');

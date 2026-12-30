'use strict';
// The fix path, end to end, offline against recorded registry answers.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8' });
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-fix-'));
for (const dir of ['src']) fs.mkdirSync(path.join(tmp, dir), { recursive: true });
for (const file of ['package.json', 'requirements.txt', 'src/app.js', 'src/report.py']) {
  fs.copyFileSync(path.join(ROOT, 'fixtures', 'before', file), path.join(tmp, file));
}

const before = run(['check', tmp, '--offline', '--cache', CACHE, '--ci']);
assert.strictEqual(before.status, 1, 'the unmodified copy must fail, got ' + before.status);
assert.ok(/lodahs/.test(before.stdout) && /reqeusts/.test(before.stdout), 'both fakes should be reported');

// The dry run comes first: it must show every change and write nothing.
const untouched = fs.readFileSync(path.join(tmp, 'src', 'app.js'), 'utf8');
const dry = run(['check', tmp, '--fix', '--dry-run', '--offline', '--cache', CACHE, '--ci']);
assert.strictEqual(dry.status, 1, 'a dry run still exits 1 while something is blocked, got ' + dry.status);
assert.ok(/would fix\s+\S*app\.js:\d+\s+lodahs -> lodash/.test(dry.stdout), 'the plan should name the file, line and change: ' + dry.stdout);
assert.ok(/\+ const \{ chunk \} = require\('lodash'\);/.test(dry.stdout), 'and show the line before and after');
assert.ok(/nothing written/.test(dry.stdout), 'and say nothing was written');
assert.strictEqual(fs.readFileSync(path.join(tmp, 'src', 'app.js'), 'utf8'), untouched, 'a dry run must not touch a file');

const fixed = run(['check', tmp, '--fix', '--offline', '--cache', CACHE, '--ci']);
assert.strictEqual(fixed.status, 0, 'after --fix the copy must pass, got ' + fixed.status);

const app = fs.readFileSync(path.join(tmp, 'src', 'app.js'), 'utf8');
assert.ok(app.includes("require('lodash')"), 'app.js should require lodash');
assert.ok(!app.includes('lodahs'), 'app.js should not mention lodahs');
const reqs = fs.readFileSync(path.join(tmp, 'requirements.txt'), 'utf8');
assert.ok(reqs.includes('requests==2.31.0'), 'requirements should keep requests');
assert.strictEqual(reqs.trim().split(/\r?\n/).filter((l) => l.includes('requests==')).length, 1,
  'the duplicate line created by the fix should be removed');
const py = fs.readFileSync(path.join(tmp, 'src', 'report.py'), 'utf8');
assert.ok(py.includes('import requests'), 'report.py should import requests');

const again = run(['check', tmp, '--offline', '--cache', CACHE, '--ci']);
assert.strictEqual(again.status, 0, 'a second check must stay clean');
assert.ok(/0 blocked/.test(again.stdout), 'the second run should report 0 blocked');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('  fix path passed (blocked, rewritten, clean)');

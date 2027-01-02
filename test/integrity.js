'use strict';
// 10.8.0: a lock entry with no integrity and no resolved URL is evidence that the
// lock was written by hand. It is evidence and not proof of anything worse, and
// the sentence has to keep that line.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { RULES } = require('../src/rules.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. package-lock v3: an entry with neither field is reported, one with both is not.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-int-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: 'x', dependencies: { express: '^4.19.2' } }, null, 2));
  fs.writeFileSync(path.join(d, 'package-lock.json'), JSON.stringify({
    name: 'x', lockfileVersion: 3,
    packages: {
      '': { name: 'x', dependencies: { express: '^4.19.2' } },
      'node_modules/express': { version: '4.19.2', resolved: 'https://registry.npmjs.org/express/-/express-4.19.2.tgz', integrity: 'sha512-abc' },
      'node_modules/lodash': { version: '4.17.21' }
    }
  }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /WARN\s+[0-9a-f]{7}\s+lodash[\s\S]*no integrity and no resolved URL/, 'a bare lock entry is reported:\n' + res.stdout);
  assert.ok(!/WARN\s+[0-9a-f]{7}\s+express/.test(res.stdout), 'a resolved entry is not:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   package-lock: a bare entry warns, a resolved one does not');
}

// 2. yarn.lock: the same evidence from the block shape.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-int2-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: 'x', dependencies: { express: '^4.19.2' } }, null, 2));
  fs.writeFileSync(path.join(d, 'yarn.lock'), [
    'express@^4.19.2:',
    '  version "4.19.2"',
    '  resolved "https://registry.yarnpkg.com/express/-/express-4.19.2.tgz"',
    '  integrity sha512-abc',
    '',
    'lodash@^4.17.21:',
    '  version "4.17.21"',
    ''
  ].join('\n'));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /WARN\s+[0-9a-f]{7}\s+lodash[\s\S]*no integrity and no resolved URL/, 'yarn entries are read the same way:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   yarn.lock: a block with no resolved or integrity warns');
}

// 3. The wording never accuses the package. Evidence, not a verdict.
{
  const sentence = RULES['missing-integrity'];
  assert.ok(/lock/i.test(sentence), 'the sentence is about the lock');
  assert.ok(!/tamper|malicious|attacker|compromis/i.test(sentence), 'and never says the package was tampered with: ' + sentence);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-int3-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: 'x' }, null, 2));
  fs.writeFileSync(path.join(d, 'package-lock.json'), JSON.stringify({ name: 'x', lockfileVersion: 3, packages: { '': { name: 'x' }, 'node_modules/lodash': { version: '4.17.21' } } }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.ok(!/tamper|malicious|attacker|compromis/i.test(res.stdout), 'and the output never does either:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   the reason never says tampered');
}

console.log('integrity suite passed');

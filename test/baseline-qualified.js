'use strict';
// 26.9.1: a baseline entry with no ecosystem in it can never match anything, because a name is
// matched as "ecosystem:name". Accepting it quietly made `check` say the name was blocked and
// `decisions` say it was accepted, with neither explaining the disagreement. It is refused now,
// and both commands refuse it the same way.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function tree(baseline) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-qualified-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'q', version: '1.0.0', dependencies: { expresss: '^4.0.0', lodahs: '^4.0.0' },
  }, null, 2));
  fs.writeFileSync(path.join(dir, 'base.json'), JSON.stringify(baseline, null, 2));
  return dir;
}

const SENTENCE = /names\[0\] "expresss" names no ecosystem, so nothing can match it; write "npm:expresss" instead/;

// 1. A bare name is refused by check, with the file, the index and the spelling it wants.
{
  const dir = tree({ names: ['expresss'] });
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--baseline', path.join(dir, 'base.json')]);
  assert.strictEqual(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stderr, /bad baseline .*base\.json/);
  assert.match(res.stderr, SENTENCE);
  const explained = run(['check', dir, '--offline', '--cache', CACHE, '--baseline', path.join(dir, 'base.json'), '--explain-exit']);
  assert.match(explained.stdout, /a --baseline entry names no ecosystem: expresss/, 'and the exit can say why:\n' + explained.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a baseline entry with no ecosystem is refused, naming the file and the spelling it wants');
}

// 2. The object form is refused the same way, because it is the same entry with a reason on it.
{
  const dir = tree({ names: [{ name: 'expresss', reason: 'old typo' }] });
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--baseline', path.join(dir, 'base.json')]);
  assert.strictEqual(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stderr, SENTENCE);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the object form is refused too');
}

// 3. The two commands agree: neither will report on a baseline the other cannot honour.
{
  const dir = tree({ names: ['expresss'] });
  const checked = run(['check', dir, '--offline', '--cache', CACHE, '--baseline', path.join(dir, 'base.json')]);
  const decisions = run(['decisions', dir, '--baseline', path.join(dir, 'base.json')]);
  assert.strictEqual(checked.status, 2);
  assert.strictEqual(decisions.status, 2, 'decisions refuses the same file: ' + decisions.stdout + decisions.stderr);
  assert.strictEqual(decisions.stderr.trim(), checked.stderr.trim(), 'with the same sentence, word for word');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   check and decisions refuse the same file with the same sentence');
}

// 4. The qualified spelling is what both of them accept, and then they agree the other way.
{
  const dir = tree({ names: ['npm:expresss'] });
  const res = run(['check', dir, '--offline', '--cache', CACHE, '--baseline', path.join(dir, 'base.json')]);
  assert.strictEqual(res.status, 1, 'one name is still blocked, so the run is not clean: ' + res.stdout + res.stderr);
  assert.match(res.stdout, /1 name\(s\) accepted by the baseline/, res.stdout);
  const decisions = run(['decisions', dir, '--baseline', path.join(dir, 'base.json')]);
  assert.strictEqual(decisions.status, 1, 'and it is unrecorded, so the ledger work still has something to say');
  assert.match(decisions.stdout, /npm:expresss/, decisions.stdout);
  assert.match(decisions.stdout, /UNRECORDED/, 'the entry is listed, not silently dropped:\n' + decisions.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the qualified spelling loads, and both commands then describe the same decision');
}

// 5. 26.9.2: the shape of the file is validated by both commands, not only by check. A file that
//    is valid JSON but not a baseline is refused by both, with the same sentence.
{
  for (const doc of [{ names: 'expresss' }, { foo: 1 }, []]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-qualified-'));
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'q', version: '1.0.0', dependencies: { expresss: '^4.0.0' } }));
    fs.writeFileSync(path.join(dir, 'base.json'), JSON.stringify(doc));
    const file = path.join(dir, 'base.json');
    const checked = run(['check', dir, '--offline', '--cache', CACHE, '--baseline', file]);
    const decisions = run(['decisions', dir, '--baseline', file]);
    assert.strictEqual(checked.status, 2, 'check refuses ' + JSON.stringify(doc) + ': ' + checked.stdout + checked.stderr);
    assert.strictEqual(decisions.status, 2, 'decisions refuses it too: ' + decisions.stdout + decisions.stderr);
    assert.match(checked.stderr, /"names" must be a list/);
    assert.strictEqual(decisions.stderr.trim(), checked.stderr.trim(), 'with the same sentence');
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('  ok   a file that is not a baseline is refused by both commands, in one sentence');
}

// 6. 26.9.2: an ecosystem this tool does not read is refused the same way, naming the ecosystem
//    and what the tool does read - not honoured by one command and ignored by the other.
{
  const dir = tree({ names: ['php:expresss'] });
  const file = path.join(dir, 'base.json');
  const checked = run(['check', dir, '--offline', '--cache', CACHE, '--baseline', file]);
  const decisions = run(['decisions', dir, '--baseline', file]);
  assert.strictEqual(checked.status, 2, checked.stdout + checked.stderr);
  assert.match(checked.stderr, /names ecosystem "php", which this tool does not read; it reads npm, pypi, cargo/);
  assert.strictEqual(decisions.status, 2, 'decisions refuses it too: ' + decisions.stdout + decisions.stderr);
  assert.strictEqual(decisions.stderr.trim(), checked.stderr.trim(), 'with the same sentence');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an ecosystem the tool does not read is refused by both, naming what it does read');
}

console.log('baseline-qualified suite passed');

'use strict';
// 26.4.0: decisions by command. A decision typed into a file by hand is a decision with no
// record of who made it, so accepting or waiving a finding goes through the command, which
// writes the reason, the owner and the day. The test diffs the file the command wrote.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, opts = {}) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd: ROOT, encoding: 'utf8', ...opts });
}

function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-decision-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'd', version: '1.0.0', dependencies: { expresss: '^4.0.0' },
  }));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), '// the project policy\n{\n  "ignore": []\n}\n');
  return dir;
}

const config = (dir) => fs.readFileSync(path.join(dir, '.slopwrightrc.json'), 'utf8');
const today = () => new Date().toISOString().slice(0, 10);

// 1. Accepting a finding writes one entry, with the reason, the owner and the day - and the
//    diff of the policy file is the record of it.
{
  const dir = tree();
  const before = config(dir);
  const res = run(['ignore', 'add', 'expresss', '--reason', 'not ours, no dependency on it',
    '--owner', '@hemant', '--until', '2027-06-01'], { cwd: dir });
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const after = config(dir);
  assert.notStrictEqual(after, before, 'the command wrote the policy file');
  const added = after.split('\n').filter((line) => !before.split('\n').includes(line));
  assert.strictEqual(added.filter((line) => line.includes('"name"')).length, 1, 'exactly one entry was added:\n' + after);
  const written = require('../src/config.js').parse(after, 'the policy file').ignore[0];
  assert.strictEqual(written.name, 'expresss');
  assert.strictEqual(written.reason, 'not ours, no dependency on it');
  assert.strictEqual(written.owner, '@hemant');
  assert.strictEqual(written.until, '2027-06-01');
  assert.strictEqual(written.decided, today(), 'the day the decision was taken is written by the command');
  assert.ok(after.startsWith('// the project policy'), 'and the comment somebody wrote is still there');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   accepting a finding writes one entry with reason, owner and day, and keeps the comments');
}

// 2. The name is accepted on the next run, which is the point of taking the decision.
{
  const dir = tree();
  const blocked = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  assert.match(blocked.stdout, /BLOCK/, 'before the decision the name is blocked');
  run(['ignore', 'add', 'expresss', '--reason', 'accepted for now', '--owner', '@hemant'], { cwd: dir });
  const after = run(['check', dir, '--offline', '--cache', CACHE, '--ci']);
  assert.strictEqual(after.status, 0, after.stdout + after.stderr);
  assert.ok(!/BLOCK\s+[0-9a-f]{7}\s+expresss/.test(after.stdout), 'and after it the name is accepted');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the decision the command wrote is the decision the next run stands on');
}

// 3. No owner means no decision: a waiver nobody signed is the thing this version is about.
{
  const dir = tree();
  const before = config(dir);
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-nogit-'));
  const res = run(['ignore', 'add', 'expresss', '--reason', 'no owner given'], {
    cwd: dir,
    env: { ...process.env, HOME: empty, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
  });
  assert.strictEqual(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stderr, /give --owner, because a decision with no owner is a decision nobody made/);
  assert.strictEqual(config(dir), before, 'and nothing was written');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(empty, { recursive: true, force: true });
  console.log('  ok   with no owner anywhere, the command refuses rather than writing an unsigned decision');
}

// 4. A decision typed into the file by hand is named as unrecorded, and the run says so.
{
  const dir = tree();
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'),
    '{\n  "ignore": [\n    {"name": "expresss", "reason": "typed by hand"}\n  ]\n}\n');
  const res = run(['decisions', dir]);
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /UNRECORDED\s+WAIVER\s+expresss/);
  assert.match(res.stdout, /carry no owner or no date/);
  const explained = run(['decisions', dir, '--explain-exit']);
  assert.match(explained.stdout, /carry no owner or no date/, 'the exit can explain itself');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a decision typed in by hand is reported as unrecorded, with an exit that explains itself');
}

// 5. Every decision a run stands on is listed with who took it and when, in text and in JSON.
{
  const dir = tree();
  run(['ignore', 'add', 'expresss', '--reason', 'signed', '--owner', '@hemant'], { cwd: dir });
  const text = run(['decisions', dir]);
  assert.strictEqual(text.status, 0, text.stdout + text.stderr);
  assert.match(text.stdout, /ok\s+WAIVER\s+expresss\s+at \.slopwrightrc\.json:4/);
  assert.match(text.stdout, /owner @hemant/);
  assert.match(text.stdout, new RegExp('decided ' + today()));
  assert.match(text.stdout, /every decision names who took it and when/);
  const json = run(['decisions', dir, '--json']);
  const doc = JSON.parse(json.stdout);
  const waiver = doc.decisions.find((d) => d.subject === 'expresss');
  assert.strictEqual(waiver.owner, '@hemant');
  assert.strictEqual(waiver.decided, today());
  assert.strictEqual(waiver.recorded, true);
  assert.strictEqual(doc.unrecorded, 0);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   every decision is listed with its owner and its day, in text and in JSON');
}

// 6. Taking the same decision twice is refused, so the file cannot quietly grow a duplicate.
{
  const dir = tree();
  run(['ignore', 'add', 'expresss', '--reason', 'first', '--owner', '@hemant'], { cwd: dir });
  const before = config(dir);
  const again = run(['ignore', 'add', 'expresss', '--reason', 'second', '--owner', '@hemant'], { cwd: dir });
  assert.strictEqual(again.status, 2, again.stdout + again.stderr);
  assert.match(again.stderr, /already ignored: expresss/);
  assert.strictEqual(config(dir), before);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the same decision twice is refused, and the file does not grow a duplicate');
}

console.log('decision-command suite passed');

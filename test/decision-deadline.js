'use strict';
// 26.8.0: the decision deadline. A waiver whose date has passed escalates in the digest instead
// of quietly lapsing: an expired waiver that silently becomes a block is a red build nobody
// understands, while one that escalates is a conversation.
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

function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-deadline-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'd', version: '1.0.0', dependencies: { expresss: '^4.0.0', lodahs: '^4.0.0' },
  }, null, 2));
  // One live waiver and one whose date has passed, both with an owner and a day.
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({
    ignore: [
      { name: 'lodahs', reason: 'audited by hand', owner: '@hemant', decided: '2026-11-01', until: '2026-12-31' },
      { name: 'expresss', reason: 'in review', owner: '@hemant', decided: '2026-12-20', until: '2027-06-01' },
    ],
  }, null, 2));
  return dir;
}

// 1. The expired waiver is escalated in the digest, by name, owner and date - not left to
//    become a silent block.
{
  const dir = tree();
  const res = run(['digest', dir, '--offline', '--cache', CACHE]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const paragraph = res.stdout.trim();
  assert.match(paragraph, /1 waiver has expired and its name is blocked again: lodahs \(@hemant, expired 2026-12-31\)/,
    'the expired waiver is named, with who took it and when it lapsed:\n' + paragraph);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an expired waiver escalates in the digest instead of lapsing quietly');
}

// 2. The live waiver is still a decision, and the paragraph says so rather than counting it as
//    work or losing it.
{
  const dir = tree();
  const paragraph = run(['digest', dir, '--offline', '--cache', CACHE]).stdout.trim();
  assert.match(paragraph, /1 waiver still stands, the earliest until 2027-06-01/, paragraph);
  assert.ok(!/expresss/.test(paragraph), 'the live waiver is a decision, not a finding:\n' + paragraph);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a live waiver is reported as standing, and is not listed as work');
}

// 3. The expired name is counted among what needs a person, because it is blocked again.
{
  const dir = tree();
  const paragraph = run(['digest', dir, '--offline', '--cache', CACHE]).stdout.trim();
  assert.match(paragraph, /1 name needs a person \(1 blocked, 0 warned, 0 unchecked\)/, paragraph);
  const scan = JSON.parse(run(['check', dir, '--offline', '--cache', CACHE, '--ci', '--json']).stdout);
  assert.strictEqual(scan.summary.blocked, 1, 'and the report agrees it is blocked');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the lapsed name counts as work, and the report agrees');
}

// 4. Extending the date is all it takes to make the escalation stop.
{
  const dir = tree();
  const config = JSON.parse(fs.readFileSync(path.join(dir, '.slopwrightrc.json'), 'utf8'));
  config.ignore[0].until = '2027-12-31';
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify(config, null, 2));
  const paragraph = run(['digest', dir, '--offline', '--cache', CACHE]).stdout.trim();
  assert.ok(!/has expired/.test(paragraph), 'a renewed waiver no longer escalates:\n' + paragraph);
  assert.match(paragraph, /2 waivers still stand/, paragraph);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   renewing the date is what ends the escalation');
}

console.log('decision-deadline suite passed');

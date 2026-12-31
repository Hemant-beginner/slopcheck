'use strict';
// 18.0.0: the fix plan that travels. A plan built on one machine is applied on a clean
// clone of the same tree, with the checksum verified; a tree that has moved is refused
// rather than half-fixed, because a plan applied to a different tree is a different fix.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

const FILES = {
  'package.json': JSON.stringify({ name: 'demo', version: '1.0.0', dependencies: { lodahs: '^4.17.21' } }, null, 2) + '\n',
  'cache.json': JSON.stringify({ 'npm:lodahs': { t: 1, v: { status: 404, body: { error: 'Not found' } }, pinned: true } })
};

function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-plan-'));
  for (const [name, body] of Object.entries(FILES)) fs.writeFileSync(path.join(dir, name), body);
  return dir;
}
function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. A plan is a document: a version, a checksum, and the state of every file it read.
{
  const a = tree();
  const res = run(['check', '.', '--fix', '--json', '--offline', '--cache', 'cache.json'], a);
  const doc = JSON.parse(res.stdout);
  assert.strictEqual(doc.planVersion, 1, 'the plan carries its own version');
  assert.match(doc.checksum, /^[0-9a-f]{64}$/, 'and a checksum');
  assert.strictEqual(doc.tree.length, 1, 'and the tree it was built from: ' + JSON.stringify(doc.tree));
  assert.strictEqual(doc.tree[0].file, 'package.json');
  assert.match(doc.tree[0].sha256, /^[0-9a-f]{64}$/);
  assert.strictEqual(doc.plan[0].to, 'lodash', 'and the change itself');

  // 2. Applied on a clean clone of the same tree, it does what the plan says.
  const b = tree();
  const planFile = path.join(b, 'plan.json');
  fs.writeFileSync(planFile, JSON.stringify(doc, null, 2));
  const applied = run(['fix', '--apply-plan', 'plan.json', '--json'], b);
  assert.strictEqual(applied.status, 0, applied.stdout + applied.stderr);
  const result = JSON.parse(applied.stdout);
  assert.strictEqual(result.applied, 1, 'one file changed: ' + applied.stdout);
  const pkg = JSON.parse(fs.readFileSync(path.join(b, 'package.json'), 'utf8'));
  assert.ok(pkg.dependencies.lodash, 'the name is fixed: ' + JSON.stringify(pkg.dependencies));
  assert.ok(!pkg.dependencies.lodahs, 'and the typo is gone');
  fs.rmSync(a, { recursive: true, force: true });
  fs.rmSync(b, { recursive: true, force: true });
  console.log('  ok   a plan is a document, and it applies on a clean clone of the same tree');
}

// 3. A tree that has moved is refused, by name.
{
  const a = tree();
  const doc = JSON.parse(run(['check', '.', '--fix', '--json', '--offline', '--cache', 'cache.json'], a).stdout);
  const b = tree();
  fs.writeFileSync(path.join(b, 'plan.json'), JSON.stringify(doc, null, 2));
  // The tree moves: a version bump nobody told the plan about.
  const pkg = JSON.parse(fs.readFileSync(path.join(b, 'package.json'), 'utf8'));
  pkg.version = '1.0.1';
  fs.writeFileSync(path.join(b, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  const before = fs.readFileSync(path.join(b, 'package.json'), 'utf8');
  const applied = run(['fix', '--apply-plan', 'plan.json'], b);
  assert.strictEqual(applied.status, 2, 'a moved tree is exit 2: ' + applied.stdout + applied.stderr);
  assert.match(applied.stderr, /the tree has moved since the plan was made: package\.json/, applied.stderr);
  assert.strictEqual(fs.readFileSync(path.join(b, 'package.json'), 'utf8'), before, 'and nothing is written');
  fs.rmSync(a, { recursive: true, force: true });
  fs.rmSync(b, { recursive: true, force: true });
  console.log('  ok   a tree that has moved is refused by name, and nothing is written');
}

// 4. A plan that was changed after it was made is refused by its checksum.
{
  const a = tree();
  const doc = JSON.parse(run(['check', '.', '--fix', '--json', '--offline', '--cache', 'cache.json'], a).stdout);
  doc.plan[0].to = 'express';
  fs.writeFileSync(path.join(a, 'plan.json'), JSON.stringify(doc, null, 2));
  const applied = run(['fix', '--apply-plan', 'plan.json'], a);
  assert.strictEqual(applied.status, 2, applied.stdout + applied.stderr);
  assert.match(applied.stderr, /does not match its own checksum/, applied.stderr);
  const pkg = JSON.parse(fs.readFileSync(path.join(a, 'package.json'), 'utf8'));
  assert.ok(pkg.dependencies.lodahs, 'and the tree is untouched');
  fs.rmSync(a, { recursive: true, force: true });
  console.log('  ok   a plan changed after it was made is refused by its checksum');
}

console.log('plan-travel suite passed');

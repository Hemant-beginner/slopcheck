'use strict';
// 15.2.0: unchanged files. A content hash per manifest, so a file that has not
// changed is not read again, and the hash is printed so a person can see what was
// skipped. --changed asks git; this asks the file, which works on a runner with a
// shallow checkout and on a machine with no repository at all.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-manifests-'));
  // The cache and the record sit outside the tree here, the way a team that points
  // --cache at a shared folder keeps them. Test 8 covers the record inside it.
  fs.mkdirSync(path.join(dir, 'state'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', dependencies: { exprss: '^4' } }, null, 2));
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'reqeusts==2.31.0\n');
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), "const _ = require('lodahs');\n");
  return dir;
}

function scan(dir, extra = []) {
  return run(['check', '.', '--offline', '--cache', path.join(dir, 'state', 'cache.json'), '--ci'].concat(extra), dir);
}

// The tree alone, with the record kept outside it.
function only(dir) {
  return { cwd: dir, state: path.join(dir, 'state') };
}

// The manifest section of the text report, as rows.
function rows(stdout) {
  const lines = stdout.split('\n');
  const start = lines.findIndex((line) => /^\s+manifests:/.test(line));
  if (start === -1) return { head: null, rows: [] };
  const head = lines[start].trim();
  const out = [];
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^\s+([0-9a-f]{12}|\s{12})\s+(\S+)\s+(.+)$/);
    if (!m) break;
    out.push({ hash: m[1].trim(), file: m[2], state: m[3].trim() });
  }
  return { head, rows: out };
}

// 1. A first run reads every manifest, and the second reads none: the verdicts
// are the same, which is the only reason the skip is allowed to exist.
{
  const dir = tree();
  const first = scan(dir);
  assert.strictEqual(first.status, 1, 'the fake names should block:\n' + first.stdout + first.stderr);
  const firstRows = rows(first.stdout);
  assert.strictEqual(firstRows.rows.length, 3, 'three manifests in the tree: ' + JSON.stringify(firstRows));
  assert.ok(firstRows.rows.every((row) => /^(new, read|changed, read again)$/.test(row.state)),
    'the first run read every one of them: ' + JSON.stringify(firstRows.rows));
  assert.strictEqual(firstRows.head, 'manifests: 3 read, 0 skipped as unchanged');

  const second = scan(dir);
  assert.strictEqual(second.status, 1, 'and still blocks the second time');
  const secondRows = rows(second.stdout);
  assert.strictEqual(secondRows.head, 'manifests: 0 read, 3 skipped as unchanged');
  assert.ok(secondRows.rows.every((row) => row.state === 'unchanged, not read'),
    'an unchanged file is not read: ' + JSON.stringify(secondRows.rows));
  // The same tree, the same verdicts: a skip that changed an answer would be a bug
  // with a nice name.
  const findings = (out) => out.split('\n').filter((line) => /^\s+(BLOCK|WARN|\?)\s+[0-9a-f]{7}\s/.test(line))
    .map((line) => line.replace(/\s+/g, ' ').trim());
  assert.deepStrictEqual(findings(second.stdout), findings(first.stdout), 'the second run finds what the first found');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a second run reads nothing and answers the same');
}

// 2. One manifest changes and the run names exactly that file.
{
  const dir = tree();
  scan(dir);
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'reqeusts==2.31.0\nexpress==4.18.2\n');
  const res = scan(dir);
  const report = rows(res.stdout);
  assert.strictEqual(report.head, 'manifests: 1 read, 2 skipped as unchanged', report.head);
  const changed = report.rows.filter((row) => row.state === 'changed, read again');
  assert.deepStrictEqual(changed.map((row) => row.file), ['requirements.txt'],
    'the changed file is named, and nothing else is: ' + JSON.stringify(report.rows));
  assert.ok(/express/.test(res.stdout), 'and what it now asks for is checked: ' + res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a tree where one manifest changes names exactly that file');
}

// 3. The printed hash is the file's own sha256, so a person can check it.
{
  const dir = tree();
  scan(dir);
  const report = rows(scan(dir).stdout);
  for (const row of report.rows) {
    const real = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, row.file))).digest('hex');
    assert.strictEqual(row.hash, real.slice(0, 12), 'the printed hash is the file\'s sha256: ' + row.file);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the hash printed is the file\'s sha256');
}

// 4. A reader that depends on the rest of the tree is not reused when the tree
// moved. `import helpers` is a package until helpers.py exists; a record that
// ignored the tree would keep reporting it forever.
{
  const dir = tree();
  // Two imports, so the file still contributes after one of them becomes local.
  fs.writeFileSync(path.join(dir, 'src', 'b.py'), 'import helpers\nimport reqeusts\n');
  const first = scan(dir);
  const judged = (out) => /^\s+(BLOCK|WARN|\?)\s+[0-9a-f]{7}\s+helpers\s/m.test(out);
  assert.ok(judged(first.stdout), 'with no helpers.py the import is a package: ' + first.stdout);
  fs.writeFileSync(path.join(dir, 'src', 'helpers.py'), 'def f():\n    return 1\n');
  const second = scan(dir);
  assert.ok(!judged(second.stdout), 'once helpers.py exists the import is local: ' + second.stdout);
  const report = rows(second.stdout);
  const b = report.rows.find((row) => row.file === 'src/b.py');
  assert.ok(b && b.state === 'changed, read again', 'so b.py was parsed again: ' + JSON.stringify(report.rows));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a tree fact the reader depends on invalidates the record');
}

// 5. The machine output carries the same hashes, so a pipeline can see what was
// skipped instead of taking the human line on trust.
{
  const dir = tree();
  scan(dir);
  const res = scan(dir, ['--json']);
  const doc = JSON.parse(res.stdout);
  assert.ok(doc.summary.manifests, 'the summary carries the manifest record');
  assert.strictEqual(doc.summary.manifests.skipped, 3);
  assert.strictEqual(doc.summary.manifests.files.length, 3);
  for (const file of doc.summary.manifests.files) {
    assert.ok(/^[0-9a-f]{64}$/.test(file.hash), 'a full sha256: ' + JSON.stringify(file));
    assert.ok(!path.isAbsolute(file.file), 'and a path relative to the root: ' + file.file);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   --json carries the hashes too');
}

// 6. A narrowed scan does not forget the files it did not look at. --changed
// reads one file; the record still holds the rest for the next full scan.
{
  const dir = tree();
  scan(dir);
  const git = (args) => spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=T'].concat(args), { cwd: dir, encoding: 'utf8' });
  git(['init', '-q']);
  git(['add', '.']);
  git(['commit', '-q', '-m', 'first']);
  fs.writeFileSync(path.join(dir, 'src', 'c.py'), 'import flassk\n');
  const changed = scan(dir, ['--changed']);
  const report = rows(changed.stdout);
  assert.strictEqual(report.rows.length, 1, 'a narrowed scan reports the file it looked at: ' + JSON.stringify(report.rows));
  const after = rows(scan(dir).stdout);
  assert.strictEqual(after.rows.length, 4, 'and the full scan still knows the other three: ' + JSON.stringify(after.rows));
  const skipped = after.rows.filter((row) => row.state === 'unchanged, not read');
  assert.strictEqual(skipped.length, 4, 'the three it never looked at are still skipped, and so is the one it added: ' + JSON.stringify(after.rows));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a narrowed scan keeps the record of the files it did not read');
}

// 7. A record nobody can read costs a full read, and says so: it never passes for
// a clean record.
{
  const dir = tree();
  scan(dir);
  fs.writeFileSync(path.join(dir, 'state', '.slopwright-manifests.json'), '{ not json');
  const res = scan(dir);
  assert.strictEqual(res.status, 1, 'the scan still runs and still blocks');
  assert.ok(/every manifest will be read again/.test(res.stderr), 'and says why: ' + res.stderr);
  assert.strictEqual(rows(res.stdout).head, 'manifests: 3 read, 0 skipped as unchanged');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an unreadable record is named and costs a full read');
}

// 8. The record kept inside the tree is not itself a manifest. It changes on
// every run, so counting it would make every run look like a changed tree.
{
  const dir = tree();
  fs.rmSync(path.join(dir, 'state'), { recursive: true, force: true });
  const res = scan(dir);
  const report = rows(res.stdout);
  assert.strictEqual(report.rows.length, 3, 'the record is not one of the files: ' + JSON.stringify(report.rows));
  assert.ok(fs.existsSync(path.join(dir, 'state', '.slopwright-manifests.json')), 'and it was written where the cache is');
  const again = rows(scan(dir).stdout);
  assert.strictEqual(again.head, 'manifests: 0 read, 3 skipped as unchanged',
    'a second run in the same tree is still all skips: ' + JSON.stringify(again));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the record itself is not scanned as a manifest');
}

console.log('manifests suite passed');

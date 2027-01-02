'use strict';
// 26.2.0: grouping. A flat list of forty findings is read once and abandoned; the same
// forty grouped by the team that owns them are worked. Three ways to group - by rule, by
// file and by owner - and CODEOWNERS read as data, with the specific rule winning over the
// broad one exactly as it does on GitHub.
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

function tree({ codeowners = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-grouping-'));
  fs.mkdirSync(path.join(dir, 'src', 'api'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src', 'web'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src', 'db'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'grouping-app', version: '1.0.0',
    dependencies: { expresss: '^1.0.0', lodahs: '^1.0.0', reqeusts: '^1.0.0' },
  }, null, 2));
  fs.writeFileSync(path.join(dir, 'src', 'api', 'a.js'), "import expresss from 'expresss';\n");
  fs.writeFileSync(path.join(dir, 'src', 'web', 'b.js'), "import lodahs from 'lodahs';\n");
  fs.writeFileSync(path.join(dir, 'src', 'db', 'c.js'), "import reqeusts from 'reqeusts';\n");
  if (codeowners) {
    fs.writeFileSync(path.join(dir, 'CODEOWNERS'), [
      '# the broad rule first, the specific ones after it: the last match wins',
      '* @acme/core',
      '/src/api/ @acme/platform',
      '/src/web/ @acme/frontend @acme/web',
      '/src/db/ @acme/data',
      '/src/web/ignored.js @acme/nobody-has-this-file',
      '',
    ].join('\n'));
  }
  return dir;
}

const check = (dir, extra = []) => run(['check', dir, '--offline', '--cache', CACHE, '--ci'].concat(extra));

// 1. By owner: three owners, and the manifest at the root does not steal a finding from the
// tree that imports it. A specific rule beats the broad one.
{
  const dir = tree();
  const res = check(dir, ['--group-by', 'owner']);
  assert.strictEqual(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /@acme\/platform\s+1 blocked/, res.stdout);
  assert.match(res.stdout, /@acme\/frontend @acme\/web\s+1 blocked/, res.stdout);
  assert.match(res.stdout, /@acme\/data\s+1 unchecked/, res.stdout);
  assert.ok(!/@acme\/core\s/.test(res.stdout), 'the broad rule does not own anything the specific rules cover');
  assert.ok(!/nobody-has-this-file/.test(res.stdout), 'a rule for a file with no findings names no group');
  const platform = res.stdout.split('@acme/platform')[1].split('\n\n')[0];
  assert.match(platform, /expresss/, 'the finding sits under the owner of the file that imports it');
  assert.ok(!platform.includes('lodahs'), 'and not under the owner of a different tree');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   by owner: three owners, the specific rule wins, and the manifest steals nothing');
}

// 2. By file: the group is the file a person has to open, not the manifest that declares it.
{
  const dir = tree();
  const res = check(dir, ['--group-by', 'file']);
  const files = [...res.stdout.matchAll(/^ {2}(\S+\.js)\s+\d/gm)].map((m) => m[1]);
  assert.strictEqual(files.length, 3, 'one group per importing file:\n' + res.stdout);
  assert.ok(files.every((f) => f.endsWith('.js') && f.includes('src')), 'the groups are the source files:\n' + res.stdout);
  assert.ok(!/package\.json\s+\d/.test(res.stdout), 'the manifest is not a group of its own here');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   by file: one group per file that fires, named by the file');
}

// 3. By rule: the rule id names the group, and every finding keeps its own rule.
{
  const dir = tree();
  const res = check(dir, ['--group-by', 'rule']);
  assert.match(res.stdout, /not-on-registry\s+1 blocked/, res.stdout);
  assert.match(res.stdout, /security-holding\s+1 blocked/, res.stdout);
  const blocks = res.stdout.split('\n').filter((line) => /^\s+BLOCK/.test(line));
  assert.strictEqual(blocks.length, 2, 'the findings themselves are unchanged in number');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   by rule: the rule id names each group');
}

// 4. No CODEOWNERS is not a failure: everything is unowned, and the report says so.
{
  const dir = tree({ codeowners: false });
  const res = check(dir, ['--group-by', 'owner']);
  assert.match(res.stdout, /unowned\s+2 blocked, 1 unchecked/, res.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   with no CODEOWNERS every finding is unowned, and it says so');
}

// 5. Grouping is a way to read the report, not a different answer: the verdicts, the
// counts, the ids and the exit code are the same with and without it.
{
  const dir = tree();
  const flat = check(dir);
  const grouped = check(dir, ['--group-by', 'owner']);
  assert.strictEqual(flat.status, grouped.status, 'grouping never changes the exit code');
  const counts = (out) => (out.match(/ {2}\d+ blocked {2}· {2}\d+ warned {2}· {2}\d+ ok {2}· {2}\d+ unchecked/) || [])[0];
  assert.strictEqual(counts(flat.stdout), counts(grouped.stdout), 'and never the counts');
  const ids = (out) => [...out.matchAll(/^\s+(?:BLOCK|WARN|ok|\?|ACCEPT)\s+([0-9a-f]{7})\s/gm)].map((m) => m[1]).sort();
  assert.deepStrictEqual(ids(flat.stdout), ids(grouped.stdout), 'the same findings, the same ids, in a different order');
  // 26.5.0: the flat report names the owners in its summary line, so what it must not have is
  // a group heading - an owner standing over its own block of findings.
  assert.ok(!/^ {2}@acme\/\S+\s+\d+ (blocked|warned|unchecked)/m.test(flat.stdout), 'the flat report has no group headings');
  assert.ok(/^ {2}@acme\/\S+\s+\d+ (blocked|warned|unchecked)/m.test(grouped.stdout), 'and the grouped one does');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the same findings, the same ids and the same exit, only arranged');
}

// 6. A mode the tool does not have is refused, in a sentence, with a code that says why.
{
  const dir = tree();
  const res = check(dir, ['--group-by', 'team']);
  assert.strictEqual(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stderr, /--group-by takes rule, file or owner, not "team"/);
  const explained = run(['check', dir, '--offline', '--cache', CACHE, '--ci', '--group-by', 'team', '--explain-exit']);
  assert.match(explained.stdout, /--group-by takes rule, file or owner/, 'the exit can explain itself:\n' + explained.stdout);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an unknown mode is refused, and --explain-exit can say why');
}

console.log('grouping suite passed');

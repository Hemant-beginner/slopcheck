'use strict';
// 10.2.0: stop blocking what is not a package, and read the files a wrong name
// actually travels through. Both halves are the first-minute experience: a
// monorepo or a Next.js app that blocks on its own files is a tool somebody
// uninstalls, and a README that hides `npm install react-codeshift` is a tool
// that missed the documented incident this niche exists for.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache-prose.json');
const FIXTURE = path.join(ROOT, 'fixtures', 'local-and-prose');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// A verdict line names a package; a path in the manifest section is a file. The
// two are different claims, so the checks below read the verdict lines.
function judged(out, name) {
  return new RegExp('^\\s+(BLOCK|WARN|\\?|ok)\\s+' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s', 'm').test(out);
}

function copy() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-prose-'));
  fs.cpSync(FIXTURE, d, { recursive: true });
  return d;
}

// 1. tsconfig paths, a workspace spec, a file spec, a git spec and a first-party
//    module are all the project's own, and none of them is a package.
{
  const d = copy();
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.ok(!judged(res.stdout, '@components/Header'), 'a tsconfig path alias is not a package:\n' + res.stdout);
  assert.ok(!judged(res.stdout, '@acme/ui'), 'a workspace spec is not a package:\n' + res.stdout);
  assert.ok(!judged(res.stdout, 'local-lib'), 'a git dependency is not a package:\n' + res.stdout);
  assert.ok(!judged(res.stdout, 'myhelpers'), 'a first-party module is not a package:\n' + res.stdout);
  assert.match(res.stdout, /3 spec\(s\) skipped, not from a public registry/, 'and the skips are counted:\n' + res.stdout);
  // 20.1.0: react is imported in this tree and declared nowhere, so it is reported as an
  // undeclared import rather than as a clean name. It is still checked - that is the point
  // of this test - and the finding now says both things.
  assert.match(res.stdout, /WARN\s+[0-9a-f]{7}\s+react\b.*declared in no manifest/, 'a real package is still checked');
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+numpy_fastops/, 'a made-up module is still blocked');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   tsconfig aliases, workspace and git specs and first-party modules are not packages');
}

// 2. An npm alias is checked under the name it installs.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-alias-'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({
    name: 'x', dependencies: { '@acme/core': 'npm:lodahs@^1.0.0' }
  }, null, 2));
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci']);
  assert.match(res.stdout, /lodahs/, 'the alias target is the name that installs, and it is checked:\n' + res.stdout);
  assert.ok(!judged(res.stdout, '@acme/core'), 'the alias key itself is not looked up');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   an npm alias is read as the package it installs');
}

// 3. Prose and workflow files are read, and a name found only there is advisory.
{
  const d = copy();
  // 20.7.0: a README snippet is an example, so reading it is opt-in. This case asks for it.
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci', '--include-docs']);
  assert.match(res.stdout, /WARN\s+[0-9a-f]{7}\s+expresss[\s\S]*documented command/, 'a name in a README warns, with the source named:\n' + res.stdout);
  assert.match(res.stdout, /README\.md:6/, 'and the line is the README line');
  assert.match(res.stdout, /\.github\/workflows\/ci\.yml:7/, 'a workflow run: step is read too');
  assert.match(res.stdout, /WARN\s+[0-9a-f]{7}\s+react-codeshift/, 'a documented placeholder package warns');
  assert.match(res.stdout, /26 downloads\/week/, 'with the number that makes it a warning');
  // The same name in a manifest still blocks: prose is the softer surface, not a free pass.
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+lodahs[\s\S]*app\.tsx/, 'a manifest name keeps its block');
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   prose and workflow commands are read, and warn by default');
}

// 4. A project can ask for prose to gate, and then it does.
{
  const d = copy();
  fs.writeFileSync(path.join(d, '.slopwrightrc.json'), JSON.stringify({ prose: 'block' }, null, 2));
  // 20.7.0: prose is opt-in now, so the flag is part of asking for it to gate.
  const res = run(['check', d, '--offline', '--cache', CACHE, '--ci', '--include-docs']);
  assert.match(res.stdout, /BLOCK\s+[0-9a-f]{7}\s+expresss/, 'with prose: block, a documented name blocks:\n' + res.stdout);
  fs.rmSync(d, { recursive: true, force: true });
  console.log('  ok   prose: block in the config promotes a documented name to a block');
}

console.log('prose-local suite passed');

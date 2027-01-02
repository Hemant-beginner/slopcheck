'use strict';
// 9.7.0: `check --watch`. The minute before a commit is when a manifest changes and
// nothing has looked at it yet. One scan, then a scan whenever a file the tool reads
// changes, with a debounce so a save that writes three files is one scan.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-watch-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'w', version: '1.0.0', dependencies: { lodahs: '1.0.0' } }));
  return dir;
}

// Start the watcher, wait for a line to appear, and hand back the child and its output.
function watch(dir) {
  const child = spawn(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--watch'], { cwd: ROOT });
  const state = { out: '', err: '' };
  child.stdout.on('data', (chunk) => { state.out += String(chunk); });
  child.stderr.on('data', (chunk) => { state.err += String(chunk); });
  // 23.8.0: this used to give the watcher 8 seconds to print its first line. Under a loaded
  // suite a node start plus a full scan can take longer than that, so the test failed for the
  // machine's speed rather than for the watcher's behaviour - the race was between the watcher
  // starting up and the test's own patience. Now the wait ends when the child exits (which is
  // the real failure) or when the line arrives, and the clock is only a guard against a hang.
  const waitFor = (pattern, timeout = 60000) => new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      child.removeListener('exit', onExit);
      fn(value);
    };
    const onExit = (code) => finish(reject, new Error('the watcher exited (' + code + ') before ' + pattern + '\n' + state.out + state.err));
    child.once('exit', onExit);
    const started = Date.now();
    const tick = () => {
      if (settled) return;
      if (pattern.test(state.out)) return finish(resolve, state.out);
      if (Date.now() - started > timeout) return finish(reject, new Error('timed out waiting for ' + pattern + '\n' + state.out));
      setTimeout(tick, 25);
    };
    tick();
  });
  const stop = () => new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill('SIGTERM');
  });
  return { child, state, waitFor, stop };
}

async function main() {
  // 1. It scans at once, says it is watching, and scans again when a manifest changes.
  {
    const dir = repo();
    const w = watch(dir);
    await w.waitFor(/watching /);
    assert.match(w.state.out, /1 blocked/, 'the first scan ran before the watch began');
    fs.writeFileSync(path.join(dir, 'requirements.txt'), 'reqeusts==2.31.0\n');
    await w.waitFor(/-- rerun \d\d:\d\d:\d\d \(requirements\.txt\) --/);
    await w.waitFor(/2 blocked/, 'the rerun sees the new manifest');
    await w.stop();
    console.log('  ok   it scans, watches, and scans again when a manifest changes');
  }

  // 2. A file the tool does not read is not a reason to scan. A watcher that fires on
  //    every save is a watcher people turn off.
  {
    const dir = repo();
    const w = watch(dir);
    await w.waitFor(/watching /);
    const before = (w.state.out.match(/-- rerun /g) || []).length;
    fs.writeFileSync(path.join(dir, 'README.md'), '# notes\n');
    await new Promise((r) => setTimeout(r, 1200));
    const after = (w.state.out.match(/-- rerun /g) || []).length;
    await w.stop();
    assert.strictEqual(after, before, 'a README change does not start a scan');
    console.log('  ok   a file the tool does not read does not start a scan');
  }

  // 3. A watch loop prints a report per run, so it cannot be asked for one JSON document.
  {
    const dir = repo();
    const res = spawnSync(process.execPath, [CLI, 'check', dir, '--offline', '--cache', CACHE, '--watch', '--json'], { cwd: ROOT, encoding: 'utf8' });
    assert.strictEqual(res.status, 2, '--watch --json is a refusal');
    assert.match(res.stderr, /--watch writes a report per run, and --json is one document/);
    console.log('  ok   --watch with --json is a refusal, not a broken stream');
  }

  console.log('watch suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

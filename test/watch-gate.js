'use strict';
// 21.8.0: the warm session. An editor asks about one name per save; paying for the process,
// the data files and the cache every time is what makes a gate feel slow. This drives ten
// edits through one session and holds it to two things: every answer arrives inside the
// budget, and after the first the cache is warm, so no answer waits on a registry.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-watch-'));
const CACHE = path.join(dir, 'cache.json');
const now = Date.now();
const found = (name, latest) => ({ t: now, pinned: true, v: { status: 200, body: { name, latest,
  versions: [latest], created: '2015-01-01T00:00:00Z', maintainers: ['x'], hasProjectUrls: true } } });
fs.writeFileSync(CACHE, JSON.stringify({
  'npm:lodash': found('lodash', '4.18.1'),
  'npm:express': found('express', '5.0.0'),
  'npm:chalk': found('chalk', '5.6.0'),
  'dl:lodash': { t: now, pinned: true, v: { status: 200, body: { weekly: 190000000 } } },
  'dl:express': { t: now, pinned: true, v: { status: 200, body: { weekly: 200000000 } } },
  'dl:chalk': { t: now, pinned: true, v: { status: 200, body: { weekly: 30000000 } } },
  'npm:lodahs': { t: now, pinned: true, v: { status: 404, body: null } },
  'npm:expresss': { t: now, pinned: true, v: { status: 404, body: null } },
  'npm:chalkk': { t: now, pinned: true, v: { status: 404, body: null } }
}));

// The ten edits an editor would make: real names and typos of them, one per save.
const EDITS = ['lodash', 'lodahs', 'express', 'expresss', 'chalk', 'chalkk',
  'lodash', 'express', 'chalk', 'lodahs'];

const child = spawn(process.execPath, [CLI, 'add', '--watch-gate', '--offline', '--cache', CACHE],
  { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] });
let out = '';
const docs = [];
child.stdout.on('data', (chunk) => {
  out += chunk;
  let at;
  while ((at = out.indexOf('\n')) >= 0) {
    const line = out.slice(0, at);
    out = out.slice(at + 1);
    if (line.trim()) docs.push(JSON.parse(line));
  }
});

function next(i) {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (docs.length > i) return resolve(Date.now() - started);
      if (Date.now() - started > 15000) return resolve(-1);
      setTimeout(tick, 5);
    };
    child.stdin.write(EDITS[i] + '\n');
    tick();
  });
}

(async () => {
  const timings = [];
  for (let i = 0; i < EDITS.length; i++) timings.push(await next(i));
  child.stdin.end();
  const code = await new Promise((resolve) => child.on('close', resolve));

  assert.strictEqual(code, 0, 'the session ends cleanly when the input ends');
  assert.strictEqual(docs.length, EDITS.length, 'one document per line of input, got ' + docs.length);
  for (let i = 0; i < docs.length; i++) {
    const doc = docs[i];
    assert.strictEqual(doc.name, EDITS[i], 'the answer is for the name that was asked: ' + EDITS[i]);
    assert.ok(['ok', 'block', 'warn', 'unknown'].includes(doc.verdict), 'and it carries a verdict');
    assert.ok(doc.budget, 'and the budget it worked inside');
    assert.ok(timings[i] >= 0 && timings[i] < 5000, 'answer ' + i + ' arrived inside the budget (' + timings[i] + 'ms)');
    assert.strictEqual(doc.budget.used, 'cache', 'every answer came from the warm cache, not a registry: ' + doc.budget.used);
  }
  assert.strictEqual(docs[1].verdict, 'block', 'a typo is still refused in a warm session');
  assert.strictEqual(docs[0].verdict, 'ok', 'and a real name is still cleared');
  // Warm means the later answers do not pay the cold start: the last ten are all inside it.
  const later = timings.slice(1);
  assert.ok(Math.max(...later) < 5000, 'every answer after the first is inside the budget: ' + later.join(','));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  watch-gate suite passed');
})().catch((err) => { console.error(err); process.exitCode = 1; });

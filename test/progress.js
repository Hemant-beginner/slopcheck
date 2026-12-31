'use strict';
// 15.3.0: resumable scans. A budget that ends a scan leaves the work to be done
// again, which is the wrong incentive for a CI that is always slightly too slow.
// The record beside the cache says which names were judged and which were never
// reached, and --resume finishes the job instead of starting it over.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const NAMES = ['alpha-one', 'bravo-two', 'charlie-three', 'delta-four', 'echo-five',
  'foxtrot-six', 'golf-seven', 'hotel-eight'];

function packument(name) {
  return {
    name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} },
    time: { created: '2015-01-01T00:00:00Z', modified: '2020-01-01T00:00:00Z', '1.0.0': '2020-01-01T00:00:00Z' },
    maintainers: [{ name: 'owner' }]
  };
}

// A registry that answers, slowly. Slow is the point: it is what a budget runs
// out of, and it makes the number of names finished before the deadline small.
function registry(delayMs = 400) {
  const server = http.createServer((req, res) => {
    const parts = req.url.replace(/^\//, '').split('/').map(decodeURIComponent);
    const name = parts[0];
    const reply = () => {
      if (parts.length === 2) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ version: parts[1], dist: {} }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(packument(name)));
    };
    setTimeout(reply, delayMs);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, url: 'http://127.0.0.1:' + server.address().port + '/' }));
  });
}

function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-progress-'));
  const project = path.join(dir, 'project');
  fs.mkdirSync(project, { recursive: true });
  const deps = {};
  for (const name of NAMES) deps[name] = '^1.0.0';
  fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'demo', dependencies: deps }, null, 2));
  return { dir, project, cache: path.join(dir, 'cache.json'), record: path.join(dir, '.slopwright-progress.json') };
}

// The registry lives in this process, so the scan has to run beside it: a
// synchronous child would block the server that is meant to answer it.
function run(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI].concat(args), { cwd: ROOT });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

// The verdict lines, which are what a resumed run has to reproduce.
function verdicts(stdout) {
  return stdout.split('\n')
    .filter((line) => /^\s+(BLOCK|WARN|\?|ok)\s/.test(line))
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .sort();
}

async function main() {
  const { server, url } = await registry();
  try {
    // 1. A budget that runs out leaves a record, and says what is left.
    const one = tree();
    const stopped = await run(['check', one.project, '--registry', 'npm=' + url, '--cache', one.cache,
      // 15.8.0 refuses a scan the estimate says cannot finish; this budget passes
      // that estimate (8 names at the 200 ms default is 1.6 s) and still runs out,
      // because the registry here is slower than the default. That is the case the
      // record exists for.
      '--timeout', '2', '--jobs', '1', '--ci']);
    assert.strictEqual(stopped.status, 2, 'a scan that did not finish is not a pass:\n' + stopped.stdout + stopped.stderr);
    assert.match(stopped.stdout, /not reached within the --timeout budget/,
      'and the names it never reached say so:\n' + stopped.stdout);
    assert.match(stopped.stdout, /progress: \d+ name\(s\) judged, [1-9]\d* never reached: run again with --resume/,
      'the run says what is left and how to continue:\n' + stopped.stdout);
    assert.ok(fs.existsSync(one.record), 'and writes the record beside the cache');

    const record = JSON.parse(fs.readFileSync(one.record, 'utf8'));
    assert.strictEqual(record.root, path.resolve(one.project), 'the record names the tree it belongs to');
    const doneCount = Object.keys(record.done).length;
    assert.ok(doneCount > 0 && doneCount < NAMES.length,
      'some names were judged and some were not: ' + doneCount + ' of ' + NAMES.length);
    assert.strictEqual(record.neverReached.length, NAMES.length - doneCount, 'and the rest are named as never reached');

    // 2. --resume finishes the scan, taking the judged names from the record.
    const resumed = await run(['check', one.project, '--registry', 'npm=' + url, '--cache', one.cache,
      '--resume', '--jobs', '1', '--ci']);
    assert.strictEqual(resumed.status, 0, 'the resumed run finishes clean:\n' + resumed.stdout + resumed.stderr);
    assert.match(resumed.stdout, new RegExp('resuming: ' + doneCount + ' name\\(s\\) already judged, ' +
      (NAMES.length - doneCount) + ' to go'), 'and says what it took from the record:\n' + resumed.stdout);
    assert.ok(!fs.existsSync(one.record), 'a finished scan leaves nothing to resume');

    // 3. The resumed run's verdicts are the uninterrupted run's verdicts.
    const whole = tree();
    const uninterrupted = await run(['check', whole.project, '--registry', 'npm=' + url, '--cache', whole.cache, '--jobs', '1', '--ci']);
    assert.strictEqual(uninterrupted.status, 0, 'the uninterrupted run finishes clean:\n' + uninterrupted.stdout + uninterrupted.stderr);
    assert.deepStrictEqual(verdicts(resumed.stdout), verdicts(uninterrupted.stdout),
      'a resumed scan answers what an uninterrupted one answers');
    assert.strictEqual(verdicts(resumed.stdout).length, NAMES.length, 'every name is judged exactly once: ' +
      verdicts(resumed.stdout).join(' | '));

    // 4. A second resume with nothing to do is not a claim of work done: it says so.
    const again = await run(['check', one.project, '--registry', 'npm=' + url, '--cache', one.cache, '--resume', '--jobs', '1', '--ci']);
    assert.strictEqual(again.status, 0, 'and still finishes clean');
    assert.match(again.stderr, /no progress record .*starts from the beginning/, 'saying there was nothing to resume');

    // 5. A record from another tree is refused rather than applied to this one.
    const other = tree();
    fs.writeFileSync(other.record, JSON.stringify({
      version: 1, root: '/somewhere/else', at: new Date().toISOString(),
      done: { 'npm:alpha-one': { sig: 'npm|alpha-one||^1.0.0', r: { name: 'alpha-one', ecosystem: 'npm', verdict: 'block', rule: 'fake', reason: 'from the wrong tree' } } },
      neverReached: [], complete: false
    }));
    const wrong = await run(['check', other.project, '--registry', 'npm=' + url, '--cache', other.cache, '--resume', '--jobs', '1', '--ci']);
    assert.match(wrong.stderr, /belongs to \/somewhere\/else, not/, 'a record for another tree is named, not used');
    assert.ok(!/from the wrong tree/.test(wrong.stdout), 'and its verdicts are not applied: ' + wrong.stdout);
    assert.strictEqual(wrong.status, 0, 'the run does the work itself:\n' + wrong.stdout + wrong.stderr);

    fs.rmSync(one.dir, { recursive: true, force: true });
    fs.rmSync(whole.dir, { recursive: true, force: true });
    fs.rmSync(other.dir, { recursive: true, force: true });
  } finally {
    server.close();
  }
  console.log('  ok   a scan stopped by the budget resumes to the same verdicts');
  console.log('progress suite passed');
}

main().catch((err) => { console.error(err); process.exit(1); });

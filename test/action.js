'use strict';
// Runs the composite action's own shell block, here, with the environment
// GitHub would give it. This is not GitHub, but it is the script that runs there.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const yaml = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');

// 1. The parts of the YAML the runner depends on.
{
  assert.ok(/^runs:\s*$/m.test(yaml), 'action.yml needs a runs section');
  assert.ok(/using:\s*'composite'/.test(yaml), 'it must be a composite action');
  for (const input of ['path', 'fail-on', 'max-lock', 'sarif-file', 'annotations', 'args',
    'roots', 'config', 'baseline', 'html-file']) {
    assert.ok(new RegExp('^  ' + input + ':', 'm').test(yaml), 'missing input ' + input);
  }
  for (const output of ['blocked', 'warned', 'verdict', 'sarif-file']) {
    assert.ok(new RegExp('^  ' + output + ':', 'm').test(yaml), 'missing output ' + output);
  }
  assert.ok(/shell: bash/.test(yaml), 'every step needs a shell');
  console.log('  ok   action.yml declares its inputs, outputs and shell');
}

// 2. Pull every run block out of the YAML and execute them in order, the way the runner
//    does. Since 10.0.1 the action is two steps: the scan, which carries the exit code, and
//    the report, which runs whatever that code was and sets the outputs. A test that only
//    ran the first step would have missed the outputs being empty in exactly the case a
//    caller needs them, which is what happened on the runner.
function runBlocks() {
  const lines = yaml.split('\n');
  const blocks = [];
  for (let start = 0; start < lines.length; start++) {
    if (!/^\s+run:\s*\|/.test(lines[start])) continue;
    const indent = lines[start].match(/^\s*/)[0].length;
    const body = [];
    for (let i = start + 1; i < lines.length; i++) {
      const line = lines[i];
      if (line.trim() && line.match(/^\s*/)[0].length <= indent) break;
      body.push(line.slice(indent + 2));
    }
    blocks.push(body.join('\n'));
  }
  assert.ok(blocks.length >= 2, 'the action has a scan step and a report step, found ' + blocks.length);
  return blocks;
}

function simulate(env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-action-'));
  const out = path.join(dir, 'outputs.txt');
  const summary = path.join(dir, 'summary.md');
  fs.writeFileSync(out, '');
  fs.writeFileSync(summary, '');
  const steps = [];
  for (const [index, block] of runBlocks().entries()) {
    const script = path.join(dir, 'step-' + index + '.sh');
    fs.writeFileSync(script, block);
    const res = spawnSync('bash', [script], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_ACTION_PATH: ROOT, RUNNER_TEMP: dir, GITHUB_OUTPUT: out,
             GITHUB_STEP_SUMMARY: summary, ...env }
    });
    steps.push(res);
  }
  // The action fails if any step failed; the runner does not stop at the first one here
  // because the report step is `if: always()`.
  const failed = steps.find((res) => res.status !== 0);
  return { res: failed || steps[steps.length - 1], steps, dir, out: fs.readFileSync(out, 'utf8'), summary: fs.readFileSync(summary, 'utf8') };
}

// 3. A project with fake names fails the step and sets the outputs.
{
  const { res, steps, dir, out, summary } = simulate({
    SLOPWRIGHT_PATH: 'fixtures/before', SLOPWRIGHT_FAIL_ON: 'block', SLOPWRIGHT_MAX_LOCK: '400',
    SLOPWRIGHT_SARIF: 'slopwright.sarif', SLOPWRIGHT_ANNOTATIONS: 'true', SLOPWRIGHT_ARGS: '--offline --cache ' + CACHE
  });
  assert.strictEqual(res.status, 1, 'the step must fail on a blocked name, got ' + res.status + '\n' + res.stdout + res.stderr);
  assert.ok(/^blocked=2$/m.test(out), 'blocked output: ' + out);
  assert.ok(/^verdict=block$/m.test(out), 'verdict output: ' + out);
  assert.ok(/^warned=0$/m.test(out), 'warned output: ' + out);
  assert.ok(/^sarif-file=slopwright\.sarif$/m.test(out), 'sarif output: ' + out);
  assert.strictEqual(steps.length, 2, 'both steps ran, even though the scan failed');
  assert.strictEqual(steps[1].status, 0, 'the report step succeeds after a failed scan: ' + steps[1].stderr);
  assert.ok(/## Slopwright/.test(summary), 'the job summary should hold the table');
  assert.ok(/lodahs/.test(summary), 'and name the blocked package');
  const sarif = JSON.parse(fs.readFileSync(path.join(ROOT, 'slopwright.sarif'), 'utf8'));
  assert.strictEqual(sarif.version, '2.1.0');
  fs.rmSync(path.join(ROOT, 'slopwright.sarif'), { force: true });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the action script fails on a fake name and sets its outputs');
}

// 4. A clean project passes, and an empty sarif-file skips the file.
{
  const { res, dir, out, summary } = simulate({
    SLOPWRIGHT_PATH: 'fixtures/clean', SLOPWRIGHT_FAIL_ON: 'block', SLOPWRIGHT_MAX_LOCK: '400',
    SLOPWRIGHT_SARIF: '', SLOPWRIGHT_ANNOTATIONS: 'true', SLOPWRIGHT_ARGS: '--offline --cache ' + CACHE
  });
  assert.strictEqual(res.status, 0, 'a clean project must pass, got ' + res.status + '\n' + res.stdout + res.stderr);
  assert.ok(/^blocked=0$/m.test(out), 'blocked output: ' + out);
  assert.ok(/^verdict=ok$/m.test(out), 'verdict output: ' + out);
  assert.ok(/Every package name/.test(summary), 'the summary should say it is clean: ' + summary);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the action script passes a clean project');
}

// 5. A path that cannot be scanned reports error, not a pass.
{
  const { res, dir, out } = simulate({
    SLOPWRIGHT_PATH: 'no-such-folder', SLOPWRIGHT_FAIL_ON: 'block', SLOPWRIGHT_MAX_LOCK: '400',
    SLOPWRIGHT_SARIF: '', SLOPWRIGHT_ANNOTATIONS: 'true', SLOPWRIGHT_ARGS: '--offline --cache ' + CACHE
  });
  assert.strictEqual(res.status, 2, 'a missing path must exit 2, got ' + res.status);
  assert.ok(/^verdict=error$/m.test(out), 'verdict output should say error: ' + out);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   an unscannable path sets verdict=error');
}

// 6. Several roots in one run: the step covers both and the summary is combined.
{
  const { res, dir, out } = simulate({
    SLOPWRIGHT_PATH: 'fixtures/clean', SLOPWRIGHT_ROOTS: 'fixtures/pins', SLOPWRIGHT_FAIL_ON: 'block',
    SLOPWRIGHT_MAX_LOCK: '400', SLOPWRIGHT_SARIF: '', SLOPWRIGHT_ANNOTATIONS: 'true',
    SLOPWRIGHT_ARGS: '--offline --cache ' + CACHE
  });
  assert.strictEqual(res.status, 1, 'the second root blocks, so the step must fail');
  assert.ok(/^blocked=3$/m.test(out), 'the blocked count should cover both roots: ' + out);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the action scans every root it is given and counts them together');
}

// 7. A config and a baseline are passed through, so a repo can adopt it without
// editing the workflow.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-action-cfg-'));
  const config = path.join(dir, 'cfg.json');
  fs.writeFileSync(config, JSON.stringify({ rules: { 'security-holding': 'warn' } }));
  const baseline = path.join(dir, 'baseline.json');
  fs.writeFileSync(baseline, JSON.stringify({ names: ['npm:reqeusts', 'pypi:reqeusts', 'npm:lodahs'] }));

  const { res, dir: run_, out } = simulate({
    SLOPWRIGHT_PATH: 'fixtures/before', SLOPWRIGHT_CONFIG: config, SLOPWRIGHT_BASELINE: baseline,
    SLOPWRIGHT_FAIL_ON: 'block', SLOPWRIGHT_MAX_LOCK: '400', SLOPWRIGHT_SARIF: '', SLOPWRIGHT_ANNOTATIONS: 'true',
    SLOPWRIGHT_ARGS: '--offline --cache ' + CACHE
  });
  assert.strictEqual(res.status, 0, 'with both accepted the step should pass: ' + res.stdout + res.stderr);
  assert.ok(/^blocked=0$/m.test(out), 'blocked output: ' + out);
  fs.rmSync(run_, { recursive: true, force: true });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the action passes the config and the baseline through');
}

console.log('  action suite passed');

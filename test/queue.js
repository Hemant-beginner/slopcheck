'use strict';
// 26.3.0: the review queue. The reviewer's real question is not what fired but what to do,
// so `review --queue` writes a different document from the report: three columns - must fix,
// accept, ask - and every entry carries the evidence that puts it in that column.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');
const DOC = path.join(ROOT, 'test', 'fixtures', 'queue-document.json');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

const page = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-queue-'));
  const file = path.join(dir, 'review-queue.md');
  const res = run(['review', '--queue', file, '--from', DOC]);
  return { dir, file, res };
};

const columnOf = (text, name) => {
  const sections = text.split(/^## /m).slice(1);
  for (const section of sections) {
    const heading = section.split('\n')[0];
    if (new RegExp('^### `' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '`', 'm').test(section)) {
      return heading.replace(/ \(\d+\)$/, '');
    }
  }
  return null;
};

// 1. A fixture of twenty findings becomes a page with three columns, and nothing is lost or
//    listed twice.
{
  const { dir, file, res } = page();
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  assert.ok(fs.existsSync(file), 'the page is written where it was asked for');
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /^# Review queue$/m);
  assert.match(text, /## Must fix \(\d+\)/);
  assert.match(text, /## Accept \(\d+\)/);
  assert.match(text, /## Ask \(\d+\)/);
  const entries = [...text.matchAll(/^### `([^`]+)`/gm)].map((m) => m[1]);
  assert.strictEqual(entries.length, 20, 'twenty findings, twenty entries:\n' + text);
  assert.strictEqual(new Set(entries).size, 20, 'each finding appears in exactly one column');
  const counts = text.match(/## Must fix \((\d+)\)/)[1] * 1 + text.match(/## Accept \((\d+)\)/)[1] * 1 + text.match(/## Ask \((\d+)\)/)[1] * 1;
  assert.strictEqual(counts, 20, 'the column counts add up to the entries');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   twenty findings become one page, each in exactly one column');
}

// 2. Every entry carries its evidence: the id a reviewer pastes, the rule, why, and where.
{
  const { dir, file } = page();
  const text = fs.readFileSync(file, 'utf8');
  for (const block of text.split(/^### /m).slice(1)) {
    const head = block.split('\n')[0];
    assert.match(head, /`[0-9a-f]{7}`/, 'the finding id is on the heading: ' + head);
    assert.match(head, /·\s+\S+$/, 'the rule id is on the heading: ' + head);
    assert.match(block, /\n- why: \S/, 'and the sentence that says why: ' + head);
    assert.match(block, /\n- where: `[^`]+`/, 'and where it is: ' + head);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   every entry carries its id, its rule, why it fired and where');
}

// 3. The column decides the advice. Must fix says what to change; accept carries the exact
//    waiver somebody would have to write; ask says who to ask.
{
  const { dir, file } = page();
  const text = fs.readFileSync(file, 'utf8');
  const section = (name) => text.split(new RegExp('^## ' + name, 'm'))[1].split(/^## /m)[0];
  const mustFix = section('Must fix');
  assert.match(mustFix, /\n- do: /, 'must fix says what to do');
  assert.ok(!/ignore add/.test(mustFix), 'and never offers to accept a block');
  const accept = section('Accept');
  assert.match(accept, /- accept with: `slopwright ignore add [^`]+ --reason "[^"]+" --until \d{4}-\d{2}-\d{2}`/,
    'accept carries the waiver command with a reason and an end date:\n' + accept);
  const ask = section('Ask');
  assert.match(ask, /\n- ask: /, 'ask says what to ask');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   each column carries the advice its name promises');
}

// 4. The queue is about decisions, so a name that needs none is not in it - and the page
//    says how many were left out rather than staying silent.
{
  const { dir, file } = page();
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(!/`uuid`/.test(text), 'a clean name is not in the queue');
  assert.ok(!/`ggplot2`/.test(text), 'nor is a clean name from another ecosystem');
  assert.match(text, /Not in the queue: \d+ finding\(s\) needed no decision/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   clean names are not queued, and the page says how many were left out');
}

// 5. The same document produces the same page, byte for byte, which is what makes it
//    reviewable in a diff.
{
  const first = page();
  const second = page();
  assert.strictEqual(fs.readFileSync(first.file, 'utf8'), fs.readFileSync(second.file, 'utf8'));
  fs.rmSync(first.dir, { recursive: true, force: true });
  fs.rmSync(second.dir, { recursive: true, force: true });
  console.log('  ok   the same document writes the same page, byte for byte');
}

// 6. A document that is not a check document is refused with a sentence, not written as an
//    empty page that looks like good news.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-queue-'));
  const bogus = path.join(dir, 'not-a-check.json');
  fs.writeFileSync(bogus, JSON.stringify({ hello: 'world' }));
  const res = run(['review', '--queue', path.join(dir, 'q.md'), '--from', bogus]);
  assert.strictEqual(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stderr, /is not a check document: it has no packages/);
  assert.ok(!fs.existsSync(path.join(dir, 'q.md')), 'and no page is written');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a document that is not a check document is refused, not emptied');
}

// 7. On a real tree the queue comes from the scan, and a name the policy already accepted is
//    counted rather than queued again.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-queue-tree-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'q', version: '1.0.0', dependencies: { expresss: '^4.0.0', lodahs: '^4.0.0' },
  }));
  fs.writeFileSync(path.join(dir, '.slopwrightrc.json'), JSON.stringify({ ignore: [{ name: 'lodahs', reason: 'audited by hand' }] }, null, 2));
  const file = path.join(dir, 'queue.md');
  const res = run(['review', dir, '--queue', file, '--offline', '--cache', CACHE]);
  assert.strictEqual(res.status, 0, res.stdout + res.stderr);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /`expresss`/, 'the blocked name is queued');
  assert.ok(!/`lodahs`/.test(text), 'the accepted one is not queued again');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a real scan feeds the queue, and an accepted name is counted, not queued');
}

console.log('queue suite passed');

'use strict';
// 22.3.0: end of life. A shipped, dated table of runtime end-of-life dates, and a reader that
// finds the floor a manifest asks for. The point of the table is that a person can check it:
// every date carries the page it came from and the day it was read, and a branch whose date
// nobody has published carries null rather than a guess.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const runtimes = require('../src/runtimes.js');
const { floors, floorOf } = require('../src/runtime-floors.js');

const table = runtimes.table();

// 1. Every date carries its source, and every source is a page, not a name.
{
  let dates = 0;
  for (const [key, entry] of Object.entries(table.runtimes)) {
    assert.ok(entry.name, key + ' has a name');
    assert.match(entry.source, /^https:\/\//, key + ' carries a source page: ' + entry.source);
    assert.match(entry.checked, /^\d{4}-\d{2}-\d{2}$/, key + ' says when the page was read');
    for (const row of entry.cycles) {
      const source = row.source || entry.source;
      assert.match(source, /^https:\/\//, key + ' ' + row.cycle + ' has a source: ' + source);
      if (row.eol == null) continue;
      assert.match(row.eol, /^\d{4}-\d{2}(-\d{2})?$/, key + ' ' + row.cycle + ' date shape: ' + row.eol);
      dates++;
    }
  }
  assert.ok(dates > 40, 'the table carries the dates, not just the shape: ' + dates);
  console.log('  ok   every date in the table carries the page it came from');
}

// 2. One fixture per runtime, past and current. The past one is past, the current one is not.
{
  const cases = [
    ['node', '18.17.0', '22.1.0'],
    ['python', '3.9', '3.12'],
    ['php', '7.4.33', '8.4.1'],
    ['ruby', '3.1.2', '3.3.0'],
    ['go', '1.21.0', '1.27.0']
  ];
  for (const [runtime, old, current] of cases) {
    assert.strictEqual(runtimes.past(runtime, old), true, runtime + ' ' + old + ' is past its date');
    assert.strictEqual(runtimes.past(runtime, current), false, runtime + ' ' + current + ' is still supported');
    const said = runtimes.sentence(runtime, old);
    assert.ok(said && said.includes('end of life'), runtime + ' has a sentence: ' + said);
    // The sentence names the page a person would open, which for Node is the release page
    // rather than the raw schedule the dates are read from.
    const entry = table.runtimes[runtime];
    const host = (entry.page || entry.source).replace(/^https?:\/\//, '').split('/')[0];
    assert.ok(said.includes(host), 'the sentence names where the date came from: ' + said);
    assert.ok(said.includes(table.runtimes[runtime].checked), 'and when it was read: ' + said);
  }
  console.log('  ok   each runtime reports the past floor and stays quiet about the current one');
}

// 3. The branch is read in the shape that runtime uses: a whole major for Node, major.minor
//    for the rest. A version that cannot be read makes no claim at all.
{
  assert.strictEqual(runtimes.cycleOf('node', 'v20.11.1'), '20');
  assert.strictEqual(runtimes.cycleOf('python', '3.9.18'), '3.9');
  assert.strictEqual(runtimes.cycleOf('php', '8.1.2'), '8.1');
  assert.strictEqual(runtimes.cycleOf('ruby', '3.2.1'), '3.2');
  assert.strictEqual(runtimes.cycleOf('go', '1.22'), '1.22');
  assert.strictEqual(runtimes.eolOf('node', 'not-a-version'), null);
  assert.strictEqual(runtimes.eolOf('perl', '5.36'), null, 'a runtime the table does not carry is silent');
  assert.strictEqual(runtimes.past('node', '99.0.0'), false, 'a branch the table does not carry is silent');
  assert.strictEqual(runtimes.eolOf('ruby', '3.4.0'), null, 'a branch with no published date makes no claim');
  console.log('  ok   the branch is read per runtime, and an unknown branch makes no claim');
}

// 4. A month with no day is a scheduled date, and it is read as the end of that month: the
//    one error worth designing against is calling a runtime dead a day early.
{
  const at = (iso) => new Date(iso + 'T00:00:00Z');
  assert.strictEqual(runtimes.past('python', '3.11', at('2027-10-01')), false, 'not dead on the first of the month');
  assert.strictEqual(runtimes.past('python', '3.11', at('2027-10-31')), false, 'not dead on the last day either');
  assert.strictEqual(runtimes.past('python', '3.11', at('2027-11-01')), true, 'dead the day after');
  console.log('  ok   a month-only date is read as the end of that month');
}

// 5. The floor each manifest shape declares, and the runtime it names.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-eol-'));
  const write = (name, body) => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write('package.json', JSON.stringify({ name: 'a', engines: { node: '>=18' } }, null, 2));
  write('pyproject.toml', '[project]\nname = "a"\nrequires-python = ">=3.9"\n');
  write('composer.json', JSON.stringify({ require: { php: '>=7.4', 'monolog/monolog': '^2' } }, null, 2));
  write('Gemfile', 'source "https://rubygems.org"\nruby "~> 3.1"\n');
  write('go.mod', 'module example.com/a\n\ngo 1.21\n');
  const found = floors(dir);
  const byRuntime = Object.fromEntries(found.map((f) => [f.runtime, f]));
  assert.deepStrictEqual(found.map((f) => f.runtime).sort(), ['go', 'node', 'php', 'python', 'ruby'],
    'one entry per manifest that declares a floor: ' + JSON.stringify(found));
  assert.strictEqual(byRuntime.node.floor, '18');
  assert.strictEqual(byRuntime.python.floor, '3.9');
  assert.strictEqual(byRuntime.php.floor, '7.4');
  assert.strictEqual(byRuntime.ruby.floor, '3.1');
  assert.strictEqual(byRuntime.go.floor, '1.21');
  assert.strictEqual(byRuntime.node.file, 'package.json');
  assert.ok(byRuntime.pyproject === undefined);
  assert.strictEqual(byRuntime.python.line, 3, 'the line the claim is on: ' + byRuntime.python.line);
  assert.strictEqual(runtimes.past('node', byRuntime.node.floor), true, 'and the fixture floor is past its date');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   every manifest shape gives up its floor, and the floor is the runtime it names');
}

// 6. A manifest with no runtime claim says nothing, and a range is read as its floor.
{
  assert.strictEqual(floorOf('^20.10.0'), '20.10.0');
  assert.strictEqual(floorOf('~> 3.1'), '3.1');
  assert.strictEqual(floorOf('>=3.9,<4'), '3.9');
  assert.strictEqual(floorOf('workspace:*'), null);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-eol2-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'a', engines: { npm: '>=9' } }));
  assert.deepStrictEqual(floors(dir), [], 'an engines block with no runtime in it claims nothing');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   a manifest that names no runtime makes no claim');
}

console.log('  end-of-life suite passed');

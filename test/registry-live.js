'use strict';
// 25.0.0: the live half of the block proof. The command is run against the real endpoints and
// the answers are recorded beside what was expected, so a later run can be compared with this
// one. Offline by default; run it with `SLOPWRIGHT_LIVE=1 node test/registry-live.js`.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const RECORD = path.join(ROOT, 'fixtures', 'registry-live.json');

async function main() {
  if (process.env.SLOPWRIGHT_LIVE !== '1') {
    console.log('registry-live suite skipped (set SLOPWRIGHT_LIVE=1 to run it)');
    return;
  }
  const out = [];
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  process.exitCode = 0;
  const { main: cli } = require('../src/cli.js');
  let status = 0;
  try {
    await cli(['registry']);
    status = process.exitCode || 0;
  } finally {
    process.stdout.write = write;
    process.exitCode = 0;
  }
  const text = out.join('');
  // Every ecosystem is named, and the answer beside it is one the status table knows.
  const rows = text.split('\n').filter((line) => /^\s{2}\S+\s+https?:\/\//.test(line));
  assert.ok(rows.length >= 15, 'every ecosystem is reported: ' + text);
  for (const row of rows) {
    assert.match(row, /HTTP \d{3}|no answer/, 'each row carries the answer: ' + row);
    assert.ok(/understood: (found|not on this registry|nothing)/.test(row), 'and what was understood: ' + row);
  }
  assert.ok(/would do: /.test(text), 'and what the tool would do with it');

  const record = {
    recorded: new Date().toISOString().slice(0, 10),
    note: 'The real answers from a live run of `slopwright registry`, kept so a later run can be compared with them.',
    rows: rows.map((line) => line.trim())
  };
  if (process.env.SLOPWRIGHT_RECORD === '1') fs.writeFileSync(RECORD, JSON.stringify(record, null, 2) + '\n');
  assert.ok(status === 0 || status === 2, 'the command exits 0 or 2, never a crash: ' + status);
  console.log('registry-live suite passed: ' + rows.length + ' endpoints answered');
}

main().catch((err) => { console.error(err); process.exit(1); });

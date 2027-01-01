'use strict';
// 10.0.0: the contract, checked rather than claimed. Every command that writes JSON writes
// it against a schema in schema/, and this runs each of them and validates the document it
// produced. A schema nobody checks against real output is a document about an intention.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { validate } = require('./schema.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const CACHE = path.join(ROOT, 'test', 'fixtures', 'cache.json');

function load(name) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', name), 'utf8'));
}

// Each entry is a command, the flags that make it print a document, and the schema that
// document must match. The commands that need a file are given one made here, so the check
// runs on any machine with no network and no fixture from outside.
function cases() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-contract-'));
  const report = path.join(dir, 'check.json');
  const history = path.join(dir, 'history.jsonl');
  const offline = ['--offline', '--cache', CACHE];
  const checked = spawnSync(process.execPath, [CLI, 'check', 'fixtures/before'].concat(offline).concat(['--json-file', report, '--history', history]),
    { cwd: ROOT, encoding: 'utf8' });
  const made = checked.status !== 2 && fs.existsSync(report);
  return {
    dir,
    list: [
      { name: 'check', args: ['check', 'fixtures/before'].concat(offline).concat(['--json']), schema: 'check.schema.json' },
      { name: 'explain', args: ['explain', 'lodahs'].concat(offline).concat(['--json']), schema: 'explain.schema.json' },
      { name: 'audit', args: ['audit', 'fixtures/lockfile-dirty'].concat(offline).concat(['--json']), schema: 'audit.schema.json' },
      { name: 'history', args: made ? ['history', '--history', history, '--json'] : null, schema: 'history.schema.json' },
      { name: 'merge', args: made ? ['report', '--merge', report, '--json'] : null, schema: 'merge.schema.json' },
      { name: 'policy lint', args: ['policy', 'lint', 'fixtures/clean'].concat(offline).concat(['--json']), schema: null },
      { name: 'rules', args: ['check', 'fixtures/clean'].concat(offline).concat(['--rules-json']), schema: 'rules.schema.json' },
      { name: 'add', args: ['add', 'npm', 'lodahs'].concat(offline).concat(['--json']), schema: 'add.schema.json' },
      { name: 'review', args: ['review', 'fixtures/before'].concat(offline).concat(['--json']), schema: null },
      { name: 'policy init', args: ['policy', 'init', path.join(dir, 'repo')].concat(['--json']), schema: 'policy-init.schema.json' }
    ]
  };
}

function runAll() {
  const made = cases();
  fs.mkdirSync(path.join(made.dir, 'repo'), { recursive: true });
  fs.writeFileSync(path.join(made.dir, 'repo', 'package.json'), JSON.stringify({ name: 'r', version: '1.0.0', dependencies: {} }));
  const results = [];
  for (const entry of made.list) {
    if (!entry.args) {
      results.push({ name: entry.name, schema: entry.schema, status: 'skipped', errors: ['the document it needs could not be made'] });
      continue;
    }
    const res = spawnSync(process.execPath, [CLI].concat(entry.args), { cwd: ROOT, encoding: 'utf8' });
    let doc;
    try { doc = JSON.parse(res.stdout); } catch (err) {
      results.push({ name: entry.name, schema: entry.schema, status: 'fail', errors: ['printed no JSON (' + (res.stderr || '').slice(0, 200).trim() + ')'] });
      continue;
    }
    if (!entry.schema) {
      // A command with no schema file still has to print a document with a version in it.
      const ok = Number.isInteger(doc.schemaVersion);
      results.push({ name: entry.name, schema: null, status: ok ? 'ok' : 'fail', errors: ok ? [] : ['no schemaVersion in the document'] });
      continue;
    }
    const errors = validate(load(entry.schema), doc);
    results.push({ name: entry.name, schema: entry.schema, status: errors.length ? 'fail' : 'ok', errors });
  }
  fs.rmSync(made.dir, { recursive: true, force: true });
  return results;
}

// The documents this reader must accept: one per schema version, checked in. A reader that
// only reads what today's writer writes is a reader nobody can upgrade into.
function reader() {
  const dir = path.join(ROOT, 'fixtures', 'contract');
  const files = fs.readdirSync(dir).filter((f) => /^schema-\d+\.json$/.test(f)).sort();
  return files.map((file) => ({ file: 'fixtures/contract/' + file, doc: JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) }));
}

module.exports = { runAll, reader, load };

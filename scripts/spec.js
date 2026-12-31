#!/usr/bin/env node
'use strict';
// 19.1.0: the written specification, generated from the things it describes.
//
// A specification written by hand drifts: the contract page in this repository said schema
// 6 for four majors after the tool started writing 10. This script writes the spec from the
// schemas, the help text and the rule catalogue, so the number, the documents, the commands
// and the rule ids in it are the ones the tool actually has. It never names a source file:
// the spec describes the contract, not the code that implements it.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'SPEC.md');
const SCHEMA_DIR = path.join(ROOT, 'schema');

const EXIT_CODES = [
  [0, 'Every name that was checked is real, and no range was impossible. Nothing to do.'],
  [1, 'At least one finding at the level the caller asked to fail on. By default that is a blocked name.'],
  [2, 'Something could not be checked, or the command could not run. 2 is never "clean" and never "broken": it means the tool does not know.']
];

function schemaVersion() {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'cli.js'), 'utf8');
  const match = /const SCHEMA_VERSION = (\d+);/.exec(source);
  return match ? Number(match[1]) : null;
}

function toolVersion() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
}

function commands() {
  const help = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'slopwright.js'), '--help'], { encoding: 'utf8' }).stdout;
  const names = new Set();
  for (const line of help.split('\n')) {
    const match = /^\s+slopwright\s+([a-z][a-z-]*)/.exec(line);
    if (!match) continue;
    const name = match[1];
    if (name.startsWith('-')) continue;
    names.add(name);
  }
  return [...names].sort();
}

function schemaDocs() {
  const files = fs.readdirSync(SCHEMA_DIR).filter((f) => f.endsWith('.json')).sort();
  return files.map((file) => {
    const doc = JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, file), 'utf8'));
    const properties = Object.keys(doc.properties || {}).sort().map((name) => {
      const schema = doc.properties[name] || {};
      const type = Array.isArray(schema.type) ? schema.type.join(' or ') : (schema.type || 'any');
      const described = schema.description || '';
      return { name, type, described };
    });
    return {
      file,
      title: doc.title || file.replace(/\.schema\.json$/, ''),
      described: doc.description || '',
      required: Array.isArray(doc.required) ? doc.required.slice().sort() : [],
      properties
    };
  });
}

function rules() {
  const { catalogue } = require('../src/rules.js');
  return catalogue().map((rule) => ({ id: rule.id, sentence: rule.sentence, severity: rule.severity || null }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

function build() {
  const version = toolVersion();
  const schema = schemaVersion();
  const docs = schemaDocs();
  const lines = [];
  lines.push('# The specification');
  lines.push('');
  lines.push('This file is generated. It describes the documents this tool writes, the exit codes');
  lines.push('it uses and the rule ids it can report, and it is written so that another');
  lines.push('implementation could be built from it without reading this one.');
  lines.push('');
  lines.push('Tool version: ' + version + '. Document schema version: ' + schema + '.');
  lines.push('');
  lines.push('## Exit codes');
  lines.push('');
  lines.push('| Code | Meaning |');
  lines.push('| --- | --- |');
  for (const [code, meaning] of EXIT_CODES) lines.push('| `' + code + '` | ' + meaning + ' |');
  lines.push('');
  lines.push('## Documents');
  lines.push('');
  lines.push('Every document carries `schemaVersion`, and a reader must refuse a document whose');
  lines.push('version it does not know rather than guess at it.');
  lines.push('');
  for (const doc of docs) {
    lines.push('### ' + doc.title + ' (`' + doc.file + '`)');
    lines.push('');
    if (doc.described) { lines.push(doc.described); lines.push(''); }
    if (doc.required.length) { lines.push('Required: ' + doc.required.map((name) => '`' + name + '`').join(', ') + '.'); lines.push(''); }
    lines.push('| Field | Type | Meaning |');
    lines.push('| --- | --- | --- |');
    for (const property of doc.properties) {
      lines.push('| `' + property.name + '` | ' + property.type + ' | ' + (property.described || '') + ' |');
    }
    lines.push('');
  }
  lines.push('## Commands');
  lines.push('');
  lines.push('Every command reads a project, writes to standard output, and exits with one of the');
  lines.push('codes above. A command that writes a document to a file says which file.');
  lines.push('');
  for (const name of commands()) lines.push('- `' + name + '`');
  lines.push('');
  lines.push('## Rule ids');
  lines.push('');
  lines.push('A rule id is permanent. A policy, a baseline and a waiver all refer to one, so an id');
  lines.push('is never reused for a different rule.');
  lines.push('');
  lines.push('| Rule id | Severity | What it means |');
  lines.push('| --- | --- | --- |');
  for (const rule of rules()) lines.push('| `' + rule.id + '` | ' + (rule.severity || '') + ' | ' + rule.sentence + ' |');
  lines.push('');
  return lines.join('\n');
}

if (require.main === module) {
  fs.writeFileSync(OUT, build());
  process.stdout.write('wrote ' + path.relative(ROOT, OUT) + '\n');
}

module.exports = { build, commands, schemaDocs, rules, EXIT_CODES, OUT };

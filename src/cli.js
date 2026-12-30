#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { extract } = require('./extract.js');
const { Registries, Cache } = require('./registry.js');
const { judgeNpm, judgePypi } = require('./rules.js');
const { printReport, renderMarkdown } = require('./report.js');

const VERSION = require('../package.json').version;

function loadData() {
  const dir = path.join(__dirname, '..', 'data');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const npm = read('top-npm.json');
  const pypi = read('top-pypi.json');
  return {
    npmPopular: npm.packages,
    npmTop: new Set(npm.packages.map((p) => p.name)),
    pypiPopular: pypi.names.map((name, i) => ({ name, weekly: 0, rank: i })),
    pypiTop: new Set(pypi.names.map((n) => n.toLowerCase().replace(/[._-]+/g, '-'))),
    generated: { npm: npm.generated, pypi: pypi.generated }
  };
}

function parseArgs(argv) {
  const flags = { json: false, offline: false, refresh: false, ci: false, color: null, fix: false,
                  cache: null, failOn: 'block', summary: false };
  const rest = [];
  for (const arg of argv) {
    if (arg === '--json') flags.json = true;
    else if (arg === '--offline') flags.offline = true;
    else if (arg === '--refresh') flags.refresh = true;
    else if (arg === '--ci') flags.ci = true;
    else if (arg === '--fix') flags.fix = true;
    else if (arg === '--summary') flags.summary = true;
    else if (arg.startsWith('--cache=')) flags.cache = arg.slice(8);
    else if (arg === '--cache') { flags.cachePending = true; }
    else if (flags.cachePending) { flags.cache = arg; flags.cachePending = false; }
    else if (arg.startsWith('--fail-on=')) flags.failOn = arg.slice(10);
    else if (arg === '--fail-on') { flags.failOnPending = true; }
    else if (flags.failOnPending) { flags.failOn = arg; flags.failOnPending = false; }
    else if (arg === '--no-color') flags.color = false;
    else if (arg === '--color') flags.color = true;
    else if (arg === '--help' || arg === '-h') flags.help = true;
    else if (arg === '--version' || arg === '-v') flags.version = true;
    else rest.push(arg);
  }
  return { flags, rest };
}

function help() {
  return [
    'slopcheck ' + VERSION + ' - catch package names that do not exist',
    '',
    'USAGE',
    '  slopcheck check [path]         scan a project (default: .)',
    '  slopcheck guard -- <command>   scan first, run the command only if clean',
    '  slopcheck --version | --help',
    '',
    'OPTIONS',
    '  --json             machine readable output',
    '  --summary          markdown table (for a pull request comment)',
    '  --fix              rewrite blocked names to the package they probably meant',
    '  --offline          use only the local cache (demos, CI without network)',
    '  --refresh          ignore the cache and ask the registries again',
    '  --cache <path>     cache file (default ./.slopcheck-cache.json)',
    '  --fail-on <level>  block (default) or warn',
    '  --ci               plain output, no colour',
    '',
    'EXIT CODES',
    '  0  every package is real',
    '  1  something is blocked (or warned, with --fail-on warn)',
    '  2  the path could not be scanned, or some names could not be checked',
    '',
    'EXAMPLES',
    '  slopcheck check .',
    '  slopcheck check . --fix',
    '  slopcheck check . --json --offline',
    '  slopcheck guard -- npm install',
    '  slopcheck guard -- pip install -r requirements.txt'
  ].join('\n');
}

async function check(rootArg, flags) {
  const root = path.resolve(rootArg || '.');
  if (!fs.existsSync(root)) {
    process.stderr.write('slopcheck: no such path: ' + root + '\n');
    return 2;
  }
  const data = loadData();
  const scan = extract(root);
  if (!scan.filesScanned) {
    // Never let an empty scan look like a pass.
    process.stderr.write('slopcheck: nothing to scan in ' + root + '\n' +
      '  looked for package.json, requirements*.txt, *.js/.ts and *.py\n');
    return 2;
  }
  const cache = new Cache(flags.cache ? path.resolve(flags.cache) : path.join(process.cwd(), '.slopcheck-cache.json'));
  const registries = new Registries({ cache, offline: flags.offline, refresh: flags.refresh });

  const results = [];
  let downloadLookups = 0;
  for (const pkg of scan.packages) {
    let info;
    if (pkg.ecosystem === 'npm') {
      info = await registries.npm(pkg.name);
      const known = data.npmTop.has(pkg.name);
      if (info && info.status === 200 && !known && downloadLookups < 60) {
        downloadLookups++;
        const dl = await registries.npmDownloads(pkg.name);
        if (dl && dl.status === 200) info.downloads = dl.body;
      }
      const verdict = judgeNpm(pkg.name, info, { popular: data.npmPopular, topNames: data.npmTop });
      results.push({ ...pkg, ...verdict });
    } else {
      info = await registries.pypi(pkg.name);
      const verdict = judgePypi(pkg.name, info, { popular: data.pypiPopular, topNames: data.pypiTop });
      results.push({ ...pkg, ...verdict });
    }
  }
  cache.save();

  if (flags.fix) {
    const changed = applyFixes(results);
    if (changed) return check(rootArg, { ...flags, fix: false });
  }

  const order = { block: 0, warn: 1, unknown: 2, ok: 3 };
  results.sort((a, b) => order[a.verdict] - order[b.verdict] || a.name.localeCompare(b.name));
  const summary = {
    blocked: results.filter((r) => r.verdict === 'block').length,
    warned: results.filter((r) => r.verdict === 'warn').length,
    ok: results.filter((r) => r.verdict === 'ok').length,
    unknown: results.filter((r) => r.verdict === 'unknown').length,
    scanned: scan.filesScanned,
    networkCalls: registries.networkCalls
  };

  if (flags.summary) {
    process.stdout.write(renderMarkdown({ results, summary }));
  } else if (flags.json) {
    const out = {
      version: VERSION,
      root,
      filesScanned: scan.filesScanned,
      summary,
      packages: results.map((r) => ({
        name: r.name,
        ecosystem: r.ecosystem,
        verdict: r.verdict,
        reason: r.reason,
        occurrences: (r.occurrences || []).map((o) => ({
          file: path.relative(root, o.file) || path.basename(o.file),
          line: o.line
        }))
      }))
    };
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
  } else {
    const colour = flags.color !== null ? flags.color : (!flags.ci && process.stdout.isTTY && !process.env.NO_COLOR);
    printReport({ root, results, summary, colour });
  }
  if (flags.failOn === 'warn') return summary.blocked + summary.warned > 0 ? 1 : 0;
  if (summary.blocked > 0) return 1;
  // Nothing blocked, but some names were never verified: the scan is incomplete.
  if (summary.unknown > 0) return 2;
  return 0;
}

// Rewrites the recorded lines in place. Only names with a suggestion are touched.
function applyFixes(results) {
  const fixes = results.filter((r) => r.verdict === 'block' && r.near && r.near.name);
  if (!fixes.length) return 0;
  const touched = new Map();
  for (const fix of fixes) {
    for (const occ of fix.occurrences || []) {
      let text;
      try { text = fs.readFileSync(occ.file, 'utf8'); } catch (e) { continue; }
      const before = text;
      const escaped = fix.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      text = text.replace(new RegExp('(^|[^A-Za-z0-9._/-])' + escaped + '(?=$|[^A-Za-z0-9._/-])', 'g'), '$1' + fix.near.name);
      if (text !== before) {
        if (/requirements.*\.txt$/i.test(occ.file)) {
          const seen = new Set();
          text = text.split(/\r?\n/).filter((line) => {
            const key = line.trim();
            if (!key || key.startsWith('#')) return true;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          }).join('\n');
        }
        fs.writeFileSync(occ.file, text);
        touched.set(occ.file, (touched.get(occ.file) || 0) + 1);
      }
    }
    process.stdout.write('  fixed  ' + fix.name + ' -> ' + fix.near.name + '\n');
  }
  process.stdout.write('  ' + touched.size + ' file(s) rewritten\n\n');
  return touched.size;
}

function guard(argv) {
  const sep = argv.indexOf('--');
  const command = sep >= 0 ? argv.slice(sep + 1) : argv;
  if (!command.length) {
    process.stderr.write('slopcheck guard: give a command after --\n');
    return 2;
  }
  return check('.', { json: false, offline: false, refresh: false, ci: false, color: null, fix: false, cache: null, failOn: 'block' }).then((code) => {
    if (code !== 0) {
      process.stderr.write('slopcheck: install blocked, nothing was run\n');
      return code;
    }
    const res = spawnSync(command[0], command.slice(1), { stdio: 'inherit', shell: process.platform === 'win32' });
    return res.status === null ? 1 : res.status;
  });
}

async function main(argv) {
  const { flags, rest } = parseArgs(argv);
  if (flags.help || (!rest.length && !flags.version)) { process.stdout.write(help() + '\n'); return; }
  if (flags.version) { process.stdout.write(VERSION + '\n'); return; }
  const command = rest[0];
  if (command === 'check') process.exitCode = await check(rest[1], flags);
  else if (command === 'guard') process.exitCode = await guard(argv.slice(argv.indexOf('guard') + 1));
  else {
    process.stderr.write('slopcheck: unknown command "' + command + '"\n\n' + help() + '\n');
    process.exitCode = 2;
  }
}

module.exports = { main, check, parseArgs };

if (require.main === module) main(process.argv.slice(2));

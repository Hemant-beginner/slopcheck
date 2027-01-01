'use strict';
// 21.2.0: the PATH shims. A gate a person has to remember to type is a gate nobody uses,
// so the three scripts in bin/shims sit on PATH ahead of npm, pip and cargo, judge the
// names an install would add, and only then hand the same command line to the real one.
// They are shipped as files rather than generated here: a shim that is printed from a
// template is a shim nobody can read in the repository.
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'bin', 'shims');
const NAMES = ['npm', 'pip', 'cargo'];
const FILES = NAMES.concat(['shim']);

function read(name) {
  return fs.readFileSync(path.join(DIR, name), 'utf8');
}

function describe() {
  return [
    '  the shims: npm, pip and cargo',
    '',
    '  Each one sits on PATH ahead of the real package manager. When the command would add',
    '  a name, the shim asks the gate about that name first: a refusal exits 1 and nothing',
    '  is installed, and a gate that cannot answer exits 2 rather than letting the install',
    '  through. Anything that is not an install goes straight to the real package manager.',
    '',
    '  Install them with:  slopwright shims --install ~/.slopwright/bin',
    '  then put that directory first on PATH. Removing the shim is removing the directory.',
    ''
  ].join('\n');
}

function install(dir) {
  const out = [];
  fs.mkdirSync(dir, { recursive: true });
  for (const name of FILES) {
    const target = path.join(dir, name);
    fs.writeFileSync(target, read(name));
    fs.chmodSync(target, 0o755);
    out.push(target);
  }
  return out;
}

function command(what, flags) {
  if (flags.install) {
    const dir = path.resolve(flags.install);
    let written;
    try { written = install(dir); }
    catch (err) { process.stderr.write('slopwright: could not write the shims to ' + dir + ' (' + (err.code || err.message) + ')\n'); return 2; }
    process.stdout.write('\n  wrote ' + written.length + ' file(s) to ' + dir + '\n\n');
    process.stdout.write('  put them in front of your package manager:\n\n');
    process.stdout.write('    export PATH="' + dir + ':$PATH"\n\n');
    process.stdout.write('  then `npm install`, `pip install` and `cargo add` judge the name before they\n' +
      '  install it. `slopwright shims --install` again after an upgrade: the scripts change\n' +
      '  when the gate does.\n\n');
    return 0;
  }
  const wanted = what || 'list';
  if (wanted === 'list') {
    process.stdout.write(describe());
    return 0;
  }
  if (!FILES.includes(wanted)) {
    process.stderr.write('slopwright shims: choose one of ' + FILES.join(', ') + '\n');
    return 2;
  }
  process.stdout.write(read(wanted));
  return 0;
}

module.exports = { command, install, describe, NAMES, FILES, DIR };

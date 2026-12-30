#!/usr/bin/env node
'use strict';
// 13.0.0: the twenty golden pages. They are the corpus's most-depended names, topped
// up with the fixtures' most-depended names because the corpus itself names fifteen
// distinct packages. Each page is rendered by the tool, so regenerating them is
// `node scripts/golden-pages.js` and nothing here invents a line.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'test', 'fixtures', 'pages');

const NAMES = [
  ['next', 'npm'], ['react', 'npm'], ['react-dom', 'npm'], ['swr', 'npm'], ['zod', 'npm'],
  ['typescript', 'npm'], ['jest', 'npm'], ['eslint', 'npm'], ['prettier', 'npm'],
  ['Django', 'pypi'], ['djangorestframework', 'pypi'], ['psycopg2-binary', 'pypi'],
  ['gunicorn', 'pypi'], ['celery', 'pypi'], ['redis', 'pypi'],
  ['express', 'npm'], ['lodash', 'npm'], ['chalk', 'npm'], ['uuid', 'npm'], ['commander', 'npm']
];

fs.mkdirSync(OUT, { recursive: true });
for (const [name, ecosystem] of NAMES) {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'slopwright.js'), 'explain',
    '--family', name, '--registry', ecosystem, '--offline'], { cwd: ROOT, encoding: 'utf8' });
  if (res.status !== 0 && res.status !== 2) {
    process.stderr.write('golden-pages: ' + name + ' failed: ' + res.stderr + '\n');
    process.exit(1);
  }
  fs.writeFileSync(path.join(OUT, name.toLowerCase() + '.md'), res.stdout);
  process.stdout.write('wrote ' + name.toLowerCase() + '.md\n');
}

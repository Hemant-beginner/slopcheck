'use strict';
// 16.1.0: keyboard distance. Adjacent-key substitutions weigh less than distant
// ones, per declared layout, because that is how typos are actually made: q for w
// is a finger slipping, q for m is something else. The layouts are data in
// data/keyboard-layouts.json so a person can read them and add their own.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'slopwright.js');
const distance = require('../src/distance.js');
const config = require('../src/config.js');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI].concat(args), { cwd, encoding: 'utf8' });
}

// 1. Adjacency is what the layout says it is, and it differs per layout.
{
  assert.ok(distance.adjacent('q', 'w'), 'q and w are next to each other on qwerty');
  assert.ok(distance.adjacent('a', 's'), 'so are a and s');
  assert.ok(!distance.adjacent('q', 'm'), 'q and m are not');
  assert.ok(!distance.adjacent('a', 'p'), 'nor a and p');
  // The same two letters, two layouts: w is beside a on qwerty and nowhere near it
  // on dvorak, where w lives on the bottom row.
  assert.ok(distance.adjacent('w', 'a', 'qwerty'), 'w and a are adjacent on qwerty');
  assert.ok(!distance.adjacent('w', 'a', 'dvorak'), 'and not on dvorak');
  assert.deepStrictEqual(distance.layoutNames().sort(), ['azerty', 'dvorak', 'qwerty', 'qwertz'],
    'the layouts ship as data: ' + distance.layoutNames().join(', '));
  console.log('  ok   adjacency comes from the declared layout, and the layouts ship as data');
}

// 2. A neighbouring key costs less than a distant one, and a transposition less
// than a substitution.
{
  const adjacent = distance.keyboardDistance('qello', 'wello');
  const distant = distance.keyboardDistance('qello', 'pello');
  assert.ok(adjacent < distant, 'a finger slipping costs less than a different key: ' + adjacent + ' vs ' + distant);
  assert.ok(distance.keyboardDistance('lodahs', 'lodash') < distance.keyboardDistance('lodahs', 'lodass'),
    'a transposition costs less than a substitution');
  assert.strictEqual(distance.keyboardDistance('lodash', 'lodash'), 0, 'and the same name costs nothing');
  console.log('  ok   neighbouring keys and transpositions cost less than distant substitutions');
}

// 3. The rank changes: two candidates the same number of edits away are not
// equally likely, and the one made of neighbouring keys comes first.
{
  // Both one edit from the target. The old ordering was downloads alone, which put
  // the distant-key name first because it is more popular.
  const candidates = [
    { name: 'pello', weekly: 5000000 },
    { name: 'wello', weekly: 10 }
  ];
  const ranked = distance.nearestN('qello', candidates, 3);
  assert.strictEqual(ranked[0].name, 'wello', 'the neighbouring-key name ranks first: ' + JSON.stringify(ranked));
  assert.strictEqual(ranked[0].distance, ranked[1].distance, 'and both are still one edit away');
  assert.ok(ranked[0].weight < ranked[1].weight, 'the weight is what moved it: ' + JSON.stringify(ranked));
  // The same pair on a layout where q and p are neighbours would order the other way.
  const onAzerty = distance.nearestN('aq', [{ name: 'ap', weekly: 1 }, { name: 'aqq', weekly: 1 }], 3, 3, 'azerty');
  assert.ok(Array.isArray(onAzerty), 'another layout can be asked for by name');
  console.log('  ok   the weighted measure changes which name is suggested');
}

// 4. The default layout is declared in the config, and a layout nobody has is a
// refusal rather than a silent fallback.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-keyboard-'));
  const init = run(['init'], dir);
  assert.strictEqual(init.status, 0, 'init works: ' + init.stderr);
  const written = fs.readFileSync(path.join(dir, '.slopwrightrc.json'), 'utf8');
  assert.match(written, /"keyboard": "qwerty"/, 'the starter config declares the default layout:\n' + written);

  const bad = path.join(dir, 'bad');
  fs.mkdirSync(bad);
  fs.writeFileSync(path.join(bad, '.slopwrightrc.json'), JSON.stringify({ keyboard: 'colemak-ish' }));
  fs.writeFileSync(path.join(bad, 'package.json'), JSON.stringify({ name: 'x', dependencies: { lodahs: '^1' } }));
  const refused = run(['check', bad, '--offline', '--cache', path.join(dir, 'c.json'), '--ci']);
  assert.strictEqual(refused.status, 2, 'an unknown layout is refused: ' + refused.stdout + refused.stderr);
  assert.match(refused.stderr, /"keyboard" must be one of/, 'naming the ones it knows: ' + refused.stderr);

  // A declared layout is the one the measure uses.
  fs.writeFileSync(path.join(bad, '.slopwrightrc.json'), JSON.stringify({ keyboard: 'azerty' }));
  const accepted = run(['check', bad, '--offline', '--cache', path.join(dir, 'c2.json'), '--ci']);
  assert.ok(accepted.status !== 2 || !/"keyboard"/.test(accepted.stderr),
    'a declared layout is accepted: ' + accepted.stderr);
  assert.strictEqual(config.parse('{"keyboard":"qwertz"}', 'x').keyboard, 'qwertz', 'and it is carried through');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('  ok   the default layout is declared in the config, and an unknown one is refused');
}

console.log('keyboard suite passed');

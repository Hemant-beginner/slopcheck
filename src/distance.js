'use strict';
const { parseName, comparable, measureOf } = require('./scheme.js');

// Optimal string alignment distance (Damerau-Levenshtein).
// Counts insert, delete, replace and swap of two neighbouring letters as one edit each.
function distance(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 3) return Math.abs(m - n);
  const d = [];
  for (let i = 0; i <= m; i++) { d[i] = [i]; }
  for (let j = 0; j <= n; j++) { d[0][j] = j; }
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[m][n];
}

// 16.1.0: which keys are next to which, per layout. A substitution between
// neighbouring keys is how a typo is actually made - q for w is a finger
// slipping, q for m is something else - so the measure weighs it less. The
// layouts are data, so a person can read them and add their own.
let LAYOUTS = null;

function layouts() {
  if (!LAYOUTS) {
    try { LAYOUTS = require('../data/keyboard-layouts.json').layouts; }
    catch (e) { LAYOUTS = {}; }
  }
  return LAYOUTS;
}

function layoutNames() {
  return Object.keys(layouts());
}

function neighbours(layout = 'qwerty') {
  const spec = layouts()[layout];
  if (!spec) return null;
  const positions = new Map();
  spec.rows.forEach((row, r) => {
    [...row].forEach((key, c) => positions.set(key, { row: r, col: c + (spec.stagger[r] || 0) }));
  });
  const near = new Set();
  for (const [a, pa] of positions) {
    for (const [b, pb] of positions) {
      if (a === b) continue;
      if (Math.abs(pa.row - pb.row) > 1) continue;
      if (Math.abs(pa.col - pb.col) > 1) continue;
      near.add(a + b);
    }
  }
  return near;
}

// The layout the config declares, used wherever a caller does not name one.
let DEFAULT_LAYOUT = 'qwerty';
function setLayout(name) {
  if (name && layouts()[name]) DEFAULT_LAYOUT = name;
  return DEFAULT_LAYOUT;
}
function currentLayout() { return DEFAULT_LAYOUT; }

const NEIGHBOURS = new Map();
function adjacent(a, b, layout = DEFAULT_LAYOUT) {
  if (!NEIGHBOURS.has(layout)) NEIGHBOURS.set(layout, neighbours(layout));
  const near = NEIGHBOURS.get(layout);
  return Boolean(near && near.has(a + b));
}

// The same alignment as `distance`, with the substitution cost set by the
// keyboard: a neighbouring key is 0.4 of an edit, a distant one a whole edit, and
// a transposition 0.6. Floats are kept to two places so a comparison of two
// candidates is exact.
function keyboardDistance(a, b, layout = DEFAULT_LAYOUT) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 3) return Math.abs(m - n);
  const d = [];
  for (let i = 0; i <= m; i++) { d[i] = [i]; }
  for (let j = 0; j <= n; j++) { d[0][j] = j; }
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      let cost = 1;
      if (a[i - 1] === b[j - 1]) cost = 0;
      else if (adjacent(a[i - 1], b[j - 1], layout)) cost = 0.4;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 0.6);
      }
    }
  }
  return Math.round(d[m][n] * 100) / 100;
}

// 16.2.0: the words a name is made of. Each ecosystem splits on its own
// separators, and a camelCase hump is a boundary too, because `reactRouterDom` is
// the same three words as `react-router-dom`.
function tokens(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .split(/[._\-]+/)
    .filter(Boolean);
}

// A name whose words are another name's words in a different order: react-dom-router
// against react-router-dom. This is its own shape, not two edits: the person knew
// every word and put them in the wrong order.
function tokenOrder(name, popular) {
  const words = tokens(name);
  if (words.length < 2) return null;
  const key = words.slice().sort().join('-');
  for (const entry of popular) {
    const other = tokens(entry.name);
    if (other.length !== words.length) continue;
    if (other.slice().sort().join('-') !== key) continue;
    if (other.join('-') === words.join('-')) continue;   // the same order is the same name
    return { name: entry.name, weekly: entry.weekly || 0, tokens: other };
  }
  return null;
}

function normalise(name) {
  return String(name).toLowerCase().replace(/[._-]+/g, '-');
}

// Characters a typosquatter swaps because they look the same in a terminal.
const CONFUSABLES = { '0': 'o', '1': 'l', 'i': 'l', '5': 's', '$': 's', '3': 'e' };

function confusable(name) {
  return name.replace(/[015i$3]/g, (ch) => CONFUSABLES[ch]);
}

// How far apart two names are once lookalike characters and a trailing plural
// are taken into account. `b0to3` is one step from `boto3`, `jeIlyfish` one from
// `jellyfish`, `chalks` one from `chalk`.
function typoDistance(a, b) {
  const x = normalise(a);
  const y = normalise(b);
  if (x === y) return 0;
  let best = distance(x, y);
  const cx = confusable(x);
  const cy = confusable(y);
  if (cx !== x || cy !== y) best = Math.min(best, cx === cy ? 1 : distance(cx, cy));
  const px = cx.replace(/s$/, '');
  const py = cy.replace(/s$/, '');
  if (px !== cx || py !== cy) best = Math.min(best, px === py ? 1 : distance(px, py));
  return best;
}

// Nearest known-popular name within maxDistance. Names are compared with
// separators flattened so `cross_env` and `cross-env` count as the same word.
//
// 16.6.0: `prefer` is the set of names the project already resolves. A suggestion
// that contradicts the spelling the tree chose is a suggestion a person rejects, and
// the tree is the better evidence of which spelling was meant: a project that writes
// `colour` everywhere and types `colur` is pointed at `colour`, even when `color` is
// one edit closer to the typo.
function nearest(name, popular, maxDistance = 2, layout = DEFAULT_LAYOUT, prefer = null) {
  // 24.3.0: only a name in the same scheme and the same namespace is a candidate, and the
  // distance runs on the part of the name a person mistypes, not on the scope or the host.
  const parsed = parseName(name);
  const target = normalise(measureOf(parsed));
  let best = null;
  let chosen = null;
  for (const entry of popular) {
    const entryParsed = parseName(entry.name);
    if (!comparable(parsed, entryParsed)) continue;
    // Measured on the local part when the two are the same kind of name in the same
    // namespace, and on the whole name when a dot is the only difference.
    const candidate = normalise(parsed.scheme === entryParsed.scheme ? measureOf(entryParsed) : entryParsed.text);
    if (Math.abs(candidate.length - target.length) > maxDistance + 1) continue;
    const d = typoDistance(target, candidate);
    if (d === 0 || d > maxDistance) continue;
    // 16.1.0: two names the same number of edits away are not equally likely. The
    // weighted measure breaks the tie: the one made of neighbouring keys first.
    const weight = keyboardDistance(target, candidate, layout);
    // 16.9.0: the folded distance can hide which name is really closer. `reqeusts` is one
    // step from `requests` (a transposition) and two from `request` (a transposition and a
    // dropped letter), because the plural fold makes both count as one. The unfolded
    // distance is the tie-break, so the suggestion is the name the person was reaching
    // for and not the shorter one the fold happened to make equal.
    const raw = distance(target, candidate);
    if (!best || d < best.distance || (d === best.distance && raw < best.raw) ||
      (d === best.distance && raw === best.raw && weight < best.weight) ||
      (d === best.distance && raw === best.raw && weight === best.weight && entry.weekly > best.weekly)) {
      best = { name: entry.name, weekly: entry.weekly || 0, distance: d, weight, raw };
    }
    if (prefer && prefer.has(entry.name)) {
      if (!chosen || d < chosen.distance || (d === chosen.distance && weight < chosen.weight) ||
        (d === chosen.distance && weight === chosen.weight && entry.weekly > chosen.weekly)) {
        chosen = { name: entry.name, weekly: entry.weekly || 0, distance: d, weight };
      }
    }
  }
  return chosen || best;
}

// The n closest popular names, closest first, then by downloads.
function nearestN(name, popular, n = 3, maxDistance = 3, layout = DEFAULT_LAYOUT) {
  const target = normalise(name);
  const found = [];
  for (const entry of popular) {
    const candidate = normalise(entry.name);
    if (Math.abs(candidate.length - target.length) > maxDistance + 1) continue;
    const d = typoDistance(target, candidate);
    if (d === 0 || d > maxDistance) continue;
    found.push({ name: entry.name, weekly: entry.weekly || 0, distance: d,
      weight: keyboardDistance(target, candidate, layout) });
  }
  found.sort((a, b) => a.distance - b.distance || a.weight - b.weight || b.weekly - a.weekly);
  return found.slice(0, n);
}

module.exports = { distance, typoDistance, nearest, nearestN, normalise, confusable, keyboardDistance, adjacent, layoutNames, neighbours, setLayout, currentLayout, tokens, tokenOrder };

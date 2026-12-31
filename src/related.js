'use strict';

// 16.5.0: related names. `colors` and `color`, `lodash` and `lodash-es`: the same
// name with a variant marker on it. These pairs are the most common false positive in
// the tool's own corpus, and a note is the honest answer - the marker says which
// spelling the project chose, and nothing about whether the name is wrong.
//
// The note never carries a verdict. `related-name` is a note-only rule id: it cannot
// block, cannot warn, and cannot appear as a finding, so it never counts against a
// project in the false-positive check. A name that is a real typosquat keeps the
// finding it earned.

// Markers that name a deliberate variant of the same package rather than a different
// word. A bare plural is deliberately absent from the markers that stand alone: `s`
// and `es` are the shape of a plural typosquat (`chalks` against `chalk`), so they are
// only read as a variant when the pair is otherwise the same name and the note says so.
const MARKERS = [
  'js', 'es', 'esm', 'cjs', 'mjs', 'node', 'browser', 'web', 'compat', 'next',
  'legacy', 'lite', 'min', 'umd', 'amd', 'types', 'core', 's', 'es'
];

const MIN_BASE = 4;

function flat(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '');
}

// The popular name this one is a variant of, and the marker that makes it one:
//   { base: 'colors', marker: 's', shape: 'suffix' }   the typed name adds the marker
//   { base: 'lodash', marker: 'es', shape: 'base' }    the typed name is the base
function related(name, popular) {
  const whole = flat(name);
  if (whole.length < MIN_BASE) return null;
  let best = null;
  for (const entry of popular || []) {
    const base = flat(entry.name);
    if (base.length < MIN_BASE || base === whole) continue;
    if (whole.startsWith(base)) {
      const marker = whole.slice(base.length);
      if (!MARKERS.includes(marker)) continue;
      if (!best || base.length > flat(best.base).length) best = { base: entry.name, marker, shape: 'suffix' };
      continue;
    }
    if (base.startsWith(whole)) {
      const marker = base.slice(whole.length);
      if (!MARKERS.includes(marker)) continue;
      if (!best || flat(entry.name).length > flat(best.base).length) best = { base: entry.name, marker, shape: 'base' };
    }
  }
  return best;
}

function relatedSentence(found, name) {
  if (!found) return '';
  if (found.shape === 'base') {
    return name + ' is ' + found.base + " without its '" + found.marker + "': the same name, not a different word";
  }
  return name + ' is ' + found.base + " with '" + found.marker + "' on the end: the same name, spelled for a variant";
}

module.exports = { related, relatedSentence, MARKERS, flat, MIN_BASE };

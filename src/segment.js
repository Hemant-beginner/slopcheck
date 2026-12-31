'use strict';

// 16.3.0: segmentation. A name can be built out of words rather than mistyped from
// one. `lodashdebounce` is lodash with a word on the end, and `expressvalidator` is
// two names joined; neither is a misspelling of anything, and reporting either as a
// typo is how a tool earns a reputation for noise.
//
// The parts are read against the popular list the scan already carries, so there is
// nothing new to download, nothing to keep in sync, and every answer can be checked
// by a person against the same list the rest of the tool uses.

// A part shorter than this is a syllable, not a package name: `ms`, `qs` and `is`
// are popular, and splitting on them would explain half the registry as a compound.
const MIN_PART = 4;
// One letter is a keystroke, not a word. Two is the shortest word anyone appends.
const MIN_EXTRA = 2;

function flat(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '');
}

// The popular list, keyed the way a name is compared: separators dropped, so
// `node-fetch` and `nodefetch` are the same entry.
function known(popular) {
  const map = new Map();
  for (const entry of popular || []) {
    const key = flat(entry.name);
    if (key.length < MIN_PART) continue;
    const weekly = entry.weekly || 0;
    const seen = map.get(key);
    if (!seen || seen.weekly < weekly) map.set(key, { name: entry.name, weekly });
  }
  return map;
}

// A letter typed twice is a keystroke: `requestss` is requests mistyped, not requests
// with a two-letter word on the end, and no word is the same letter repeated.
function repeated(extra) {
  return /^(.)\1+$/.test(extra);
}

// What the name is made of, or null when it is not built from words.
//   { shape: 'joined', parts: [a, b] }         two popular names joined
//   { shape: 'suffix', base, extra }           a popular name with a word after it
//   { shape: 'prefix', base, extra }           a popular name with a word before it
function segment(name, popular) {
  const whole = flat(name);
  if (whole.length < MIN_PART + MIN_EXTRA) return null;
  const map = known(popular);
  // A name that is itself a popular package is that package: there is nothing to explain.
  if (map.has(whole)) return null;

  let joined = null;
  for (let i = MIN_PART; i <= whole.length - MIN_PART; i++) {
    const left = map.get(whole.slice(0, i));
    const right = map.get(whole.slice(i));
    if (!left || !right) continue;
    const weekly = left.weekly + right.weekly;
    if (!joined || weekly > joined.weekly) {
      joined = { shape: 'joined', parts: [left.name, right.name], weekly };
    }
  }
  if (joined) return joined;

  let affixed = null;
  for (let i = MIN_PART; i <= whole.length - MIN_EXTRA; i++) {
    const base = map.get(whole.slice(0, i));
    if (!base) continue;
    const extra = whole.slice(i);
    if (repeated(extra)) continue;
    if (!affixed || i > flat(affixed.base).length ||
      (i === flat(affixed.base).length && base.weekly > affixed.weekly)) {
      affixed = { shape: 'suffix', base: base.name, extra, weekly: base.weekly };
    }
  }
  for (let i = MIN_EXTRA; i <= whole.length - MIN_PART; i++) {
    const base = map.get(whole.slice(i));
    if (!base) continue;
    const extra = whole.slice(0, i);
    if (repeated(extra)) continue;
    if (!affixed || flat(base.name).length > flat(affixed.base).length ||
      (flat(base.name).length === flat(affixed.base).length && base.weekly > affixed.weekly)) {
      affixed = { shape: 'prefix', base: base.name, extra, weekly: base.weekly };
    }
  }
  return affixed;
}

// The sentence a finding carries, so the reader sees why this is not a typo.
function segmentationSentence(found, name) {
  if (!found) return '';
  if (found.shape === 'joined') {
    return name + ' is two names joined (' + found.parts.join(' + ') + '), not a misspelling of either';
  }
  if (found.shape === 'suffix') {
    return name + ' is ' + found.base + ' with a word after it (' + found.extra + '), not ' + found.base + ' misspelled';
  }
  return name + ' is ' + found.base + ' with a word in front of it (' + found.extra + '), not ' + found.base + ' misspelled';
}

module.exports = { segment, segmentationSentence, flat, MIN_PART, MIN_EXTRA };

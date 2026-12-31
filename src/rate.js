'use strict';
// 15.8.0: what an answer costs on this machine.
//
// A scan that runs out of time reports names as unchecked, which is honest but
// arrives too late to be useful. The rate a live answer takes is measured here,
// kept beside the cache, and used before the next scan starts: a tree that
// cannot be finished inside the budget is refused, with both numbers printed.
const fs = require('fs');
const path = require('path');

// The number used before this machine has measured anything: a conservative
// guess, said out loud as a guess whenever it is the one used.
const DEFAULT_PER_NAME_MS = 200;
const FILE_NAME = '.slopwright-rate.json';

function recordPath(cachePath) {
  return path.join(path.dirname(cachePath), FILE_NAME);
}

function read(file) {
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (doc && typeof doc.perNameMs === 'number' && doc.perNameMs > 0) {
      return { perNameMs: doc.perNameMs, at: doc.at || null, samples: doc.samples || 0, measured: true };
    }
  } catch (e) { /* no record yet */ }
  return { perNameMs: DEFAULT_PER_NAME_MS, at: null, samples: 0, measured: false };
}

function write(file, { liveMs, liveAnswers, previous = null }) {
  if (!liveAnswers || !liveMs) return null;
  const measured = liveMs / liveAnswers;
  // A moving average, so one slow registry does not become the estimate forever.
  const perNameMs = previous && previous.measured
    ? Math.round((previous.perNameMs + measured) / 2)
    : Math.round(measured);
  const doc = { perNameMs, at: new Date().toISOString(), samples: (previous ? previous.samples : 0) + liveAnswers };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(doc) + '\n');
  } catch (e) { return null; }
  return doc;
}

// Seconds a queue of `names` live answers takes at `perNameMs` with `jobs` in flight.
function estimateSeconds(names, perNameMs, jobs) {
  if (!names) return 0;
  return (names * perNameMs) / 1000 / Math.max(1, jobs);
}

module.exports = { recordPath, read, write, estimateSeconds, DEFAULT_PER_NAME_MS };

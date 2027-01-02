'use strict';
// 25.9.0: the evidence budget for time. One freshness rule for every registry is either too
// slow for the ones that publish continuously or too stale for the ones that do not, so each
// ecosystem states its own cap and the reason for it.
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'freshness.json');
const DEFAULT_HOURS = 24;

let TABLE = null;
function table() {
  if (!TABLE) {
    try { TABLE = JSON.parse(fs.readFileSync(FILE, 'utf8')).caps || {}; } catch (e) { TABLE = {}; }
  }
  return TABLE;
}

function capFor(ecosystem) {
  const entry = table()[ecosystem];
  if (!entry || typeof entry.hours !== 'number') return { hours: DEFAULT_HOURS, why: 'no cap is stated for this ecosystem, so the default applies', stated: false };
  return { hours: entry.hours, why: entry.why || '', stated: true };
}

// How old an answer is, in hours, and whether that is past the cap.
function ageOf(ecosystem, at) {
  const parsed = typeof at === 'number' ? at : Date.parse(String(at || ''));
  const cap = capFor(ecosystem);
  if (!Number.isFinite(parsed)) return { hours: null, cap, stale: true };
  const hours = Math.floor((Date.now() - parsed) / 3600000);
  return { hours, cap, stale: hours > cap.hours };
}

module.exports = { capFor, ageOf, DEFAULT_HOURS };

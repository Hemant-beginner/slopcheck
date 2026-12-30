'use strict';
// `slopwright cache`: the cache the doctor only reports on, handled on purpose -
// inspected, pruned of what has expired, or aged out deliberately. The file shape
// is the one the scanner writes, and pinned entries are never touched: they are
// recorded answers a test depends on.
const fs = require('fs');
const path = require('path');
const { TTL_MS } = require('./registry.js');

const VERSION = 1;

function read(file) {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (err) {
    if (err.code === 'ENOENT') return { missing: true, entries: {} };
    return { error: 'cannot read ' + file + ': ' + (err.code || 'bad JSON') };
  }
  if (raw && raw.entries && typeof raw.entries === 'object') return { version: raw.version || 0, entries: raw.entries };
  return { version: 0, entries: raw && typeof raw === 'object' ? raw : {} };
}

function summarise(entries, now = Date.now()) {
  const keys = Object.keys(entries);
  let pinned = 0;
  let expired = 0;
  let oldest = null;
  let newest = null;
  for (const key of keys) {
    const hit = entries[key];
    if (hit && hit.pinned) { pinned++; continue; }
    const t = hit && typeof hit.t === 'number' ? hit.t : null;
    if (t !== null && now - t > TTL_MS) expired++;
    if (t !== null && (oldest === null || t < oldest)) oldest = t;
    if (t !== null && (newest === null || t > newest)) newest = t;
  }
  return { entries: keys.length, pinned, expired, oldest, newest };
}

function drop(entries, { expiredOnly = true, olderThanDays = null, now = Date.now() } = {}) {
  const kept = {};
  let dropped = 0;
  for (const [key, hit] of Object.entries(entries)) {
    if (hit && hit.pinned) { kept[key] = hit; continue; }
    const t = hit && typeof hit.t === 'number' ? hit.t : null;
    const expired = t === null ? expiredOnly : now - t > TTL_MS;
    const tooOld = olderThanDays !== null && (t === null || now - t > olderThanDays * 86400000);
    if ((expiredOnly && expired) || tooOld) { dropped++; continue; }
    kept[key] = hit;
  }
  return { kept, dropped };
}

function write(file, entries) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ version: VERSION, entries }, null, 0));
}

function iso(ms) { return ms === null ? null : new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z'); }

function render(summary, file) {
  if (summary.missing) return '  no cache at ' + file + ': nothing to inspect\n';
  const lines = [];
  lines.push('  ' + file);
  lines.push('  ' + summary.entries + ' entr' + (summary.entries === 1 ? 'y' : 'ies') + '  ·  ' +
    summary.pinned + ' pinned  ·  ' + summary.expired + ' older than the ' +
    Math.round(TTL_MS / 3600000) + 'h lifetime');
  if (summary.oldest) lines.push('  oldest ' + iso(summary.oldest) + '  ·  newest ' + iso(summary.newest));
  return lines.join('\n') + '\n';
}

module.exports = { read, write, summarise, drop, render, iso };

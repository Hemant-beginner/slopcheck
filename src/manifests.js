'use strict';
// 15.2.0: a content hash per manifest.
//
// --changed asks git what moved, which is useless on a runner that checked out a
// shallow copy and impossible on a machine with no repository at all. A hash asks
// the file itself. Each entry keeps the file's sha256, the size and mtime it had,
// the hash of the tree facts its reader depends on, and the packages that were
// extracted from it. Then:
//
//   - size and mtime both match, and the tree facts match: the file is not opened;
//   - it was touched but hashes the same: it is opened to hash it, never parsed;
//   - anything else: read and parsed as before.
//
// The mtime shortcut is the only one that trusts the filesystem, and it can only
// make this tool read a file it did not have to. A checkout that rewrites mtimes
// costs a read; it cannot make a changed file look unchanged, because a write
// moves the mtime with it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VERSION = 1;
// A record that grows without bound is a second cache nobody prunes.
const MAX_ENTRIES = 20000;
// One file's extraction, as JSON. A 100,000-name lock is a megabyte of answers
// this record would otherwise duplicate on disk for no gain: it is cheaper to
// read that file again than to carry its parse around.
const MAX_FILE_BYTES = 4 * 1024 * 1024;

function sha(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

// The record sits beside the cache, so a team that points --cache at a shared
// folder gets the record there too.
function recordPath(cachePath) {
  return path.join(path.dirname(cachePath), '.slopwright-manifests.json');
}

function read(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (err) {
    if (err.code === 'ENOENT') return { missing: true, entries: {} };
    return { error: 'cannot read ' + file + ': ' + (err.code || 'bad JSON'), entries: {} };
  }
  try { raw = JSON.parse(raw); }
  catch (err) { return { error: 'cannot read ' + file + ': bad JSON', entries: {} }; }
  if (raw && raw.entries && typeof raw.entries === 'object') return { version: raw.version || 0, entries: raw.entries };
  return { error: 'cannot read ' + file + ': no entries', entries: {} };
}

function write(file, entries) {
  const keys = Object.keys(entries);
  let kept = entries;
  if (keys.length > MAX_ENTRIES) {
    // Oldest first out. The cap is large enough that a monorepo's manifests fit;
    // a record past it is one that has seen trees this tool no longer scans.
    const ordered = keys
      .map((key) => [key, entries[key] && typeof entries[key].at === 'number' ? entries[key].at : 0])
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_ENTRIES);
    kept = {};
    for (const [key] of ordered) kept[key] = entries[key];
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ version: VERSION, entries: kept }));
}

// One scan's view of the record. `entries` is what was read from disk; the
// session returns what should be written back.
function session({ file = null, entries = {}, narrowed = false } = {}) {
  // The record itself is not a manifest. When it sits inside the tree being
  // scanned - which is where it lands by default - reading it would make the
  // record describe itself, and change on every run.
  const ownPath = file ? path.resolve(file) : null;
  const kept = {};
  const files = [];
  let readCount = 0;
  let skippedCount = 0;

  function keep(abs, entry) {
    if (Object.keys(kept).length < MAX_ENTRIES) kept[abs] = entry;
  }

  return {
    // Whether this file is the record itself.
    owns(abs) {
      return ownPath !== null && path.resolve(abs) === ownPath;
    },

    // What to do with one file, before any of it is parsed.
    lookup(abs, contextHash = null) {
      let stat;
      try { stat = fs.statSync(abs); }
      catch (e) { return { state: 'unreadable', hash: null, contextHash, reason: e.code || 'unreadable' }; }
      const prior = entries[abs];
      const usable = prior && prior.h && prior.c === contextHash;
      if (usable && prior.size === stat.size && Math.round(prior.mtimeMs) === Math.round(stat.mtimeMs)) {
        return { state: 'unchanged', hash: prior.h, contextHash, entry: prior, stat };
      }
      let text;
      try { text = fs.readFileSync(abs, 'utf8'); }
      catch (e) { return { state: 'unreadable', hash: null, contextHash, reason: e.code || 'unreadable', stat }; }
      const hash = sha(text);
      if (usable && prior.h === hash) return { state: 'identical', hash, contextHash, entry: prior, stat };
      return { state: prior ? 'changed' : 'new', hash, contextHash, stat };
    },

    // A file whose recorded extraction is used instead of parsing it again.
    reuse(abs, plan) {
      const entry = plan.entry;
      files.push({ file: abs, hash: plan.hash, state: plan.state });
      skippedCount++;
      keep(abs, {
        h: plan.hash, c: plan.contextHash,
        size: entry.size, mtimeMs: entry.mtimeMs,
        at: entry.at,
        p: entry.p, s: entry.s, r: entry.r
      });
      return {
        found: (entry.p || []).map((item) => Object.assign({}, item)),
        skipped: (entry.s || []).map((item) => Object.assign({}, item)),
        refusedLocks: (entry.r || []).map((item) => Object.assign({}, item))
      };
    },

    // A file that was parsed: record what came out of it.
    store(abs, plan, parsed) {
      readCount++;
      if (!plan.hash) { files.push({ file: abs, hash: plan.hash, state: plan.state }); return; }
      let size = 0;
      try { size = JSON.stringify(parsed).length; } catch (e) { size = MAX_FILE_BYTES + 1; }
      if (size > MAX_FILE_BYTES) {
        // Too big to be worth carrying: it is read again next time, and the report
        // says which file and why.
        files.push({ file: abs, hash: plan.hash, state: 'large' });
        return;
      }
      files.push({ file: abs, hash: plan.hash, state: plan.state });
      keep(abs, {
        h: plan.hash, c: plan.contextHash,
        size: plan.stat ? plan.stat.size : null,
        mtimeMs: plan.stat ? Math.round(plan.stat.mtimeMs) : null,
        at: Date.now(),
        p: parsed.found || [], s: parsed.skipped || [], r: parsed.refusedLocks || []
      });
    },

    // A record from a narrowed scan (--changed, --staged) keeps the files it did
    // not look at: it did not look at them, so it cannot say they are gone.
    finish() {
      const merged = narrowed ? Object.assign({}, entries, kept) : kept;
      return {
        entries: merged,
        files: files.slice().sort((a, b) => a.file.localeCompare(b.file)),
        read: readCount,
        skipped: skippedCount
      };
    }
  };
}

function short(hash) {
  return hash ? hash.slice(0, 12) : '            ';
}

function describe(state) {
  if (state === 'unchanged') return 'unchanged, not read';
  if (state === 'identical') return 'same bytes, not parsed';
  if (state === 'changed') return 'changed, read again';
  if (state === 'new') return 'new, read';
  if (state === 'large') return 'read, too large to record';
  return state;
}

// The report line a person reads to see what was skipped, and the hash they can
// check with sha256sum when they do not believe it.
function render(report, { root = process.cwd(), cap = 20 } = {}) {
  if (!report || !report.files.length) return [];
  const rel = (file) => {
    const r = path.relative(root, file);
    return r && !r.startsWith('..') ? r : file;
  };
  const out = [];
  out.push('  manifests: ' + report.read + ' read, ' + report.skipped + ' skipped as unchanged');
  const shown = report.files.slice(0, cap);
  for (const row of shown) {
    out.push('    ' + short(row.hash) + '  ' + rel(row.file) + '  ' + describe(row.state));
  }
  if (report.files.length > shown.length) {
    out.push('    … ' + (report.files.length - shown.length) + ' more manifest(s)');
  }
  return out;
}

module.exports = { read, write, session, render, recordPath, sha, describe, short, VERSION };

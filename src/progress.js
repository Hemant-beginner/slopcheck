'use strict';
// 15.3.0: a scan the budget stopped leaves the work to be done again.
//
// The progress record sits beside the cache and says which names were judged and
// which were never reached. `--resume` takes the judged ones from the record and
// asks only about the rest, so a CI job that is always slightly too slow finishes
// over two runs instead of starting over every time.
//
// A recorded verdict is only reusable while the question is the same, so each
// entry carries the signature of what was asked: the name, the pinned version and
// the spec. A changed spec is a different question, and it is asked again.
const fs = require('fs');
const path = require('path');

const VERSION = 1;

function recordPath(cachePath) {
  return path.join(path.dirname(cachePath), '.slopwright-progress.json');
}

function signature(pkg) {
  return [pkg.ecosystem, pkg.name, pkg.version || '', pkg.spec || ''].join('|');
}

// The registry answer is what the report needs and nothing more: the status, the
// date, and the handful of fields a later check reads. The version list and the
// dist-tags are what the judgement consumed, and they are the bulk of a document.
function trim(result) {
  const copy = Object.assign({}, result);
  if (copy.info) {
    const info = Object.assign({}, copy.info);
    if (info.body && typeof info.body === 'object') {
      const body = Object.assign({}, info.body);
      delete body.versions;
      delete body.distTags;
      info.body = body;
    }
    copy.info = info;
  }
  return copy;
}

function read(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (err) {
    if (err.code === 'ENOENT') return { missing: true };
    return { error: 'cannot read ' + file + ': ' + (err.code || err.message) };
  }
  let doc;
  try { doc = JSON.parse(raw); }
  catch (err) { return { error: 'cannot read ' + file + ': bad JSON' }; }
  if (!doc || typeof doc !== 'object' || !doc.done || typeof doc.done !== 'object') {
    return { error: 'cannot read ' + file + ': no record of finished names' };
  }
  return { doc };
}

function write(file, doc) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc));
}

function remove(file) {
  try { fs.unlinkSync(file); } catch (err) { if (err.code !== 'ENOENT') throw err; }
}

// The names a run can take from the record, keyed by name. A name whose signature
// moved, or one this run no longer carries, is not taken.
function reusable(doc, queue) {
  const taken = new Map();
  if (!doc) return taken;
  for (const pkg of queue) {
    const key = pkg.ecosystem + ':' + pkg.name;
    const entry = doc.done[key];
    if (!entry) continue;
    if (entry.sig !== signature(pkg)) continue;
    taken.set(key, entry.r);
  }
  return taken;
}

// What this run leaves behind: the names it judged, and the ones it never reached.
function build({ root, results, queue = [], version }) {
  const done = {};
  const neverReached = [];
  // The signature is the question that was asked, so it is taken from what the
  // tree declared rather than from the answer, which may carry a resolved version.
  const asked = new Map(queue.map((pkg) => [pkg.ecosystem + ':' + pkg.name, pkg]));
  for (const result of results) {
    const key = result.ecosystem + ':' + result.name;
    if (result.verdict === 'unknown') { neverReached.push(key); continue; }
    done[key] = { sig: signature(asked.get(key) || result), r: trim(result) };
  }
  return {
    version: VERSION,
    tool: version,
    root,
    at: new Date().toISOString(),
    done,
    neverReached,
    complete: neverReached.length === 0
  };
}

module.exports = { recordPath, read, write, remove, build, reusable, signature, trim, VERSION };

'use strict';
// 9.0.0: every report carries the run it came from. The id is derived from what the run
// found, not from when it ran, so two scans of the same tree produce the same id on any
// machine and any clock, and a changed finding changes it. That is what lets a merge, a
// scan-diff or a history entry talk about "this run" without trusting a timestamp or a
// file name.
const crypto = require('crypto');

const ID_LENGTH = 16;
// The schema an upgraded document comes out as. Kept here so the reader does not have to
// know how the CLI is wired; test/run-record.js holds it to the schema the tool ships.
const CURRENT_SCHEMA = 31;
// 19.4.0: the oldest document this reader accepts. Older than this is refused rather than
// guessed at, because a schema 2 document is missing fields no upgrade can invent.
const MIN_SCHEMA = 3;

// What identifies a run is its findings: the verdicts, not the reasons, because a
// reason is a sentence and sentences are not part of the contract.
function findingsId(packages) {
  const rows = (packages || []).map((p) => [p.ecosystem || null, p.name, p.verdict, p.rule || null, Boolean(p.accepted)]);
  rows.sort((a, b) => {
    const ka = String(a[0]) + ':' + String(a[1]);
    const kb = String(b[0]) + ':' + String(b[1]);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  return crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex').slice(0, ID_LENGTH);
}

function record({ root, version, results, at = new Date().toISOString() }) {
  return { id: findingsId(results), at, root: root || null, version: version || null };
}

// A 9 reader reads the documents 6, 7 and 8 wrote. The run record is the only thing they
// lacked, and it is derived from the document's own packages rather than invented: an id
// this reader computes is the id a 9 scan of the same findings would produce.
function upgrade(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  const from = doc.schemaVersion;
  if (from === CURRENT_SCHEMA) return { doc, from, upgraded: false };
  // 20.0.0: the frozen specification. Schema 10 through 20 are one shape: the number moved
  // to mark that the document is not going to change again, not because the fields did.
  // A document in that window reads as it is, and says which number it came in as.
  if (Number.isInteger(from) && from > 9 && from < CURRENT_SCHEMA) return { doc, from, upgraded: false };
  if (!Number.isInteger(from) || from < MIN_SCHEMA || from > 9) return null;
  const packages = Array.isArray(doc.packages) ? doc.packages : [];
  const run = doc.run && typeof doc.run === 'object'
    ? doc.run
    : { id: findingsId(packages), at: doc.recorded || null, root: doc.root || null, version: doc.version || null };
  return { doc: { ...doc, schemaVersion: CURRENT_SCHEMA, run }, from, upgraded: !doc.run };
}

module.exports = { record, findingsId, upgrade, ID_LENGTH, CURRENT_SCHEMA, MIN_SCHEMA };

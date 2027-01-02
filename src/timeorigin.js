'use strict';
// 18.6.0: every recorded time says whose clock it came from.
//
// Two times in a report can look the same and mean different things. A published date is
// the registry's own claim about a version; a fetch time is this machine's clock when it
// asked. Blur them and a report cannot be audited: "published 2026-12-01" that was really
// "we asked on 2026-12-01" reads as a fact about the package when it is a fact about us.
//
// So each time field is declared once, with the origin it can have and one sentence saying
// what it means. A schema that grows a time field without declaring it fails the suite,
// and a declaration nobody uses fails it too, so the list cannot drift into decoration.
const ORIGINS = {
  at: { origin: 'scan', means: 'when this machine ran, from its own clock' },
  recorded: { origin: 'scan', means: 'when this record was written, from this machine\'s clock' },
  fetchedAt: { origin: 'scan', means: 'when this machine fetched the answer' },
  snapshotDate: { origin: 'scan', means: 'when the offline snapshot was built, from this machine\'s clock' },
  generated: { origin: 'scan', means: 'when this file was generated, from this machine\'s clock' },
  published: { origin: 'registry', means: 'the date the registry published the version, as the registry states it' },
  // 24.5.0: an outage's date is when this machine first saw the registry refuse, not a date
  // the registry stated. It is this run's clock and the sentence says so.
  date: { origin: 'scan', means: 'the day this machine first saw the registry refuse, from its own clock' },
  since: { origin: 'flag', means: 'the cutoff the caller asked for' },
  until: { origin: 'policy', means: 'the date a decision expires, written by a person' }
};

// The closed set. A new kind of time is a new decision about whose clock it is, and it
// should be taken deliberately rather than invented in a field.
const KINDS = new Set(['scan', 'registry', 'flag', 'policy', 'file', 'record']);

// What the check report carries, and what each one means there. Kept to the fields a scan
// can actually put in front of a reader.
const REPORT_FIELDS = ['at', 'recorded', 'published', 'fetchedAt', 'snapshotDate', 'date'];

function forReport() {
  const out = {};
  for (const field of REPORT_FIELDS) {
    const declared = ORIGINS[field];
    if (!declared) continue;
    out[field] = { origin: declared.origin, means: declared.means };
  }
  return out;
}

function describe(field) {
  const declared = ORIGINS[field];
  if (!declared) return null;
  return field + ' is the ' + declared.origin + '\'s: ' + declared.means;
}

module.exports = { ORIGINS, KINDS, REPORT_FIELDS, forReport, describe };

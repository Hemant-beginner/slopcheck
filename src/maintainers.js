'use strict';
// A package's maintainers are who can publish its next release. When that set
// changes, the package that was safe last month is published by somebody else this
// month: that is worth saying out loud rather than passing as ordinary. The record
// to compare against is the answer this tool shipped, so no request is needed and
// the comparison is between two snapshots of the same fact.
function names(list) {
  return [...new Set((list || []).map((m) => String(typeof m === 'string' ? m : (m && m.name) || '').trim()).filter(Boolean))].sort();
}

function diff(recorded, current) {
  const before = names(recorded);
  const after = names(current);
  if (!before.length || !after.length) return null; // nothing recorded, or nothing known now
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  const added = after.filter((n) => !beforeSet.has(n));
  const removed = before.filter((n) => !afterSet.has(n));
  if (!added.length && !removed.length) return null;
  return { recorded: before, current: after, added, removed };
}

function reason(change) {
  const parts = [];
  if (change.added.length) parts.push('added ' + change.added.join(', '));
  if (change.removed.length) parts.push('removed ' + change.removed.join(', '));
  return 'maintainers changed since the recorded snapshot: ' + parts.join('; ');
}

// 12.2.0: a takeover is usually an account added rather than the only account
// removed, so the set is the fact that matters. This keeps the two shapes apart:
// the set grew (someone new can publish), or the set was swapped (the package
// changed hands).
function setDiff(recorded, current) {
  const before = names(recorded);
  const after = names(current);
  if (!before.length || !after.length) return null;
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  const added = after.filter((n) => !beforeSet.has(n));
  const removed = before.filter((n) => !afterSet.has(n));
  if (!added.length && !removed.length) return null;
  return { recorded: before, current: after, added, removed, grew: added.length > 0 && removed.length === 0 };
}

function setReason(change) {
  const size = change.recorded.length + ' -> ' + change.current.length;
  return 'the maintainer set changed (' + size + '): added ' + change.added.join(', ') +
    '; the package that was safe last month can be published by somebody new this month';
}

module.exports = { diff, reason, names, setDiff, setReason };

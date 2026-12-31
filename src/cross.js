'use strict';
// 12.5.0: cross-ecosystem squatting.
//
// A name that is popular in one ecosystem and newly claimed in another is worth a
// look: the person who publishes `foo` on npm is often not the person who has just
// registered `foo` on crates.io, and an install that reaches the second one runs
// somebody else's code under a name the project meant to trust.
//
// What this can see is three things: the name, the date the other registry says the
// name was claimed, and the accounts each registry publishes. What it cannot see is
// intent. So the finding is a warning at most, it names both account sets, and it
// stops there instead of calling anybody a squatter.
// LIMIT: nothing here executes or analyses an install script. A package with a preinstall
// hook is reported as having one, not as safe or unsafe because of it.
const { daysSince } = require('./rules.js');

// "Newly registered" has to mean something. Six months is long enough that a name
// claimed in good faith has had time to be noticed, and short enough that a claim
// made to catch this project's users is still recent.
const NEW_DAYS = 180;

// Only two of the three registries publish account handles. PyPI publishes an author
// email, which is not the same kind of thing as a login, so a PyPI name is recorded
// with its date and its email and no comparison is made.
const HANDLES = new Set(['npm', 'cargo']);
const LABEL = { npm: 'npm', pypi: 'PyPI', cargo: 'crates.io' };

function normaliseAccount(value) {
  return String(value || '').trim().toLowerCase().replace(/^@/, '');
}

function accountsOf(ecosystem, body) {
  if (!body) return [];
  if (ecosystem === 'npm') return (body.maintainers || []).map(String).filter(Boolean);
  if (ecosystem === 'cargo') return (body.owners || []).map(String).filter(Boolean);
  return [];
}

function shared(left, right) {
  const first = new Set(left.map(normaliseAccount).filter(Boolean));
  return right.map(normaliseAccount).filter((name) => name && first.has(name));
}

function registeredAt(ecosystem, body) {
  if (!body) return null;
  if (ecosystem === 'npm') return body.created || null;
  if (ecosystem === 'cargo') return body.created || null;
  return body.firstUpload || null;
}

// One other registry's answer about this name, or null when that registry has no
// such name and there is nothing to say.
function look({ name, ownEcosystem, ownBody, otherEcosystem, otherInfo }) {
  const otherBody = otherInfo && otherInfo.status === 200 ? otherInfo.body : null;
  if (!otherBody) return null;
  const registered = registeredAt(otherEcosystem, otherBody);
  const age = registered ? daysSince(registered) : null;
  const canCompare = HANDLES.has(ownEcosystem) && HANDLES.has(otherEcosystem);
  const ownAccounts = accountsOf(ownEcosystem, ownBody);
  const otherAccounts = accountsOf(otherEcosystem, otherBody);
  const both = canCompare ? shared(ownAccounts, otherAccounts) : [];
  return {
    name,
    ecosystem: otherEcosystem,
    label: LABEL[otherEcosystem] || otherEcosystem,
    registered,
    ageDays: age === null ? null : Math.max(0, Math.round(age)),
    ownAccounts,
    accounts: otherAccounts,
    comparable: canCompare,
    // null means "not comparable", which is not the same as false: a PyPI name has
    // no account list, and an author email next to an npm login is not evidence that
    // two different people hold the name.
    sameAccount: canCompare ? both.length > 0 : null,
    shared: both
  };
}

// Whether a registry's own answer is recent enough for the date to be part of the
// finding. The owner list costs a second request, so it is asked for only where a
// date makes the comparison able to change an answer.
function isNew(ecosystem, info) {
  const body = info && info.status === 200 ? info.body : null;
  if (!body) return false;
  const registered = registeredAt(ecosystem, body);
  if (!registered) return false;
  const age = daysSince(registered);
  return age !== null && age <= NEW_DAYS;
}

function list(values) {
  return values.length ? values.join(', ') : 'none published';
}

function sentence(entry, ownEcosystem) {
  const own = LABEL[ownEcosystem] || ownEcosystem;
  const when = entry.ageDays === null ? 'on ' + entry.label : 'on ' + entry.label + ' ' + entry.ageDays + ' days ago';
  if (entry.sameAccount === true) {
    return 'also claimed ' + when + ', and ' + list(entry.shared) + ' publishes both';
  }
  if (entry.sameAccount === false) {
    return 'also claimed ' + when + ', under a different account (' + own + ' publishes ' + list(entry.ownAccounts) +
      '; ' + entry.label + ' publishes ' + list(entry.accounts) + ')';
  }
  return 'also claimed ' + when + ', and the two registries do not publish the same kind of account, so the accounts are not compared';
}

// A warning needs all three facts at once: the other registry has the name, it has
// not had it long, and the accounts it publishes are not the accounts publishing it
// here. Any one of them missing and the finding is evidence with no verdict change.
function judge(entries, ownEcosystem) {
  if (!entries || !entries.length) return null;
  const squats = entries.filter((e) => e.comparable && e.sameAccount === false &&
    e.ageDays !== null && e.ageDays <= NEW_DAYS);
  const evidence = entries.map((e) => ({ ...e, sentence: sentence(e, ownEcosystem) }));
  if (!squats.length) return { verdict: null, rule: null, reason: null, evidence };
  const first = squats[0];
  return {
    verdict: 'warn',
    rule: 'cross-ecosystem-squat',
    reason: sentence(first, ownEcosystem) +
      ' - the name is popular here and new there, which is worth knowing; intent is not observable, so nothing more is claimed',
    evidence
  };
}

module.exports = { NEW_DAYS, LABEL, accountsOf, normaliseAccount, shared, registeredAt, isNew, look, judge, sentence };

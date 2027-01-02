'use strict';
const { statusFact } = require('./status.js');
const { nearest, distance, tokenOrder, currentLayout } = require('./distance.js');
const { segment, segmentationSentence } = require('./segment.js');
const { related, relatedSentence } = require('./related.js');

// 10.1.0: the import-name table. A Python module is often not the name you
// install, and no distance rule can know that: cv2 is not a typo of anything.
// The table is short, human-verified, and the only mapping allowed to rewrite a
// package name that already exists.
const ALIASES = (() => {
  try {
    return JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'aliases.json'), 'utf8'));
  } catch (e) { return {}; }
})();

// 12.4.0: the families of names that sit one edit apart in the popular list,
// shipped as data by scripts/families.js. A family is a fact about the list, and
// the hint says so: three names one edit apart are three places the typo could
// have come from, not three accusations.
const FAMILIES = (() => {
  try {
    return JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'families.json'), 'utf8')).families || {};
  } catch (e) { return {}; }
})();

function familyOf(ecosystem, name) {
  const families = FAMILIES[ecosystem];
  if (!families) return null;
  for (const family of families) {
    if (family.includes(name)) return family;
  }
  return null;
}

function familyHint(ecosystem, name) {
  const family = familyOf(ecosystem, name);
  if (!family || family.length < 3) return '';
  return ' (one of ' + family.length + ' names one edit apart in the same family: ' + family.join(', ') + ')';
}

// 16.3.0: what the name is made of, if it is made of words. Cached per popular
// list, because the list is the same for every name in a scan and the split search
// runs on every 404.
const SEGMENTED = new WeakMap();
function segmentOf(name, ctx) {
  const popular = ctx && ctx.popular;
  if (!popular) return null;
  let cache = SEGMENTED.get(popular);
  if (!cache) { cache = new Map(); SEGMENTED.set(popular, cache); }
  if (cache.has(name)) return cache.get(name);
  const found = segment(name, popular);
  cache.set(name, found);
  return found;
}

// 16.5.0: the note a name earns when it is a known variant of a popular one. Cached
// per popular list, like the segmentation split, because it runs on every name.
const RELATED = new WeakMap();
function relatedOf(name, ctx) {
  const popular = ctx && ctx.popular;
  if (!popular) return null;
  let cache = RELATED.get(popular);
  if (!cache) { cache = new Map(); RELATED.set(popular, cache); }
  if (cache.has(name)) return cache.get(name);
  const found = related(name, popular);
  cache.set(name, found);
  return found;
}

// The note is attached to whatever verdict the name earned. It never replaces one:
// `related-name` is a note-only rule id, and a typosquat keeps the finding it earned.
function withNote(result, name, ctx) {
  if (!result || result.note) return result;
  const found = relatedOf(name, ctx);
  if (!found) return result;
  result.note = relatedSentence(found, name);
  return result;
}

// 16.6.0: the nearest name, preferring one the project already resolves. The tree's
// own spelling is the best evidence of what was meant, and it costs nothing: the
// resolved set is already in hand when the names are judged.
function nearestFor(name, ctx) {
  return nearest(name, ctx.popular, 2, undefined, ctx.resolved || null);
}

// 16.7.0: the reason sentence carries its evidence. A finding that says "one keystroke"
// without saying which name, how many edits and which layout was measured is a sentence a
// person has to take on trust; these three facts let them check it without the docs.
function evidenceOf(near) {
  if (!near) return '';
  const edits = near.distance === 1 ? '1 edit' : near.distance + ' edits';
  return ' (' + edits + ' on the ' + currentLayout() + ' layout)';
}

// The same three facts where the sentence already carries a parenthetical.
function evidenceTail(near) {
  if (!near) return '';
  const edits = near.distance === 1 ? '1 edit' : near.distance + ' edits';
  return '; ' + edits + ' on the ' + currentLayout() + ' layout';
}

function aliasKey(name) {
  return String(name).toLowerCase().replace(/[._-]+/g, '-');
}

function aliasFor(ecosystem, name) {
  const table = ALIASES[ecosystem];
  if (!table) return null;
  const key = aliasKey(name);
  for (const [from, entry] of Object.entries(table)) {
    if (aliasKey(from) === key) return entry;
  }
  return null;
}

const FRESH_DAYS = 30;

// Scopes people actually mean. A scope one keystroke from one of these, on a
// name that exists, is a typosquat of the scope rather than of the package.
const KNOWN_SCOPES = [
  '@types', '@babel', '@angular', '@aws-sdk', '@vue', '@sveltejs', '@testing-library',
  '@eslint', '@typescript-eslint', '@jest', '@rollup', '@octokit', '@sentry', '@prisma',
  '@nestjs', '@mui', '@emotion', '@reduxjs', '@tanstack', '@radix-ui', '@floating-ui',
  '@storybook', '@next', '@vercel', '@google-cloud', '@azure', '@firebase', '@graphql',
  '@apollo', '@electron', '@swc', '@vitejs', '@vitest', '@playwright', '@cypress',
  '@tailwindcss', '@headlessui', '@fortawesome', '@stripe', '@supabase', '@clerk',
  '@commitlint', '@semantic-release', '@changesets', '@yarnpkg', '@npmcli', '@sindresorhus'
];
const KNOWN_SCOPE_SET = new Set(KNOWN_SCOPES);

function scopeTypo(name) {
  if (!name.startsWith('@')) return null;
  const scope = name.split('/')[0];
  if (KNOWN_SCOPE_SET.has(scope)) return null;
  let best = null;
  for (const known of KNOWN_SCOPES) {
    const d = distance(scope, known);
    if (d > 0 && d <= 1 && (!best || d < best.distance)) best = { scope: known, distance: d };
  }
  return best;
}
const SMALL_WEEKLY = 100000;

// 24.0.0: the clock, in one place. A golden document that counts days from the wall clock goes
// stale at midnight - "2,594 days ago" becomes "2,595" and the suite turns red for no code reason.
// SLOPWRIGHT_NOW pins the instant, and the generator and the test both pin it, so the relative
// count stays useful to a reader and stable to a diff.
function now() {
  const pinned = process.env.SLOPWRIGHT_NOW;
  if (pinned) {
    const t = Date.parse(pinned);
    if (!Number.isNaN(t)) return t;
  }
  return Date.now();
}

function daysSince(iso) {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return (now() - t) / 86400000;
}

function fmtCount(n) {
  if (n === null || n === undefined) return 'unknown';
  if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return String(n);
}

// info: { status, body } from the registry, plus { downloads } for npm.
// ctx: { popular: [{name, weekly}], topNames: Set, offline }
// --- 9.2.0: look-alike names ------------------------------------------------------
// A name can be spelled in another alphabet and render the same. Cyrillic "а" is not
// Latin "a", and a registry treats them as two different names. The rule fires only
// when the name is not itself a package with an audience: a package that has its own
// users is a package, not a typo, however it is spelled.
// 16.4.0: the table is data, with the source it was read from. A rule whose table
// cannot say where it came from is folklore: a person cannot audit it, and a letter
// nobody can trace is a letter nobody can defend when it flags a real package.
const CONFUSABLE_DOC = (() => {
  try {
    return JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'confusables.json'), 'utf8'));
  } catch (e) { return { sources: {}, scripts: [] }; }
})();

// Script order is the file's order, so the first block to claim a letter owns it.
const CONFUSABLE = (() => {
  const map = new Map();
  for (const block of CONFUSABLE_DOC.scripts || []) {
    for (const [from, to] of Object.entries(block.letters || {})) {
      if (!map.has(from)) map.set(from, to);
    }
  }
  return map;
})();

// The ASCII a name would read as if every letter were the Latin one it looks like.
// NFKC first, so fullwidth and compatibility forms fold before the letter map runs.
function asciiSkeleton(name) {
  const normalised = name.normalize('NFKC');
  let out = '';
  // NFKC alone changes a fullwidth name, so the fact that the name is not ASCII is
  // enough: the skeleton differing from the name is the second half of the test.
  let mapped = normalised !== name;
  for (const ch of normalised) {
    if (/^[\x00-\x7F]$/.test(ch)) { out += ch.toLowerCase(); continue; }
    // 16.4.0: the letter itself first, then its lowercase. Cherokee and Armenian
    // write some of these in a case the Latin letter is not written in, and lowering
    // a Cherokee capital gives a small letter the table does not hold.
    const latin = CONFUSABLE.get(ch) || CONFUSABLE.get(ch.toLowerCase());
    if (latin) { out += latin; mapped = true; continue; }
    out += ch;
  }
  return { skeleton: out, mapped };
}

// The popular name this one reads as, or null. A pure ASCII name is not this rule's
// business: it has its own spelling and the edit-distance rules already cover it.
function lookAlike(name, topNames) {
  if (/^[\x00-\x7F]*$/.test(name)) return null;
  const { skeleton, mapped } = asciiSkeleton(name);
  if (!mapped || skeleton === name) return null;
  if (!topNames || !topNames.has(skeleton)) return null;
  return { as: skeleton };
}

const LOOK_ALIKE_AUDIENCE = 1000; // weekly downloads that make a name its own package

// Only the verdicts a look-alike can improve on: a name that already blocks keeps its
// own finding, because that finding is the more specific one.
function applyLookAlike(result, ctx) {
  const topNames = (ctx.otherNames || {})[result.ecosystem];
  const look = lookAlike(result.name, topNames);
  if (!look) return result;
  const weekly = result.info && result.info.downloads ? result.info.downloads.weekly : null;
  const audience = weekly === null ? null : weekly >= LOOK_ALIKE_AUDIENCE;
  // A name with its own audience is a package, not a typo, however it is spelled.
  if (audience) return result;
  const where = 'reads as ' + look.as + ' in another alphabet';
  // The rules this one replaces: "one keystroke from" counts the foreign letter as one
  // character and calls the same name a typo, and "not on the registry" misses why.
  const replaced = new Set(['near-name', 'near-name-two-edits', 'not-on-registry']);
  if (result.rule === 'not-on-registry') {
    return { verdict: 'block', rule: 'look-alike', reason: where + ', and no package by this name exists' };
  }
  if (replaced.has(result.rule)) {
    return {
      verdict: result.verdict,
      rule: 'look-alike',
      reason: where + (weekly === null ? '' : '; this name has ' + fmtCount(weekly) + ' downloads a week') +
        (result.verdict === 'block' ? ', which is not an audience of its own' : '')
    };
  }
  if (result.verdict === 'ok') {
    return {
      verdict: 'warn',
      rule: 'look-alike',
      reason: where + (weekly === null ? '; this name has no audience of its own' : '; this name has ' + fmtCount(weekly) + ' downloads a week')
    };
  }
  if (result.verdict === 'unknown') {
    // Nobody could check it and it reads as a popular name: the exit code stays 2, and
    // the reason a person reads is now the useful one.
    return { verdict: 'unknown', rule: 'look-alike', reason: where + ', and nobody could check this name' };
  }
  return result;
}

function judgeNpm(name, info, ctx) {
  // 24.4.0: two mirrors answered and disagreed. That is not a verdict about the name and it
  // is not nothing: the run cannot say which of the two answers an install will see.
  if (info && info.divergent) {
    const a = info.divergent.primary || {};
    const b = info.divergent.alternate || {};
    const say = (side) => (side.status === 200
      ? (side.latest ? 'has ' + side.latest : 'has the name')
      : 'answered ' + (side.status || 'nothing'));
    return { verdict: 'warn', rule: 'mirror-divergence',
      reason: 'the mirrors disagree: ' + (a.endpoint || 'the first') + ' ' + say(a) + ', ' +
        (b.endpoint || 'the second') + ' ' + say(b),
      divergent: info.divergent };
  }
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  // A name on the popular list is real whether or not the network was asked.
  if (ctx.topNames.has(name)) return { verdict: 'ok', rule: 'clean', reason: 'well known package' };
  if (info && info.refused) {
    return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'npm') };
  }
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  // A wrong scope is its own typosquat shape: @tyeps/lodash reads as @types/lodash.
  const scope = scopeTypo(name);
  if (scope) {
    const bare = name.split('/')[1] || '';
    const fixable = bare && ctx.topNames.has(bare) ? { name: scope.scope + '/' + bare, weekly: 0, distance: 1 } : null;
    return {
      verdict: 'block',
      rule: 'scope-typo',
      reason: 'the scope ' + name.split('/')[0] + ' is one keystroke from ' + scope.scope +
        (fixable ? ' - did you mean ' + fixable.name + '?' : ''),
      near: fixable
    };
  }

  if (info.status === 404) {
    // 16.2.0: the same words in a different order is a different mistake from a
    // misspelled one, and it is a likelier one: the person knew every word.
    const swapped = tokenOrder(name, ctx.popular);
    if (swapped) {
      return {
        verdict: 'block',
        rule: 'token-order',
        reason: 'not on npm - the same words as ' + swapped.name + ' in a different order' + familyHint('npm', swapped.name),
        near: { name: swapped.name, weekly: swapped.weekly, distance: 1 }
      };
    }
    // 16.3.0: a name built out of words is not a misspelling of anything, so there
    // is no name to suggest: the finding says what the name is made of and stops.
    const built = segmentOf(name, ctx);
    if (built) {
      return { verdict: 'block', rule: 'segmented-name',
        reason: 'not on npm - ' + segmentationSentence(built, name) + ', and no package by this name exists',
        near: null, segmentation: built };
    }
    const near = nearestFor(name, ctx);
    const hint = near ? ' - did you mean ' + near.name + '?' + evidenceOf(near) + familyHint('npm', near.name) : '';
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not on npm' + hint, near };
  }
  const body = info.body;
  const description = (body.description || '').toLowerCase();
  const isHolding = description.includes('security holding package') || /-security$/.test(body.latest || '');
  if (isHolding) {
    const near = nearestFor(name, ctx);
    return {
      verdict: 'block',
      rule: 'security-holding',
      reason: 'name is held by npm security' + (near ? ' - one keystroke from ' + near.name : ''),
      near
    };
  }
  const near = nearestFor(name, ctx);
  const weekly = info.downloads ? info.downloads.weekly : null;
  // A package with a real audience of its own is not a typo, even when the name
  // sits one letter from another popular package (safe-buffer / safer-buffer).
  if (near && near.distance === 1 && (weekly === null || weekly < SMALL_WEEKLY)) {
    // 16.3.0: a name built out of words is a name of its own, not a typosquat of the
    // name one of its parts came from. It is a warn at most, and it is never rewritten.
    const built = segmentOf(name, ctx);
    if (built) {
      return { verdict: 'warn', rule: 'segmented-name',
        reason: segmentationSentence(built, name) + (weekly === null ? ', downloads unknown' : '; it has ' + fmtCount(weekly) + ' downloads a week of its own'),
        near: null, segmentation: built };
    }
  }
  if (near && near.distance === 1 && weekly !== null && weekly < SMALL_WEEKLY) {
    return {
      verdict: 'block',
      rule: 'near-name',
      reason: 'one keystroke from ' + near.name + ' (' + fmtCount(near.weekly) + ' downloads/week)' + evidenceTail(near),
      near
    };
  }
  if (near && near.distance === 1 && weekly === null) {
    return { verdict: 'warn', rule: 'near-name', reason: 'one keystroke from ' + near.name + ', downloads unknown' + evidenceTail(near), near };
  }
  const age = daysSince(body.created);
  if (age !== null && age <= FRESH_DAYS && (body.maintainers || []).length <= 1 && (weekly === null || weekly < 1000)) {
    return {
      verdict: 'warn',
      rule: 'new-and-thin',
      reason: 'published ' + Math.max(0, Math.round(age)) + ' days ago by ' +
        (body.maintainers || []).length + ' maintainer, ' + fmtCount(weekly) + ' downloads/week' +
        (body.hasInstallScript ? ', has an install script' : '')
    };
  }
  // 10.2.0: a name that exists but nobody uses. This is the shape of a
  // registered hallucination rather than a typo, and it is the rule that catches
  // it: a placeholder package, published months ago, with no audience.
  if (age !== null && age <= 365 && weekly !== null && weekly < 100) {
    return {
      verdict: 'warn',
      rule: 'low-adoption',
      reason: 'exists, first published ' + Math.round(age) + ' days ago, ' + fmtCount(weekly) + ' downloads/week'
    };
  }
  if (near && near.distance === 2 && name.length >= 6 && near.weekly >= 5000000 &&
      weekly !== null && weekly < SMALL_WEEKLY && !segmentOf(name, ctx)) {
    return { verdict: 'warn', rule: 'near-name-two-edits', reason: 'two edits from ' + near.name + ' (' + fmtCount(near.weekly) + ' downloads/week)' + evidenceTail(near), near };
  }
  return { verdict: 'ok', rule: 'clean', reason: 'real package' + (weekly !== null ? ', ' + fmtCount(weekly) + ' downloads/week' : '') };
}

function judgePypi(name, info, ctx) {
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  // 10.1.0: the import-name table is read before anything else, because the
  // names in it are either absent from PyPI (cv2, yaml) or present as a stub
  // that points at the real distribution (PIL, sklearn, bs4). Both are the same
  // answer: the module name is not the name you install.
  const alias = aliasFor('pypi', name);
  if (alias) {
    const exists = !!(info && info.status === 200);
    return {
      verdict: exists ? 'warn' : 'block',
      rule: 'import-alias',
      reason: name + ' is ' + alias.package + "'s import name, not its PyPI name - install " + alias.package,
      near: { name: alias.package, weekly: 0, distance: 1 },
      alias: { package: alias.package }
    };
  }
  const normal = name.toLowerCase().replace(/[._-]+/g, '-');
  // A name on the popular list is real whether or not the network was asked.
  if (ctx.topNames.has(normal)) return { verdict: 'ok', rule: 'clean', reason: 'well known package' };
  if (info && info.refused) {
    return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'PyPI') };
  }
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 404) {
    const built = segmentOf(name, ctx);
    if (built) {
      return { verdict: 'block', rule: 'segmented-name',
        reason: 'not on PyPI - ' + segmentationSentence(built, name) + ', and no package by this name exists',
        near: null, segmentation: built };
    }
    const near = nearestFor(name, ctx);
    const hint = near ? ' - did you mean ' + near.name + '?' + evidenceOf(near) + familyHint('pypi', near.name) : '';
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not on PyPI' + hint, near };
  }
  const body = info.body;
  const near = nearestFor(name, ctx);
  if (near && near.distance === 1 && segmentOf(name, ctx)) {
    const built = segmentOf(name, ctx);
    return { verdict: 'warn', rule: 'segmented-name',
      reason: segmentationSentence(built, name) + '; it is a package of its own', near: null, segmentation: built };
  }
  if (near && near.distance === 1) {
    // PyPI publishes no download counts, so one edit alone is a warning.
    // A thin package (few files, no project links) is the typosquat shape.
    const thin = body.fileCount < 5 && !body.hasProjectUrls;
    return {
      verdict: thin ? 'block' : 'warn',
      rule: 'near-name',
      reason: 'one keystroke from ' + near.name + (thin ? ', thin package with no project links' : '') + evidenceTail(near),
      near
    };
  }
  const age = daysSince(body.firstUpload);
  if (age !== null && age <= FRESH_DAYS && !body.hasProjectUrls) {
    return { verdict: 'warn', rule: 'new-and-thin', reason: 'first uploaded ' + Math.max(0, Math.round(age)) + ' days ago, no project links' };
  }

  return { verdict: 'ok', rule: 'clean', reason: 'real package' };
}

// A pinned version is judged after the name question, because a version cannot
// be published for a name that does not exist. versionInfo is what the registry
// said about that one version, or null when nobody asked.
function applyPin(result, versionInfo, version, registry) {
  if (!version) return result;
  // The version belongs to the distribution, and an alias finding has already
  // said which one that is. Judging PIL's pin against PIL's own versions would
  // report a version problem for a package nobody is installing.
  if (result.alias) return result;
  if (result.verdict === 'block') return result; // the name is the bigger problem
  if (versionInfo && versionInfo.status === 404) {
    return {
      verdict: 'block',
      rule: 'not-on-registry',
      reason: 'version ' + version + ' is not published on ' + registry,
      near: result.near
    };
  }
  if (!versionInfo) {
    if (result.verdict === 'unknown') return result;
    // An unchecked pin is not a pin that passed.
    return {
      verdict: 'unknown',
      rule: 'unknown',
      reason: result.reason + ', but pinned version ' + version + ' was not checked (offline or no recorded answer)'
    };
  }
  return { ...result, reason: result.reason + ', version ' + version + ' published' };
}

// 12.7.0: the name is right and the release is not. A deprecated version, a yanked
// crate and a yanked PyPI release are the same shape: the pin resolves, so nothing
// fails, and the thing it resolves to is one the publisher or the registry has taken
// back. It is a warning about the version, never an error about the name, and it
// carries the date the registry publishes - naming which date it is, because npm
// publishes no deprecation date and PyPI no yank date.
// 22.2.0: the version that is still installable. A withdrawn release is only half the
// answer - the person needs to know what to pin instead, and it has to be a version the
// registry would actually serve today.
function nearestInstallable(version, list, ecosystem) {
  if (!Array.isArray(list)) return null;
  const others = list.map(String).filter((v) => v !== String(version));
  if (!others.length) return null;
  const highest = ecosystem === 'pypi' ? require('./pep440.js').highest(others) : require('./semver.js').highest(others);
  return highest || null;
}

// 22.5.0: the version the range should have asked for. A pin that is too new has a right
// answer only sometimes - the newest version that both falls in the range and has been out
// long enough to have been read - and that is printed as a suggestion, never written. The typo
// fix has a right answer because the name is unique; a version rarely does, so this stops at
// naming one.
function nearestUsable(version, spec, versions, times, minAgeDays, now = new Date()) {
  if (!Array.isArray(versions) || !versions.length) return { why: 'no published version list to choose from' };
  if (!times || typeof times !== 'object' || !Object.keys(times).length) {
    return { why: 'the registry answer carried no per-version dates' };
  }
  const days = Number.isInteger(minAgeDays) ? minAgeDays : 0;
  if (!(days > 0)) return { why: 'no minimum age is set' };
  const aged = [];
  for (const text of versions.map(String)) {
    if (text === String(version)) continue;
    const at = times[text];
    if (!at) continue;
    const age = daysSince(at);
    if (age === null || age < days) continue;
    aged.push(text);
  }
  if (!aged.length) return { why: 'no other version is both in this range and old enough' };
  const hit = require('./semver.js').pick(aged, spec);
  if (!hit || hit.status !== 'satisfied' || !hit.satisfiedBy) {
    return { why: 'no other version in this range is old enough' };
  }
  const age = daysSince(times[hit.satisfiedBy]);
  return { version: hit.satisfiedBy, age: age === null ? null : Math.max(0, Math.round(age)) };
}

function applyReleaseState(result, versionInfo, version, registry, options) {
  if (!version || !versionInfo || versionInfo.status !== 200 || !versionInfo.body) return result;
  if (result.verdict !== 'ok') return result; // a blocked or unchecked name is the bigger question
  const body = versionInfo.body;
  const ecosystem = (options && options.ecosystem) || null;
  const installable = nearestInstallable(version, options && options.installable, ecosystem);
  const instead = installable
    ? ', and the nearest version still installable is ' + installable
    : ', and no other published version is known to be installable';
  const day = (iso) => (iso ? String(iso).slice(0, 10) : null);
  if (body.deprecated) {
    return {
      verdict: 'warn',
      rule: 'deprecated-version',
      reason: 'version ' + version + ' is deprecated on npm: "' + String(body.deprecated).replace(/\s+/g, ' ').trim() +
        '" - npm publishes no date for a deprecation, so none is claimed' + instead
    };
  }
  if (body.yanked) {
    const reason = body.yankedReason ? ' (' + String(body.yankedReason).replace(/\s+/g, ' ').trim() + ')' : '';
    if (registry === 'crates.io') {
      const when = day(body.yankedAt);
      return {
        verdict: 'warn',
        rule: 'yanked-release',
        reason: 'version ' + version + ' is yanked on crates.io' + reason +
          (when ? ', yanked ' + when : ', and the answer carried no yank date') +
          (day(body.publishedAt) ? ' (published ' + day(body.publishedAt) + ')' : '') + instead
      };
    }
    const uploaded = day(body.publishedAt);
    return {
      verdict: 'warn',
      rule: 'yanked-release',
      reason: 'version ' + version + ' is yanked on PyPI' + reason +
        (uploaded ? ', uploaded ' + uploaded : '') + ' - PyPI publishes no yank date, so none is claimed' + instead
    };
  }
  return result;
}

// A range is a set of versions. When nothing the registry publishes is in that
// set, the install cannot succeed, whatever the name is worth. `range` is what
// semver.pick returned, or null when there was nothing to read.
function applyRange(result, range) {
  if (!range) return result;
  if (result.alias) return result;
  // 22.7.0: a range only a prerelease satisfies says so, rather than resolving to one
  // silently or reading as a plain "nothing satisfies this". A prerelease installed by
  // accident is a support case that takes a day to find.
  if (range.status === 'prerelease-only' && result.verdict !== 'block') {
    return {
      verdict: 'warn',
      rule: 'prerelease-only',
      reason: 'no published version of ' + result.name + ' satisfies ' + range.spec +
        '; only ' + range.prerelease + ' does, and that is a prerelease' +
        (range.latest ? ' (latest is ' + range.latest + ')' : ''),
      near: result.near,
      range
    };
  }
  // A name that is already wrong is the finding; its range does not matter.
  if (range.status === 'unsatisfied' && result.verdict !== 'block') {
    // A dist-tag is a different question: the tag either exists on the package
    // or npm cannot resolve the install at all.
    const reason = range.tag
      ? 'no tag "' + range.tag + '" on this package' +
        (range.tags && range.tags.length ? ' (tags: ' + range.tags.join(', ') + ')' : '')
      : 'no published version satisfies ' + range.spec +
        (range.latest ? ' (latest is ' + range.latest + ')' : '');
    return { verdict: 'block', rule: 'unsatisfiable-range', reason, near: result.near, range };
  }
  if (range.status === 'satisfied') {
    if (result.verdict === 'block') return { ...result, range };
    const tail = range.tag
      ? ', tag ' + range.tag + ' is ' + range.satisfiedBy
      : ', ' + range.spec + ' satisfied by ' + range.satisfiedBy;
    return { ...result, reason: result.reason + tail, range };
  }
  // 22.1.0: a shape this tool does not read is not silence. The name may be perfectly
  // real, but nothing about the version was checked, and a clean verdict over a range
  // nobody read is the kind of clean that gets somebody's build broken later.
  // Only a settled name gets this rule: a name nobody could check is still unknown, and
  // turning that into a warning would be answering a question nobody asked.
  if (range.status === 'unchecked' && (result.verdict === 'ok' || result.verdict === 'warn')) {
    return {
      verdict: 'warn',
      rule: 'unparsed-range',
      reason: 'the range "' + (range.spec || '') + '" is not one this tool can read, so no version was checked',
      near: result.near,
      range
    };
  }
  return { ...result, range };
}

// Dependency age as policy. A package that went out yesterday has had no time
// to be read by anyone, and that is a fact about the release, not about the name.
// The policy is asked for explicitly, and when it is on, every name it cannot
// judge is counted: a policy nobody could apply is not a pass.
function applyAge(result, ctx) {
  // 22.4.0: the window can be per scope and per dependency kind, so it is asked for this
  // result rather than read once for the run. A number still means one window for everything.
  const days = ctx && typeof ctx.minAgeFor === 'function' ? ctx.minAgeFor(result) : (ctx && ctx.minAgeDays);
  if (!days || !(days > 0)) return result;
  const label = ctx && typeof ctx.minAgeLabel === 'function' ? ctx.minAgeLabel(result) : null;
  const body = result.info && result.info.status === 200 ? result.info.body : null;
  const iso = body ? body.latestPublished : null;
  const age = daysSince(iso);
  if (age === null) return { ...result, ageUnchecked: true };
  const found = { days: Math.max(0, Math.round(age)), min: days, published: iso };
  if (age >= days) return { ...result, age: found };
  // A name that is already a finding keeps the bigger finding: a missing package
  // is not made worse by being new, and the reason line stays one line.
  if (result.verdict !== 'ok') return { ...result, age: found };
  // 22.5.0: the version the range should have asked for. It is printed and never written -
  // a version suggestion is not a fix, and the range is the project's decision.
  const spec = result.range && result.range.spec ? result.range.spec : null;
  const suggestion = spec && body
    ? nearestUsable(result.version || body.latest, spec, body.versions, body.versionTimes, days)
    : { why: 'the pin is exact, so there is no range to choose within' };
  const hint = suggestion.version
    ? ', and ' + suggestion.version + ' satisfies ' + spec + (suggestion.age != null
      ? ' and is ' + suggestion.age + ' days old' : ' and is old enough')
    : ', and no other version in ' + (spec || 'the range') + ' is old enough to suggest';
  return {
    ...result,
    verdict: 'warn',
    rule: 'too-new',
    reason: 'the latest version was published ' + Math.max(0, Math.round(age)) +
      ' day(s) ago, under the ' + days + '-day minimum' + (label ? ' for ' + label : '') + hint,
    age: found,
    suggestion
  };
}

// Ruby's pessimistic operator is not semver: "~> 7.1.0" means >= 7.1.0 and
// < 7.2.0, and "~> 7.1" means >= 7.1 and < 8.0. Two shapes are translated here,
// because those are the two a Gemfile writes; anything else is left unchecked
// rather than guessed at.
function rubyRangeToSemver(spec) {
  const text = String(spec || '').trim();
  const m = /^~>\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(text);
  if (m) {
    const [major, minor, patch] = [Number(m[1]), m[2] === undefined ? null : Number(m[2]), m[3] === undefined ? null : Number(m[3])];
    if (minor === null) return '>=' + major + '.0.0 <' + (major + 1) + '.0.0';
    if (patch === null) return '>=' + major + '.' + minor + '.0 <' + (major + 1) + '.0.0';
    return '>=' + major + '.' + minor + '.' + patch + ' <' + major + '.' + (minor + 1) + '.0';
  }
  // ">= 4.0.1", ">= 4.0.1, < 5" and friends are already comparable once the
  // commas become spaces.
  // A comparator chain of numbers and dots only. A prerelease ("1.0.0.beta"), a
  // wildcard or a word is a shape this tool does not read, and saying so is
  // better than feeding it to a semver parser that will guess.
  // 22.1.0: the space after the operator is Ruby's, not the parser's: ">= 5.0" is a
  // comparator chain the range reader can hold once it is written the way semver reads it.
  if (/^[<>=~ ]*\d/.test(text) && !/[*A-Za-z]/.test(text)) {
    return text.replace(/,/g, ' ').replace(/([<>=~]+)\s+/g, '$1').trim();
  }
  return null;
}

// One reason for a registry that said no, so every ecosystem says the same thing in
// the same words: which registry, which status, and which endpoint when it was a feed
// rather than the public one.
function refusedReason(info, registryName) {
  const status = info && info.httpStatus ? ' (HTTP ' + info.httpStatus + ')' : ' (no answer)';
  const where = info && info.endpoint ? ' at ' + info.endpoint : '';
  // 24.1.0: the sentence is the status's own sentence. A 401 and a 403 are different
  // facts about the registry, and neither of them is a name that does not exist.
  const fact = statusFact(info && info.httpStatus);
  if (fact.outcome !== 'not-on-registry' && !(info && info.throttled)) {
    return fact.sentence(registryName) + status + where + ', so nothing was checked - ' + fact.meaning;
  }
  // A throttled registry is a different fact from a refusing one: it asked us to slow
  // down, we did, and it still said no. A person reading the finding needs to know which.
  if (info && info.throttled) {
    const tries = info.retries || 0;
    return registryName + ' throttled the scan' + status + where + ' after ' + tries +
      ' retr' + (tries === 1 ? 'y' : 'ies') + ', so nothing was checked';
  }
  return registryName + ' refused' + status + where + ', so nothing was checked';
}

// One reason for a name nobody had time to ask about, so every ecosystem says the
// same thing in the same words.
function timedOutReason() {
  return 'not reached within the --timeout budget, so nothing was checked';
}

// A name that is not on the registry its manifest asks about, but is a package in
// another ecosystem, is its own finding: somebody copied a name from the wrong
// file, and the install fails for a reason that looks like a typo and is not.
const ECOSYSTEM_NAMES = { npm: 'npm', pypi: 'PyPI', cargo: 'crates.io', rubygems: 'rubygems.org', packagist: 'packagist', maven: 'Maven Central', nuget: 'NuGet', go: 'the Go module proxy', pub: 'pub.dev', hex: 'hex.pm', swift: 'github.com', cocoapods: 'CocoaPods trunk', hackage: 'Hackage', julia: 'the General registry', conda: 'conda-forge', cran: 'CRAN' };

function applyWrongEcosystem(result, ctx) {
  // Only a name the registry answered "not here" for is worth this question. A name
  // nobody could check is not a name that is missing: claiming it belongs to another
  // ecosystem would be a guess, and a wrong one for every real package nobody
  // recorded (redis is on PyPI and on npm).
  if (result.verdict !== 'block' || result.rule !== 'not-on-registry') return result;
  // 11.7.0: a conda name is never compared with a PyPI name. The namespaces look
  // the same and are not, and a suggestion across them is confident nonsense.
  if (result.ecosystem === 'conda') return result;
  const name = String(result.name || '');
  const bare = name.toLowerCase();
  for (const [ecosystem, names] of Object.entries(ctx.otherNames || {})) {
    if (ecosystem === result.ecosystem) continue;
    const hit = names.has(bare) || names.has(bare.replace(/[._-]+/g, '-'));
    if (!hit) continue;
    return {
      ...result,
      verdict: 'block',
      rule: 'wrong-ecosystem',
      reason: 'not on ' + (ECOSYSTEM_NAMES[result.ecosystem] || result.ecosystem) + ', but it is a ' +
        (ECOSYSTEM_NAMES[ecosystem] || ecosystem) + ' package - this manifest mixes ecosystems',
      otherEcosystem: ecosystem,
      near: result.near || null
    };
  }
  return result;
}

// One sentence per rule, used by `explain` and by docs/RULES.md.
const RULES = {
  'vendored-package': 'A package sits in a vendored directory that the lock does not mention. It installs anyway and every check this tool makes is blind to it, which is what a hand-copied package looks like.',
  'missing-action': 'The workflow uses an action whose repository GitHub does not have. The build fails at the first step that needs it, and a made-up action is the same mistake as a made-up package in a place nobody scans.',
  'action-unchecked': 'The workflow uses an action this run could not check: GitHub was rate limiting, the network failed, or the run is offline with no recorded answer. Unknown is not clean.',
  'unknown-mapping': 'The import name is not in the shipped map from import names to distributions, so this tool does not know which package to judge. Checking the import string as a distribution would check the wrong name and call the difference a typo.',
  'undeclared-import': 'The code imports a package the manifest never declares. The import is usually written first and the manifest entry never follows, and the build fails on a name that was never installed. It is not a typo: it is a dependency the tree does not know it has.',
  'not-on-registry': 'The registry has no package by this name. Either it is a typo, or it is a name an AI made up.',
  'token-order': 'The name is made of the same words as a popular package, in a different order. Nobody mistypes a word into another word: they knew every word and put them in the wrong order, which is a likelier mistake than a misspelling and a likelier one to be made twice.',
  'import-alias': 'The name is the module you import, not the package you install. The right name is in the table beside it, so the fix is a rename and not a guess.',
  'missing-integrity': 'The lock entry has no integrity hash and no resolved URL, so nothing records what was downloaded or from where. That is evidence the lock was written by hand or by a tool that is not the package manager; it is not evidence that the package is bad.',
  'dependency-confusion': 'A name this project treats as private also exists on the public registry. Whichever one an install resolves is not obvious to the person running it, and one of the two is somebody else\'s code.',
  'archived-package': 'The package was on CRAN and has been archived: it still installs, from the archive rather than the current index. That is a fact about its maintenance, not a reason to think the name is wrong.',
  'uuid-mismatch': 'Julia packages are keyed by UUID, and the manifest pins a different one than the registry holds under that name. The name is right and the package is not the one the registry knows, which a name check cannot see.',
  'unsatisfiable-peer': 'The name is right and the requirement cannot be met: the project asks for a peer that its locked tree does not contain. Reporting that as a typo sends somebody looking for a misspelling that is not there.',
  'dead-override': 'An override forces a version of a package that nothing in the project depends on. It is not dangerous, it is stale: the dependency it was written for is gone, and the override stayed.',
  'low-adoption': 'The package exists, is under a year old and has almost no downloads. That is not a crime, but it is the shape of a name registered to prove a point, and it is what a hallucinated name looks like once somebody claims it.',
  'unsatisfiable-range': 'The name is real, but no version the registry publishes is inside the range the project asks for, so the install cannot resolve.',
  'unparsed-range': 'The name is real, but the range is a shape this tool cannot read, so nothing about the version was checked. Silence would read as clean.',
  'prerelease-only': 'Nothing published satisfies the range except a prerelease. The install cannot succeed as written, and the version that would satisfy it is one nobody chose on purpose.',
  'end-of-life-runtime': 'The tree asks for a runtime branch that has passed the date its maintainers gave for support. An unsupported runtime receives no fixes, so a vulnerability in it stays a vulnerability.',
  'drift': 'The same package is asked for at more than one version in this tree. A bug that only happens in one directory is usually two versions of one dependency.',
  'downgrade': 'The version a lock resolves is lower than the version the manifest asks for. That is how a rollback looks, and also how a mistake looks.',
  'security-holding': 'npm has taken this name over and serves an empty placeholder from it, so installing it gives you nothing that anyone meant.',
  'mirror-divergence': 'Two mirrors for one ecosystem answered differently for the same name. A team behind a proxy has two sources of truth, and the run cannot say which answer an install will see.',
  'near-name': 'The name sits one edit from a popular package, and the name itself has no audience of its own. That is the shape of a typosquat.',
  'related-name': 'The name is a popular name with a variant marker on it, or the name a variant was made from: the same name, not a different word. It is a note and never a finding, because the marker says which spelling the project chose and nothing about whether the name is wrong.',
  'segmented-name': 'The name is built out of words: two popular names joined, or one popular name with a word beside it. Nobody mistyped a word into another word, so this is a name somebody composed, not a misspelling of the name it resembles.',
  'scope-typo': 'The scope is one keystroke from a scope people actually use. The package inside it may be the real name, which is exactly why it installs.',
  'wrong-ecosystem': 'The name is a package in another ecosystem, not this one. Somebody copied it from the wrong manifest, and the install fails for a reason that looks like a typo.',
  'maintainer-changed': 'The set of people who can publish this package is not the set recorded in the snapshot this tool shipped, so the package that was safe when it was recorded is published by somebody else now.',
  'maintainer-set-changed': 'Somebody was added to the list of accounts that can publish this package, and nobody was removed. A takeover is usually an account added rather than the only account removed, so the set is the fact worth reporting.',
  'invalid-signature': 'The registry served a release its own published key does not vouch for. Unlike an unsigned package, which is the normal state of most of the registry, this is the one case where the bytes do not match what was signed.',
  'deprecated-version': 'The name is right and the release is not: the publisher marked this exact version deprecated, and npm publishes the message with it.',
  'yanked-release': 'The registry took this release out of circulation: a yanked crate, or a yanked PyPI release. The name is right and the version is not, so a pin to it is the thing to look at.',
  'cross-ecosystem-squat': 'A name that is popular in one ecosystem has been claimed in another registry recently, by accounts that are not the accounts publishing it here. That is evidence, not a verdict: nobody can see intent, so the finding names the dates and the accounts and stops.',
  'unattested-release': 'The release publishes no attestation, so nothing proves which source and build produced it. Only asked for with --require-provenance.',
  'too-new': 'The latest version went out more recently than the minimum age you set. Nothing about the name, everything about the release: give it time to be read.',
  'near-name-two-edits': 'The name sits two edits from a very popular package. Not proof, but worth a second look.',
  'look-alike': 'The name reads as a popular package in a different alphabet: Cyrillic or Greek letters that render the same. Nobody types that by accident, and the two names are two different packages.',
  'new-and-thin': 'The package is new, has one maintainer, and almost no downloads. That is not a crime, but it is how a malicious package starts.',
  clean: 'The name is on the registry, has a real audience, and is not one edit from something else that people mean.',
  unknown: 'The registry could not be asked, so nothing is known either way.'
};

// packagist.org: a vendor/package name, no download count, so one keystroke from a
// popular package is a warning rather than a block, the same shape PyPI gets.
function judgePackagist(name, info, ctx) {
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (ctx.topNames.has(name.toLowerCase())) return { verdict: 'ok', rule: 'clean', reason: 'well known package' };
  if (info && info.refused) {
    return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'crates.io') };
  }
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 404) {
    const near = nearestFor(name, ctx);
    const hint = near ? ' - did you mean ' + near.name + '?' : '';
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not on packagist.org' + hint, near };
  }
  const body = info.body;
  const near = nearestFor(name, ctx);
  if (near && near.distance === 1) {
    return { verdict: 'warn', rule: 'near-name', reason: 'one keystroke from ' + near.name, near };
  }
  return { verdict: 'ok', rule: 'clean', reason: 'real package' };
}

// Maven Central: a groupId:artifactId coordinate, no download count, so a name one
// keystroke from a popular coordinate warns rather than blocks.
function judgeMaven(name, info, ctx) {
  if (ctx.topNames.has(name)) return { verdict: 'ok', rule: 'clean', reason: 'well known artifact' };
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (info && info.refused) {
    return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'the Go module proxy') };
  }
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 404) {
    const near = nearestFor(name, ctx);
    const hint = near ? ' - did you mean ' + near.name + '?' : '';
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not on Maven Central' + hint, near };
  }
  const near = nearestFor(name, ctx);
  if (near && near.distance === 1) {
    return { verdict: 'warn', rule: 'near-name', reason: 'one keystroke from ' + near.name, near };
  }
  return { verdict: 'ok', rule: 'clean', reason: 'real artifact' };
}

// NuGet ids are case-insensitive, and the flat container answers for the id itself.
// It publishes no download count, so one keystroke from a popular id is a warning
// rather than a block, the same shape Maven gets.
// 11.1.0: pub.dev judges a Dart name the same way every other registry does,
// because the question is the same question: does this name exist, and is it one
// keystroke from one that does.
// 11.2.0: hex.pm judges an Elixir name the same way. The lock is Erlang term
// syntax, so the reader takes a documented subset of it and the registry does the
// rest of the work.
// 11.3.0: a Swift package is a repository, and a repository is asked for its
// tags. The identity is not a name anybody registers, so the only honest answer
// to "does it exist" is whether the repository is there and has versions.
// 11.4.0: a pod is a name the trunk holds, so the question is the same one npm
// gets. The difference is only where the answer comes from.
// 11.5.0: Hackage. The index answers existence; there is no version list to read
// without the tar, so the verdict never claims more than the index holds.
// 11.6.0: Julia. Two findings, kept apart: the name is not registered at all, or
// the name is registered to a different UUID than the manifest pins. The second is
// the one a name check cannot see, and it is exactly what a name-keyed registry
// gets wrong.
// 11.7.0: conda. The shadowing rule is explicit here: conda names and PyPI names
// are different namespaces that look the same, so nothing in this verdict ever
// suggests a PyPI package. Getting that wrong produces confident nonsense.
// 11.8.0: CRAN. An archived package installs from the archive, so calling it
// missing would send somebody to fix something that is not broken. It is reported
// as archived, which is its own fact.
function judgeCran(name, info, ctx) {
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (info && info.refused) return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'CRAN') };
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 200 && info.body && info.body.archived) {
    return { verdict: 'warn', rule: 'archived-package', reason: 'archived on CRAN: it installs from the archive, not from the current index' };
  }
  if (info.status === 404) {
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not on CRAN, and not in its archive either' };
  }
  const latest = info.body && info.body.latest;
  return { verdict: 'ok', rule: 'clean', reason: 'real package' + (latest ? ', current version ' + latest : '') };
}

function judgeConda(name, info, ctx) {
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (info && info.refused) return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'anaconda.org') };
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 404) {
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not on conda-forge, so the conda environment cannot resolve it' };
  }
  const versions = (info.body && info.body.versions) || [];
  return { verdict: 'ok', rule: 'clean', reason: 'real conda package' + (versions.length ? ', ' + versions.length + ' version(s)' : '') };
}

function judgeJulia(name, info, ctx) {
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (info && info.noIndex) {
    return { verdict: 'unknown', rule: 'unknown', reason: 'no Julia registry at ' + info.indexFile + ': run `slopwright update-db julia`, or point SLOPWRIGHT_JULIA_INDEX at one' };
  }
  if (info && info.notInIndex) {
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not in the General registry (' + info.indexCount + ' packages at ' + info.indexFile + ')' };
  }
  if (info && info.refused) return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'the General registry') };
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.body && info.body.uuidMismatch) {
    return {
      verdict: 'block',
      rule: 'uuid-mismatch',
      reason: 'the registry has ' + name + ' at ' + info.body.uuid + ', and this manifest pins ' + info.body.pinned
    };
  }
  return { verdict: 'ok', rule: 'clean', reason: 'in the General registry, UUID matches' };
}

function judgeHackage(name, info, ctx) {
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (info && info.noIndex) {
    return { verdict: 'unknown', rule: 'unknown', reason: 'no Hackage index at ' + info.indexFile + ': run `slopwright update-db hackage`, or point SLOPWRIGHT_HACKAGE_INDEX at one' };
  }
  if (info && info.notInIndex) {
    return { verdict: 'unknown', rule: 'unknown', reason: 'not in the local Hackage index (' + info.indexCount + ' names at ' + info.indexFile + '), so nothing was claimed either way' };
  }
  if (info && info.refused) return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'Hackage') };
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 200) return { verdict: 'ok', rule: 'clean', reason: 'in the Hackage index' };
  return { verdict: 'unknown', rule: 'unknown', reason: 'the index gave no answer for this name' };
}

function judgeCocoapods(name, info, ctx) {
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (info && info.refused) return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'the CocoaPods trunk') };
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 404) {
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not on the CocoaPods trunk' };
  }
  const versions = (info.body && info.body.versions) || [];
  return { verdict: 'ok', rule: 'clean', reason: 'real pod' + (versions.length ? ', ' + versions.length + ' version(s)' : '') };
}

function judgeSwift(name, info, ctx) {
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (info && info.notARepository) {
    return { verdict: 'unknown', rule: 'unknown', reason: 'this pin is not a github repository, so nothing could be asked about it' };
  }
  if (info && info.refused) return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'github.com') };
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 404) {
    return { verdict: 'block', rule: 'not-on-registry', reason: 'no repository at that URL, so the pin cannot resolve' };
  }
  const versions = (info.body && info.body.versions) || [];
  if (!versions.length) {
    return { verdict: 'warn', rule: 'new-and-thin', reason: 'the repository exists and has no tags, so no version can be pinned' };
  }
  return { verdict: 'ok', rule: 'clean', reason: 'repository found, ' + versions.length + ' tag(s), latest ' + versions[0] };
}

function judgeHex(name, info, ctx) {
  const key = String(name).toLowerCase();
  if (ctx.topNames.has(key)) return { verdict: 'ok', rule: 'clean', reason: 'well known package' };
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (info && info.refused) return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'hex.pm') };
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 404) {
    const near = nearestFor(key, ctx);
    const hint = near ? ' - did you mean ' + near.name + '?' : '';
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not on hex.pm' + hint, near };
  }
  const near = nearestFor(key, ctx);
  if (near && near.distance === 1) {
    return { verdict: 'warn', rule: 'near-name', reason: 'one keystroke from ' + near.name, near };
  }
  return { verdict: 'ok', rule: 'clean', reason: 'real package' };
}

function judgePub(name, info, ctx) {
  const key = String(name).toLowerCase();
  if (ctx.topNames.has(key)) return { verdict: 'ok', rule: 'clean', reason: 'well known package' };
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (info && info.refused) return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'pub.dev') };
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 404) {
    const near = nearestFor(key, ctx);
    const hint = near ? ' - did you mean ' + near.name + '?' : '';
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not on pub.dev' + hint, near };
  }
  const near = nearestFor(key, ctx);
  if (near && near.distance === 1) {
    return { verdict: 'warn', rule: 'near-name', reason: 'one keystroke from ' + near.name, near };
  }
  return { verdict: 'ok', rule: 'clean', reason: 'real package' };
}

function judgeNuget(name, info, ctx) {
  const key = String(name).toLowerCase();
  if (ctx.topNames.has(key)) return { verdict: 'ok', rule: 'clean', reason: 'well known package' };
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (info && info.refused) {
    return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'rubygems.org') };
  }
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 404) {
    const near = nearestFor(key, ctx);
    const hint = near ? ' - did you mean ' + near.name + '?' : '';
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not on NuGet' + hint, near };
  }
  const near = nearestFor(key, ctx);
  if (near && near.distance === 1) {
    return { verdict: 'warn', rule: 'near-name', reason: 'one keystroke from ' + near.name, near };
  }
  return { verdict: 'ok', rule: 'clean', reason: 'real package' };
}

// rubygems.org publishes a download count, so the npm shape works here: a name
// one keystroke from a popular gem, with no audience of its own, is a typosquat.
function judgeRubygems(name, info, ctx) {
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (ctx.topNames.has(name)) return { verdict: 'ok', rule: 'clean', reason: 'well known gem' };
  if (info && info.refused) {
    return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'packagist.org') };
  }
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 404) {
    const near = nearestFor(name, ctx);
    const hint = near ? ' - did you mean ' + near.name + '?' : '';
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not a gem on rubygems.org' + hint, near };
  }
  const body = info.body;
  const near = nearestFor(name, ctx);
  const downloads = typeof body.downloads === 'number' ? body.downloads : null;
  if (near && near.distance === 1) {
    const small = downloads === null || downloads < SMALL_WEEKLY;
    return {
      verdict: small ? 'block' : 'warn',
      rule: 'near-name',
      reason: 'one keystroke from ' + near.name +
        (downloads === null ? ', downloads unknown' : ', ' + fmtCount(downloads) + ' downloads'),
      near
    };
  }
  const age = daysSince(body.created);
  if (age !== null && age <= FRESH_DAYS && !body.hasProjectUrls && (downloads === null || downloads < 1000)) {
    return {
      verdict: 'warn',
      rule: 'new-and-thin',
      reason: 'pushed ' + Math.max(0, Math.round(age)) + ' days ago with no project links'
    };
  }
  return { verdict: 'ok', rule: 'clean', reason: 'real gem' + (downloads !== null ? ', ' + fmtCount(downloads) + ' downloads' : '') };
}

// crates.io: total and recent downloads are published, so the npm shape works.
function judgeCargo(name, info, ctx) {
  if (info && info.timedOut) return { verdict: 'unknown', rule: 'unknown', reason: timedOutReason(info, ctx) };
  if (ctx.topNames.has(name)) return { verdict: 'ok', rule: 'clean', reason: 'well known crate' };
  if (info && info.refused) {
    return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'Maven Central') };
  }
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  const near = nearestFor(name, ctx);
  if (info.status === 404) {
    const hint = near ? ' - did you mean ' + near.name + '?' : '';
    return { verdict: 'block', rule: 'not-on-registry', reason: 'not on crates.io' + hint, near };
  }
  const body = info.body || {};
  // crates.io treats - and _ as the same character, so serde-json is serde_json.
  const same = (a, b) => String(a).replace(/_/g, '-') === String(b).replace(/_/g, '-');
  if (near && near.distance === 1 && !same(near.name, name) && (body.recent || 0) < 5000) {
    return {
      verdict: 'block',
      rule: 'near-name',
      reason: 'one keystroke from ' + near.name + ' (' + fmtCount(body.recent || 0) + ' downloads in 90 days)',
      near
    };
  }
  if (near && near.distance === 1 && !same(near.name, name) && (body.recent || 0) < 50000) {
    return { verdict: 'warn', rule: 'near-name', reason: 'one keystroke from ' + near.name, near };
  }
  return {
    verdict: 'ok',
    rule: 'clean',
    reason: 'real crate' + (body.maxVersion ? ', latest ' + body.maxVersion : '') +
      (body.recent ? ', ' + fmtCount(body.recent) + ' downloads in 90 days' : '')
  };
}

// Go: a module path is a URL, so a typo in the host or the org simply does not
// resolve. Existence is the check; there is no name-distance rule to apply.
function judgeGo(path_, info, versionInfo, version) {
  if (info && info.refused) {
    return { verdict: 'unknown', rule: 'unknown', reason: refusedReason(info, 'NuGet') };
  }
  if (!info) return { verdict: 'unknown', rule: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 404) {
    return { verdict: 'block', rule: 'not-on-registry', reason: 'no such module on the Go module proxy' };
  }
  const versions = (info.body && info.body.versions) || 0;
  const wanted = (versionInfo && versionInfo.version) || version || null;
  if (versionInfo && versionInfo.status === 404) {
    return {
      verdict: 'block',
      rule: 'not-on-registry',
      reason: 'version ' + wanted + ' is not published on the Go module proxy'
    };
  }
  // A version we could not check is not a version that passed.
  if (versionInfo === null && wanted) {
    return {
      verdict: 'unknown',
      rule: 'unknown',
      reason: 'module exists, but ' + wanted + ' was not checked (offline or no recorded answer)'
    };
  }
  return {
    verdict: 'ok',
    rule: 'clean',
    reason: 'module exists, ' + versions + ' tagged version(s)' + (wanted ? ', ' + wanted + ' published' : '')
  };
}

// What each rule means in practice: the severity it carries unless a policy says
// otherwise, and the ecosystems it can fire in. This is the catalogue `--rules-json`
// prints and docs/RULES.md is checked against, so it lives beside the sentences rather
// than in a second list that can drift.
const ALL = ['npm', 'pypi', 'cargo', 'go', 'rubygems', 'packagist', 'maven', 'nuget', 'pub', 'hex', 'swift', 'cocoapods', 'hackage', 'julia', 'conda', 'cran'];
const RULE_META = {
  'vendored-package': { severity: 'warn', ecosystems: ['npm', 'packagist'] },
  // A workflow action is not a registry name: the ecosystems list stays empty, because a
  // registry is what every other rule is about.
  'missing-action': { severity: 'block', ecosystems: [] },
  'action-unchecked': { severity: 'unknown', ecosystems: [] },
  'unknown-mapping': { severity: 'warn', ecosystems: ['pypi'] },
  'undeclared-import': { severity: 'warn', ecosystems: ['npm'] },
  'not-on-registry': { severity: 'block', ecosystems: ALL },
  'token-order': { severity: 'block', ecosystems: ['npm', 'pypi', 'rubygems', 'packagist', 'cargo'] },
  'import-alias': { severity: 'block', ecosystems: ['pypi'] },
  // PyPI publishes no download counts, so the audience half of this rule cannot
  // be measured there, and a rule that guessed would be worse than a rule that
  // stays where the evidence is.
  'low-adoption': { severity: 'warn', ecosystems: ['npm'] },
  'dead-override': { severity: 'warn', ecosystems: ['npm', 'packagist'] },
  'unsatisfiable-peer': { severity: 'block', ecosystems: ['npm'] },
  'missing-integrity': { severity: 'warn', ecosystems: ['npm'] },
  'uuid-mismatch': { severity: 'block', ecosystems: ['julia'] },
  'archived-package': { severity: 'warn', ecosystems: ['cran'] },
  'dependency-confusion': { severity: 'block', ecosystems: ['npm'] },
  'unsatisfiable-range': { severity: 'block', ecosystems: ['npm', 'pypi', 'cargo', 'rubygems', 'packagist'] },
  'unparsed-range': { severity: 'warn', ecosystems: ['npm', 'pypi', 'cargo', 'rubygems', 'packagist'] },
  'prerelease-only': { severity: 'warn', ecosystems: ['npm', 'pypi', 'cargo', 'rubygems', 'packagist'] },
  'end-of-life-runtime': { severity: 'warn', ecosystems: ['npm', 'pypi', 'cargo', 'rubygems', 'packagist', 'go'] },
  'drift': { severity: 'warn', ecosystems: ['npm', 'pypi', 'cargo', 'rubygems', 'packagist', 'maven', 'nuget', 'go', 'pub', 'hex'] },
  'downgrade': { severity: 'warn', ecosystems: ['npm', 'pypi', 'cargo', 'rubygems', 'packagist', 'maven', 'nuget', 'go', 'pub', 'hex'] },
  'security-holding': { severity: 'block', ecosystems: ['npm'] },
  'mirror-divergence': { severity: 'warn', ecosystems: ['npm'] },
  'near-name': { severity: 'block', ecosystems: ALL },
  // Fires where the name list and the registry answer are both read: the join and the
  // affix are facts about the popular list, and both ecosystems ship one.
  'segmented-name': { severity: 'block', ecosystems: ['npm', 'pypi'] },
  // A note, never a verdict: it cannot block, cannot warn, and never appears as a
  // finding, so it cannot count against a project in the false-positive check.
  'related-name': { severity: 'ok', ecosystems: ALL },
  'scope-typo': { severity: 'block', ecosystems: ['npm'] },
  'wrong-ecosystem': { severity: 'block', ecosystems: ALL },
  'too-new': { severity: 'warn', ecosystems: ['npm', 'pypi', 'cargo'] },
  'near-name-two-edits': { severity: 'warn', ecosystems: ['npm', 'pypi', 'cargo'] },
  'look-alike': { severity: 'block', ecosystems: ALL },
  'new-and-thin': { severity: 'warn', ecosystems: ['npm', 'pypi', 'cargo', 'rubygems'] },
  'maintainer-changed': { severity: 'warn', ecosystems: ['npm'] },
  'maintainer-set-changed': { severity: 'warn', ecosystems: ['npm'] },
  'unattested-release': { severity: 'warn', ecosystems: ['npm', 'pypi'] },
  'cross-ecosystem-squat': { severity: 'warn', ecosystems: ['npm', 'pypi', 'cargo'] },
  'invalid-signature': { severity: 'block', ecosystems: ['npm'] },
  'deprecated-version': { severity: 'warn', ecosystems: ['npm'] },
  'yanked-release': { severity: 'warn', ecosystems: ['pypi', 'cargo'] },
  clean: { severity: 'ok', ecosystems: ALL },
  unknown: { severity: 'unknown', ecosystems: ALL }
};

// The catalogue, in one shape, from the two things that define a rule: its sentence and
// its metadata. A rule with no metadata is a rule nobody described, and that is an error.
function catalogue() {
  return Object.keys(RULES).map((id) => {
    const meta = RULE_META[id];
    if (!meta) throw new Error('rule ' + id + ' has no metadata in RULE_META');
    const entry = { id, sentence: RULES[id], severity: meta.severity, ecosystems: meta.ecosystems.slice() };
    // 13.6.0: a rule that has a replacement says so here, so a policy naming it can be
    // told which one to use instead of reading as a rule that stopped firing.
    if (meta.deprecated) entry.deprecated = { replacement: meta.deprecated.replacement, since: meta.deprecated.since || null };
    return entry;
  });
}

// 16.5.0: every judge returns through here, so a variant of a popular name carries its
// note whichever rule answered. The wrapper adds a field and changes no verdict.
function noted(judge) {
  return function (name, info, ctx) {
    const out = withNote(judge(name, info, ctx), name, ctx);
    // 24.9.0: an answer out of a stale snapshot says so. The verdict is the record's, and the
    // sentence is what changes, because an offline answer is only as good as its date.
    // 25.8.0: an answer out of the archive says how old it is, in the same words a stale
    // snapshot uses, because the reader's question is the same one.
    const archived = info && info.fromArchive ? info.archiveAge : null;
    if (archived) {
      const how = archived.days === null ? 'an undated archive answer' : 'the archive, ' + archived.days + ' days old';
      return Object.assign({}, out, { reason: out.reason + ', from ' + how, archiveAge: archived });
    }
    const age = info && info.snapshotAge;
    if (!age || !age.stale) return out;
    const how = age.days === null ? 'an undated snapshot' : 'a snapshot ' + age.days + ' days old';
    return Object.assign({}, out, {
      reason: out.reason + ', from ' + how + ' - the registry may have moved since',
      snapshotAge: age
    });
  };
}

module.exports = {
  nearestUsable,
  now, nearestInstallable, lookAlike, asciiSkeleton, applyLookAlike, timedOutReason, rubyRangeToSemver, applyWrongEcosystem, judgeNpm: noted(judgeNpm), judgePypi: noted(judgePypi), judgeCargo: noted(judgeCargo), judgeGo: noted(judgeGo), judgeRubygems: noted(judgeRubygems), judgePackagist: noted(judgePackagist), judgeMaven: noted(judgeMaven), judgeNuget: noted(judgeNuget), judgePub: noted(judgePub), judgeHex: noted(judgeHex), judgeSwift: noted(judgeSwift), judgeCocoapods: noted(judgeCocoapods), judgeHackage: noted(judgeHackage), judgeJulia: noted(judgeJulia), judgeConda: noted(judgeConda), judgeCran: noted(judgeCran), applyPin, applyReleaseState, applyRange, applyAge, fmtCount, daysSince, RULES, RULE_META, catalogue, relatedOf, withNote };

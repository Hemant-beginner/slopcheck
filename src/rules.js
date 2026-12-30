'use strict';
const { nearest } = require('./distance.js');

const FRESH_DAYS = 30;
const SMALL_WEEKLY = 100000;

function daysSince(iso) {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return (Date.now() - t) / 86400000;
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
function judgeNpm(name, info, ctx) {
  if (!info) return { verdict: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  if (info.status === 404) {
    const near = nearest(name, ctx.popular, 2);
    const hint = near ? ' - did you mean ' + near.name + '?' : '';
    return { verdict: 'block', reason: 'not on npm' + hint, near };
  }
  const body = info.body;
  if (ctx.topNames.has(name)) return { verdict: 'ok', reason: 'well known package' };
  const description = (body.description || '').toLowerCase();
  const isHolding = description.includes('security holding package') || /-security$/.test(body.latest || '');
  if (isHolding) {
    const near = nearest(name, ctx.popular, 2);
    return {
      verdict: 'block',
      reason: 'name is held by npm security' + (near ? ' - one keystroke from ' + near.name : ''),
      near
    };
  }
  const near = nearest(name, ctx.popular, 2);
  const weekly = info.downloads ? info.downloads.weekly : null;
  // A package with a real audience of its own is not a typo, even when the name
  // sits one letter from another popular package (safe-buffer / safer-buffer).
  if (near && near.distance === 1 && weekly !== null && weekly < SMALL_WEEKLY) {
    return {
      verdict: 'block',
      reason: 'one keystroke from ' + near.name + ' (' + fmtCount(near.weekly) + ' downloads/week)',
      near
    };
  }
  if (near && near.distance === 1 && weekly === null) {
    return { verdict: 'warn', reason: 'one keystroke from ' + near.name + ', downloads unknown', near };
  }
  const age = daysSince(body.created);
  if (age !== null && age <= FRESH_DAYS && (body.maintainers || []).length <= 1 && (weekly === null || weekly < 1000)) {
    return {
      verdict: 'warn',
      reason: 'published ' + Math.max(0, Math.round(age)) + ' days ago by ' +
        (body.maintainers || []).length + ' maintainer, ' + fmtCount(weekly) + ' downloads/week' +
        (body.hasInstallScript ? ', has an install script' : '')
    };
  }
  if (near && near.distance === 2 && name.length >= 6 && near.weekly >= 5000000) {
    return { verdict: 'warn', reason: 'two edits from ' + near.name + ' (' + fmtCount(near.weekly) + ' downloads/week)', near };
  }
  return { verdict: 'ok', reason: 'real package' + (weekly !== null ? ', ' + fmtCount(weekly) + ' downloads/week' : '') };
}

function judgePypi(name, info, ctx) {
  if (!info) return { verdict: 'unknown', reason: 'registry not checked (offline, no cache entry)' };
  const normal = name.toLowerCase().replace(/[._-]+/g, '-');
  if (info.status === 404) {
    const near = nearest(name, ctx.popular, 2);
    const hint = near ? ' - did you mean ' + near.name + '?' : '';
    return { verdict: 'block', reason: 'not on PyPI' + hint, near };
  }
  const body = info.body;
  if (ctx.topNames.has(normal)) return { verdict: 'ok', reason: 'well known package' };
  const near = nearest(name, ctx.popular, 2);
  if (near && near.distance === 1) {
    // PyPI publishes no download counts, so one edit alone is a warning.
    // A thin package (few files, no project links) is the typosquat shape.
    const thin = body.fileCount < 5 && !body.hasProjectUrls;
    return {
      verdict: thin ? 'block' : 'warn',
      reason: 'one keystroke from ' + near.name + (thin ? ', thin package with no project links' : ''),
      near
    };
  }
  const age = daysSince(body.firstUpload);
  if (age !== null && age <= FRESH_DAYS && !body.hasProjectUrls) {
    return { verdict: 'warn', reason: 'first uploaded ' + Math.max(0, Math.round(age)) + ' days ago, no project links' };
  }

  return { verdict: 'ok', reason: 'real package' };
}

module.exports = { judgeNpm, judgePypi, fmtCount, daysSince };

'use strict';
const { Registries } = require('./registry.js');
const { judgeNpm, judgePypi, fmtCount, daysSince, RULES } = require('./rules.js');
const { nearestN } = require('./distance.js');
const { COLORS } = require('./report.js');
const semver = require('./semver.js');
const pep440 = require('./pep440.js');

const LABEL = { block: 'BLOCK', warn: 'WARN', ok: 'ok', unknown: 'unknown' };

function dateOnly(iso) {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return String(iso);
  return new Date(t).toISOString().slice(0, 10);
}

function npmFacts(info, downloads) {
  if (!info || info.status === 404) return null;
  const b = info.body || {};
  const age = daysSince(b.created);
  return [
    ['on npm', 'yes, latest ' + (b.latest || 'unknown')],
    ['description', b.description || '(none)'],
    ['first published', (dateOnly(b.created) || 'unknown') + (age === null ? '' : ', ' + Math.max(0, Math.round(age)).toLocaleString('en-US') + ' days ago')],
    ['last published', dateOnly(b.modified) || 'unknown'],
    ['maintainers', (b.maintainers && b.maintainers.length ? b.maintainers.join(', ') : 'unknown')],
    ['versions', String(b.versionCount || 0)],
    ['install scripts', b.hasInstallScript ? 'yes' : 'none'],
    ['repository', b.repository ? 'linked' : 'none'],
    ['downloads', downloads ? fmtCount(downloads.weekly) + '/week (week ending ' + (downloads.end || 'unknown') + ')' : 'unknown']
  ];
}

function pypiFacts(info) {
  if (!info || info.status === 404) return null;
  const b = info.body || {};
  const age = daysSince(b.firstUpload);
  return [
    ['on PyPI', 'yes, latest ' + (b.latest || 'unknown')],
    ['summary', b.summary || '(none)'],
    ['first upload', (dateOnly(b.firstUpload) || 'unknown') + (age === null ? '' : ', ' + Math.max(0, Math.round(age)).toLocaleString('en-US') + ' days ago')],
    ['files', String(b.fileCount || 0)],
    ['project links', b.hasProjectUrls ? 'yes' : 'none'],
    ['downloads', 'PyPI publishes none']
  ];
}

// A range question, answered with the evidence: how many versions were compared,
// which one fits, and which is the newest real one.
function rangeEvidence(list, spec, ecosystem) {
  if (!Array.isArray(list) || !list.length) return null;
  const picked = ecosystem === 'pypi' ? pep440.pick(list, spec) : semver.pick(list, spec);
  return {
    spec,
    status: picked.status,
    satisfiedBy: picked.satisfiedBy || null,
    latest: picked.latest || semver.highest(list) || pep440.highest(list),
    compared: list.length,
    newest: (ecosystem === 'pypi' ? pep440 : semver).highest(list)
  };
}

// One name, all the evidence the tool has, and the rule that decided it.
async function explain(name, opts) {
  const { data, registries, ecosystem } = opts;
  const wanted = ecosystem || 'npm';
  const out = {
    name,
    ecosystem: wanted,
    verdict: 'unknown',
    rule: 'unknown',
    reason: 'not checked',
    facts: [],
    range: null,
    nearest: [],
    ruleText: RULES.unknown,
    elsewhere: null
  };

  if (wanted === 'npm') {
    const info = await registries.npm(name);
    let downloads = null;
    if (info && info.status === 200) {
      const dl = await registries.npmDownloads(name);
      downloads = dl && dl.status === 200 ? dl.body : null;
    }
    const verdict = judgeNpm(name, info, { popular: data.npmPopular, topNames: data.npmTop });
    Object.assign(out, { verdict: verdict.verdict, rule: verdict.rule, reason: verdict.reason });
    // 16.5.0: the variant note, carried beside the verdict and never part of it.
    if (verdict.note) out.note = verdict.note;
    out.facts = npmFacts(info, downloads) || [['on npm', 'no, this name is not on npm']];
    if (opts.range && info && info.status === 200) out.range = rangeEvidence(info.body.versions, opts.range, 'npm');
    out.nearest = nearestN(name, data.npmPopular, 3);
    if (info && info.status === 404) {
      const other = await registries.pypi(name);
      if (other && other.status === 200) out.elsewhere = 'pypi';
    }
  } else {
    const info = await registries.pypi(name);
    const verdict = judgePypi(name, info, { popular: data.pypiPopular, topNames: data.pypiTop });
    Object.assign(out, { verdict: verdict.verdict, rule: verdict.rule, reason: verdict.reason });
    if (verdict.note) out.note = verdict.note;
    out.facts = pypiFacts(info) || [['on PyPI', 'no, this name is not on PyPI']];
    if (opts.range && info && info.status === 200) out.range = rangeEvidence(info.body.versions, opts.range, 'pypi');
    out.nearest = nearestN(name, data.pypiPopular, 3);
    if (info && info.status === 404) {
      const other = await registries.npm(name);
      if (other && other.status === 200) out.elsewhere = 'npm';
    }
  }
  out.ruleText = RULES[out.rule] || RULES.unknown;
  return out;
}

function renderExplain(result, { colour = false } = {}) {
  const paint = (c, t) => (colour && COLORS[c] ? COLORS[c] + t + COLORS.reset : t);
  const out = [];
  const pad = Math.max(0, ...result.facts.map((f) => f[0].length), 8);
  out.push('');
  out.push(paint('bold', 'slopwright') + '  explain  ' + result.name);
  out.push('');
  out.push('  verdict   ' + paint(result.verdict, LABEL[result.verdict].padEnd(7)) + '  ' + result.reason);
  if (result.note) out.push('  note      ' + paint('dim', result.note));
  out.push('');
  out.push(paint('dim', '  registry facts'));
  for (const [key, value] of result.facts) out.push('    ' + key.padEnd(pad) + '  ' + value);
  if (result.range) {
    out.push('');
    out.push(paint('dim', '  the range ' + result.range.spec));
    const r = result.range;
    if (r.status === 'satisfied') {
      out.push('    satisfied by ' + r.satisfiedBy + '  (' + r.compared + ' published versions compared)');
    } else if (r.status === 'unsatisfied') {
      out.push('    nothing published satisfies it  (newest is ' + r.newest + ', ' + r.compared + ' versions compared)');
    } else {
      out.push('    not checked: this tool does not read that shape');
    }
  }
  if (result.nearest.length) {
    out.push('');
    out.push(paint('dim', '  nearest popular names'));
    for (const near of result.nearest) {
      out.push('    ' + near.name.padEnd(pad) + '  ' + near.distance + (near.distance === 1 ? ' edit ' : ' edits') +
        '  ' + (near.weekly ? fmtCount(near.weekly) + '/week' : ''));
    }
  }
  out.push('');
  out.push(paint('dim', '  why this verdict'));
  out.push('    ' + result.ruleText);
  if (result.elsewhere) {
    out.push('');
    out.push('    note: this name does exist on ' + result.elsewhere + '. Run again with --registry ' + result.elsewhere + '.');
  }
  out.push('');
  return out.join('\n') + '\n';
}

module.exports = { explain, renderExplain };

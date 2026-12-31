'use strict';
// 17.1.0: the short projection of `explain`. explain prints everything the tool knows,
// which is right for a review and too much at a prompt. `why` prints the four things a
// person needs at the moment of the mistake: the verdict, the rule, the evidence behind
// it, and the command that fixes it. Every line it prints is a field of `explain --json`
// for the same name, which is what keeps the two from becoming different answers.

function fmt(n) {
  if (n === null || n === undefined) return 'unknown';
  if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return String(n);
}

// The document `why` prints, built only from fields of the explain document.
function project(doc) {
  const out = {
    name: doc.name,
    ecosystem: doc.ecosystem,
    verdict: doc.verdict,
    reason: doc.reason,
    rule: doc.rule,
    ruleText: doc.ruleText || null,
    evidence: [],
    fix: null
  };
  for (const [key, value] of (doc.facts || []).slice(0, 3)) out.evidence.push(key + ': ' + value);
  const near = (doc.nearest || [])[0] || null;
  if (near) {
    out.evidence.push(near.name + ', ' + fmt(near.weekly) + ' downloads a week, ' + near.distance +
      (near.distance === 1 ? ' edit' : ' edits') + ' away');
  }
  if (doc.note) out.evidence.push(doc.note);
  if (doc.elsewhere) out.evidence.push('this name does exist on ' + doc.elsewhere);
  // The fix is the command, and the name it would write, when there is one to write.
  if (doc.verdict === 'block' && near && near.distance <= 1) {
    out.fix = { command: 'slopwright check --fix', writes: near.name };
  } else if (doc.verdict === 'block') {
    out.fix = { command: null, why: 'nothing popular is close enough to be the intent' };
  } else if (doc.verdict === 'unknown') {
    out.fix = { command: null, why: 'nothing to fix until the registry answers; run again online' };
  } else {
    out.fix = { command: null, why: 'nothing to fix' };
  }
  return out;
}

function render(short, { colour = false } = {}) {
  const paint = (c, t) => (colour && process.env.NO_COLOR !== '1' && c === 'dim' ? '\u001b[2m' + t + '\u001b[39m' : t);
  const pad = 9;
  const lines = [];
  lines.push('');
  lines.push('  ' + 'verdict'.padEnd(pad) + '  ' + short.verdict + '   ' + short.reason);
  lines.push('  ' + 'rule'.padEnd(pad) + '  ' + short.rule + (short.ruleText ? '  ' + paint('dim', short.ruleText) : ''));
  for (const line of short.evidence) lines.push('  ' + 'evidence'.padEnd(pad) + '  ' + line);
  if (short.fix.command) {
    lines.push('  ' + 'fix'.padEnd(pad) + '  ' + short.fix.command + '   (writes ' + short.fix.writes + ')');
  } else {
    lines.push('  ' + 'fix'.padEnd(pad) + '  none: ' + short.fix.why);
  }
  lines.push('');
  return lines.join('\n') + '\n';
}

module.exports = { project, render };

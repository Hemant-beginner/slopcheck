'use strict';
// 17.4.0: a unified diff of what --fix would write. A dry run that says "three files would
// change" is not reviewable; a patch is, because it can be read line by line and applied
// with a tool everyone already has.
const path = require('path');

// Longest common subsequence of lines, as index pairs. Small inputs (a manifest or a lock),
// so the quadratic table is the right shape: simple, and impossible to get subtly wrong.
function lcs(a, b) {
  const n = a.length, m = b.length;
  const table = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const pairs = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { pairs.push([i, j]); i++; j++; }
    else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

// One hunk per run of changes, with `context` unchanged lines around it. Each op carries
// the line numbers it occupies on both sides, so the hunk header is counted, not guessed.
function hunks(a, b, context = 3) {
  const pairs = lcs(a, b);
  const ops = [];
  let i = 0, j = 0;
  for (const [ai, bj] of pairs.concat([[a.length, b.length]])) {
    while (i < ai) { ops.push({ op: '-', text: a[i], oldLine: i + 1, newLine: null }); i++; }
    while (j < bj) { ops.push({ op: '+', text: b[j], oldLine: null, newLine: j + 1 }); j++; }
    if (ai < a.length) { ops.push({ op: ' ', text: a[ai], oldLine: i + 1, newLine: j + 1 }); i = ai + 1; j = bj + 1; }
  }
  const out = [];
  let index = 0;
  while (index < ops.length) {
    let change = index;
    while (change < ops.length && ops[change].op === ' ') change++;
    if (change === ops.length) break;
    let last = change;
    while (last < ops.length) {
      if (ops[last].op !== ' ') { last++; continue; }
      // A run of context that reaches the next change belongs to it.
      let look = last;
      while (look < ops.length && ops[look].op === ' ') look++;
      if (look < ops.length && look - last <= context * 2) { last = look; continue; }
      break;
    }
    const from = Math.max(0, change - context);
    const to = Math.min(ops.length, last + context);
    const slice = ops.slice(from, to);
    const oldCount = slice.filter((o) => o.op !== '+').length;
    const newCount = slice.filter((o) => o.op !== '-').length;
    const first = slice.find((o) => o.op !== '+') || slice.find((o) => o.op === '+');
    const oldStart = first && first.oldLine ? first.oldLine : (slice.find((o) => o.newLine) || {}).newLine || 1;
    const newStart = (slice.find((o) => o.newLine) || {}).newLine || 1;
    out.push({ ops: slice, oldStart, newStart, oldCount, newCount });
    index = to;
  }
  return out;
}

function unified(file, before, after, { context = 3, label = null } = {}) {
  const a = String(before).split('\n');
  const b = String(after).split('\n');
  if (String(before) === String(after)) return '';
  const name = label || path.basename(String(file));
  const lines = ['--- a/' + name, '+++ b/' + name];
  for (const hunk of hunks(a, b, context)) {
    lines.push('@@ -' + hunk.oldStart + ',' + hunk.oldCount + ' +' + hunk.newStart + ',' + hunk.newCount + ' @@');
    for (const op of hunk.ops) lines.push(op.op + op.text);
  }
  return lines.join('\n') + '\n';
}

module.exports = { unified, lcs, hunks };

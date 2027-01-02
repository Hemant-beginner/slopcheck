'use strict';
// 26.7.1: the state files belong in .gitignore, in the user's tree and not only in ours. The
// block is appended, never rewritten, and only once: an ignore file is somebody's file, and a
// tool that reformats it has damaged something it was not asked to touch.
const fs = require('fs');
const path = require('path');

const MARKER = '# slopwright run artefacts (appended by slopwright; edit freely)';
const ENTRIES = ['.slopwright-comment.json', 'slopwright-comment.md', '.slopwright-digest.json'];

function isRepo(root) {
  return fs.existsSync(path.join(root, '.git'));
}

// Returns { changed, file, why }. Never throws: an ignore file that cannot be written is a
// note, not a reason for the command that called this to fail.
function ensure(root, entries = ENTRIES) {
  const file = path.join(root, '.gitignore');
  if (!isRepo(root)) return { changed: false, file, why: 'not a git tree' };
  let text = '';
  let existed = false;
  try {
    text = fs.readFileSync(file, 'utf8');
    existed = true;
  } catch (err) {
    text = '';
  }
  if (text.includes(MARKER)) {
    // The block is there. Only add a line that is genuinely missing, so a user who deleted one
    // gets it back without the block being written twice.
    const missing = entries.filter((entry) => !new RegExp('^\\s*' + entry.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'm').test(text));
    if (!missing.length) return { changed: false, file, why: 'already there' };
    const at = text.indexOf(MARKER);
    const end = text.indexOf('\n', at) + 1;
    const patched = text.slice(0, end) + missing.join('\n') + '\n' + text.slice(end);
    try { fs.writeFileSync(file, patched); }
    catch (err) { return { changed: false, file, why: 'cannot write ' + file }; }
    return { changed: true, file, why: 'added ' + missing.join(', ') };
  }
  const need = entries.filter((entry) => !new RegExp('^\\s*' + entry.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'm').test(text));
  if (!need.length) return { changed: false, file, why: 'already ignored line by line' };
  const block = (existed && text.length && !text.endsWith('\n') ? '\n' : '') +
    (existed && text.length ? '\n' : '') + MARKER + '\n' + need.join('\n') + '\n';
  try { fs.writeFileSync(file, text + block); }
  catch (err) { return { changed: false, file, why: 'cannot write ' + file }; }
  return { changed: true, file, why: 'appended the block' };
}

module.exports = { MARKER, ENTRIES, ensure, isRepo };

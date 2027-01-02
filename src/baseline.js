'use strict';
// 26.9.2: one validator for a baseline file, used by every command that reads one. The shape
// checks used to live on the check side only, so `decisions` proceeded on a file `check` refused
// and the two commands described one file differently. One file, one reading, one sentence.
const { ECOSYSTEMS } = require('./ecosystems.js');

const KNOWN = ECOSYSTEMS.map((entry) => entry.ecosystem);

function sentence(file, detail) {
  return 'slopwright: bad baseline ' + file + ': ' + detail;
}

// Returns { ok: true, list } or { ok: false, error, why } where why is the short phrase the exit
// explanation keeps (--explain-exit reads it back).
function validate(doc, file) {
  const list = doc && Array.isArray(doc.names) ? doc.names : null;
  if (!list) {
    return { ok: false, error: sentence(file, '"names" must be a list'), why: 'a baseline has no "names" list' };
  }
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (typeof entry === 'string') {
      const checked = qualify(entry, file, i);
      if (!checked.ok) return checked;
      continue;
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, error: sentence(file, 'names[' + i + '] must be a name or an object'),
        why: 'a --baseline entry is not a name or an object' };
    }
    if (typeof entry.name !== 'string' || !entry.name) {
      return { ok: false, error: sentence(file, 'names[' + i + '] needs a "name"'), why: 'a --baseline entry has no name' };
    }
    if ('reason' in entry && typeof entry.reason !== 'string') {
      return { ok: false, error: sentence(file, 'names[' + i + '] "reason" must be text'), why: 'a --baseline entry has a reason that is not text' };
    }
    if ('until' in entry && !/^\d{4}-\d{2}-\d{2}$/.test(String(entry.until))) {
      return { ok: false, error: sentence(file, 'names[' + i + '] "until" must be a date, YYYY-MM-DD'), why: 'a --baseline entry has an until that is not a date' };
    }
    const checked = qualify(entry.name, file, i);
    if (!checked.ok) return checked;
  }
  return { ok: true, list };
}

// A name is matched as ecosystem:name, so an entry that names no ecosystem matches nothing, and
// an entry naming an ecosystem this tool does not read matches nothing either. Both are refused:
// a baseline the tool cannot honour must not load, and neither command may honour half of it.
function qualify(name, file, index) {
  const at = 'names[' + index + '] "' + name + '"';
  if (!name.includes(':')) {
    return { ok: false, why: 'a --baseline entry names no ecosystem: ' + name,
      error: sentence(file, at + ' names no ecosystem, so nothing can match it; write "npm:' + name +
        '" instead (the spelling --save-baseline writes)') };
  }
  const ecosystem = name.slice(0, name.indexOf(':'));
  if (!KNOWN.includes(ecosystem)) {
    return { ok: false, why: 'a --baseline entry names an ecosystem the tool does not read: ' + ecosystem,
      error: sentence(file, at + ' names ecosystem "' + ecosystem + '", which this tool does not read; it reads ' +
        KNOWN.join(', ')) };
  }
  return { ok: true };
}

module.exports = { KNOWN, validate, qualify, sentence };

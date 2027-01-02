'use strict';
// `slopwright ignore add`: write an ignore with a reason and a date, without
// hand-editing JSON and without losing the comments somebody wrote there. The
// edit is textual on purpose: a JSON round trip would delete every comment.
const fs = require('fs');
const configFile = require('./config.js');

// Finds the span of the value after a top-level key, skipping strings so a brace
// inside a string cannot confuse it.
function findKey(text, key) {
  const needle = '"' + key + '"';
  let inString = false;
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) inString = false;
      continue;
    }
    if (ch === '"') {
      if (text.startsWith(needle, i)) {
        // The key must be followed by a colon, and be the key and not a value.
        let j = i + needle.length;
        while (j < text.length && /\s/.test(text[j])) j++;
        if (text[j] === ':') {
          let k = j + 1;
          while (k < text.length && /\s/.test(text[k])) k++;
          return k;
        }
      }
      inString = true;
      quote = ch;
    }
  }
  return -1;
}

function spanOfValue(text, start) {
  const open = text[start];
  if (open !== '[' && open !== '{') return { start, end: start + 1 };
  const close = open === '[' ? ']' : '}';
  let depth = 0;
  let inString = false;
  let quote = '';
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) inString = false;
      continue;
    }
    if (ch === '"') { inString = true; quote = ch; continue; }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return { start, end: i + 1 };
    }
  }
  return null;
}

// Adds one entry to "ignore", keeping every comment and every other key byte for
// byte. Returns { text } or { error }.
function addEntry(rawText, entry) {
  let parsed;
  try { parsed = configFile.parse(rawText, 'the config'); }
  catch (err) { return { error: err.message }; }
  const existing = parsed.ignore || [];
  const name = entry.name;
  if (existing.some((e) => (typeof e === 'string' ? e : e.name) === name)) {
    return { error: 'already ignored: ' + name, duplicate: true };
  }
  const serialised = '{"name": ' + JSON.stringify(name) +
    (entry.reason ? ', "reason": ' + JSON.stringify(entry.reason) : '') +
    (entry.until ? ', "until": ' + JSON.stringify(entry.until) : '') +
    (entry.owner ? ', "owner": ' + JSON.stringify(entry.owner) : '') +
    (entry.decided ? ', "decided": ' + JSON.stringify(entry.decided) : '') +
    (entry.ticket ? ', "ticket": ' + JSON.stringify(entry.ticket) : '') + '}';
  const start = findKey(rawText, 'ignore');
  if (start < 0) {
    // No ignore key yet: put one after the opening brace, on its own lines.
    const brace = rawText.indexOf('{');
    if (brace < 0) return { error: 'the config has no opening brace' };
    // No trailing comma: an object with one key cannot have one.
    const insert = '\n  "ignore": [\n    ' + serialised + '\n  ]\n';
    return { text: rawText.slice(0, brace + 1) + insert + rawText.slice(brace + 1) };
  }
  const span = spanOfValue(rawText, start);
  if (!span || rawText[span.start] !== '[') return { error: 'the config\'s "ignore" is not a list' };
  const inner = rawText.slice(span.start + 1, span.end - 1);
  const empty = inner.trim() === '';
  const body = empty ? '\n    ' + serialised + '\n  ' : inner.replace(/\s*$/, '') + ',\n    ' + serialised + '\n  ';
  return { text: rawText.slice(0, span.start + 1) + body + rawText.slice(span.end - 1) };
}

function add({ root, configPath, name, reason, until, owner, decided, ticket }) {
  const file = configPath ? require('path').resolve(configPath) : (configFile.find(root) || require('path').join(root, configFile.NAME));
  let raw = '';
  if (fs.existsSync(file)) {
    try { raw = fs.readFileSync(file, 'utf8'); }
    catch (err) { return { error: 'cannot read ' + file + ': ' + (err.code || err.message) }; }
  } else {
    raw = configFile.starter();
  }
  const result = addEntry(raw, { name, reason, until, owner, decided, ticket });
  if (result.error) return { ...result, file };
  // The edit is only written once the result parses as a config, so a broken
  // insertion can never land on disk.
  try { configFile.parse(result.text, file); }
  catch (err) { return { error: 'the edit would not parse, nothing written: ' + err.message, file }; }
  try { fs.writeFileSync(file, result.text); }
  catch (err) { return { error: 'cannot write ' + file + ': ' + (err.code || err.message), file }; }
  return { file };
}

module.exports = { add, addEntry, findKey, spanOfValue };

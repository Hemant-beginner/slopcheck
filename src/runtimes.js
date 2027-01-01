'use strict';
// 22.3.0: a runtime that stopped receiving fixes is a supply-chain fact, and it is a fact
// that costs no request to state. The table ships with the tool, every date in it carries
// the page it came from, and the day that page was read, so a reader can go and check it.
//
// What this module does not do: it does not decide whether a project *should* move, and it
// does not read a range. It answers one question about one version - is the branch this
// version belongs to past the date its maintainers gave - and it answers "no" when the table
// has no date, which is the only honest answer available without a source.

const TABLE = require('../data/runtimes.json');

const RUNTIMES = TABLE.runtimes;

function table() {
  return TABLE;
}

function names() {
  return Object.keys(RUNTIMES);
}

// The branch a version belongs to, in the shape the table uses for that runtime: a whole
// major for Node, a major and a minor for the rest. A version this cannot read has no cycle,
// and no cycle means no claim is made about it.
function cycleOf(runtime, version) {
  const entry = RUNTIMES[runtime];
  if (!entry) return null;
  const text = String(version == null ? '' : version).trim().replace(/^[v=^~<>= ]+/, '');
  if (!/^\d/.test(text)) return null;
  const parts = text.split('.');
  const take = entry.cycle === 'major' ? 1 : 2;
  if (parts.length < take) return null;
  const cycle = parts.slice(0, take).join('.');
  return /^\d+(\.\d+)?$/.test(cycle) ? cycle : null;
}

// The date, as the page gives it. A month with no day is a scheduled release, and it is read
// as the end of that month: calling a version dead a day early is the one error that would
// make this table worse than no table.
function endOf(eol) {
  if (typeof eol !== 'string') return null;
  const m = eol.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (m[3]) return new Date(Date.UTC(year, month - 1, Number(m[3]), 23, 59, 59));
  return new Date(Date.UTC(year, month, 0, 23, 59, 59));
}

function eolOf(runtime, version) {
  const entry = RUNTIMES[runtime];
  if (!entry) return null;
  const cycle = cycleOf(runtime, version);
  if (!cycle) return null;
  const row = entry.cycles.find((c) => c.cycle === cycle);
  if (!row) return null;
  const at = endOf(row.eol);
  if (!at) return null;
  return {
    runtime,
    name: entry.name,
    cycle,
    eol: row.eol,
    at,
    source: row.source || entry.source,
    note: row.note || null
  };
}

// Past means the branch's last day is behind us. `now` is passed in rather than read here so
// a run is judged against one clock, and so a test can ask about any date it likes.
function past(runtime, version, now = new Date()) {
  const found = eolOf(runtime, version);
  return found ? found.at.getTime() < now.getTime() : false;
}

// The sentence a person reads. It names the branch, the date, and where the date came from -
// a date without a source is a claim this tool has no business making.
function sentence(runtime, version) {
  const found = eolOf(runtime, version);
  if (!found) return null;
  // The page a person would open, which for Node is the release page rather than the
  // raw schedule the dates are read from.
  const entry = RUNTIMES[runtime];
  const host = (entry.page || found.source).replace(/^https?:\/\//, '').split('/')[0];
  const branch = found.name + ' ' + found.cycle;
  const day = found.eol.length === 7 ? 'the end of ' + found.eol : found.eol;
  return branch + ' reached end of life on ' + day + ', and the ' + found.name +
    ' floor this tree asks for is ' + version + ' (' + host + ', read ' +
    RUNTIMES[runtime].checked + ')';
}

module.exports = { table, names, cycleOf, eolOf, endOf, past, sentence };

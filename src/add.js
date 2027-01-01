'use strict';
// 21.1.0: one name, before it is added.
//
// A scan answers "is this tree clean". The common case at a prompt is one name somebody
// is about to type, and a full scan is the wrong shape for it: the question is about that
// name, and the answer has to be the same answer the scan would give for it. So the name
// is judged by scanning a tree that holds only it - the same engine, the same rules, the
// same evidence, one name - and then written into the manifest the person is working in,
// and only when they asked for the write.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { RULES, fmtCount } = require('./rules.js');
const { nearestN } = require('./distance.js');
const allow = require('./allow.js');
const refusalDoc = require('./refusal.js');
const gateLog = require('./gatelog.js');

// The three manifests add can write, and the smallest tree that names one package in
// each. A probe carries no version on purpose: a version would be judged as a pin, and
// add is asked about the name, not about a release of it.
const MANIFESTS = {
  npm: {
    file: 'package.json',
    registry: 'npm',
    probe: (name) => JSON.stringify({ name: 'slopwright-add-probe', version: '0.0.0', private: true,
      dependencies: { [name]: '*' } }, null, 2) + '\n',
    spec: (version) => (version ? '^' + version : '*'),
    latest: (body) => (body && body.latest) || null
  },
  pypi: {
    file: 'requirements.txt',
    registry: 'PyPI',
    probe: (name) => name + '\n',
    spec: (version) => (version ? '==' + version : ''),
    latest: (body) => (body && body.latest) || null
  },
  cargo: {
    file: 'Cargo.toml',
    registry: 'crates.io',
    probe: (name) => '[package]\nname = "slopwright-add-probe"\nversion = "0.0.0"\n\n[dependencies]\n' + name + ' = "*"\n',
    spec: (version) => version || '*',
    latest: (body) => (body && body.maxVersion) || null
  }
};

const ECOSYSTEMS = Object.keys(MANIFESTS);

// One name, judged. The tree is a temporary directory holding a manifest that names the
// package and nothing else, so the verdict cannot come from anywhere but the rules.
async function judgeOne(eco, name, flags, scan, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-add-'));
  try {
    fs.writeFileSync(path.join(dir, MANIFESTS[eco].file), MANIFESTS[eco].probe(name));
    const got = await scan(dir, {
      collect: true, quiet: true, json: false, jsonFile: null, summary: false,
      // 21.6.0: the first stage asks the cache and the snapshot only, so the gate's first
      // answer costs nothing and cannot hang on a registry.
      offline: extra.offline === undefined ? flags.offline : extra.offline,
      refresh: extra.offline ? false : flags.refresh, cache: flags.cache,
      config: flags.config, noConfig: flags.noConfig, failOn: flags.failOn
    });
    // check() returns the exit code, not a report, when it refuses before it scans.
    if (!got || typeof got !== 'object') return { refused: true, code: typeof got === 'number' ? got : 2 };
    const wanted = got.results.find((r) => r.ecosystem === eco && String(r.name).toLowerCase() === name.toLowerCase())
      || got.results.find((r) => r.ecosystem === eco)
      || null;
    return { result: wanted, summary: got.summary || null };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// What the verdict looks like on one screen: the same four lines `why` prints, from the
// same fields, so a name reads the same whether it was asked about alone or in a tree.
function short(result, eco, data, asked) {
  const body = asked || (result.info && result.info.status === 200 ? result.info.body : null);
  const registry = MANIFESTS[eco].registry;
  const evidence = [];
  if (body) {
    evidence.push('on ' + registry + ': yes, latest ' + (MANIFESTS[eco].latest(body) || 'unknown'));
    const first = body.created || body.firstUpload;
    if (first) evidence.push('first published ' + String(first).slice(0, 10));
    const weekly = body.downloads && body.downloads.weekly;
    if (weekly) evidence.push(fmtCount(weekly) + ' downloads a week');
    if (body.recent) evidence.push(fmtCount(body.recent) + ' downloads in 90 days');
  } else if (result.info && result.info.status === 404) {
    evidence.push('on ' + registry + ': no, this name is not on ' + registry);
  }
  // The scan may already have found the name this one was meant to be; its own answer
  // comes first, because that is the answer it gave.
  const near = result.near || nearestN(name(result), (data && data[eco + 'Popular']) || [], 1)[0] || null;
  if (near) {
    evidence.push(near.name + ', ' + fmtCount(near.weekly || 0) + ' downloads a week, ' + near.distance +
      (near.distance === 1 ? ' edit' : ' edits') + ' away');
  }
  const out = {
    name: name(result),
    ecosystem: eco,
    verdict: result.verdict,
    // The probe names the package with `*`, so the scan answers a range question nobody
    // asked. That clause is the probe's, not the person's, and it is removed here.
    reason: String(result.reason || '').replace(/,\s*\*\s*satisfied by [^,]+$/, ''),
    rule: result.rule,
    ruleText: RULES[result.rule] || RULES.unknown,
    evidence,
    fix: null
  };
  if (result.verdict === 'block') {
    out.fix = near && near.distance <= 1
      ? { command: 'slopwright add ' + eco + ' ' + near.name + ' --write', writes: near.name }
      : { command: null, why: 'nothing popular is close enough to be the intent' };
  } else if (result.verdict === 'unknown') {
    out.fix = { command: null, why: 'nothing to add until the registry answers; run again online' };
  } else {
    out.fix = { command: null, why: 'nothing to fix' };
  }
  return out;
}

function name(result) {
  return String(result.name);
}

function render(doc, manifest, { colour = false } = {}) {
  const dim = (t) => (colour ? '\u001b[2m' + t + '\u001b[39m' : t);
  const pad = 9;
  const lines = ['', '  ' + 'add'.padEnd(pad) + '  ' + doc.ecosystem + ' ' + doc.name, ''];
  lines.push('  ' + 'verdict'.padEnd(pad) + '  ' + doc.verdict + '   ' + doc.reason);
  lines.push('  ' + 'rule'.padEnd(pad) + '  ' + doc.rule + (doc.ruleText ? '  ' + dim(doc.ruleText) : ''));
  for (const line of doc.evidence) lines.push('  ' + 'evidence'.padEnd(pad) + '  ' + line);
  if (doc.fix.command) {
    lines.push('  ' + 'fix'.padEnd(pad) + '  ' + doc.fix.command + '   (writes ' + doc.fix.writes + ')');
  } else {
    lines.push('  ' + 'fix'.padEnd(pad) + '  none: ' + doc.fix.why);
  }
  if (doc.budget) {
    lines.push('  ' + 'budget'.padEnd(pad) + '  ' + doc.budget.seconds + 's, ' + (doc.budget.timedOut
      ? 'spent before the registry answered'
      : doc.budget.used === 'none' ? 'nothing answered' : 'answered from the ' + doc.budget.used) +
      ' (' + doc.budget.elapsedMs + ' ms)');
  }
  if (doc.allow) {
    lines.push('  ' + 'allow'.padEnd(pad) + '  ' + (doc.allow.state === 'expired'
      ? 'the acceptance for this name expired on ' + doc.allow.until
      : doc.allow.file + ' until ' + doc.allow.until + ': ' + doc.allow.reason));
  }
  if (manifest.wrote) {
    lines.push('  ' + 'manifest'.padEnd(pad) + '  wrote ' + manifest.entry + ' to ' + manifest.file +
      (manifest.created ? ' (created it)' : ''));
  } else if (manifest.unchanged) {
    lines.push('  ' + 'manifest'.padEnd(pad) + '  ' + manifest.file + ' already names ' + doc.name + ', nothing written');
  } else if (manifest.requested) {
    lines.push('  ' + 'manifest'.padEnd(pad) + '  not written: ' + manifest.why);
  } else {
    lines.push('  ' + 'manifest'.padEnd(pad) + '  not written (--write does it)');
  }
  lines.push('');
  return lines.join('\n') + '\n';
}

// A dependency inserted into the text the person already has, so the diff is one line and
// nothing else in the file moves. The result is parsed before it is written: a manifest
// this cannot insert into is a manifest it must not corrupt.
function insertNpm(text, name, spec) {
  const entry = JSON.stringify(name) + ': ' + JSON.stringify(spec);
  const key = /"dependencies"\s*:\s*\{/.exec(text);
  if (key) {
    const at = key.index + key[0].length;
    const lineStart = text.lastIndexOf('\n', key.index) + 1;
    const baseIndent = (text.slice(lineStart, key.index).match(/^[ \t]*/) || [''])[0];
    const inner = baseIndent + '  ';
    const rest = text.slice(at);
    if (/^\s*\}/.test(rest)) {
      return text.slice(0, at) + '\n' + inner + entry + '\n' + baseIndent + rest.trimStart();
    }
    return text.slice(0, at) + '\n' + inner + entry + ',' + rest;
  }
  // No dependencies field: one is added after the last property, before the closing brace.
  const end = text.lastIndexOf('}');
  if (end === -1) return null;
  const head = text.slice(0, end);
  const lastLine = head.split('\n').filter((l) => l.trim()).pop() || '';
  const indent = (lastLine.match(/^[ \t]*/) || ['  '])[0] || '  ';
  const inner = indent + '  ';
  const empty = /[{,]\s*$/.test(head) && !/[A-Za-z0-9_"]\s*$/.test(head.trim());
  const body = (empty ? head.replace(/,\s*$/, '') : head.replace(/\s*$/, ',\n')) +
    (empty ? '' : '\n') + indent + '"dependencies": {\n' + inner + entry + '\n' + indent + '}\n';
  return body + text.slice(end);
}

function normalise(name) {
  return String(name).toLowerCase().replace(/[._-]+/g, '-');
}

function alreadyThere(text, eco, name) {
  if (eco === 'npm') {
    try {
      const doc = JSON.parse(text);
      for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
        const deps = doc && doc[field];
        if (deps && typeof deps === 'object' && Object.keys(deps).some((k) => normalise(k) === normalise(name))) return true;
      }
      return false;
    } catch (e) { return false; }
  }
  return text.split('\n').some((line) => {
    const bare = line.replace(/#.*$/, '').trim();
    const m = eco === 'pypi' ? /^([A-Za-z0-9._-]+)/.exec(bare) : /^([A-Za-z0-9._-]+)\s*=/.exec(bare);
    return Boolean(m && normalise(m[1]) === normalise(name));
  });
}

// Write the entry into the manifest the person is working in. It creates the file when
// there is none for npm and pypi, where an empty manifest is a valid one; a Cargo.toml is
// not created, because a manifest with no [package] and no [workspace] is not a crate.
function writeEntry(root, eco, name, version) {
  const file = path.join(root, MANIFESTS[eco].file);
  const spec = MANIFESTS[eco].spec(version);
  const entry = eco === 'npm' ? JSON.stringify(name) + ': ' + JSON.stringify(spec)
    : eco === 'pypi' ? name + spec
    : name + ' = "' + spec + '"';
  const exists = fs.existsSync(file);
  if (!exists && eco === 'cargo') {
    return { file: MANIFESTS[eco].file, entry, wrote: false, created: false,
      why: 'no Cargo.toml here, and add does not invent one: run `cargo new` first' };
  }
  if (!exists && eco === 'npm') {
    fs.writeFileSync(file, JSON.stringify({ private: true, dependencies: { [name]: spec } }, null, 2) + '\n');
    return { file: MANIFESTS[eco].file, entry, wrote: true, created: true };
  }
  if (!exists) {
    fs.writeFileSync(file, name + spec + '\n');
    return { file: MANIFESTS[eco].file, entry, wrote: true, created: true };
  }
  const text = fs.readFileSync(file, 'utf8');
  if (alreadyThere(text, eco, name)) {
    return { file: MANIFESTS[eco].file, entry, wrote: false, created: false, unchanged: true };
  }
  let next;
  if (eco === 'npm') {
    next = insertNpm(text, name, spec);
    // A file this could not insert into cleanly is rewritten from its own JSON, which
    // is the only other way to be sure the result is a manifest.
    try { if (next === null) throw new Error('no insertion point'); JSON.parse(next); }
    catch (e) {
      const doc = JSON.parse(text);
      doc.dependencies = { ...(doc.dependencies || {}), [name]: spec };
      next = JSON.stringify(doc, null, 2) + '\n';
    }
  } else if (eco === 'pypi') {
    next = (text.endsWith('\n') || !text ? text : text + '\n') + name + spec + '\n';
  } else {
    const header = /^\[dependencies\]\s*$/m.exec(text);
    if (header) {
      const at = header.index + header[0].length;
      next = text.slice(0, at) + '\n' + name + ' = "' + spec + '"' + text.slice(at);
    } else {
      next = (text.endsWith('\n') ? text : text + '\n') + '\n[dependencies]\n' + name + ' = "' + spec + '"\n';
    }
  }
  fs.writeFileSync(file, next);
  return { file: MANIFESTS[eco].file, entry, wrote: true, created: false };
}

// `slopwright add <ecosystem> <name> [--write] [--json]`
async function command(args, flags, deps) {
  const eco = args[0];
  const name = args[1];
  if (!eco || !name) {
    return { code: 2, text: 'slopwright add: give an ecosystem and a name, like `slopwright add npm left-pad`\n', err: true };
  }
  if (!MANIFESTS[eco]) {
    return { code: 2, text: 'slopwright add: ' + eco + ' is not one of the ecosystems add writes (' + ECOSYSTEMS.join(', ') +
      '); for ' + eco + ' a name is checked by a scan: slopwright check .\n', err: true };
  }
  if (!/^[^\s"'`]+$/.test(name)) {
    return { code: 2, text: 'slopwright add: "' + name + '" is not a package name\n', err: true };
  }
  // A decision file this cannot read is a refusal, not an empty file: the alternative is a
  // gate that silently stops honouring what the repository decided.
  if (deps.allow && deps.allow.error) {
    return { code: 2, text: 'slopwright add: ' + deps.allow.error + '\n', err: true };
  }
  // 21.6.0: a gate that takes forty seconds is a gate people alias around. The order of
  // fallbacks is documented and fixed: the cache, then the snapshot, then the registry
  // while there is budget left, then a refusal that says which of them it used.
  const seconds = Number.isFinite(flags.budget) && flags.budget > 0 ? flags.budget : 5;
  const started = Date.now();
  let judged = await judgeOne(eco, name, flags, deps.scan, { offline: true });
  let used = judged.summary && judged.summary.snapshotHits > 0 ? 'snapshot' : 'cache';
  let spent = false;
  if (!judged.result || judged.result.verdict === 'unknown') {
    const left = seconds * 1000 - (Date.now() - started);
    if (!flags.offline && left > 50) {
      const raced = await Promise.race([
        judgeOne(eco, name, flags, deps.scan, { offline: false }),
        new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), left))
      ]);
      if (raced && !raced.timedOut) { judged = raced; used = 'network'; }
      else { spent = true; used = 'none'; }
    } else if (!flags.offline) {
      spent = true; used = 'none';
    }
  }
  if (judged.refused) return { code: judged.code, text: '' };
  if (!judged.result) {
    const doc = { name, ecosystem: eco, verdict: 'unknown', rule: 'unknown',
      reason: 'the scan did not report this name', ruleText: RULES.unknown, evidence: [],
      fix: { command: null, why: 'nothing to add until the registry answers; run again online' } };
    const manifest = { requested: Boolean(flags.write), file: MANIFESTS[eco].file, entry: null, wrote: false, created: false,
      why: 'the name was not checked' };
    return { code: 2, text: renderOrJson(doc, manifest, flags) };
  }
  // A name the popular list already covers is not asked about during a scan: the verdict
  // does not need the registry for it. A manifest entry does need a version, so it is
  // asked for here, and the evidence it carries is used for both.
  let asked = judged.result.info && judged.result.info.status === 200 ? judged.result.info.body : null;
  if (!judged.result.info && deps.latest) {
    try { asked = (await deps.latest(eco, name)) || null; } catch (e) { asked = null; }
  }
  const doc = short(judged.result, eco, deps.data, asked);
  const elapsedMs = Date.now() - started;
  // Nothing answered is a different thing from the cache answering, and the document says
  // which: a fallback that ran and found nothing is not a fallback that succeeded.
  if (doc.verdict === 'unknown' && used !== 'network') used = 'none';
  doc.budget = { seconds, used, elapsedMs, timedOut: spent };
  if (spent && doc.verdict === 'unknown') {
    doc.reason = doc.reason + ' (the budget of ' + seconds + 's was spent before the registry answered)';
  }
  const version = asked ? MANIFESTS[eco].latest(asked) : null;
  // The repository's own decision, read here and only here: the scan still reports the
  // name, which is what a reviewer needs, and the gate lets the install past it.
  const decided = deps.allow && deps.allow.entries ? allow.find(deps.allow.entries, eco, name) : null;
  const decidedState = allow.state(decided);
  doc.allow = decided
    ? { file: deps.allow.file, until: decided.until, reason: decided.reason, state: decidedState }
    : null;
  const accepted = doc.verdict === 'block' && decidedState === 'active';
  // The refusal document, for a consumer that cannot read a sentence: what to do instead,
  // where the wrong name is written, and the command that writes the right one.
  // 21.5.0: --require-verified turns "nobody could check this" into a refusal. The verdict
  // is still unknown, because that is what it is; what changes is that the gate refuses.
  const unverified = Boolean(flags.requireVerified) && doc.verdict === 'unknown';
  doc.refusal = accepted ? null : refusalDoc.build({
    name, ecosystem: eco, verdict: doc.verdict, rule: doc.rule, reason: doc.reason,
    near: judged.result.near || null, root: deps.root, unverified
  });
  let manifest = { requested: Boolean(flags.write), file: MANIFESTS[eco].file, entry: null,
    wrote: false, created: false, unchanged: false };
  if (flags.write) {
    if (doc.verdict === 'block' && !accepted) {
      manifest.why = decidedState === 'expired'
        ? 'the acceptance for this name expired on ' + decided.until
        : 'a blocked name is not added';
    } else if (doc.verdict === 'unknown') {
      manifest.why = 'nothing was verified, and a gate that writes an unverified name is not a gate';
      void 0;
    } else {
      manifest = { ...writeEntry(deps.root, eco, name, version), requested: true };
    }
  }
  const code = doc.verdict === 'unknown' ? (unverified ? 1 : 2) : doc.verdict === 'block' ? (accepted ? 0 : 1) : 0;
  // 21.9.0: the decision and the evidence that decided it, written down where it can be
  // read a week later. A log that cannot be written is a warning, not a failed gate.
  if (!flags.noGateLog) {
    const logged = gateLog.append(deps.root, {
      at: new Date().toISOString(),
      name, ecosystem: eco, verdict: doc.verdict, rule: doc.rule, reason: doc.reason, code,
      budget: doc.budget || null,
      allow: doc.allow || null,
      refusal: doc.refusal ? { kind: doc.refusal.fix.kind, to: doc.refusal.fix.to || null } : null,
      evidence: doc.evidence || []
    });
    if (!logged.written) process.stderr.write('slopwright: could not write the gate log at ' + logged.file + ' (' + logged.error + ')\n');
  }
  return { code, text: renderOrJson(doc, manifest, flags) };
}

// 21.8.0: the warm session. An editor asks about one name per save, and paying for the
// process, the data files and the cache every time is what makes a gate feel slow. This
// reads names from stdin, one per line (`name`, or `ecosystem name`), and answers each with
// the same document `--json` prints - one per line, so a reader can take them as they come.
async function watch(flags, deps) {
  const write = (line) => process.stdout.write(line);
  const quiet = { ...flags, watch: false, json: true, jsonLines: true, quiet: true };
  let buffer = '';
  for await (const chunk of process.stdin) {
    buffer += chunk;
    let at;
    while ((at = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      if (!line) continue;
      const parts = line.split(/\s+/);
      const [eco, name] = parts.length > 1 ? [parts[0], parts[1]] : ['npm', parts[0]];
      const out = await command([eco, name], quiet, deps);
      write(out.text || JSON.stringify({ name, ecosystem: eco, error: 'not judged' }) + '\n');
    }
  }
  const last = buffer.trim();
  if (last) {
    const parts = last.split(/\s+/);
    const [eco, name] = parts.length > 1 ? [parts[0], parts[1]] : ['npm', parts[0]];
    const out = await command([eco, name], quiet, deps);
    write(out.text || '');
  }
  return 0;
}

function renderOrJson(doc, manifest, flags) {
  if (flags.json) {
    // 21.8.0: a warm session prints one document per line, so a reader can take them as
    // they come instead of waiting for the process to end.
    return JSON.stringify({ schemaVersion: flags.schemaVersion, version: flags.version, ...doc, manifest },
      null, flags.jsonLines ? 0 : 2) + '\n';
  }
  const colour = flags.color !== null && flags.color !== undefined ? flags.color : (!flags.ci && process.stdout.isTTY && !process.env.NO_COLOR);
  return render(doc, manifest, { colour });
}

module.exports = { command, watch, judgeOne, writeEntry, insertNpm, MANIFESTS, ECOSYSTEMS, render, short };

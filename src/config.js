'use strict';
const fs = require('fs');
const path = require('path');

const NAME = '.slopwrightrc.json';
const ECOSYSTEMS = ['npm', 'pypi', 'cargo', 'go', 'rubygems', 'packagist', 'maven', 'nuget'];
const KEYS = new Set(['ignore', 'ignorePaths', 'failOn', 'offline', 'cache', 'rules', 'scopes', 'minAgeDays', 'failOnUnknown', 'ignoreDev', 'policyFile', 'feeds', 'prose', 'dev', 'attestation', 'crossEcosystem', 'extends', 'policyVersion', 'waiverBudget', 'examples', 'keyboard']);
const SEVERITIES = new Set(['block', 'warn', 'off']);

// 13.2.0: the policy document version this build reads. One, until a shape changes.
const POLICY_VERSION = 1;

// Comments are allowed so that `slopwright init` can explain itself in the file.
// A config you cannot read is a config nobody edits.
function stripComments(text) {
  let out = '';
  let i = 0;
  let inString = false;
  let quote = '';
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (ch === '\\') { out += next === undefined ? '' : next; i += 2; continue; }
      if (ch === quote) inString = false;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") { inString = true; quote = ch; out += ch; i++; continue; }
    if (ch === '/' && next === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function lineAt(text, position) {
  return text.slice(0, position).split('\n').length;
}

function fail(message) {
  const err = new Error(message);
  err.configError = true;
  return err;
}

// 22.4.0: one window for the whole tree forces the strictest of them on everything. A
// shipped dependency and a dev tool deserve different windows, so the setting may be a
// number (as it always was) or an object of them, by kind and by scope.
const MIN_AGE_KEYS = new Set(['default', 'prod', 'dev', 'scopes']);
function validMinAge(value) {
  if (Number.isInteger(value)) return value >= 0;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  for (const [key, inner] of Object.entries(value)) {
    if (!MIN_AGE_KEYS.has(key)) return false;
    if (key === 'scopes') {
      if (!inner || typeof inner !== 'object' || Array.isArray(inner)) return false;
      for (const days of Object.values(inner)) if (!Number.isInteger(days) || days < 0) return false;
    } else if (!Number.isInteger(inner) || inner < 0) return false;
  }
  return true;
}

function parse(text, file) {
  const clean = stripComments(text);
  let config;
  try {
    config = JSON.parse(clean);
  } catch (err) {
    const at = /position (\d+)/.exec(err.message);
    const where = at ? ':' + lineAt(clean, Number(at[1])) : '';
    throw fail('bad config ' + file + where + ': ' + err.message);
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw fail('bad config ' + file + ': the file must contain one JSON object');
  }
  for (const key of Object.keys(config)) {
    if (!KEYS.has(key)) {
      throw fail('bad config ' + file + ': unknown key "' + key + '" (known keys: ' + [...KEYS].join(', ') + ')');
    }
  }
  for (const key of ['ignorePaths']) {
    if (key in config && (!Array.isArray(config[key]) || config[key].some((v) => typeof v !== 'string'))) {
      throw fail('bad config ' + file + ': "' + key + '" must be a list of strings');
    }
  }
  // 16.1.0: the keyboard the typos were made on, which is what decides whether a
  // substitution is a finger slipping or a different name entirely.
  if ('keyboard' in config) {
    const known = require('./distance.js').layoutNames();
    if (typeof config.keyboard !== 'string' || !known.includes(config.keyboard)) {
      throw fail('bad config ' + file + ': "keyboard" must be one of ' + known.join(', '));
    }
  }

  // An ignore is either a bare name, or a decision with a reason and a date.
  if ('ignore' in config) {
    if (!Array.isArray(config.ignore)) throw fail('bad config ' + file + ': "ignore" must be a list');
    config.ignore.forEach((entry, i) => {
      if (typeof entry === 'string') return;
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw fail('bad config ' + file + ': ignore[' + i + '] must be a name or an object');
      }
      if (typeof entry.name !== 'string' || !entry.name) {
        throw fail('bad config ' + file + ': ignore[' + i + '] needs a "name"');
      }
      if ('reason' in entry && typeof entry.reason !== 'string') {
        throw fail('bad config ' + file + ': ignore[' + i + '] "reason" must be text');
      }
      if ('until' in entry && !/^\d{4}-\d{2}-\d{2}$/.test(String(entry.until))) {
        throw fail('bad config ' + file + ': ignore[' + i + '] "until" must be a date, YYYY-MM-DD');
      }
      // 13.3.0: a waiver is somebody's decision. The owner is the reviewer who took
      // it and the ticket is where it was taken, so a silence has a person behind it
      // rather than nobody's.
      // 18.7.0: the run this waiver was taken against. Retention reads it: an entry a
      // live waiver cites is a decision's evidence and is not deleted.
      // 26.4.0: the day the decision was taken, written by the command that took it.
      if ('decided' in entry && !/^\d{4}-\d{2}-\d{2}$/.test(String(entry.decided))) {
        throw fail('bad config ' + file + ': ignore[' + i + '] "decided" must be a date, YYYY-MM-DD');
      }
      for (const key of ['owner', 'ticket', 'run']) {
        if (key in entry && (typeof entry[key] !== 'string' || !entry[key].trim())) {
          throw fail('bad config ' + file + ': ignore[' + i + '] "' + key + '" must be a name or a reference, as text');
        }
      }
    });
  }
  // 10.2.0: a name found in prose is advisory unless the project says otherwise.
  if ('prose' in config && !SEVERITIES.has(config.prose)) {
    throw fail('bad config ' + file + ': "prose" must be "block", "warn" or "off"');
  }
  // 12.3.0: which names need an attestation, or "require" for all of them.
  if ('attestation' in config && config.attestation !== 'require' && !Array.isArray(config.attestation)) {
    throw fail('bad config ' + file + ': "attestation" must be "require" or a list of names');
  }
  // 10.7.0: how a dev-only finding is treated.
  if ('dev' in config && !SEVERITIES.has(config.dev)) {
    throw fail('bad config ' + file + ': "dev" must be "block", "warn" or "off"');
  }
  if ('failOn' in config && config.failOn !== 'block' && config.failOn !== 'warn') {
    throw fail('bad config ' + file + ': "failOn" must be "block" or "warn"');
  }
  if ('ignoreDev' in config && typeof config.ignoreDev !== 'boolean') {
    throw fail('bad config ' + file + ': "ignoreDev" must be true or false');
  }
  if ('failOnUnknown' in config && typeof config.failOnUnknown !== 'boolean') {
    throw fail('bad config ' + file + ': "failOnUnknown" must be true or false');
  }
  if ('offline' in config && typeof config.offline !== 'boolean') {
    throw fail('bad config ' + file + ': "offline" must be true or false');
  }
  // A policy names a rule and what it should mean in this project. A typo in a
  // rule id would silence nothing and say nothing, so it is refused here.
  if ('rules' in config) {
    const { RULES } = require('./rules.js');
    const rules = config.rules;
    if (!rules || typeof rules !== 'object' || Array.isArray(rules)) {
      throw fail('bad config ' + file + ': "rules" must be an object of rule id -> severity');
    }
    for (const [id, severity] of Object.entries(rules)) {
      if (!RULES[id]) {
        throw fail('bad config ' + file + ': unknown rule "' + id + '" in "rules"');
      }
      if (!SEVERITIES.has(severity)) {
        throw fail('bad config ' + file + ': rule "' + id + '" must be "block", "warn" or "off"');
      }
    }
  }
  // Your own scopes. A package inside a scope this project declares is the
  // project's own name space, not the public registry's: it is never a typo of
  // someone else's scope, and it is never checked against a registry that has
  // never heard of it.
  if ('scopes' in config) {
    if (!Array.isArray(config.scopes)) {
      throw fail('bad config ' + file + ': "scopes" must be a list of scopes like "@acme"');
    }
    config.scopes.forEach((scope, i) => {
      if (typeof scope !== 'string' || !/^@[a-z0-9][a-z0-9._-]*(\/\*)?$/i.test(scope.trim())) {
        throw fail('bad config ' + file + ': scopes[' + i + '] must look like "@acme", not ' + JSON.stringify(scope));
      }
    });
  }
  // A minimum age in days for the version in use. Whole days, never negative:
  // a policy with a fraction of a day is a policy nobody can reason about.
  // 13.9.0: a policy may carry examples - a name and the verdict it should get - so a
  // change that flips a verdict is caught here rather than in a build.
  if ('examples' in config) {
    if (!Array.isArray(config.examples)) throw fail('bad config ' + file + ': "examples" must be a list');
    config.examples.forEach((entry, i) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw fail('bad config ' + file + ': examples[' + i + '] must be an object');
      }
      if (typeof entry.name !== 'string' || !entry.name) {
        throw fail('bad config ' + file + ': examples[' + i + '] needs a "name"');
      }
      if (!['ok', 'warn', 'block'].includes(entry.expect)) {
        throw fail('bad config ' + file + ': examples[' + i + '] "expect" must be "ok", "warn" or "block"');
      }
      if ('ecosystem' in entry && !ECOSYSTEMS.includes(entry.ecosystem)) {
        throw fail('bad config ' + file + ': examples[' + i + '] "ecosystem" must be one of: ' + ECOSYSTEMS.join(', '));
      }
    });
  }
  // 13.4.0: how many waivers a policy tolerates, in total or per ecosystem. A policy
  // everyone waives is not a policy, and a cap is the only way to see that before the
  // waivers are the policy.
  if ('waiverBudget' in config) {
    const budget = config.waiverBudget;
    if (!budget || typeof budget !== 'object' || Array.isArray(budget)) {
      throw fail('bad config ' + file + ': "waiverBudget" must be an object of ecosystem: count');
    }
    for (const [key, value] of Object.entries(budget)) {
      if (!Number.isInteger(value) || value < 0) {
        throw fail('bad config ' + file + ': waiverBudget.' + key + ' must be a whole number, 0 or more');
      }
      if (key !== 'total' && !ECOSYSTEMS.includes(key)) {
        throw fail('bad config ' + file + ': waiverBudget names "' + key + '", which is not an ecosystem this reads (one of: ' +
          ['total'].concat(ECOSYSTEMS).join(', ') + ')');
      }
    }
  }
  if ('policyVersion' in config && (!Number.isInteger(config.policyVersion) || config.policyVersion < 1)) {
    throw fail('bad config ' + file + ': "policyVersion" must be a whole number, 1 or more');
  }
  if ('crossEcosystem' in config && typeof config.crossEcosystem !== 'boolean') {
    throw fail('bad config ' + file + ': "crossEcosystem" must be true or false');
  }
  if ('minAgeDays' in config && !validMinAge(config.minAgeDays)) {
    throw fail('bad config ' + file + ': "minAgeDays" must be a whole number of days, 0 or more, ' +
      'or an object of them with "default", "prod", "dev" and "scopes"');
  }
  if ('cache' in config && typeof config.cache !== 'string') {
    throw fail('bad config ' + file + ': "cache" must be a path');
  }
  if ('policyFile' in config && (typeof config.policyFile !== 'string' || !config.policyFile)) {
    throw fail('bad config ' + file + ': "policyFile" must be a path');
  }
  // Feeds in a file, so a repository does not need a flag for every registry it uses.
  if ('feeds' in config) {
    const feeds = config.feeds;
    const ok = feeds && typeof feeds === 'object' && !Array.isArray(feeds);
    if (!ok) throw fail('bad config ' + file + ': "feeds" must be an object');
    for (const key of Object.keys(feeds)) {
      if (!['registry', 'scopes', 'names'].includes(key)) {
        throw fail('bad config ' + file + ': "feeds" has an unknown key "' + key + '" (known: registry, scopes, names)');
      }
      const group = feeds[key];
      if (!group || typeof group !== 'object' || Array.isArray(group)) {
        throw fail('bad config ' + file + ': "feeds.' + key + '" must be an object');
      }
      for (const [selector, url] of Object.entries(group)) {
        if (typeof url !== 'string' || !/^https?:\/\/[^\s]+$/i.test(url)) {
          throw fail('bad config ' + file + ': "feeds.' + key + '.' + selector + '" must be an http(s) URL');
        }
        if (key === 'registry' && !ECOSYSTEMS.includes(selector)) {
          throw fail('bad config ' + file + ': "feeds.registry" names ' + selector +
            ', which is not an ecosystem this reads (' + ECOSYSTEMS.join(', ') + ')');
        }
        if (key === 'scopes' && !/^@[a-z0-9][a-z0-9._-]*$/i.test(selector)) {
          throw fail('bad config ' + file + ': "feeds.scopes.' + selector + '" is not a scope (it should look like @acme)');
        }
        if (key === 'names') {
          const colon = selector.indexOf(':');
          if (colon < 1 || !ECOSYSTEMS.includes(selector.slice(0, colon).toLowerCase()) || !selector.slice(colon + 1)) {
            throw fail('bad config ' + file + ': "feeds.names.' + selector + '" is not a package: name one as ecosystem:name');
          }
        }
      }
    }
  }
  return config;
}

// The nearest config wins, starting at the scanned folder and walking up.
function find(startDir) {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 64; i++) {
    const candidate = path.join(dir, NAME);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

// `policyPath` is --policy-file; a repository can also name one with "policyFile".
function loadWithPolicy(startDir, explicit = null, policyPath = null) {
  const local = load(startDir, explicit);
  const named = policyPath || local.config.policyFile || null;
  if (!named) return local;
  const { policy, path: resolved } = loadPolicy(named, policyPath ? null : local.path);
  return { config: merge(local.config, policy), path: local.path, dir: local.dir, policyPath: resolved };
}

function load(startDir, explicit = null) {
  if (explicit) {
    const file = path.resolve(explicit);
    if (!fs.existsSync(file)) {
      throw fail('no config at ' + file);
    }
    const config = parse(fs.readFileSync(file, 'utf8'), file);
    return { config, path: file, dir: path.dirname(file) };
  }
  const file = find(startDir);
  if (!file) return { config: {}, path: null, dir: path.resolve(startDir) };
  const config = parse(fs.readFileSync(file, 'utf8'), file);
  return { config, path: file, dir: path.dirname(file) };
}

// One policy, many repositories. The file is the same shape as the config, read and
// validated the same way, and it wins over a repository's own file for every key it
// sets: a team decides once, and every scan follows it. Flags still beat both.
// 13.1.0: policy inheritance. A team policy that every repository copies is fifty
// policies with forty-nine versions; a policy that extends one file is one policy and
// fifty readers. `extends` names a local file, resolved from the file that names it,
// and the chain is flattened before anything reads the policy.
//
// The flattening rule is the one a person expects: a child wins on every key it sets,
// the lists that mean "and also" are joined, and the maps are merged key by key.
const JOINED = ['ignore', 'ignorePaths', 'scopes'];

function flattenPolicy(parent, child) {
  const out = { ...parent, ...child };
  for (const key of JOINED) {
    if (!(key in parent) && !(key in child)) continue;
    const merged = [];
    const seen = new Set();
    for (const entry of [...(parent[key] || []), ...(child[key] || [])]) {
      const id = typeof entry === 'string' ? entry : JSON.stringify(entry);
      if (seen.has(id)) continue;
      seen.add(id);
      merged.push(entry);
    }
    out[key] = merged;
  }
  if (parent.rules || child.rules) out.rules = { ...(parent.rules || {}), ...(child.rules || {}) };
  if (parent.feeds || child.feeds) out.feeds = { ...(parent.feeds || {}), ...(child.feeds || {}) };
  delete out.extends;
  return out;
}

// The chain, in order from the outermost parent to the file that was named. A cycle
// is refused with the names in it, because "a cycle" with no names is a puzzle rather
// than a message.
function loadPolicyChain(file, from, seen = [], root = null) {
  const resolved = path.resolve(from ? path.dirname(from) : process.cwd(), file);
  const at = seen.indexOf(resolved);
  if (at !== -1) {
    const loop = seen.slice(at).concat(resolved);
    throw fail('policy cycle: ' + loop.join(' -> ') + ' (each file extends the next, and the last one closes the loop)');
  }
  if (!fs.existsSync(resolved)) {
    throw fail(root
      ? 'no policy file at ' + resolved + ' (extended by ' + root + ')'
      : 'no policy file at ' + resolved);
  }
  const policy = parse(fs.readFileSync(resolved, 'utf8'), resolved);
  // 13.2.0: the document says which shape it is. A version this tool does not know
  // is a refusal rather than a best guess: unknown keys are already an error, and
  // this is the same promise for the document as a whole. A file that says nothing is
  // read as version 1, which is the only version this tool knows, and the linter says
  // that it was read that way rather than that it was written that way.
  if ('policyVersion' in policy && policy.policyVersion > POLICY_VERSION) {
    throw fail('policy ' + resolved + ' is version ' + policy.policyVersion + ', and this tool reads version ' +
      POLICY_VERSION + ': upgrade slopwright rather than having it guess at a shape it does not know');
  }
  if ('policyFile' in policy) {
    throw fail('bad policy ' + resolved + ': a policy file cannot point at another policy file; use "extends" for a chain');
  }
  const next = seen.concat(resolved);
  if (!policy.extends) return { policy, path: resolved, chain: [resolved] };
  if (typeof policy.extends !== 'string' || !policy.extends.trim()) {
    throw fail('bad policy ' + resolved + ': "extends" must be a path to another policy file');
  }
  const parent = loadPolicyChain(policy.extends, resolved, next, root || resolved);
  return { policy: flattenPolicy(parent.policy, policy), path: resolved, chain: parent.chain.concat(resolved) };
}

function loadPolicy(file, from) {
  const loaded = loadPolicyChain(file, from);
  return { policy: loaded.policy, path: loaded.path, chain: loaded.chain };
}

function merge(local, policy) {
  return { ...local, ...policy };
}

function starter() {
  return `// .slopwrightrc.json - slopwright reads this file, and the folder above it.
// Every name listed here is never reported. Keep the list short and say why.
{
  // Names to leave alone, for npm or PyPI. Use "npm:name" to be exact.
  // An entry can also be a decision with a date, so a silence can expire:
  // { "name": "npm:lodahs", "reason": "test fixture", "until": "2026-12-31" }
  "ignore": [],

  // Folders to skip, relative to this file. Generated code, fixtures, vendor.
  "ignorePaths": [],

  // Scopes this project owns. Names inside them are yours, so they are never
  // reported as typos and never looked up on the public registry.
  "scopes": [],

  // The keyboard the typos were made on: qwerty, qwertz, azerty or dvorak.
  // It decides whether two names are one finger apart or a different word.
  "keyboard": "qwerty",

  // Refuse a version published more recently than this many days. 0 is off.
  // A number sets one window for the whole tree. An object sets them per kind and per
  // scope: { "default": 7, "prod": 14, "dev": 0, "scopes": { "@my-org": 0 } }.
  "minAgeDays": 0,

  // Skip dev dependencies entirely. They are counted and reported, never hidden.
  // "ignoreDev": true,

  // What a name nobody could verify means. Leave it out for "the scan is
  // incomplete" (exit 2); true fails the build, false reports and carries on.
  // "failOnUnknown": true,

  // "block" stops on a blocked name, "warn" also stops on a warning.
  "failOn": "block",

  // What each rule means in this project: "block", "warn" or "off".
  // "off" still counts the finding and says so; it is never hidden silently.
  "rules": {}
}
`;
}

// "@acme" and "@acme/*" mean the same thing here, and case never matters in a
// scope, so the comparison is lowercase.
function scopesOf(config) {
  const set = new Set();
  for (const scope of (config && config.scopes) || []) {
    set.add(String(scope).trim().replace(/\/\*$/, '').toLowerCase());
  }
  return set;
}

function scopeOfName(name) {
  if (typeof name !== 'string' || !name.startsWith('@')) return null;
  const scope = name.split('/')[0].toLowerCase();
  return scope.length > 1 ? scope : null;
}

module.exports = { NAME, KEYS, ECOSYSTEMS, parse, find, load, loadWithPolicy, loadPolicy, loadPolicyChain, flattenPolicy, POLICY_VERSION, starter, stripComments, scopesOf, scopeOfName };

'use strict';
// 20.5.0: the action a workflow uses.
//
// A made-up action fails the build at its first step, and it is the same mistake as a
// made-up package in a place nobody scans. A `uses: owner/repo@ref` names a repository on
// GitHub, so the question "does this exist" has an answer - and the answer is GitHub's, not
// this tool's. What this module will not do is guess: a rate limit, a network failure or an
// offline run without a recorded answer is unknown, and unknown is never reported as clean.
const fs = require('fs');
const path = require('path');
const { Cache, fetchJson, Limiter } = require('./registry.js');

const VERSION = 1;
const LOCAL = /^(?:\.\/|\.\.\/|docker:\/\/)/;

// `uses:` is read from a workflow line. A local action and a docker reference are not
// GitHub repositories, and a step that interpolates a variable cannot be checked at all.
function usesIn(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) { return []; }
  const found = [];
  text.split('\n').forEach((line, index) => {
    const match = /^\s*(?:-\s*)?uses:\s*['"]?([^\s'"]+)['"]?\s*$/.exec(line);
    if (!match) return;
    const spec = match[1];
    if (LOCAL.test(spec) || spec.includes('${{')) return;
    const at = spec.lastIndexOf('@');
    const repo = at > 0 ? spec.slice(0, at) : spec;
    const ref = at > 0 ? spec.slice(at + 1) : null;
    const parts = repo.split('/');
    if (parts.length < 2) return;
    found.push({ owner: parts[0], repo: parts[1], ref, spec, file, line: index + 1 });
  });
  return found;
}

function key(action) {
  return 'github:' + action.owner + '/' + action.repo;
}

// One answer per repository, from the cache or from GitHub. `status` is 200, 404, or a
// failure the caller turns into unknown: the caller decides what a rate limit means, and
// this function only says what happened.
async function check(actions, { offline = false, cacheFile = null, ttlMs = null } = {}) {
  const cache = cacheFile ? new Cache(cacheFile) : null;
  const limiter = new Limiter();
  const answers = new Map();
  const unique = [];
  for (const action of actions) {
    const id = key(action);
    if (answers.has(id) || unique.some((entry) => key(entry) === id)) continue;
    unique.push(action);
  }
  for (const action of unique) {
    const id = key(action);
    const cached = cache ? cache.get(id) : null;
    if (cached) { answers.set(id, { ...cached, source: 'cache' }); continue; }
    if (offline) { answers.set(id, { status: 0, why: 'offline, and no recorded answer', source: 'none' }); continue; }
    let answer;
    try {
      answer = await limiter.run('api.github.com', () => fetchJson('https://api.github.com/repos/' + action.owner + '/' + action.repo, {
        headers: { accept: 'application/vnd.github+json' }
      }));
    } catch (err) {
      answer = { status: 0, why: 'the request failed: ' + (err.code || err.message) };
    }
    if (answer.status === 200 || answer.status === 404) {
      const value = { status: answer.status, body: answer.status === 200 ? { full_name: action.owner + '/' + action.repo } : null };
      if (cache) { cache.set(id, value); cache.save(); }
      answers.set(id, { ...value, source: 'live' });
      continue;
    }
    answers.set(id, { status: 0, why: answer.status === 429 || answer.status === 403
      ? 'GitHub answered ' + answer.status + ': rate limited'
      : 'GitHub answered ' + (answer.status || 'nothing'), source: 'live' });
  }
  return { answers, cache };
}

module.exports = { VERSION, usesIn, check, key };

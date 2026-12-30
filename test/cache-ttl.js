'use strict';
// 10.1.0: "does not exist" expires in minutes, not a day. A registry announces a
// package before its API serves it, and a long negative cache blocks a name its
// author published an hour ago. This is the difference between a cache and a lie.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Cache, NEGATIVE_TTL_MS, TTL_MS } = require('../src/registry.js');

assert.strictEqual(NEGATIVE_TTL_MS, 5 * 60 * 1000, 'an absence is good for five minutes');
assert.strictEqual(TTL_MS, 24 * 60 * 60 * 1000, 'a presence keeps its day');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slopwright-cache-'));
const file = path.join(dir, 'cache.json');
const cache = new Cache(file);

const absent = { status: 404, body: null };
const present = { status: 200, body: { name: 'x', latest: '1.0.0', versions: ['1.0.0'] } };

// Fresh answers are answers.
cache.set('pypi:absent', absent);
cache.set('pypi:present', present);
assert.deepStrictEqual(cache.get('pypi:absent'), absent);
assert.deepStrictEqual(cache.get('pypi:present'), present);

// Six minutes later the absence is stale and the presence is not.
const sixMinutesAgo = Date.now() - 6 * 60 * 1000;
cache.data['pypi:absent'].t = sixMinutesAgo;
cache.data['pypi:present'].t = sixMinutesAgo;
assert.strictEqual(cache.get('pypi:absent'), null, 'a six-minute-old 404 is asked again');
assert.deepStrictEqual(cache.get('pypi:present'), present, 'a six-minute-old 200 is still good');

// The two clocks are per answer, not per file: one file, two lifetimes.
cache.data['pypi:absent'].t = Date.now() - 4 * 60 * 1000;
assert.deepStrictEqual(cache.get('pypi:absent'), absent, 'four minutes is inside the negative window');

// A day-old presence is stale, and a day-old absence is long gone.
cache.data['pypi:present'].t = Date.now() - TTL_MS - 1000;
assert.strictEqual(cache.get('pypi:present'), null, 'a day-old 200 expires as it always did');

// A recorded answer used by the tests is pinned and never expires, so a fixture
// written a year ago still answers.
cache.data['pypi:pinned'] = { t: Date.now() - 365 * 24 * 60 * 60 * 1000, pinned: true, v: absent };
assert.deepStrictEqual(cache.get('pypi:pinned'), absent, 'a pinned entry never expires');

// The choice survives a round trip through the file, which is what a second run reads.
cache.data['pypi:absent'].t = Date.now() - 6 * 60 * 1000;
cache.dirty = true;
cache.save();
const reread = new Cache(file);
assert.strictEqual(reread.get('pypi:absent'), null, 'the five-minute rule holds after a reload');
assert.deepStrictEqual(reread.get('pypi:pinned'), absent, 'and a pinned entry survives the file too');

console.log('cache-ttl suite passed');

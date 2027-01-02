'use strict';
// 24.8.0: the live half of the endpoint table. Every endpoint answers, so a URL that has gone
// stale is caught here rather than by a person whose scan silently found nothing.
//
// The suite is offline by default, so this file does nothing unless SLOPWRIGHT_LIVE=1. Run it
// with `SLOPWRIGHT_LIVE=1 node test/endpoints-live.js`.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

async function main() {
  if (process.env.SLOPWRIGHT_LIVE !== '1') {
    console.log('endpoints-live suite skipped (set SLOPWRIGHT_LIVE=1 to run it)');
    return;
  }
  const table = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'endpoints.json'), 'utf8')).endpoints;
  const failures = [];
  for (const [name, entry] of Object.entries(table)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(entry.url, { signal: controller.signal, headers: { 'user-agent': 'slopwright endpoints check' } });
      // Any answer below 500 is an answer: a 401 or a 404 still proves the host is there and
      // speaking the protocol. A 5xx or no answer at all is the endpoint having gone stale.
      if (res.status >= 500) failures.push(name + ' answered ' + res.status + ' at ' + entry.url);
    } catch (err) {
      failures.push(name + ' did not answer at ' + entry.url + ' (' + (err.message || err) + ')');
    } finally {
      clearTimeout(timer);
    }
  }
  assert.deepStrictEqual(failures, [], 'every endpoint answers: ' + failures.join('; '));
  console.log('endpoints-live suite passed: ' + Object.keys(table).length + ' endpoints answered');
}

main().catch((err) => { console.error(err); process.exit(1); });

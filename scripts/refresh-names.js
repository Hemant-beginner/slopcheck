#!/usr/bin/env node
'use strict';
// Rebuilds data/top-npm.json and data/top-pypi.json.
// npm: a seed list of well known names plus npm's own search results, each
// verified against the npm downloads API. PyPI: hugovk's top-pypi-packages.
const fs = require('fs');
const path = require('path');

const SEED = `lodash underscore express koa fastify hapi restify connect react react-dom react-router react-router-dom redux react-redux vue svelte angular next nuxt gatsby remix astro solid-js preact jquery axios node-fetch undici got superagent request cross-fetch isomorphic-fetch form-data qs mime mime-types chalk colors debug ora inquirer commander yargs minimist meow cac prompts enquirer boxen cli-progress listr dotenv cross-env rimraf glob globby fs-extra chokidar mkdirp uuid nanoid ulid cuid ms bytes semver moment dayjs date-fns luxon validator joi zod yup ajv class-validator jsonwebtoken bcrypt bcryptjs passport passport-jwt cookie cookie-parser express-session cors helmet csurf csrf body-parser multer busboy formidable nodemailer sendgrid mailgun-js twilio stripe razorpay puppeteer playwright selenium-webdriver cheerio jsdom xml2js fast-xml-parser yaml js-yaml csv-parse papaparse xlsx pdfkit jspdf sharp jimp canvas d3 chart.js three echarts recharts victory leaflet mapbox-gl socket.io ws engine.io mongoose mongodb pg mysql mysql2 sqlite3 redis ioredis prisma sequelize typeorm knex objection bookshelf graphql apollo-server @apollo/client relay-runtime grpc protobufjs avsc kafkajs amqplib bull ioredis-mock winston pino morgan bunyan log4js nodemon pm2 ts-node tsx typescript esbuild rollup webpack vite parcel swc babel-loader @babel/core @babel/preset-env @babel/runtime core-js regenerator-runtime tslib eslint prettier stylelint husky lint-staged commitlint jest mocha chai sinon ava tap vitest supertest nock msw faker @faker-js/faker chance lodash.merge lodash.get lodash.debounce lodash.throttle ramda immutable rxjs mobx zustand redux-thunk redux-saga reselect immer classnames clsx prop-types styled-components emotion react-helmet framer-motion tailwindcss postcss autoprefixer sass less stylus normalize.css bootstrap bulma antd @mui/material @chakra-ui/react radix-ui lucide-react react-icons markdown-it marked remark showdown highlight.js prismjs dompurify sanitize-html slugify he escape-html htmlparser2 parse5 postcss-loader css-loader style-loader file-loader url-loader babel-jest ts-jest eslint-plugin-import eslint-config-prettier cross-spawn execa shelljs zx node-cron cron schedule later agenda rate-limiter-flexible express-rate-limit compression serve-static finalhandler morgan on-finished etag fresh accepts type-is content-type content-disposition encodeurl escape-html merge-descriptors methods path-to-regexp proxy-addr range-parser send statuses vary parseurl utils-merge unpipe depd setprototypeof toidentifier http-errors negotiator raw-body iconv-lite safer-buffer side-channel call-bind get-intrinsic has-symbols object-inspect es-abstract functions-have-names is-callable is-date-object is-regex is-string regexp.prototype.flags array-buffer-byte-length available-typed-arrays deep-equal define-data-property gopd has-property-descriptors has-proto has-tostringtag internal-slot is-arguments is-bigint is-boolean-object is-map is-number-object is-set is-shared-array-buffer is-typed-array is-weakref object.assign object.entries object.values string.prototype.trim promise.allsettled array.prototype.flatmap util.promisify safe-array-concat set-function-length which-typed-array typed-array-buffer typed-array-byte-length typed-array-byte-offset typed-array-length unbox-primitive array-flatten content-disposition depd destroy ee-first escape-html forwarded ipaddr.js media-typer merge-descriptors methods on-finished parseurl proxy-addr qs range-parser safer-buffer send serve-static setprototypeof statuses toidentifier type-is unpipe utils-merge vary`;

const TERMS = ['javascript', 'react', 'cli', 'database', 'testing', 'graphql'];

const MIN_WEEKLY = 1000000;

async function getJson(url, attempts = 4) {
  for (let i = 0; i < attempts; i++) {
    const res = await fetch(url, { headers: { 'user-agent': 'slopwright-refresh/0.1' } });
    if (res.ok) return res.json();
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 4000 * (i + 1)));
      continue;
    }
    throw new Error(url + ' -> ' + res.status);
  }
  throw new Error(url + ' -> still limited after ' + attempts + ' tries');
}

async function downloadsFor(names) {
  const out = {};
  for (let i = 0; i < names.length; i += 90) {
    const chunk = names.slice(i, i + 90).filter((n) => !n.startsWith('@'));
    if (!chunk.length) continue;
    const url = 'https://api.npmjs.org/downloads/point/last-week/' + chunk.join(',');
    const body = await getJson(url);
    const rows = Array.isArray(body) ? body : Object.values(body);
    for (const row of rows) {
      if (row && row.package && typeof row.downloads === 'number') out[row.package] = row.downloads;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return out;
}

async function main() {
  const seed = [...new Set(SEED.split(/\s+/).filter(Boolean))];
  const searched = new Map();
  for (const term of TERMS) {
    const body = await getJson('https://registry.npmjs.org/-/v1/search?text=' + encodeURIComponent(term) + '&size=250');
    for (const obj of body.objects || []) {
      const name = obj.package.name;
      if (name.startsWith('@')) continue;
      const weekly = obj.downloads ? obj.downloads.weekly : 0;
      if (!searched.has(name) || searched.get(name) < weekly) searched.set(name, weekly);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  const all = [...new Set([...seed, ...searched.keys()])];
  const downloads = await downloadsFor(all);
  // The latest published version of each name, so a dependency range can be
  // judged without a request. One small request per name, once, here.
  const latest = {};
  const names = Object.entries(downloads).filter(([, weekly]) => weekly >= MIN_WEEKLY).map(([name]) => name);
  for (let i = 0; i < names.length; i += 8) {
    await Promise.all(names.slice(i, i + 8).map(async (name) => {
      try {
        const res = await fetch('https://registry.npmjs.org/' + encodeURIComponent(name).replace('%40', '@') + '/latest',
          { headers: { 'user-agent': 'slopwright-refresh/0.1', accept: 'application/json' } });
        if (res.ok) {
          const body = await res.json();
          if (body && body.version) latest[name] = body.version;
        }
      } catch (e) { /* a name without a latest version is left alone */ }
    }));
    await new Promise((r) => setTimeout(r, 200));
  }
  const packages = Object.entries(downloads)
    .filter(([, weekly]) => weekly >= MIN_WEEKLY)
    .map(([name, weekly]) => ({ name, weekly }))
    .sort((a, b) => b.weekly - a.weekly);
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'top-npm.json'), JSON.stringify({
    generated: new Date().toISOString().slice(0, 10),
    source: 'npm downloads API (last week) over a seed list plus npm search results',
    threshold: MIN_WEEKLY,
    count: packages.length,
    packages
  }, null, 1) + '\n');

  const top = await getJson('https://hugovk.github.io/top-pypi-packages/top-pypi-packages.min.json');
  const names = (top.rows || []).slice(0, 1000).map((r) => r.project);
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'top-pypi.json'), JSON.stringify({
    generated: new Date().toISOString().slice(0, 10),
    source: 'hugovk/top-pypi-packages (top 1000 by downloads), last_update ' + top.last_update,
    count: names.length,
    names
  }, null, 1) + '\n');
  console.log('npm names kept: ' + packages.length + ' (from ' + all.length + ' candidates)');
  console.log('pypi names kept: ' + names.length);
}

main().catch((err) => { console.error(err.message); process.exit(1); });

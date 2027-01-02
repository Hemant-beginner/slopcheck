#!/usr/bin/env node
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { extract, walk } = require('./extract.js');
const { Registries, Cache, mapLimit, CONCURRENCY, ECOSYSTEM_ENDPOINTS: registryEndpoints } = require('./registry.js');
const { foldName } = require('./namefold.js');
const { shortId } = require('./findingid.js');
const { Answers, diffRows } = require('./answers.js');
// 25.2.0: the archive rows this run read, when --registry-changes asked for them.
let archiveRows = null;
const { statusFact } = require('./status.js');
const { Snapshot } = require('./snapshot.js');
const maintainers = require('./maintainers.js');
const lockdiff = require('./lockdiff.js');
const sbom = require('./sbom.js');
const spdx = require('./spdx.js');
const monitorState = require('./monitor.js');
const contract = require('./contract.js');
const history = require('./history.js');
const manifests = require('./manifests.js');
const progress = require('./progress.js');
const memory = require('./memory.js');
const rate = require('./rate.js');
const runRecord = require('./run.js');
const scandiff = require('./scandiff.js');
const crossEco = require('./cross.js');
const installScript = require('./installscript.js');
const signatures = require('./signatures.js');
const evidence = require('./evidence.js');
const family = require('./family.js');
const bundle = require('./bundle.js');
const gitlab = require('./gitlab.js');
const azure = require('./azure.js');
const bitbucket = require('./bitbucket.js');

const { applyReleaseState, applyLookAlike, judgeNpm, judgePypi, judgeCargo, judgeGo, judgeRubygems, judgePackagist, judgeMaven, judgeNuget, judgePub, judgeHex, judgeSwift, judgeCocoapods, judgeHackage, judgeJulia, judgeConda, judgeCran, applyPin, applyRange, applyAge, applyWrongEcosystem, rubyRangeToSemver, fmtCount } = require('./rules.js');
const { nearestN } = require('./distance.js');
const { pick, parseRange } = require('./semver.js');
const parents = require('./parents.js');
const { audit } = require('./audit.js');
const pep440 = require('./pep440.js');
const { printReport, renderMarkdown, renderJobSummary, renderVscode, renderLsp } = require('./report.js');
const configFile = require('./config.js');
const { explain, renderExplain } = require('./explain.js');
const addOne = require('./add.js');
const shims = require('./shims.js');
const allowFile = require('./allow.js');
const lockGate = require('./lockgate.js');
const gateLog = require('./gatelog.js');
const gate = require('./gate.js');
const { buildSarif, buildAnnotations } = require('./sarif.js');
const { buildJunit, buildRuleJunit } = require('./junit.js');
const { catalogue: ruleCatalogue } = require('./rules.js');
const runManifest = require('./runmanifest.js');
const decisions = require('./decisions.js');
const attestation = require('./attestation.js');
const timeOrigin = require('./timeorigin.js');
const auditExport = require('./auditexport.js');
const auditTrail = require('./audittrail.js');
const conformance = require('./conformance.js');
const deprecation = require('./deprecation.js');
const limits = require('../scripts/limits.js');
const imports = require('./imports.js');
const actions = require('./actions.js');
const policy = require('./policy.js');
const diffLines = require('./diff.js');
const merge = require('./report-merge.js');
const ignoreWriter = require('./ignore.js');
const cacheCmd = require('./cachecmd.js');
const benchmark = require('./benchmark.js');
const explainAll = require('./explain-all.js');
const corpus = require('./corpus.js');
const why = require('./why.js');
const locks = require('./locks.js');
const patchdiff = require('./patchdiff.js');
const completions = require('./completions.js');
const planDoc = require('./plan.js');
const { renderHtml } = require('./html.js');
const hook = require('./hook.js');
const { doctor, renderDoctor, repair, renderRepair } = require('./doctor.js');

// 17.9.0: why the run ended with the code it did. Exit 2 covers a dozen causes and the
// code is all a log keeps, so each path that ends a run this way records the sentence it
// printed. `--explain-exit` reads them back for the person looking at a red build.
const EXIT_WHY = [];
function recordWhy(text) {
  const line = String(text || '').replace(/^slopwright:\s*/, '').replace(/\s+/g, ' ').trim();
  if (line) EXIT_WHY.push(line);
  return line;
}
function fail(text) {
  process.stderr.write(text);
  recordWhy(text);
  return 2;
}
function explainExit(code) {
  const lines = ['', '  exit ' + code];
  if (!EXIT_WHY.length) {
    lines.push('  no reason was recorded: this code came from a verdict, not from a refusal');
  } else {
    lines.push('  because:');
    for (const line of EXIT_WHY) lines.push('    - ' + line);
  }
  return lines.join('\n') + '\n';
}

const VERSION = require('../package.json').version;
const runtimeFloors = require('./runtime-floors.js');
const fleet = require('./fleet.js');
const runtimesTable = require('./runtimes.js');
// The JSON contract. Bumping this is a promise about the shape, not the wording.
// 7 added provenance, the maintainer record and the shared policy.
// 8 adds the registries in force, where a credential came from (never the secret
// itself), the inventory that was written, and what --fix covers.
// 22 adds the acceptance behind a gate that passed a name the verdict blocked.
// 23 adds the refusal document: the fix a consumer can act on without a scan.
// 24 adds the gate's time budget and which fallback answered.
// 25 adds the specs a run did not read, so a skipped spec is not a silence.
// 26 adds the runtime floors a tree declares, and the date each one went out of support.
// 27 adds the version a too-new range should have asked for, printed and never written.
// 28 adds the direction of a lock change, and the downgrades among them.
// 29 adds the prerelease-only range status.
// 30 adds drift: one package at several versions in one tree, with the file for each.
// 31 adds the versions document: the ledger for a tree, as a shape a consumer can read.
const SCHEMA_VERSION = 40;

// A pinned version is checked against the version list the registry returned. A
// name the popular list already covers makes no request, so its pin is not claimed
// as checked either: null means "not checked", and applyPin says so.
// One plain-text GET, for the one index that is a list of names rather than JSON.
async function fetchTextSafe(url) {
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'slopwright (package name checker)' } });
    if (!res.ok) return null;
    return await res.text();
  } catch (e) { return null; }
}

function pinAnswer(info, version) {
  if (!version || !info || info.status !== 200 || !info.body || !Array.isArray(info.body.versions)) return null;
  const want = String(version).trim().toLowerCase();
  const published = info.body.versions.map((v) => String(v).trim().toLowerCase());
  return published.includes(want) ? { status: 200 } : { status: 404 };
}

// The registry settings a run uses: mirrors, feeds and tokens, validated in one place
// so a scan and `doctor` read the same settings and refuse the same mistakes.
function buildRegistryOptions(flags) {
  const endpoints = {};
  const shards = {};
  for (const [ecosystem, url] of Object.entries(flags.registryMap || {})) {
    if (!registryEndpoints[ecosystem]) {
      return { error: '--registry ' + ecosystem + '=... is not an ecosystem this reads (one of: ' +
        Object.keys(registryEndpoints).join(', ') + ')' };
    }
    // 15.5.0: one ecosystem can name several mirrors, comma separated. The names
    // are sharded across them by a stable hash, so every name is answered by
    // exactly one, and a mirror that stops answering has its share moved.
    const urls = String(url).split(',').map((part) => part.trim()).filter(Boolean);
    for (const one of urls) {
      if (!/^https?:\/\/[^\s]+$/i.test(one)) {
        return { error: '--registry ' + ecosystem + '=' + one + ' is not an http(s) URL' };
      }
    }
    endpoints[ecosystem] = urls[0];
    if (urls.length > 1) shards[ecosystem] = urls;
  }
  if (flags.feedError) return { error: '--feed ' + flags.feedError };
  const feeds = { scopes: {}, names: {} };
  for (const { selector, url } of flags.feeds || []) {
    if (!/^https?:\/\/[^\s]+$/i.test(url)) {
      return { error: '--feed ' + selector + '=' + url + ' is not an http(s) URL' };
    }
    const base = url.endsWith('/') ? url : url + '/';
    if (selector.startsWith('@')) {
      if (!/^@[a-z0-9][a-z0-9._-]*$/i.test(selector)) {
        return { error: '--feed ' + selector + ' is not a scope (it should look like @acme)' };
      }
      feeds.scopes[selector.toLowerCase()] = base;
      continue;
    }
    const colon = selector.indexOf(':');
    if (colon < 1 || !registryEndpoints[selector.slice(0, colon).toLowerCase()] || !selector.slice(colon + 1)) {
      return { error: '--feed ' + selector + ' is not a package: name one as ecosystem:name, like pypi:internal-pkg' };
    }
    feeds.names[selector.slice(0, colon).toLowerCase() + ':' + selector.slice(colon + 1).toLowerCase()] = base;
  }
  // A token is read here, held in memory and used to build a header at request time.
  // It is never written to the config, the cache, a report or a log line, and it is
  // only sent to a private endpoint.
  const tokens = {};
  for (const ecosystem of Object.keys(registryEndpoints)) {
    const fromEnv = process.env['SLOPWRIGHT_' + ecosystem.toUpperCase() + '_TOKEN'];
    if (fromEnv) tokens[ecosystem] = fromEnv;
  }
  if (flags.registryTokenFile) {
    let raw = null;
    try {
      raw = fs.readFileSync(path.resolve(flags.registryTokenFile), 'utf8');
    } catch (err) {
      return { error: 'cannot read the token file ' + flags.registryTokenFile + ' (' + (err.code || err.message) + ')' };
    }
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch (err) { parsed = null; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: 'the token file must be one JSON object of ecosystem -> token' };
    }
    for (const [ecosystem, token] of Object.entries(parsed)) {
      const key = String(ecosystem).toLowerCase();
      if (!registryEndpoints[key]) {
        return { error: 'the token file names ' + ecosystem + ', which is not an ecosystem this reads' };
      }
      if (typeof token !== 'string' || !token) {
        return { error: 'the token for ' + ecosystem + ' must be text' };
      }
      tokens[key] = token;
    }
  }
  return { endpoints, shards, feeds, tokens, error: null };
}

// Feeds named in a config or policy file. A flag wins over a file entry for the same
// selector: the flag is the narrower statement about this run.
function applyFileFeeds(options, feeds) {
  if (!feeds || typeof feeds !== 'object') return options;
  for (const [ecosystem, url] of Object.entries(feeds.registry || {})) {
    if (options.endpoints[ecosystem]) continue;
    options.endpoints[ecosystem] = url.endsWith('/') ? url : url + '/';
  }
  for (const [scope, url] of Object.entries(feeds.scopes || {})) {
    const key = scope.toLowerCase();
    if (options.feeds.scopes[key]) continue;
    options.feeds.scopes[key] = url.endsWith('/') ? url : url + '/';
  }
  for (const [selector, url] of Object.entries(feeds.names || {})) {
    const [ecosystem, ...rest] = selector.split(':');
    const key = ecosystem.toLowerCase() + ':' + rest.join(':').toLowerCase();
    if (options.feeds.names[key]) continue;
    options.feeds.names[key] = url.endsWith('/') ? url : url + '/';
  }
  return options;
}

function loadData() {
  const dir = path.join(__dirname, '..', 'data');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const npm = read('top-npm.json');
  const pypi = read('top-pypi.json');
  let crates = { crates: [] };
  try { crates = read('top-crates.json'); } catch (e) { /* optional */ }
  let gems = { gems: [] };
  try { gems = read('top-rubygems.json'); } catch (e) { /* optional */ }
  let packagist = { packages: [] };
  try { packagist = read('top-packagist.json'); } catch (e) { /* optional */ }
  let maven = { artifacts: [] };
  try { maven = read('top-maven.json'); } catch (e) { /* optional */ }
  let nuget = { packages: [] };
  try { nuget = read('top-nuget.json'); } catch (e) { /* optional */ }
  let pub = { packages: [] };
  try { pub = read('top-pub.json'); } catch (e) { /* optional */ }
  let hex = { packages: [] };
  try { hex = read('top-hex.json'); } catch (e) { /* optional */ }
  return {
    npmPopular: npm.packages,
    npmTop: new Set(npm.packages.map((p) => p.name)),
    // The latest published version of each popular name, so a range can be
    // judged without a request in the common case.
    npmLatest: new Map(npm.packages.filter((p) => p.latest).map((p) => [p.name, p.latest])),
    pypiPopular: pypi.names.map((name, i) => ({ name, weekly: 0, rank: i })),
    pypiTop: new Set(pypi.names.map((n) => n.toLowerCase().replace(/[._-]+/g, '-'))),
    cratesPopular: (crates.crates || []).map((c) => ({ name: c.name, weekly: c.downloads || 0 })),
    cratesTop: new Set((crates.crates || []).map((c) => c.name)),
    rubygemsPopular: gems.gems.map((name) => ({ name, weekly: 0 })),
    rubygemsTop: new Set(gems.gems),
    packagistPopular: packagist.packages.map((name) => ({ name, weekly: 0 })),
    packagistTop: new Set(packagist.packages.map((name) => name.toLowerCase())),
    mavenPopular: maven.artifacts.map((name) => ({ name, weekly: 0 })),
    mavenTop: new Set(maven.artifacts),
    // pub.dev publishes likes rather than downloads, so the like count is the audience proxy.
    pubPopular: (pub.packages || []).map((p) => ({ name: p.name, weekly: p.likes || 0 })),
    pubTop: new Set((pub.packages || []).map((p) => p.name.toLowerCase())),
    hexPopular: (hex.packages || []).map((p) => ({ name: p.name, weekly: p.downloads || 0 })),
    hexTop: new Set((hex.packages || []).map((p) => p.name.toLowerCase())),
    nugetPopular: nuget.packages.map((p) => ({ name: p.name, weekly: p.downloads || 0 })),
    nugetTop: new Set(nuget.packages.map((p) => p.name.toLowerCase())),
    generated: { npm: npm.generated, pypi: pypi.generated }
  };
}

// Flags that take a value. `--flag value` and `--flag=value` both work, and a
// flag that takes a value never swallows the next flag.
const VALUED = {
  '--cache': (f, v) => { f.cache = v; },
  '--hackage-index': (f, v) => { f.hackageIndex = v; },
  '--julia-index': (f, v) => { f.juliaIndex = v; },
  '--fail-on': (f, v) => { f.failOn = v; },
  // 26.2.0: the same findings, grouped by what owns them.
  '--group-by': (f, v) => { f.groupBy = v; },
  // 26.3.0: the queue - what to do, in three columns - written as a page.
  '--queue': (f, v) => { f.queue = v === undefined ? '' : v; },
  '--from': (f, v) => { f.from = v; },
  // `--registry npm|pypi` still selects the ecosystem for `explain`; with an
  // ecosystem=url pair it moves that ecosystem's endpoint, and it repeats.
  // `--feed @scope=url` or `--feed ecosystem:name=url`: a registry for some of the
  // names, with the public one still answering for everything else.
  '--feed': (f, v) => {
    const at = String(v).indexOf('=');
    if (at < 1) { f.feedError = 'needs a selector and a URL, like @acme=https://npm.internal/'; return; }
    f.feeds.push({ selector: String(v).slice(0, at).trim(), url: String(v).slice(at + 1).trim() });
  },
  '--registry-token-file': (f, v) => { f.registryTokenFile = v; },
  '--sbom': (f, v) => { f.sbom = v; },
  '--sbom-format': (f, v) => { f.sbomFormat = v; },
  '--state': (f, v) => { f.state = v; },
  '--history': (f, v) => { f.history = v; },
  // 18.7.0: how many days of history to keep.
  '--keep': (f, v) => { f.keep = v === undefined ? 0 : Number(v); },
  // 18.8.0: one history file, many roots. A query per root sees only its own runs.
  '--root': (f, v) => { f.root = v; },
  // 19.0.0: the date an audit trail is reconstructed for.
  '--on': (f, v) => { f.on = v; },
  // 19.2.0: which binary the conformance suite is run against, and which cases.
  '--binary': (f, v) => { f.binary = v; },
  '--cases': (f, v) => { f.cases = v; },
  // 19.3.0: read one document against one schema, and say what is deprecated in it.
  '--doc': (f, v) => { f.doc = v; },
  // 19.4.0: the oldest schema version a caller is willing to read.
  '--require-schema': (f, v) => { f.requireSchema = v === undefined ? null : Number(v); },
  '--schema': (f, v) => { f.schema = v; },
  // 18.3.0: the manifest of a run's own files, written next to them or anywhere named.
  '--manifest': (f, v) => { f.manifest = v; },
  '--trend': (f, v) => { f.trend = v === undefined ? 10 : Number(v); },
  // 25.6.0: run today's scan against the answers as they stood on a date.
  '--replay-archive': (f, v) => { f.replayArchive = v || null; },
  '--registry': (f, v) => {
    if (String(v).includes('=')) {
      const at = String(v).indexOf('=');
      f.registryMap[String(v).slice(0, at).trim().toLowerCase()] = String(v).slice(at + 1).trim();
      return;
    }
    f.registry = v;
  },
  '--range': (f, v) => { f.range = v; },
  '--config': (f, v) => { f.config = v; },
  '--apply-plan': (f, v) => { f.applyPlan = v; },
  '--sign': (f, v) => { f.sign = v; },
  '--verify-signatures': (f, v) => { f.verifySignatures = v; },
  '--explain-rule': (f, v) => { f.explainRule = v; },
  '--record': (f, v) => { f.record = v; },
  '--replay': (f, v) => { f.replay = v; },
  '--since-lock': (f, v) => { f.sinceLock = v; },
  '--min-age': (f, v) => { f.minAge = Number(v); },
  // 23.7.0: the fleet file whose roots are linted against the policy each one runs with.
  '--fleet': (f, v) => { f.fleet = v; },
  // 23.9.0: the fleet index - the estate as a file in a repository, not a dashboard.
  '--index': (f, v) => { f.index = v; },
  '--owner': (f, v) => { f.owner = v; },
  '--from-baseline': (f, v) => { f.fromBaseline = v; },
  '--against-baseline': (f, v) => { f.againstBaseline = v; },
  '--policy-key': (f, v) => { f.policyKey = v; },
  '--policy-bundle': (f, v) => { f.policyBundle = v; },
  '--azure-summary': (f, v) => { f.azureSummary = v === undefined ? '' : v; },
  '--with': (f, v) => { (f.with || (f.with = [])).push(v); },
  '--ticket': (f, v) => { f.ticket = v; },
  '--policy-file': (f, v) => { f.policyFile = v; },
  '--out': (f, v) => { f.out = v; },
  '--save': (f, v) => { f.benchSave = v === undefined ? '' : v; },
  '--compare': (f, v) => { f.benchCompare = v === undefined ? '' : v; },
  '--max-regression': (f, v) => { f.maxRegression = Number(v); },
  '--format': (f, v) => { f.format = v; },
  '--limit': (f, v) => { f.limit = Number(v); },
  '--max-lock': (f, v) => { f.maxLock = Number(v); },
  '--jobs': (f, v) => { f.jobs = Number(v); },
  '--timeout': (f, v) => { f.timeout = Number(v); },
  '--max-names': (f, v) => { f.maxNames = Number(v); },
  '--json-file': (f, v) => { f.jsonFile = v; },
  '--html': (f, v) => { f.html = v; },
  '--sarif': (f, v) => { f.sarif = v; },
  '--junit': (f, v) => { f.junit = v; },
  '--junit-rules': (f, v) => { f.junitRules = v; },
  '--sarif-baseline': (f, v) => { f.sarifBaseline = v; },
  '--gitlab': (f, v) => { f.gitlab = v; },
  '--changed': (f, v) => { f.changed = v; },
  '--diff': (f, v) => { f.diff = v; },
  '--reason': (f, v) => { f.reason = v; },
  // 21.2.0: where to write the PATH shims.
  '--install': (f, v) => { f.install = v; },
  // 21.6.0: how long the gate may take before it refuses.
  '--budget': (f, v) => { f.budget = Number(v); },
  '--runs': (f, v) => { f.runs = Number(v); },
  '--github-summary': (f, v) => { f.githubSummary = v; },
  '--until': (f, v) => { f.until = v; },
  '--baseline': (f, v) => { f.baseline = v; },
  '--save-baseline': (f, v) => { f.saveBaseline = v; },
  '--baseline-until': (f, v) => { f.baselineUntil = v; },
  '--baseline-reason': (f, v) => { f.baselineReason = v; }
};

const BOOLEAN = {
  // 25.4.0: compact the answers archive this run used, keeping the first and last answer of
  // each month. Off by default: nothing rewrites the archive unless it is asked to.
  '--compact-answers': (f) => { f.compactAnswers = true; },
  // 25.2.0: what changed at the registries between the answers this archive holds.
  '--registry-changes': (f) => { f.registryChanges = true; },
  // 18.5.0: check a statement rather than write one.
  '--verify': (f) => { f.verify = true; },
  // 20.1.0: a scan can be asked not to read imports, for a tree whose imports are not the
  // question.
  '--no-imports': (f) => { f.noImports = true; },
  // 20.7.0: read markdown snippets too. Off by default, because a snippet is an example.
  '--include-docs': (f) => { f.includeDocs = true; },
  // 21.0.0: fail when a name-bearing kind of file was there and not read.
  '--strict-coverage': (f) => { f.strictCoverage = true; },
  // 21.1.0: add writes the manifest entry only when it is asked to.
  '--write': (f) => { f.write = true; },
  // 21.8.0: a warm session, one name per line on stdin.
  '--watch-gate': (f) => { f.watchGate = true; },
  // 21.9.0: the gate's log, for a run that must leave no trace of itself.
  '--no-gate-log': (f) => { f.noGateLog = true; },
  // 21.5.0: a name nobody could check is a refusal, not a note.
  '--require-verified': (f) => { f.requireVerified = true; },
  '--resume': (f) => { f.resume = true; },
  '--from-cache': (f) => { f.fromCache = true; },
  '--rules-json': (f) => { f.rulesJson = true; },
  '--quiet': (f) => { f.quiet = true; },
  '--cross-ecosystem': (f) => { f.crossEcosystem = true; },
  '--json-stream': (f) => { f.jsonStream = true; },
  '--family': (f) => { f.family = true; },
  '--provenance': (f) => { f.provenance = true; },
  '--require-provenance': (f) => { f.provenance = true; f.requireProvenance = true; },
  '--json': (f) => { f.json = true; },
  '--offline': (f) => { f.offline = true; },
  '--refresh': (f) => { f.refresh = true; },
  '--ci': (f) => { f.ci = true; },
  '--no-config': (f) => { f.noConfig = true; },
  '--force': (f) => { f.force = true; },
  '--watch': (f) => { f.watch = true; },
  '--staged': (f) => { f.staged = true; },
  '--ignore-dev': (f) => { f.ignoreDev = true; },
  '--no-ignore-dev': (f) => { f.ignoreDev = false; },
  '--pre-push': (f) => { f.prePush = true; },
  '--merge': (f) => { f.merge = true; },
  '--precision': (f) => { f.precision = true; },
  '--explain-exit': (f) => { f.explainExit = true; },
  '--compact': (f) => { f.compact = true; },
  '--all': (f) => { f.all = true; },
  '--markdown': (f) => { f.markdown = true; },
  '--fail-on-unknown': (f) => { f.failOnUnknown = true; },
  '--no-fail-on-unknown': (f) => { f.failOnUnknown = false; },
  '--fix': (f) => { f.fix = true; },
  '--dry-run': (f) => { f.dryRun = true; },
  '--summary': (f) => { f.summary = true; },
  // 22.9.0: the ledger - one table per run, the page a person reads before an upgrade.
  '--ledger': (f) => { f.ledger = true; },
  // 23.2.0: scan every root the fleet names, and answer with one verdict.
  '--scan': (f) => { f.scan = true; },
  // 23.8.0: one monitor state per root, and a digest that names only the roots with news.
  '--monitor': (f) => { f.monitor = true; },
  '--github-annotations': (f) => { f.annotations = true; },
  '--no-annotations': (f) => { f.annotations = false; },
  '--no-color': (f) => { f.color = false; },
  '--color': (f) => { f.color = true; },
  '--help': (f) => { f.help = true; },
  '-h': (f) => { f.help = true; },
  '--version': (f) => { f.version = true; },
  '-v': (f) => { f.version = true; }
};

function parseArgs(argv) {
  const flags = { json: false, offline: false, refresh: false, ci: false, color: null, fix: false,
                  cache: null, failOn: null, summary: false, noConfig: false, maxLock: null,
                  jobs: null, maxNames: null, timeout: null, resume: false, failOnUnknown: null, reason: null, until: null,
                  sarif: null, junit: null, jsonFile: null, annotations: null, html: null, dryRun: false, precision: false, explainExit: false, compact: false, sign: null, verifySignatures: null,
                  changed: null, diff: null, baseline: null, saveBaseline: null, config: null,
                  baselineUntil: null, baselineReason: null,
                  record: null, replay: null, sinceLock: null, minAge: null,
                  crossEcosystem: false, jsonStream: false, provenance: false, requireProvenance: false, policyFile: null, registryMap: {}, feeds: [], feedError: null, registryTokenFile: null, sbom: null, history: null, trend: null, quiet: false, rulesJson: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.indexOf('=');
    const name = eq > 0 ? arg.slice(0, eq) : arg;
    if (eq > 0 && VALUED[name]) { VALUED[name](flags, arg.slice(eq + 1)); continue; }
    if (BOOLEAN[arg]) { BOOLEAN[arg](flags); continue; }
    if (VALUED[arg]) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { VALUED[arg](flags, next); i++; continue; }
      // A valued flag with nothing after it falls back to its default.
      if (arg === '--sarif') { flags.sarif = 'slopwright.sarif'; continue; }
      if (arg === '--junit') { flags.junit = 'slopwright-junit.xml'; continue; }
      if (arg === '--junit-rules') { flags.junitRules = 'slopwright-rules.xml'; continue; }
      if (arg === '--changed') { flags.changed = 'HEAD'; continue; }
      if (arg === '--diff') { flags.diff = 'HEAD'; continue; }
      if (arg === '--github-summary') { flags.githubSummary = 'env'; continue; }
      if (arg === '--trend') { flags.trend = 10; continue; }
      continue;
    }
    rest.push(arg);
  }
  return { flags, rest };
}

function help() {
  return [
    'slopwright ' + VERSION + ' - catch package names that do not exist',
    '',
    'USAGE',
    '  slopwright check [path]          scan a project (default: .)',
    '  slopwright check --watch         scan again whenever a manifest changes',
    '  slopwright explain <name>        show the evidence for one name',
    '  slopwright explain --family <name>  every fact about a name, its family and its history, on one page',
    '  slopwright explain --all [path]  the evidence for every finding, in one page',
    '  slopwright add <eco> <name>     judge one name before it is added (npm, pypi, cargo)',
    '  slopwright add <eco> <name> --write  ...and put it in the manifest',
    '  slopwright add <eco> <name> --require-verified  ...and refuse a name nobody could check',
    '  slopwright add <eco> <name> --budget <s>  ...with a time cap (default 5)',
    '  slopwright add --watch-gate      ...a warm session: one name per line on stdin, one document per line',
    '  slopwright gate-log [--limit n]  what the gate decided here, with the evidence it decided on',
    '  slopwright gate [path]           one entry point: a tree in, a verdict document out, three exit codes',
    '  slopwright add <eco> <name> --no-gate-log  ...and leave nothing in .slopwright/gate.log',
    '  slopwright shims --install <dir>  the PATH shims that put the gate in front of an install',
    '  slopwright allow                 what this repository has decided to accept, and until when',
    '  slopwright lock-gate [path]      every entry in the lock resolves and carries its integrity',
    '  slopwright audit [path]          packages in the lock that nothing asks for',
    '  slopwright diff-lock a.lock b.lock   what a lock bump added, removed and moved',
    '  slopwright versions [path]          the ledger for a tree: name, asked, resolved, published, flags',
    '  slopwright fleet [file]             the roots a fleet names, and the policy each one runs under',
    '  slopwright fleet --scan [file]      scan every root and answer once: the fleet is as clean as its dirtiest root',
    '  slopwright policy lint --fleet <f>  the settings each root actually runs with, and the layers they came from',
    '  slopwright fleet --scan --monitor    one state per root, one digest, quiet when nothing is new',
    '  slopwright fleet --scan --index <f>  write the estate as a file: every root, its verdict and the day',
    '  slopwright scan-diff a.json b.json   what changed between two scans',
    '  slopwright review [path]         check, audit and policy in one run, one verdict',
    '  slopwright contract              every command\'s JSON against the schema it ships',
    '  slopwright monitor [path]        a scheduled run: fails only on a new finding',
    '  slopwright monitor --state <f>   ...with a memory of its own across runs',
    '  slopwright guard -- <command>    scan, then run the command only if clean',
    '  slopwright hook install|remove   add or remove a git pre-commit check',
    '  slopwright hook install --pre-push   the same for pushing',
    '  slopwright init                  write a starter .slopwrightrc.json',
    '  slopwright archive <name>        every answer the tool holds for a name, oldest first',
    '  slopwright evidence [name]       one page per name holding every answer the tool has',
    '  slopwright registry [ecosystem]  what each registry answered, and what the tool would do',
    '  slopwright update-db [names]     refresh the offline snapshot',
    '  slopwright update-db --from-cache   build a snapshot from a warm cache, no registry',
    '  slopwright doctor                is this install current? data, cache, config, registries',
    '  slopwright doctor --fix          repair the cache, the snapshot and a config with a dead key',
    '  slopwright cache [prune|expire <days>]   inspect, prune or age out the cache',
    '  slopwright benchmark             measure this machine, and print the numbers',
    '  slopwright benchmark --save [f]  record the numbers; --compare [f] fails a regression',
    '  slopwright benchmark --compare [f] --max-regression <pct>   how much slower is a failure',
    '  slopwright why <name>            the verdict, the rule, the evidence and the fix, in one screen',
    '  slopwright completions <shell>   bash, zsh or fish completions, generated from the flags',
    '  slopwright fix --apply-plan <f>  apply a plan --fix --json wrote, refusing a tree that moved',
    '  slopwright corpus                the real projects shipped here, as a false-positive check',
    '  slopwright corpus --precision    per rule, how many findings those real names produced',
    '  slopwright history [--html <f>]  every recorded run, and what changed between them',
    '  slopwright history --keep <days>  drop old runs, but never one a live waiver cites',
    '  slopwright history --root <path>  one file, many roots: only this root\'s runs',
    '  slopwright manifest <file>       what a run was made from, checked against the files it wrote',
    '  slopwright audit-export [path]   one file for an auditor: findings, evidence, decisions, rules',
    '  slopwright audit-trail <dir> --on <date>   what was known on that date, and from which file',
    '  slopwright conformance --binary <path>     hold any implementation to the specification',
    '  slopwright contract --doc <f> --schema <s>   read one document, and name what is deprecated',
    '  slopwright limits                every check this tool does not make, from the code itself',
    '  slopwright attest <manifest>     an in-toto statement of the run, with its findings',
    '  slopwright attest --verify <s>   check a statement against the manifest and the files',
    '  slopwright policy init [path]    draft a policy file from what this repository is',
    '  slopwright policy diff a.json b.json   what a policy change would do, before it lands',
    '  slopwright policy lint           read the config and the baseline, scan nothing',
    '  slopwright policy test <file>    run the examples a policy carries, with no network',
    '  slopwright policy bundle <file> --out <dir>   a policy with its files, and a checksum each',
    '  slopwright report --merge a.json b.json   several scans, one verdict',
    '  slopwright ignore add <name> --reason ... [--until YYYY-MM-DD] [path]',
    '  slopwright decisions [path]     every decision a run stands on, who took it and when',
    '  slopwright comment [path]       one pull-request comment, updated in place behind a marker',
    '  slopwright digest [path]        one paragraph a lead can read: what changed, what needs a person, what was accepted',
    '  slopwright ledger [path]        every accepted finding, with who accepted it, when, why and the evidence then',
    '  slopwright ledger record [path]  record the acceptances this tree stands on',
    '  slopwright triage [path]        the scan as one document: queue with owners, decisions and ledger',
    '  --fleet <file>                  with digest: one paragraph covering every root in the fleet file',
    '  --out <file>                    with comment: where to write it (default slopwright-comment.md)',
    '  --state <file>                  with comment: the memory of what was reported last time',
    '  slopwright demo                  check the bundled app, so a first run shows a real finding',
    '  slopwright --explain-rule <id>   what one rule means, with a worked example',
    '  slopwright --version | --help',
    '',
    'FLAGS',
    '  --json / --json-file <f>        machine readable output',
    '  --json-stream                   one JSON document per package, written as it is judged',
    '  --summary                       markdown table, for a pull request',
    '  --registry-changes              what the registry changed since the first recorded answer',
    '  --compact-answers               compact the answers archive, keeping each month\'s first and last',
    '  --format vscode                 file:line:col: severity: message, for an editor or a CI log',
    '  --format lsp                    the same findings as language-server diagnostics',
    '  --format gitlab                 the GitLab Code Quality report, with stable fingerprints',
    '  --format azure                  Azure DevOps logging commands, with --azure-summary [file]',
    '  --format bitbucket              a Code Insights report and its annotations, as files to upload',
    '  --sarif [file]                  SARIF 2.1.0 (default slopwright.sarif)',
    '  --sarif-baseline <file>         mark each SARIF result new or unchanged against a baseline',
    '  --junit [file]                  JUnit XML, a case per finding (default slopwright-junit.xml)',
    '  --junit-rules [file]            JUnit XML, a case per rule (default slopwright-rules.xml)',
    '  --html <file>                   a self-contained HTML report',
    '  --github-annotations            ::error lines for GitHub Actions',
    '  --github-summary [file]         a job summary (default $GITHUB_STEP_SUMMARY)',
    '  --fix                           rewrite blocked names to what they meant',
    '  --dry-run                       with --fix: show the changes, write nothing',
    '  --changed [ref]                 only scan files changed since ref (default HEAD)',
    '  --staged                        only scan the files staged for commit',
    '  --diff [ref]                    only check names this diff added (default HEAD)',
    '  --config <file>                 use this config instead of the nearest one',
    '  --policy-file <file>            one policy shared across repositories',
    '  --policy-bundle <dir>           apply a policy bundle, verified against its manifest',
    '  --policy-key <file>             check the signature beside the policy with this key',
    '  --family <name>                 with explain: every fact about a name, on one page',
    '  --azure-summary [file]          with --format azure: the build-page summary',
    '  --owner <name>                  who took this waiver (ignore add, policy init)',
    '  --ticket <ref>                  where it was taken (ignore add)',
    '  --from-baseline <file>          with policy init: turn a baseline into waivers',
    '  --against-baseline <file>       with policy diff: what a change does to accepted names',
    '  --with <file>                   with policy bundle: a file to travel with the policy',
    '  --record <file>                 save the answers this run used, to replay later',
    '  --replay <file>                 run again from a recorded file, no network',
    '  --since-lock <file>             only names this lock gained since that one',
    '  --min-age <days>                warn on a version published more recently',
    '  --ledger                        the whole tree as one table: name, asked range, resolved version, published date, flags',
    '  --provenance                    report whether the release publishes an attestation',
    '  --require-provenance            ...and warn when it does not (npm only)',
    '  --cross-ecosystem               ask the other registries whether a popular name is newly claimed there',
    '  --ignore-dev                    skip dev dependencies (counted, never hidden)',
    '  resolve [path]                  would every range install? one document, one reason per failure',
    '  --baseline <file>               accept the names already listed in this file',
    '  --save-baseline <file>          write the names that are blocked now',
    '  --baseline-until <date>         with --save-baseline: the acceptance lapses on this date',
    '  --baseline-reason <text>        with --save-baseline: why it was accepted',
    '  --fail-on block|warn            what counts as a failure (default block)',
    '  --group-by rule|file|owner      list the findings under what owns them (CODEOWNERS read as data)',
    '  --queue [file]                  with review: the findings as a page of decisions - must fix, accept, ask',
    '  --from <file>                   with review --queue: build the page from a check --json document',
    '  --fail-on-unknown               a name nobody could verify fails the build (exit 1)',
    '  --no-fail-on-unknown            ...or is only reported (exit 0), for a CI that decides',
    '  --explain-exit                  say why the run ended with the code it did',
    '  --compact                       with history: fold runs that record the same thing',
    '  --sign <key>                    with history: sign the entries with a local ed25519 key',
    '  --verify-signatures <pubkey>    with history: which entries are signed, and whether they hold',
    '  --offline / --refresh           never use the network / ignore the cache',
    '  --cache <path>                  cache file (default ./.slopwright-cache.json)',
    '  --max-lock <n>                  lockfile names to check (default 400, 0 all)',
    '  --jobs <n>                      registry requests in flight (default 8, 1-64)',
    '  --timeout <seconds>             stop asking after this long; what was not reached is unchecked',
    '  --max-names <n>                 refuse a tree with more names than this (default 20000)',
    '  --resume                        continue a scan the --timeout budget stopped',
    '  --registry npm|pypi             for explain (default npm)',
    '  --registry <eco>=<url>          point an ecosystem at a mirror (repeatable)',
    '  --feed <selector>=<url>         a feed for one scope (@acme) or one name (repeatable)',
    '  --registry-token-file <file>    tokens for private feeds, never written anywhere',
    '  --sbom <file>                   write an inventory of what was scanned',
    '  --sbom-format cyclonedx|spdx    which inventory format (default cyclonedx)',
    '  --history <file>                record this run, and say what changed since the last',
    '  --manifest <file>               record every file this run wrote, with a hash each',
    '  --verify                        with attest: check a statement instead of writing one',
    '  --keep <days>                   with history: drop entries older than this, keeping cited ones',
    '  --root <path>                   with history: only the runs recorded for this root',
    '  --on <date>                     with audit-trail: the date to reconstruct, YYYY-MM-DD',
    '  --binary <path>                 with conformance: the binary to test',
    '  --cases <file>                  with conformance: the cases to run (default data/conformance.json)',
    '  --no-imports                    do not report imports the manifest never declares',
    '  --include-docs                  read fenced snippets in markdown as commands',
    '  --strict-coverage               exit 2 when a name-bearing kind of file was not read',
    '  --doc <file>                    with contract: read one document against --schema',
    '  --require-schema <n>            with contract: refuse a document older than schema n',
    '  --schema <file>                 with contract --doc: the schema to read it against',
    '  --trend [n]                     the last n recorded runs as a table (default 10)',
    '  --quiet                         monitor: say nothing when nothing is new',
    '  --rules-json                    print the rule catalogue as data',
    '  --no-config                     ignore .slopwrightrc.json for this run',
    '  --ci / --color / --no-color     plain output / force colour either way',
    '  --force                         hook install: add to an existing hook',
    '',
    'CONFIG',
    '  .slopwrightrc.json in the scanned folder or above it: ignore, ignorePaths,',
    '  failOn, offline, cache, rules, scopes, minAgeDays. Flags beat the file.',
    '  `slopwright init` writes one.',
    '',
    'EXIT CODES',
    '  0  every name is real',
    '  1  something is blocked (or warned, with --fail-on warn)',
    '  2  the scan could not finish: bad path, nothing to scan, names unverified',
    '     (doctor: 0 current, 1 stale, 2 broken)',
    '',
    'EXAMPLES',
    '  slopwright check . --fix',
    '  slopwright audit',
    '  slopwright guard -- npm install',
    '  slopwright explain lodahs',
    '  slopwright hook install'
  ].join('\n');
}

// 9.7.0: `check --watch`. The minute before a commit is when a manifest changes and
// nothing has looked at it yet. This scans once, then scans again whenever a file it reads
// changes, with a debounce so a save that writes three files is one scan. The last verdict
// stays on screen; nothing is written anywhere.
const WATCHED = new Set([
  'package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml',
  'pyproject.toml', 'Pipfile', 'Pipfile.lock', 'setup.cfg', 'setup.py', 'poetry.lock', 'uv.lock',
  'Cargo.toml', 'Cargo.lock', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'libs.versions.toml',
  'composer.json', 'composer.lock', 'Gemfile', 'Gemfile.lock', 'go.mod', 'go.sum',
  'packages.config', 'packages.lock.json', 'Directory.Packages.props'
]);
function watchedFile(file) {
  const base = path.basename(String(file || ''));
  if (WATCHED.has(base)) return true;
  return /^(requirements|constraints).*\.txt$/i.test(base) || /\.(cs|fs|vb)proj$/i.test(base) || /\.gemspec$/i.test(base);
}

async function watchCommand(rootArg, flags) {
  // A watch loop prints a document per run. A JSON consumer reading a stream of documents
  // is a consumer that will fail on the second one, so it is refused rather than tolerated.
  if (flags.json || flags.jsonFile) {
    return fail('slopwright: --watch writes a report per run, and --json is one document: watch without it, or run check twice\n');
  }
  const root = path.resolve(rootArg || process.cwd());
  const inner = { ...flags, watch: null };
  const colour = flags.color !== null ? flags.color : (!flags.ci && process.stdout.isTTY && !process.env.NO_COLOR);
  let runs = 0;
  const once = async (why) => {
    runs++;
    if (runs > 1 || why) {
      const when = new Date().toTimeString().slice(0, 8);
      process.stdout.write('\n  -- rerun ' + when + (why ? ' (' + why + ')' : '') + ' --\n\n');
    }
    return check(root, inner);
  };
  const first = await once(null);
  process.stdout.write('\n  watching ' + root + ' for a manifest change  (ctrl-c to stop)\n');
  let timer = null;
  let pending = null;
  const watcher = fs.watch(root, { recursive: true }, (event, file) => {
    if (!watchedFile(file)) return;
    pending = path.basename(String(file || ''));
    if (timer) clearTimeout(timer);
    // A save can write several files in a row; one scan per burst is what a person wants.
    timer = setTimeout(() => { timer = null; once(pending).catch(() => {}); }, 250);
  });
  await new Promise((resolve) => {
    const stop = () => {
      if (watcher) watcher.close();
      if (timer) clearTimeout(timer);
      process.stdout.write('\n  stopped watching\n');
      resolve();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    watcher.once('error', stop);
  });
  return first;
}

async function check(rootArg, flags) {
  // More than one root in one run: each is scanned on its own, and the run ends
  // with one summary, one exit code, and a section per root.
  if (Array.isArray(rootArg) && rootArg.length > 1) return checkMany(rootArg, flags);
  if (Array.isArray(rootArg)) return check(rootArg[0], flags);
  const root = path.resolve(rootArg || '.');
  if (!fs.existsSync(root)) {
    return fail('slopwright: no such path: ' + root + '\n');
  }
  let cfg = { config: {}, path: null, dir: root };
  if (!flags.noConfig) {
    try {
      const startDir = fs.statSync(root).isFile() ? path.dirname(root) : root;
      cfg = configFile.loadWithPolicy(startDir, flags.config || null, flags.policyFile || null);
    } catch (err) {
      return fail('slopwright: ' + err.message + '\n');
    }
  }
  let config = cfg.config || {};
  // 14.0.0: one flag applies a whole bundle - the policy, its baselines, its feeds and
  // its keys - and it is verified against its manifest before a single setting is read.
  if (flags.policyBundle) {
    const loaded = bundle.load(flags.policyBundle);
    if (loaded.error) {
      return fail('slopwright: ' + loaded.error + '\n');
    }
    config = { ...config, ...loaded.policy };
  }
  // 13.4.0: the waiver budget, enforced by the scan as well as the linter. A project
  // whose silences have outgrown its own cap is a policy nobody is following, and a
  // scan that quietly carried on would be the one place it went unseen.
  // 13.8.0: a policy that does not match its signature is not applied, in a scan as
  // well as in the linter.
  if (cfg.policyPath && flags.policyKey) {
    const sig = require('./policy.js').signatureState({ policyPath: cfg.policyPath, keyPath: flags.policyKey, parsed: config });
    if (sig.status === 'invalid') {
      return fail('slopwright: ' + sig.why + '\n');
    }
  }
  if (config.waiverBudget) {
    const ignores = (config.ignore || []).map((e) => (typeof e === 'string' ? { name: e } : e));
    const counted = require('./policy.js').budgetReport(ignores, config.waiverBudget);
    if (!counted.ok) {
      return fail('slopwright: ' + counted.detail + '\n');
    }
  }
  // 26.2.0: grouping is a way to read the report, not a different answer, so it never
  // changes a verdict. A mode the tool does not have is refused rather than ignored.
  const groupBy = flags.groupBy || null;
  if (groupBy && !require('./grouping.js').MODES.includes(groupBy)) {
    return fail('slopwright: --group-by takes rule, file or owner, not "' + groupBy + '"\n');
  }
  const codeowners = groupBy === 'owner' ? require('./grouping.js').readCodeowners(root) : null;
  const failOn = flags.failOn || config.failOn || 'block';
  // What a name nobody could verify means here: an incomplete scan (the default,
  // exit 2), a failure (exit 1), or a note (exit 0). A CI that runs offline on
  // purpose needs to say which one it wants, and the answer is never silent.
  const unknownMode = flags.failOnUnknown === true ? 'fail'
    : flags.failOnUnknown === false ? 'report'
    : config.failOnUnknown === true ? 'fail'
    : config.failOnUnknown === false ? 'report'
    : 'error';
  // A replay is a run with the network off and the answers already in hand, so
  // the same input gives the same verdicts on a machine that has never seen it.
  let replay = null;
  if (flags.replay) {
    try { replay = JSON.parse(fs.readFileSync(path.resolve(flags.replay), 'utf8')); }
    catch (err) {
      return fail('slopwright: cannot read the replay file: ' + err.message + '\n');
    }
  }
  const offline = flags.offline || config.offline === true || Boolean(replay);

  // --changed: only the files this branch or working tree actually touched.
  let changed = null;
  let only = null;
  // --staged: exactly what the commit being made carries. A hook that looks at
  // the whole tree fails a commit for a file the person did not touch.
  if (flags.staged) {
    if (flags.changed) {
      return fail('slopwright: --staged and --changed both narrow the scan; give one\n');
    }
    const top = spawnSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
    if (top.status !== 0) {
      return fail('slopwright: --staged needs a git repository, and ' + root + ' is not one\n');
    }
    const repoRoot = top.stdout.trim();
    const staged = spawnSync('git', ['-C', root, 'diff', '--cached', '--name-only', '--diff-filter=ACMR'], { encoding: 'utf8' });
    if (staged.status !== 0) {
      return fail('slopwright: git could not list the staged files\n');
    }
    const files = staged.stdout.split('\n').map((l) => l.trim()).filter(Boolean)
      .map((file) => path.resolve(repoRoot, file))
      .filter((file) => fs.existsSync(file));
    only = new Set(files);
    changed = { ref: 'staged', files: files.length };
    // A scan that was asked for and found nothing to read is not a pass, the same
    // way an empty folder is not one. The hook never gets here: it filters first.
    if (!files.length) {
      return fail('slopwright: nothing staged, so nothing was checked\n');
    }
  }

  if (flags.changed) {
    const ref = typeof flags.changed === 'string' ? flags.changed : 'HEAD';
    const top = spawnSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
    if (top.status !== 0) {
      return fail('slopwright: --changed needs a git repository, and ' + root + ' is not one\n');
    }
    const repoRoot = top.stdout.trim();
    const diff = spawnSync('git', ['-C', root, 'diff', '--name-only', '--diff-filter=ACMR', ref], { encoding: 'utf8' });
    if (diff.status !== 0) {
      return fail('slopwright: git could not compare against ' + ref + ': ' + String(diff.stderr || '').trim() + '\n');
    }
    // A file nobody has added yet is still a file that changed.
    const untracked = spawnSync('git', ['-C', root, 'ls-files', '--others', '--exclude-standard'],
      { encoding: 'utf8' });
    const listed = diff.stdout.split('\n').concat(untracked.status === 0 ? untracked.stdout.split('\n') : []);
    const files = listed.map((line) => line.trim()).filter(Boolean)
      .map((file) => path.resolve(repoRoot, file))
      .filter((file) => fs.existsSync(file));
    only = new Set(files);
    changed = { ref, files: files.length };
  }

  // The trend is a reading of the history, not a scan: it prints and returns.
  if (flags.trend !== null && flags.trend !== undefined) {
    const file = flags.history ? path.resolve(flags.history) : path.join(process.cwd(), '.slopwright-history.jsonl');
    const read = history.read(file);
    if (read.error) {
      return fail('slopwright: ' + read.error + '\n');
    }
    if (!read.entries.length) {
      return fail('slopwright: no recorded runs in ' + file + '; run a scan with --history first\n');
    }
    const rows = history.trend(read.entries, Number.isFinite(flags.trend) ? flags.trend : 10);
    if (flags.json) {
      process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, file, rows }, null, 2) + '\n');
    } else {
      process.stdout.write(history.renderTrend(rows, file));
    }
    return 0;
  }

  // The rule catalogue is data, not a scan: it prints and returns.
  if (flags.rulesJson) {
    const catalogue = require('./rules.js').catalogue();
    // 10.0.0: the generated date comes from the catalogue file this output describes, so a
    // reader can tell which build of the list it is holding. The contract check caught this
    // field missing, which is exactly what it is for.
    let generated = null;
    try { generated = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'rules.json'), 'utf8')).generated || null; } catch (e) { generated = null; }
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION, version: VERSION, generated,
      note: 'Every rule this tool can report: its sentence, the severity it carries unless a policy says otherwise, and the ecosystems it can fire in.',
      rules: catalogue
    }, null, 2) + '\n');
    return 0;
  }

  // 9.1.0: one output at a time, and a format this tool actually writes. A flag that
  // names a format nobody implements would otherwise print the default table and look
  // like it worked.
  // 15.1.0: the stream is a machine output, so it is the only one. A second document on
  // the same stream would be a package line a reader cannot tell from a header.
  if (flags.jsonStream) {
    const clash = ['json', 'jsonFile', 'summary', 'sarif', 'junit', 'junitRules', 'html', 'gitlab'].filter((key) => flags[key] !== null && flags[key] !== undefined && flags[key] !== false);
    if (clash.length) {
      return fail('slopwright: --json-stream is one output, and ' + clash.map((k) => '--' + k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())).join(', ') + ' asks for another\n');
    }
  }
  if (flags.format !== null && flags.format !== undefined) {
    if (flags.format !== 'text' && flags.format !== 'vscode' && flags.format !== 'lsp' && flags.format !== 'gitlab' && flags.format !== 'azure' && flags.format !== 'bitbucket') {
      return fail('slopwright: --format ' + flags.format + ' is not a format this tool writes (text, vscode, lsp, gitlab, azure, bitbucket)\n');
    }
    if (flags.format === 'vscode' || flags.format === 'lsp' || flags.format === 'gitlab' || flags.format === 'azure' || flags.format === 'bitbucket') {
      const clash = ['json', 'summary', 'sarif', 'junit', 'html', 'githubSummary'].filter((key) => flags[key] !== null && flags[key] !== undefined && flags[key] !== false);
      if (flags.annotations === true) clash.push('githubAnnotations');
      if (clash.length) {
        return fail('slopwright: --format vscode is one output, and ' + clash.map((k) => '--' + k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())).join(', ') + ' asks for another\n');
      }
    }
  }

  // 16.1.0: the layout the config declares is the one the typo measure uses.
  require('./distance.js').setLayout(config.keyboard || 'qwerty');
  const data = loadData();
  const cachePath = flags.cache ? path.resolve(flags.cache)
    : config.cache ? path.resolve(cfg.dir || root, config.cache)
    : path.join(process.cwd(), '.slopwright-cache.json');
  // 15.2.0: what each manifest hashed to last time, so a file that has not
  // changed is not parsed again. The record sits beside the cache, and a record
  // that cannot be read is said out loud rather than quietly costing a full scan.
  const manifestPath = manifests.recordPath(cachePath);
  const manifestRead = manifests.read(manifestPath);
  if (manifestRead.error) {
    process.stderr.write('slopwright: ' + manifestRead.error + '; every manifest will be read again\n');
  }
  const manifestSession = manifests.session({ file: manifestPath, entries: manifestRead.entries, narrowed: Boolean(only) });
  const scan = extract(root, { only, manifests: manifestSession, includeDocs: Boolean(flags.includeDocs) });
  // 22.3.0: the runtime floors this tree declares, and what the shipped table says about
  // them. A floor past its date is a fact about the machine the project asks for, and it
  // is stated with the page the date came from rather than as an opinion.
  const runtimeFloorsFound = runtimeFloors.floors(root, scan.files).map((floor) => {
    const known = runtimesTable.eolOf(floor.runtime, floor.floor);
    const over = known ? runtimesTable.past(floor.runtime, floor.floor) : false;
    return {
      runtime: floor.runtime,
      floor: floor.floor,
      spec: floor.spec,
      file: floor.file,
      line: floor.line,
      cycle: known ? known.cycle : null,
      eol: known ? known.eol : null,
      source: known ? known.source : null,
      status: known ? (over ? 'end-of-life' : 'supported') : 'unknown',
      // 23.0.0: the hazard gets its rule id, so a consumer can act on it the way it acts on
      // any other finding. It stays in runtimes[] because a runtime floor belongs to the
      // tree, not to one package.
      rule: over ? 'end-of-life-runtime' : null,
      sentence: over ? runtimesTable.sentence(floor.runtime, floor.floor) : null
    };
  });
  const manifestReport = manifestSession.finish();
  if (manifestReport.files.length) {
    try { manifests.write(manifestPath, manifestReport.entries); }
    catch (err) {
      process.stderr.write('slopwright: could not write the manifest record at ' + manifestPath +
        ' (' + (err.code || err.message) + '); the next scan will read every file again\n');
    }
  }
  if (changed && !only.size) {
    process.stdout.write('\n  nothing changed since ' + changed.ref + ', nothing to check\n\n');
    return 0;
  }
  if (!scan.filesScanned) {
    // Never let an empty scan look like a pass.
    return fail('slopwright: nothing to scan in ' + root + '\n' +
      '  looked for package.json, requirements*.txt, *.js/.ts and *.py\n');
  }
  // 10.6.0: a lock that cannot be read is not an empty lock. Exit 2, say which
  // file and what to do about it, and never let the run look clean.
  if ((scan.refusedLocks || []).length) {
    for (const refused of scan.refusedLocks) {
      process.stderr.write('slopwright: ' + refused.file + ': ' + refused.why + '\n');
      recordWhy(refused.file + ': ' + refused.why);
    }
    return 2;
  }
  const cache = new Cache(cachePath);
  const snapshot = Snapshot.load();
  const registryOptions = buildRegistryOptions(flags);
  if (registryOptions.error) {
    return fail('slopwright: ' + registryOptions.error + '\n');
  }
  // A policy or config file can name feeds too, so a repository needs no flags at all.
  // A flag beats the file for the same selector, because that is the narrower choice.
  applyFileFeeds(registryOptions, cfg.config && cfg.config.feeds);
  const registries = new Registries({ cache, offline, refresh: flags.refresh, snapshot,
    endpoints: registryOptions.endpoints, shards: registryOptions.shards,
    feeds: registryOptions.feeds, tokens: registryOptions.tokens,
    // 25.1.0: the archive of what the registries answered, beside the cache and under its own
    // rules: the cache expires, the archive does not.
    answers: Answers.forCache(cachePath ? path.resolve(cachePath) : null, root) });
  // 25.2.0: the archive this run writes to is also the one it reads for changes.
  archiveRows = flags.registryChanges && registries.answers ? registries.answers.read() : null;
  // 25.6.0: a replay reads the archive once, at the date asked for.
  replayState = null;
  if (flags.replayArchive) {
    if (!registries.answers) return fail('slopwright: --replay-archive needs an answers archive\n');
    const asOf = String(flags.replayArchive);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return fail('slopwright: --replay-archive takes a date, yyyy-mm-dd\n');
    replayState = { asOf, file: registries.answers.file, rows: registries.answers.asOf(asOf) };
  }
  // 11.5.0: the Hackage index lives with the project it describes, unless the
  // environment or the flag says where it is.
  registries.juliaIndexFile = flags.juliaIndex
    ? path.resolve(flags.juliaIndex)
    : path.join(root, '.slopwright', 'julia-registry.json');
  registries.hackageIndexFile = flags.hackageIndex
    ? path.resolve(flags.hackageIndex)
    : path.join(root, '.slopwright', 'hackage-index.txt');
  // A budget for the whole run, not per request: the per-request timeout is what
  // stops one slow answer, this is what stops a slow scan.
  if (flags.timeout !== null && flags.timeout !== undefined) {
    if (!Number.isInteger(flags.timeout) || flags.timeout < 0) {
      return fail('slopwright: --timeout must be a whole number of seconds, 0 or more\n');
    }
    registries.deadline = Date.now() + flags.timeout * 1000;
  }

  // Names the config silences are counted, never hidden: a run that ignored
  // something says so, or the next person reads it as a clean pass.
  // An ignore is a decision, and a decision can have a date. An expired one stops
  // applying: the finding comes back, with the reason and the date it lapsed.
  const ignoreRules = new Map();
  for (const entry of config.ignore || []) {
    if (typeof entry === 'string') { ignoreRules.set(entry, { reason: null, until: null }); continue; }
    ignoreRules.set(entry.name, { reason: entry.reason || null, until: entry.until || null });
  }
  const today = new Date().toISOString().slice(0, 10);
  const isExpired = (rule) => Boolean(rule && rule.until && rule.until < today);
  const ignoreKeys = new Set([...ignoreRules.entries()].filter(([, rule]) => !isExpired(rule)).map(([key]) => key));
  const privateScopes = configFile.scopesOf(config);
  const ignoredRoots = (config.ignorePaths || []).map((p) => path.resolve(cfg.dir || root, String(p)));
  const isIgnored = (pkg) => ignoreKeys.has(pkg.name) || ignoreKeys.has(pkg.ecosystem + ':' + pkg.name);
  const underIgnored = (file) => ignoredRoots.some((base) => file === base || file.startsWith(base + path.sep));
  // The flag wins, then the config, then off. An unset flag is undefined here, so
  // both "not given" and "null" fall through to the config.
  const ignoreDev = flags.ignoreDev === true ||
    (flags.ignoreDev !== false && config.ignoreDev === true);
  const ignored = [];
  const devNames = [];
  const expired = new Map();
  const privateNames = [];
  // Names whose public counterpart has to be asked about: a declared private
  // scope, and any name a feed answers for.
  const publicCheck = [];
  const work = [];
  for (const pkg of scan.packages) {
    const key = pkg.ecosystem + ':' + pkg.name;
    const rule = ignoreRules.get(key) || ignoreRules.get(pkg.name);
    if (isExpired(rule)) expired.set(key, rule);
    if (isIgnored(pkg)) { ignored.push(key); continue; }
    // A dev dependency is still a dependency, so it is checked by default. Asked
    // to skip them, the run counts what it skipped rather than going quiet.
    if (ignoreDev && pkg.dev) { devNames.push(pkg.name); continue; }
    // A declared private scope is the project's own name space. It is counted
    // and named, never looked up: the registry has never heard of it, and a
    // package with its own audience must not be reported as a typo.
    const ownScope = configFile.scopeOfName(pkg.name);
    if (ownScope && privateScopes.has(ownScope)) {
      privateNames.push(pkg.name);
      // 12.1.0: a private scope is only private if the public registry does not
      // also hold the name. The name is not judged here, but the other source is
      // asked, because an install that resolves publicly gets somebody else's code.
      if (pkg.ecosystem === 'npm') publicCheck.push({ name: pkg.name, feed: registries.feedFor('npm', pkg.name) || null, scope: ownScope });
      continue;
    }
    const occurrences = (pkg.occurrences || []).filter((o) => !underIgnored(o.file));
    if (!occurrences.length) continue;
    work.push({ ...pkg, occurrences });
  }

  // --diff: a pull request is reviewed for what it added. Names that were already
  // there on unchanged lines are counted and left alone; a name whose only
  // occurrence is an added line is checked, in a lockfile or in a source file.
  let diffSkipped = 0;
  let diffInfo = null;
  // 17.4.0: with --fix --dry-run, --diff asks for a patch, not for the names a commit
  // added. The two questions share a flag, so the patch wins only in that combination.
  const diffIsPatch = Boolean(flags.fix && flags.dryRun && flags.diff === 'HEAD');
  if (flags.diff && !diffIsPatch) {
    const ref = typeof flags.diff === 'string' && flags.diff ? flags.diff : 'HEAD';
    const got = diffLines.addedLines(root, ref);
    if (got.error) {
      return fail('slopwright: --diff ' + got.error + '\n');
    }
    const kept = [];
    for (const pkg of work) {
      const occurrences = (pkg.occurrences || []).filter((o) => {
        const lines = got.added.get(o.file);
        return Boolean(lines && o.line && lines.has(o.line));
      });
      if (!occurrences.length) { diffSkipped++; continue; }
      kept.push({ ...pkg, occurrences });
    }
    work.length = 0;
    work.push(...kept);
    diffInfo = { ref, added: got.added.size, checked: kept.length };
    if (!kept.length) {
      process.stdout.write('  nothing added since ' + ref + ': ' + diffSkipped + ' name(s) already there, none to check\n');
    }
  }

  // --since-lock: a dependency bump is a review of what the lock gained, not a
  // re-check of everything it already had.
  let sinceSkipped = 0;
  if (flags.sinceLock) {
    const oldNames = parents.readNames(path.resolve(flags.sinceLock));
    if (!oldNames) {
      return fail('slopwright: cannot read the old lockfile at ' + flags.sinceLock + '\n');
    }
    const before = work.length;
    for (let i = work.length - 1; i >= 0; i--) {
      if (!oldNames.has(work[i].name)) continue;
      work.splice(i, 1);
      sinceSkipped++;
    }
    if (!work.length) {
      process.stdout.write('  nothing new since ' + flags.sinceLock + ': ' + before + ' name(s) already there\n');
    }
  }

  // A lockfile can carry thousands of names. Checking all of them on a cold
  // cache is minutes of requests, so the tail is skipped and counted, never
  // dropped quietly.
  const lockOnly = work.filter((p) => (p.occurrences || []).every((o) => o.source === 'lock'))
    .slice().sort((a, b) => (a.ecosystem + a.name).localeCompare(b.ecosystem + b.name));
  const maxLock = flags.maxLock === null || Number.isNaN(flags.maxLock) ? 400 : flags.maxLock;
  let skipped = 0;
  let queue = work;
  if (maxLock > 0 && lockOnly.length > maxLock) {
    const drop = new Set(lockOnly.slice(maxLock).map((p) => p.ecosystem + ':' + p.name));
    queue = work.filter((p) => !drop.has(p.ecosystem + ':' + p.name));
    skipped = drop.size;
  }

  // How many requests are in flight. One number for a whole run, so a slow or
  // rate-limited registry can be given room without editing the tool.
  const jobs = flags.jobs === null || flags.jobs === undefined ? CONCURRENCY : flags.jobs;
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 64) {
    return fail('slopwright: --jobs must be a whole number from 1 to 64\n');
  }

  // A ceiling on the number of names one run will hold at once. A tree past it
  // is refused, not trimmed: a scan that quietly checks a prefix of a monorepo
  // and calls it clean is the worst thing this tool could do.
  const maxNames = flags.maxNames === null || flags.maxNames === undefined ? 20000 : flags.maxNames;
  if (!Number.isInteger(maxNames) || maxNames < 1) {
    return fail('slopwright: --max-names must be a whole number, 1 or more\n');
  }
  if (queue.length > maxNames) {
    return fail('slopwright: ' + queue.length + ' name(s) is past the --max-names ceiling of ' + maxNames +
      '. Nothing was checked. Raise --max-names, or scan a folder at a time.\n');
  }

  // Registry metadata in parallel, then one bulk call for the download counts.
  // A name already on the popular list is known to be real, so it needs no
  // request at all. On a typical project that is most of the tree.
  // A name on the popular list needs no request, except when a version is pinned and
  // the ecosystem has no recorded version list: then the version is the question, and
  // it is asked. npm carries its latest versions offline, so it stays a no-request case.
  const PIN_CHECKED = new Set(['maven', 'nuget', 'pub', 'hex']);
  // 22.2.0: the versions a withdrawn release can be replaced with. The registry answer
  // carries the published list; a name the popular list already covers is never asked
  // about, and that list carries its latest, so there is still one version to name.
  const latestOf = (ecosystem, name) => {
    const lists = { npm: data.npmPopular, pypi: data.pypiPopular, cargo: data.cratesPopular };
    const list = lists[ecosystem] || [];
    const want = String(name).toLowerCase();
    const hit = list.find((p) => String(p.name).toLowerCase() === want);
    return hit && hit.latest ? [hit.latest] : null;
  };
  // The published versions a withdrawn release can be replaced with, from wherever the
  // answer came: the registry, the shipped snapshot, or the popular list's latest.
  const versionsOf = (ecosystem, name, info) => {
    if (info && info.body && info.body.versions) return info.body.versions;
    const peeked = typeof snapshot.peek === 'function' ? snapshot.peek(ecosystem + ':' + name) : null;
    if (peeked && peeked.body && peeked.body.versions) return peeked.body.versions;
    return latestOf(ecosystem, name);
  };
  const known = (pkg) => {
    if (pkg.ecosystem === 'npm') return data.npmTop.has(pkg.name);
    if (pkg.ecosystem === 'pypi') return data.pypiTop.has(pkg.name.toLowerCase().replace(/[._-]+/g, '-'));
    if (pkg.ecosystem === 'cargo') return data.cratesTop.has(pkg.name);
    if (pkg.ecosystem === 'rubygems') return data.rubygemsTop.has(pkg.name);
    if (pkg.ecosystem === 'packagist') return data.packagistTop.has(pkg.name.toLowerCase());
    if (pkg.ecosystem === 'maven') return data.mavenTop.has(pkg.name);
    if (pkg.ecosystem === 'nuget') return data.nugetTop.has(pkg.name.toLowerCase());
    if (pkg.ecosystem === 'pub') return data.pubTop.has(pkg.name.toLowerCase());
    if (pkg.ecosystem === 'hex') return data.hexTop.has(pkg.name.toLowerCase());
    return false; // every Go module path is worth asking the proxy about
  };
  // A window of names at a time: the answers for a few hundred names are held,
  // never the whole tree's. What accumulates across windows is the verdicts,
  // which are small, and the cache, which is written once at the end.
  const windowSize = Math.max(200, jobs * 100);
  // 16.6.0: the context every judge reads, including the names this tree resolves.
  const ctxFor = (ecosystem, popular, topNames) =>
    ({ popular, topNames, resolved: resolvedByEcosystem.get(ecosystem) || null });

  const scanWindow = async (window) => {
    const infos = await mapLimit(window, jobs, async (pkg) => {
      if (known(pkg) && !(PIN_CHECKED.has(pkg.ecosystem) && pkg.version)) return null;
      if (pkg.ecosystem === 'npm') return registries.npm(pkg.name);
      if (pkg.ecosystem === 'pypi') return registries.pypi(pkg.name);
      if (pkg.ecosystem === 'cargo') return registries.crates(pkg.name);
      if (pkg.ecosystem === 'rubygems') return registries.rubygems(pkg.name);
      if (pkg.ecosystem === 'packagist') return registries.packagist(pkg.name);
      if (pkg.ecosystem === 'maven') {
        const [group, artifact] = String(pkg.name).split(':');
        return registries.maven(group, artifact);
      }
      if (pkg.ecosystem === 'nuget') return registries.nuget(pkg.name);
      if (pkg.ecosystem === 'pub') return registries.pub(pkg.name);
      if (pkg.ecosystem === 'hex') return registries.hex(pkg.name);
      if (pkg.ecosystem === 'swift') return registries.swift(pkg.name, pkg.location);
      if (pkg.ecosystem === 'cocoapods') return registries.cocoapods(pkg.name);
      if (pkg.ecosystem === 'hackage') return registries.hackage(pkg.name);
      if (pkg.ecosystem === 'julia') return registries.julia(pkg.name, pkg.uuid);
      if (pkg.ecosystem === 'conda') return registries.conda(pkg.name);
      if (pkg.ecosystem === 'cran') return registries.cran(pkg.name);
      return registries.goModule(pkg.name);
    });

    const needDownloads = [];
    window.forEach((pkg, i) => {
      const info = infos[i];
      if (pkg.ecosystem === 'npm' && info && info.status === 200 && !data.npmTop.has(pkg.name)) {
        needDownloads.push(pkg.name);
      }
    });
    const downloads = needDownloads.length ? await registries.npmDownloadsBulk(needDownloads) : new Map();

    // Go: a pinned version that was never published is checked too, for released
    // tags only. Everything else is a name question.
    const goVersions = new Map();
    const goChecks = window.filter((pkg, i) => pkg.ecosystem === 'go' && pkg.version && infos[i] && infos[i].status === 200);
    if (goChecks.length) {
      const answers = await mapLimit(goChecks, jobs, async (pkg) => registries.goVersion(pkg.name, pkg.version));
      goChecks.forEach((pkg, i) => { if (answers[i]) goVersions.set(pkg.name + '@' + pkg.version, { ...answers[i], version: pkg.version }); });
    }

    // A pinned version that was never published is its own finding, and only an
    // exact pin can be checked: a range is a question with more than one answer.
    // A name on the popular list needs no name request, but its pin still needs a
    // version request, so that case is checked too.
    const pins = new Map();
    const pinChecks = window.filter((pkg, i) => pkg.version &&
      (pkg.ecosystem === 'npm' || pkg.ecosystem === 'pypi' || pkg.ecosystem === 'cargo') &&
      (known(pkg) || (infos[i] && infos[i].status === 200)));
    if (pinChecks.length) {
      const answers = await mapLimit(pinChecks, jobs, async (pkg) => {
        if (pkg.ecosystem === 'npm') return registries.npmVersion(pkg.name, pkg.version);
        if (pkg.ecosystem === 'pypi') return registries.pypiVersion(pkg.name, pkg.version);
        return registries.cargoVersion(pkg.name, pkg.version);
      });
      pinChecks.forEach((pkg, i) => {
        if (answers[i]) pins.set(pkg.ecosystem + ':' + pkg.name, answers[i]);
      });
    }

    // A range is judged in two steps, cheapest first. A name whose packument we
    // already fetched is judged against its full version list. A popular name
    // costs nothing: its bundled latest version answers the question whenever it
    // fits the range. Only a range the latest version does not fit costs one
    // request, because then an older version might still be inside it.
    const ranges = new Map();
    const rangeQueue = [];
    // A spec that names a place rather than a version - an alias, a git ref, a
    // folder, a tarball - is not a registry range at all, so it is not reported as
    // one either.
    const LOCAL_SPEC = /^(npm:|git\+|git:|file:|link:|workspace:|https?:|\.{0,2}\/)/;
    window.forEach((pkg, i) => {
      if (!pkg.spec || pkg.version) return;
      if (pkg.ecosystem !== 'npm' && pkg.ecosystem !== 'pypi' && pkg.ecosystem !== 'cargo' &&
        pkg.ecosystem !== 'packagist' && pkg.ecosystem !== 'rubygems') return;
      if (infos[i] && infos[i].status !== 200) return;  // the name problem is the answer
      if (pkg.ecosystem === 'npm' && LOCAL_SPEC.test(pkg.spec.trim())) return;
      rangeQueue.push({ pkg, i });
    });
    if (rangeQueue.length) {
      const answers = await mapLimit(rangeQueue, jobs, async (entry) => {
        const spec = entry.pkg.spec;
        const info = infos[entry.i];

        // PyPI and Cargo each have their own grammar, and their document already
        // lists every published version, so one request answers the question.
        // Composer's ranges are semver, and packagist's p2 document already lists
        // every version, so the same one-request answer works.
        if (entry.pkg.ecosystem === 'packagist') {
          const loaded = info || await registries.packagist(entry.pkg.name);
          if (!infos[entry.i]) infos[entry.i] = loaded;
          const list = loaded && loaded.status === 200 && loaded.body ? loaded.body.versions : null;
          if (!Array.isArray(list) || !list.length) return { status: 'unchecked', spec };
          return pick(list, spec);
        }
        // Ruby's pessimistic operator is translated first, and only the shapes
        // that translate are judged.
        if (entry.pkg.ecosystem === 'rubygems') {
          const translated = rubyRangeToSemver(spec);
          if (!translated) return { status: 'unchecked', spec };
          const loaded = info && info.status === 200 ? null : await registries.rubygems(entry.pkg.name);
          if (loaded && !infos[entry.i]) infos[entry.i] = loaded;
          const versions = await registries.rubygemsVersions(entry.pkg.name);
          const list = versions && versions.status === 200 && versions.body ? versions.body.versions : null;
          if (!Array.isArray(list) || !list.length) return { status: 'unchecked', spec };
          // The answer keeps the spec as the Gemfile wrote it, so a repair can find
          // the text to replace and a reader sees their own range, not ours.
          return { ...pick(list, translated), spec };
        }
        if (entry.pkg.ecosystem === 'pypi' || entry.pkg.ecosystem === 'cargo') {
          const loaded = info || (entry.pkg.ecosystem === 'pypi'
            ? await registries.pypi(entry.pkg.name)
            : await registries.crates(entry.pkg.name));
          if (!infos[entry.i]) infos[entry.i] = loaded;
          const list = loaded && loaded.status === 200 && loaded.body ? loaded.body.versions : null;
          if (!Array.isArray(list) || !list.length) return { status: 'unchecked', spec };
          return entry.pkg.ecosystem === 'pypi'
            ? pep440.pick(list, spec)
            : pick(list, spec, { bareIsCaret: true });
        }

        // A union, a tag, or any other shape this tool does not read is reported
        // as not checked. Nothing is asked about it, and nothing is claimed.
        // A bare word is a dist-tag, and npm resolves it through the package's
        // tags rather than through its versions.
        if (/^[A-Za-z][A-Za-z0-9._-]*$/.test(spec.trim())) {
          const tag = spec.trim();
          const tags = info && info.status === 200 && info.body ? info.body.distTags : null;
          const known = tags && tags[tag];
          if (known) return { status: 'satisfied', spec, satisfiedBy: known, tag, tags: Object.keys(tags) };
          // "latest" is the one tag the bundled list already answers.
          const bundled = tag === 'latest' ? data.npmLatest.get(entry.pkg.name) : null;
          if (bundled) return { status: 'satisfied', spec, satisfiedBy: bundled, tag, tags: ['latest'] };
          const fetched = await registries.npm(entry.pkg.name);
          if (!infos[entry.i]) infos[entry.i] = fetched;
          const live = fetched && fetched.status === 200 && fetched.body ? fetched.body.distTags : null;
          if (live && live[tag]) return { status: 'satisfied', spec, satisfiedBy: live[tag], tag, tags: Object.keys(live) };
          if (live) return { status: 'unsatisfied', spec, tag, tags: Object.keys(live) };
          return { status: 'unchecked', spec };
        }
        if (!parseRange(spec)) return { status: 'unchecked', spec };
        const list = info && info.status === 200 && info.body ? info.body.versions : null;
        if (Array.isArray(list) && list.length) return pick(list, spec);

        // A popular name needs no name request, so the bundled latest version is
        // the first question: if it fits the range, nothing else needs asking.
        const bundled = data.npmLatest.get(entry.pkg.name) || null;
        if (bundled) {
          const quick = pick([bundled], spec);
          if (quick.status === 'satisfied') return quick;
        }
        const fetched = await registries.npm(entry.pkg.name);
        if (!infos[entry.i]) infos[entry.i] = fetched;
        const full = fetched && fetched.status === 200 && fetched.body ? fetched.body.versions : null;
        if (Array.isArray(full) && full.length) return pick(full, spec);
        // No version list, so nothing was proved either way.
        return { status: 'unchecked', spec, latest: bundled };
      });
      rangeQueue.forEach((entry, k) => ranges.set(entry.pkg.ecosystem + ':' + entry.pkg.name, answers[k]));
    }

      return window.map((pkg, i) => {
      const info = infos[i];
      const withInfo = (result) => ({ ...result, info: info || null, knownPopular: known(pkg) });
      if (pkg.ecosystem === 'npm') {
        if (info && info.status === 200 && downloads.has(pkg.name)) {
          info.downloads = { weekly: downloads.get(pkg.name) };
        }
        return withInfo({
          ...pkg,
          ...applyReleaseState(applyRange(applyPin(judgeNpm(pkg.name, info, ctxFor('npm', data.npmPopular, data.npmTop)),
            pins.get('npm:' + pkg.name), pkg.version, 'npm'), ranges.get('npm:' + pkg.name)),
          pins.get('npm:' + pkg.name), pkg.version, 'npm', { ecosystem: 'npm', installable: versionsOf('npm', pkg.name, info) })
        });
      }
      if (pkg.ecosystem === 'pypi') {
        return withInfo({
          ...pkg,
          ...applyReleaseState(applyRange(applyPin(judgePypi(pkg.name, info, ctxFor('pypi', data.pypiPopular, data.pypiTop)),
            pins.get('pypi:' + pkg.name), pkg.version, 'PyPI'), ranges.get('pypi:' + pkg.name)),
          pins.get('pypi:' + pkg.name), pkg.version, 'PyPI', { ecosystem: 'pypi', installable: versionsOf('pypi', pkg.name, info) })
        });
      }
      if (pkg.ecosystem === 'cargo') {
        return withInfo({
          ...pkg,
          ...applyReleaseState(applyRange(applyPin(judgeCargo(pkg.name, info, ctxFor('cargo', data.cratesPopular, data.cratesTop)),
            pins.get('cargo:' + pkg.name), pkg.version, 'crates.io'), ranges.get('cargo:' + pkg.name)),
          pins.get('cargo:' + pkg.name), pkg.version, 'crates.io', { ecosystem: 'cargo', installable: versionsOf('cargo', pkg.name, info) })
        });
      }
      if (pkg.ecosystem === 'rubygems') {
        return withInfo({ ...pkg, ...applyRange(
          judgeRubygems(pkg.name, info, ctxFor('rubygems', data.rubygemsPopular, data.rubygemsTop)),
          ranges.get('rubygems:' + pkg.name)) });
      }
      if (pkg.ecosystem === 'maven') {
        return withInfo({ ...pkg, ...applyPin(
          judgeMaven(pkg.name, info, ctxFor('maven', data.mavenPopular, data.mavenTop)),
          pinAnswer(info, pkg.version), pkg.version, 'Maven Central') });
      }
      if (pkg.ecosystem === 'nuget') {
        return withInfo({ ...pkg, ...applyPin(
          judgeNuget(pkg.name, info, ctxFor('nuget', data.nugetPopular, data.nugetTop)),
          pinAnswer(info, pkg.version), pkg.version, 'nuget.org') });
      }
      if (pkg.ecosystem === 'pub') {
        return withInfo({ ...pkg, ...applyPin(
          judgePub(pkg.name, info, ctxFor('pub', data.pubPopular, data.pubTop)),
          pinAnswer(info, pkg.version), pkg.version, 'pub.dev') });
      }
      if (pkg.ecosystem === 'hex') {
        return withInfo({ ...pkg, ...applyPin(
          judgeHex(pkg.name, info, ctxFor('hex', data.hexPopular, data.hexTop)),
          pinAnswer(info, pkg.version), pkg.version, 'hex.pm') });
      }
      if (pkg.ecosystem === 'swift') {
        return withInfo({ ...pkg, ...judgeSwift(pkg.name, info, { popular: [], topNames: new Set() }) });
      }
      if (pkg.ecosystem === 'cocoapods') {
        return withInfo({ ...pkg, ...judgeCocoapods(pkg.name, info, { popular: [], topNames: new Set() }) });
      }
      if (pkg.ecosystem === 'hackage') {
        return withInfo({ ...pkg, ...judgeHackage(pkg.name, info, { popular: [], topNames: new Set() }) });
      }
      if (pkg.ecosystem === 'julia') {
        return withInfo({ ...pkg, ...judgeJulia(pkg.name, info, { popular: [], topNames: new Set() }) });
      }
      if (pkg.ecosystem === 'conda') {
        return withInfo({ ...pkg, ...judgeConda(pkg.name, info, { popular: [], topNames: new Set() }) });
      }
      if (pkg.ecosystem === 'cran') {
        return withInfo({ ...pkg, ...judgeCran(pkg.name, info, { popular: [], topNames: new Set() }) });
      }
      if (pkg.ecosystem === 'packagist') {
        return withInfo({ ...pkg, ...applyRange(
          judgePackagist(pkg.name, info, { popular: data.packagistPopular, topNames: data.packagistTop }),
          ranges.get('packagist:' + pkg.name)) });
      }
      return withInfo({ ...pkg, ...judgeGo(pkg.name, info,
        goVersions.get(pkg.name + '@' + pkg.version) || null, pkg.version) });
    });
  };

  // 15.3.0: a scan the budget stopped is continued, not started again. The record
  // beside the cache says which names were judged; those verdicts are taken as
  // they stand, and only the rest is asked about.
  const progressPath = progress.recordPath(cachePath);
  let resumed = null;
  if (flags.resume) {
    const read = progress.read(progressPath);
    // A resume nobody can read is not a resume: the work would be done again and
    // the run would say it continued. Say so instead.
    if (read.error) {
      return fail('slopwright: ' + read.error + '\n');
    }
    if (read.doc && read.doc.root && path.resolve(read.doc.root) !== path.resolve(root)) {
      process.stderr.write('slopwright: the progress record at ' + progressPath + ' belongs to ' +
        read.doc.root + ', not ' + root + '; nothing was resumed\n');
    } else if (read.doc) {
      resumed = progress.reusable(read.doc, queue);
    } else {
      process.stderr.write('slopwright: no progress record at ' + progressPath + '; this run starts from the beginning\n');
    }
  }
  const recorded = resumed || new Map();
  const toJudge = queue.filter((pkg) => !recorded.has(pkg.ecosystem + ':' + pkg.name));
  if (recorded.size) {
    process.stdout.write('  resuming: ' + recorded.size + ' name(s) already judged, ' +
      toJudge.length + ' to go\n');
  }
  // 15.8.0: a budget that cannot cover the tree is a scan that ends in unchecked
  // names. Say so before the first request, with the numbers that decided it.
  const ratePath = rate.recordPath(cachePath);
  const learned = rate.read(ratePath);
  // Offline asks nothing, so there is no rate to estimate: a scan with no network
  // cannot run out of the registry's time.
  if (!offline && flags.timeout !== null && flags.timeout !== undefined && queue.length) {
    const knownNames = queue.filter((pkg) => snapshot.peek(pkg.ecosystem + ':' + pkg.name)).length;
    const liveNames = queue.length - knownNames;
    const seconds = rate.estimateSeconds(liveNames, learned.perNameMs, jobs);
    if (seconds > flags.timeout) {
      return fail('slopwright: refusing to start: ' + liveNames + ' name(s) need the registry, ' +
        'about ' + Math.ceil(seconds) + ' s at ' + learned.perNameMs + ' ms each with ' + jobs + ' in flight' +
        (learned.measured ? ' (measured on this machine)' : ' (a default: nothing has been measured here yet)') +
        ', and the budget is ' + flags.timeout + ' s. Nothing was asked.\n' +
        '  Raise --timeout, raise --jobs, or scan a folder at a time.\n');
    }
    if (liveNames > 0 && !flags.json && !flags.summary && !flags.quiet) {
      process.stdout.write('  estimate: ' + liveNames + ' name(s) to ask at ' + learned.perNameMs + ' ms each with ' +
        jobs + ' in flight is about ' + Math.ceil(seconds) + ' s, inside the ' + flags.timeout + ' s budget\n');
    }
  }

  // 16.6.0: every name the tree resolves, per ecosystem. A suggestion that contradicts
  // the spelling the project already chose is a suggestion a person rejects.
  const resolvedByEcosystem = new Map();
  for (const pkg of queue) {
    if (!resolvedByEcosystem.has(pkg.ecosystem)) resolvedByEcosystem.set(pkg.ecosystem, new Set());
    resolvedByEcosystem.get(pkg.ecosystem).add(pkg.name);
  }

  const judgedByKey = new Map();
  let windows = 0;
  // 15.7.0: the process's own heap numbers, sampled once per window. Time had a
  // guard; memory had a number nobody wrote down. Sampling per window costs
  // nothing and measures the thing the window is for.
  const memoryProbe = process.env.SLOPWRIGHT_MEMORY_PROBE === '1';
  const heapStart = memoryProbe ? process.memoryUsage().heapUsed : 0;
  let heapPeak = heapStart;
  let windowBytes = 0;
  for (let start = 0; start < toJudge.length; start += windowSize) {
    const window = toJudge.slice(start, start + windowSize);
    const judged = await scanWindow(window);
    for (const result of judged) judgedByKey.set(result.ecosystem + ':' + result.name, result);
    windows++;
    if (memoryProbe) {
      heapPeak = Math.max(heapPeak, process.memoryUsage().heapUsed);
      // The answers this window held at once, measured as the JSON a report would
      // write for them. This is the number the window exists to bound.
      let held = 0;
      for (const result of judged) {
        try { held += JSON.stringify(result).length; } catch (e) { /* a cycle cannot be sized */ }
      }
      windowBytes = Math.max(windowBytes, held);
    }
  }
  // The order of the report is the order of the tree, not the order the answers
  // arrived, so a resumed run reads like the run it continued.
  if (memoryProbe) {
    // The budget is about what the scan holds beyond the runtime it started with,
    // so a bigger runtime does not spend it.
    const measured = memory.reading({ heapPeak, heapStart, names: queue.length, window: windowSize, windowBytes });
    process.stderr.write(memory.describe(measured) + '\n');
    for (const over of memory.overBudget(measured)) process.stderr.write('memory: over budget: ' + over + '\n');
  }
  const results = queue.map((pkg) => {
    const key = pkg.ecosystem + ':' + pkg.name;
    const judged = judgedByKey.get(key);
    if (judged) return judged;
    const recordedResult = recorded.get(key) || {};
    // What the file says now wins over what it said when the name was judged: the
    // line may have moved, and the finding must point at the current line.
    return Object.assign({}, recordedResult, pkg, { info: recordedResult.info || null });
  });

  // 12.1.0: every name a feed answers for is also asked about publicly, because a
  // private scope is only private if the public registry does not hold the name.
  // Both sources are named in the finding, and neither is guessed at.
  if (publicCheck.length && !offline) {
    const answers = await mapLimit(publicCheck, jobs, (entry) => registries.npmPublic(entry.name));
    publicCheck.forEach((entry, i) => {
      const answer = answers[i];
      if (!answer || answer.status !== 200 || !answer.body) return;
      const feedName = entry.feed || 'the private feed';
      const created = answer.body.created ? ', first published ' + String(answer.body.created).slice(0, 10) : '';
      results.push({
        name: entry.name,
        ecosystem: 'npm',
        verdict: 'block',
        rule: 'dependency-confusion',
        reason: (entry.scope ? 'the scope ' + entry.scope + ' is declared private' : 'a private feed answers for this name') +
          ', and ' + entry.name + ' also exists on the public npm registry' + created + ' - an install can resolve to the public package',
        occurrences: [],
        parents: []
      });
    });
  }

  // 20.1.0: the import that never got declared. A manifest reader answers a narrower
  // question than people think it answered: the name is written in the import first, and
  // when the manifest entry never follows, the build fails on something never installed.
  // This is about the tree, not the registry, so the name is not judged again - it is
  // reported as what it is, with the file and line it was imported from.
  if (!flags.noImports) {
    // The names a manifest declares, and the names that only ever arrived through an
    // import. The scan already chose the files - ignorePaths, --changed and a narrowed
    // target are its decisions, not this rule's - so this reads what the scan read rather
    // than walking the tree a second time and disagreeing with it.
    const declaredNpm = new Set();
    for (const pkg of scan.packages) {
      if (pkg.ecosystem !== 'npm') continue;
      if ((pkg.occurrences || []).some((occurrence) => occurrence.source !== 'import')) declaredNpm.add(pkg.name);
    }
    const aliases = imports.tsconfigAliases ? new Set() : new Set();
    for (const pkg of scan.packages) {
      if (pkg.ecosystem !== 'npm' || declaredNpm.has(pkg.name)) continue;
      // The scan's own decisions come first: a name it was told to ignore, or a file under
      // an ignored path, is not this rule's to report.
      if (isIgnored(pkg)) continue;
      const importOccurrences = (pkg.occurrences || [])
        .filter((occurrence) => occurrence.source === 'import' && !underIgnored(occurrence.file));
      if (!importOccurrences.length) continue;
      // The lexer has the last word on what a package is: a builtin or an alias that
      // reached the scan as a name is not something a manifest could have declared.
      if (imports.classify(pkg.name, aliases) !== 'package') continue;
      const first = importOccurrences[0];
      const sentence = 'imported at ' + path.relative(root, first.file).split(path.sep).join('/') + ':' + first.line +
        ' and declared in no manifest' + (importOccurrences.length > 1 ? ' (' + importOccurrences.length + ' places)' : '');
      const existing = results.find((result) => result.ecosystem === 'npm' && result.name === pkg.name);
      if (existing) {
        if (existing.verdict !== 'block') {
          existing.verdict = 'warn';
          existing.rule = 'undeclared-import';
        }
        existing.reason = sentence + '; ' + existing.reason;
        continue;
      }
      results.push({
        name: pkg.name,
        ecosystem: 'npm',
        verdict: 'warn',
        rule: 'undeclared-import',
        reason: sentence,
        occurrences: importOccurrences.map((occurrence) => ({ file: occurrence.file, line: occurrence.line, source: 'import' })),
        parents: []
      });
    }
  }

  // 20.2.0: an import name is not a distribution name. A name the shipped map holds is
  // judged as the distribution it installs - `yaml` is PyYAML - and a name the map does not
  // hold is reported as unknown rather than judged as if the import string were the package.
  for (const result of results) {
    if (result.ecosystem !== 'pypi') continue;
    const occurrences = result.occurrences || [];
    if (!occurrences.length || !occurrences.every((occurrence) => occurrence.source === 'import')) continue;
    if (result.mappingUnknown) {
      const first = occurrences[0];
      const where = path.relative(root, first.file).split(path.sep).join('/') + ':' + first.line;
      const caveat = 'imported as ' + (result.importedAs || result.name) + ' at ' + where +
        ', and no distribution in the shipped map answers to that import name';
      // The judgement still happens, and it still decides the exit code: an import of a name
      // nothing publishes is not made safe by a gap in a map. What the gap changes is the
      // label - an unknown that is unknown because this tool cannot map it is said to be
      // that, and a block carries the caveat that the import string may be the wrong name
      // for a distribution that does exist.
      if (result.verdict === 'unknown') {
        result.rule = 'unknown-mapping';
        result.reason = caveat + '; the registry answer could not be used, so this is not judged';
      } else if (result.verdict === 'block') {
        result.reason = (result.reason || '') + ' (' + caveat + ', so this may be an import of a differently named distribution)';
      } else {
        result.reason = (result.reason || '') + ' (' + caveat + ')';
      }
      continue;
    }
    if (result.importedAs && result.verdict !== 'block') {
      result.reason = (result.reason || '') + ' (imported as ' + result.importedAs + ')';
    }
  }

  // 20.5.0: the actions a workflow uses. A `uses: owner/repo@ref` names a repository on
  // GitHub, so the question has an answer - and the answer is GitHub's. What this run will
  // not do is guess: a rate limit, a failed request or an offline run with no recorded
  // answer is unknown, and unknown is never reported as clean.
  if (true) {
    const workflowFiles = [];
    try {
      for (const file of walk(root)) {
        if (!/[\\/]\.github[\\/]workflows[\\/].+\.ya?ml$/.test(file)) continue;
        workflowFiles.push(file);
      }
    } catch (err) { /* a tree nobody can walk is a tree with no workflows */ }
    const used = [];
    for (const file of workflowFiles) used.push(...actions.usesIn(file));
    if (used.length) {
      const checked = await actions.check(used, {
        offline: Boolean(flags.offline),
        cacheFile: flags.cache ? path.resolve(flags.cache) : null
      });
      for (const action of used) {
        const answer = checked.answers.get(actions.key(action));
        if (!answer) continue;
        const name = action.owner + '/' + action.repo + (action.ref ? '@' + action.ref : '');
        const where = path.relative(root, action.file).split(path.sep).join('/') + ':' + action.line;
        if (answer.status === 200) continue;
        if (answer.status === 404) {
          results.push({ name, ecosystem: 'github', verdict: 'block', rule: 'missing-action',
            reason: 'GitHub has no repository ' + action.owner + '/' + action.repo + ', used at ' + where,
            occurrences: [{ file: action.file, line: action.line, source: 'workflow' }], parents: [] });
          continue;
        }
        results.push({ name, ecosystem: 'github', verdict: 'unknown', rule: 'action-unchecked',
          reason: (answer.why || 'the action could not be checked') + ', used at ' + where,
          occurrences: [{ file: action.file, line: action.line, source: 'workflow' }], parents: [] });
      }
    }
  }

  // 20.8.0: a vendored tree. The walk skips node_modules and vendor on purpose, but a
  // package sitting there installs anyway and no check in this tool can see it - so the
  // names are read, and a name the lock does not mention is reported as evidence of a
  // hand-copied package rather than left to be discovered by whoever debugs the build.
  for (const vendored of scan.vendored || []) {
    const locked = scan.packages.some((pkg) => pkg.name === vendored.name &&
      (pkg.occurrences || []).some((occurrence) => occurrence.source === 'lock'));
    if (locked) continue;
    if (results.some((result) => result.name === vendored.name && result.ecosystem === 'npm')) continue;
    results.push({
      name: vendored.name,
      ecosystem: 'npm',
      verdict: 'warn',
      rule: 'vendored-package',
      reason: 'sits in ' + vendored.dir + ' and the lock does not mention it: a package copied in by hand installs anyway',
      occurrences: [{ file: vendored.file, line: 1, source: 'vendored' }],
      parents: []
    });
  }

  // A name from the wrong ecosystem: the install fails for a reason that looks like
  // a typo, so it is named for what it is.
  const otherNames = {
    npm: data.npmTop, pypi: data.pypiTop, cargo: data.cratesTop,
    rubygems: data.rubygemsTop, packagist: data.packagistTop, maven: data.mavenTop, nuget: data.nugetTop,
    pub: data.pubTop, hex: data.hexTop, swift: new Set(), cocoapods: new Set(), hackage: new Set(), julia: new Set(), conda: new Set(), cran: new Set()
  };
  for (const result of results) {
    const wrong = applyWrongEcosystem(result, { otherNames });
    if (wrong !== result) Object.assign(result, wrong);
    // 9.2.0: a name spelled in another alphabet that reads as a popular one. It runs
    // after the wrong-ecosystem pass, because "this is a PyPI name" is a better answer
    // than "this reads as a PyPI name" when both are true.
    const look = applyLookAlike(result, { otherNames });
    if (look !== result) Object.assign(result, look);
  }

  // 12.8.0: registry signatures. npm signs the releases it publishes and serves the
  // keys to check them with, so a signature that verifies proves the release served
  // is the release signed. The keys are one request for the whole scan and it is only
  // spent when some release in the scan actually carries a signature.
  const carriesSignature = (r) => r.ecosystem === 'npm' && r.info && r.info.status === 200 && r.info.body &&
    Array.isArray(r.info.body.signatures) && r.info.body.signatures.length > 0;
  let npmKeys = null;
  if (results.some(carriesSignature)) {
    const keysAnswer = await registries.npmKeys();
    npmKeys = keysAnswer && keysAnswer.status === 200 && keysAnswer.body ? keysAnswer.body.keys : null;
  }
  for (const result of results) {
    result.signature = signatures.answer({ ecosystem: result.ecosystem, name: result.name, info: result.info, keys: npmKeys });
    // A signature that does not verify is the loudest thing this tool can find: the
    // registry served bytes its own key does not vouch for.
    if (result.signature.status === 'invalid' && (result.verdict === 'ok' || result.verdict === 'warn')) {
      result.verdict = 'block';
      result.rule = 'invalid-signature';
      result.reason = result.signature.why;
    }
  }

  // 12.6.0: whether the release runs code at install time. This is information, so
  // it is attached to every name and changes no verdict: an install script is how
  // native modules are built, and calling that a fault would be wrong.
  for (const result of results) result.installScript = installScript.answer(result);

  // 12.5.0: cross-ecosystem squatting. A name popular here and newly claimed in
  // another registry is evidence, so this asks a question the name did not have to
  // answer for itself. It is opt-in because it costs a request per registry per name,
  // and a scan that was not asked for it should not pay for it.
  const crossOn = Boolean(flags.crossEcosystem || (config && config.crossEcosystem === true));
  if (crossOn) {
    const CROSS = ['npm', 'pypi', 'cargo'];
    const candidates = results.filter((r) => r.verdict === 'ok' && CROSS.includes(r.ecosystem) && r.knownPopular);
    const keys = new Set();
    for (const result of candidates) {
      keys.add(result.ecosystem + ':' + result.name);
      for (const other of CROSS) if (other !== result.ecosystem) keys.add(other + ':' + result.name);
    }
    const docKeys = [...keys];
    const fetched = await mapLimit(docKeys, jobs, async (key) => {
      const at = key.indexOf(':');
      const ecosystem = key.slice(0, at);
      const name = key.slice(at + 1);
      if (ecosystem === 'npm') return registries.npm(name);
      if (ecosystem === 'pypi') return registries.pypi(name);
      return registries.crates(name);
    });
    const docs = new Map(docKeys.map((key, i) => [key, fetched[i]]));
    const fresh = new Set(docKeys.filter((key) => {
      const at = key.indexOf(':');
      return crossEco.isNew(key.slice(0, at), docs.get(key));
    }));
    // crates.io publishes owners as a second request. It is asked for only where a
    // date on one side of the comparison makes the accounts able to change the answer.
    const ownerKeys = docKeys.filter((key) => {
      if (!key.startsWith('cargo:')) return false;
      const info = docs.get(key);
      if (!info || info.status !== 200) return false;
      const bare = key.slice('cargo:'.length);
      return fresh.has(key) || fresh.has('npm:' + bare) || fresh.has('pypi:' + bare);
    });
    const ownerAnswers = await mapLimit(ownerKeys, jobs, (key) => registries.cratesOwners(key.slice('cargo:'.length)));
    ownerKeys.forEach((key, i) => {
      const info = docs.get(key);
      const answer = ownerAnswers[i];
      if (!info || info.status !== 200 || !info.body || !answer || answer.status !== 200) return;
      docs.set(key, { ...info, body: { ...info.body, owners: (answer.body || {}).owners || [] } });
    });
    const entriesFor = new Map();
    for (const result of candidates) {
      const own = docs.get(result.ecosystem + ':' + result.name);
      const ownBody = own && own.status === 200 ? own.body : null;
      for (const other of CROSS) {
        if (other === result.ecosystem) continue;
        const entry = crossEco.look({
          name: result.name,
          ownEcosystem: result.ecosystem,
          ownBody,
          otherEcosystem: other,
          otherInfo: docs.get(other + ':' + result.name)
        });
        if (!entry) continue;
        if (!entriesFor.has(result)) entriesFor.set(result, []);
        entriesFor.get(result).push(entry);
      }
    }
    for (const [result, entries] of entriesFor) {
      const answer = crossEco.judge(entries, result.ecosystem);
      if (!answer) continue;
      // The evidence is kept whether or not the verdict moves: what the other
      // registry said is the finding, and the sentence says only that.
      result.crossEcosystem = answer.evidence;
      if (answer.verdict) {
        result.verdict = answer.verdict;
        result.rule = answer.rule;
        result.reason = answer.reason;
      }
    }
  }

  // 22.9.0: the ledger is a table for a person. --json already carries every column it
  // prints, so asking for both is refused rather than one silently winning.
  if (flags.ledger && flags.json) {
    return fail('slopwright: --ledger is a table for a person; --json already carries every column\n');
  }
  // Dependency age as policy: a release published yesterday has had no time to
  // be read by anyone. The policy is off unless it is asked for, and every name
  // it cannot judge is counted rather than passed.
  // 23.0.0: the two hazards that were facts in 22.6.0 and 22.8.0 are findings now. A drift is
  // two versions of one dependency in one tree; a downgrade is a lock that resolves below what
  // the manifest asks for. Both only fire on a name that is otherwise clean: a bigger finding
  // keeps its own rule, the same way the age policy does.
  for (const result of results) {
    if (result.verdict !== 'ok') continue;
    const drift = driftOf(result, root);
    if (drift) {
      result.verdict = 'warn';
      result.rule = 'drift';
      result.reason = 'this tree asks for ' + drift.count + ' versions of ' + result.name + ': ' +
        drift.versions.map((row) => row.version + ' (' + row.file + ')').join(', ');
      continue;
    }
    const down = downgradeOf(result);
    if (down) {
      result.verdict = 'warn';
      result.rule = 'downgrade';
      result.reason = 'the lock resolves ' + result.name + ' to ' + down.to + ', below the ' +
        down.from + ' the manifest asks for';
    }
  }

  // 22.4.0: the window is per scope and per dependency kind when the policy asks for that.
  // The flag still sets one number for the whole run, because a flag is a single answer to a
  // single question; the config file is where a tree says its shipped dependencies deserve a
  // longer wait than its dev tools.
  const minAgeSetting = flags.minAge !== null && flags.minAge !== undefined
    ? flags.minAge
    : (config.minAgeDays === null || config.minAgeDays === undefined ? 0 : config.minAgeDays);
  const minAgeDays = typeof minAgeSetting === 'number'
    ? minAgeSetting
    : (Number.isInteger(minAgeSetting.default) ? minAgeSetting.default : 0);
  if (typeof minAgeSetting === 'number' && (Number.isNaN(minAgeSetting) || minAgeSetting < 0)) {
    return fail('slopwright: --min-age must be a whole number of days, 0 or more\n');
  }
  const isDevResult = (result) => Boolean(result.dev) ||
    ((result.kinds || []).length > 0 && result.kinds.every((kind) => kind === 'devDependencies'));
  const scopeOfName = (name) => {
    const m = String(name || '').match(/^(@[^/]+)\//);
    return m ? m[1] : null;
  };
  const minAgeFor = (result) => {
    if (typeof minAgeSetting === 'number') return minAgeSetting;
    const scopes = minAgeSetting.scopes || {};
    const scope = scopeOfName(result && result.name);
    if (scope && Number.isInteger(scopes[scope])) return scopes[scope];
    const kind = isDevResult(result) ? 'dev' : 'prod';
    if (Number.isInteger(minAgeSetting[kind])) return minAgeSetting[kind];
    return Number.isInteger(minAgeSetting.default) ? minAgeSetting.default : 0;
  };
  const minAgeLabel = (result) => {
    if (typeof minAgeSetting === 'number') return null;
    const scopes = minAgeSetting.scopes || {};
    const scope = scopeOfName(result && result.name);
    if (scope && Number.isInteger(scopes[scope])) return 'the ' + scope + ' scope';
    return isDevResult(result) ? 'dev dependencies' : 'shipped dependencies';
  };
  const minAgeOn = typeof minAgeSetting === 'number'
    ? minAgeSetting > 0
    : Object.entries(minAgeSetting).some(([key, value]) => key === 'scopes'
      ? Object.values(value || {}).some((days) => days > 0)
      : value > 0);
  if (minAgeOn) {
    const ageCtx = { minAgeDays, minAgeFor, minAgeLabel };
    for (const result of results) {
      const aged = applyAge(result, ageCtx);
      result.verdict = aged.verdict;
      result.rule = aged.rule;
      result.reason = aged.reason;
      if (aged.age) result.age = aged.age;
      // 22.5.0: the version the range should have asked for travels with the finding.
      if (aged.suggestion) result.suggestion = aged.suggestion;
      if (aged.ageUnchecked) result.ageUnchecked = true;
    }
  }
  // Provenance: what proves which source and build produced this release. npm serves
  // the attestation itself, so the answer comes from the registry rather than from the
  // package. Without --require-provenance this is evidence only: no verdict changes.
  let provenanceCounts = null;
  // 12.3.0: a project can require an attestation for chosen names without asking
  // about every name: "attestation": ["@acme/important"] or "attestation": "require".
  const attestationPolicy = config && config.attestation;
  const requiresAttestation = (result) => {
    if (!attestationPolicy) return false;
    if (attestationPolicy === 'require') return true;
    if (!Array.isArray(attestationPolicy)) return false;
    return attestationPolicy.some((entry) => String(entry).toLowerCase() === String(result.name).toLowerCase());
  };
  if (flags.provenance || attestationPolicy) {
    provenanceCounts = { attested: 0, none: 0, notChecked: 0, notSupported: 0 };
    for (const result of results) {
      // 12.3.0: PyPI publishes attestations too, so the question is asked there as
      // well. The rest of the ecosystems publish no such mechanism, and the answer
      // says that instead of reporting an absence as a fault.
      if (result.ecosystem === 'pypi') {
        const version = result.version || (result.info && result.info.body && result.info.body.latest) || null;
        if (!version) {
          result.provenance = { status: 'not-checked', version: null };
          provenanceCounts.notChecked++;
          continue;
        }
        const answer = await registries.pypiAttestation(result.name, version);
        if (!answer || answer.status !== 200 || !answer.body) {
          result.provenance = { status: 'not-checked', version };
          provenanceCounts.notChecked++;
          continue;
        }
        if (answer.body.attested) {
          provenanceCounts.attested++;
          result.provenance = { status: 'attested', version, predicateType: answer.body.predicateType || null };
          continue;
        }
        provenanceCounts.none++;
        result.provenance = { status: 'none', version };
        if ((flags.requireProvenance || requiresAttestation(result)) && result.verdict !== 'block') {
          result.verdict = 'warn';
          result.rule = 'unattested-release';
          result.reason = 'version ' + version + ' publishes no attestation on PyPI';
        }
        continue;
      }
      if (result.ecosystem !== 'npm') {
        result.provenance = { status: 'not-supported', ecosystem: result.ecosystem };
        provenanceCounts.notSupported++;
        continue;
      }
      const version = result.version || (result.info && result.info.body && result.info.body.latest) || null;
      if (!version) {
        result.provenance = { status: 'not-checked', version: null };
        provenanceCounts.notChecked++;
        continue;
      }
      const answer = await registries.npmVersion(result.name, version);
      if (!answer || answer.status !== 200 || !answer.body) {
        result.provenance = { status: 'not-checked', version };
        provenanceCounts.notChecked++;
        if (flags.requireProvenance && result.verdict === 'ok') {
          result.verdict = 'unknown';
          result.rule = 'unknown';
          result.reason = 'provenance of ' + version + ' was not checked (offline, no cache entry or the registry refused)';
        }
        continue;
      }
      const attested = Boolean(answer.body.attested);
      result.provenance = { status: attested ? 'attested' : 'none', version,
        predicateType: answer.body.predicateType || null };
      if (attested) {
        provenanceCounts.attested++;
        continue;
      }
      provenanceCounts.none++;
      if (flags.requireProvenance && result.verdict !== 'block') {
        result.verdict = 'warn';
        result.rule = 'unattested-release';
        result.reason = 'version ' + version + ' publishes no attestation';
      }
    }
  }
  // Who can publish this. The record compared against is the answer this tool
  // shipped, so the comparison costs no request and is between two snapshots of the
  // same fact. Offline the snapshot is the answer itself, so nothing has changed.
  let maintainerChanges = 0;
  for (const result of results) {
    if (result.ecosystem !== 'npm') continue;
    const info = result.info;
    if (!info || info.status !== 200 || !info.body) continue;
    const recorded = snapshot.peek('npm:' + result.name);
    const before = recorded && recorded.body && recorded.body.maintainers;
    const change = maintainers.diff(before, info.body.maintainers);
    if (!change) continue;
    maintainerChanges++;
    result.maintainers = change;
    // 12.2.0: an account added and none removed is its own shape: the set grew,
    // and the package that was safe last month can be published by somebody new.
    const grew = maintainers.setDiff(before, info.body.maintainers);
    if (result.verdict === 'ok') {
      result.verdict = 'warn';
      if (grew && grew.grew) {
        result.rule = 'maintainer-set-changed';
        result.reason = maintainers.setReason(grew);
      } else {
        result.rule = 'maintainer-changed';
        result.reason = maintainers.reason(change);
      }
    }
  }
  // 12.9.0: every finding carries where it came from and when. It is attached here,
  // once, after every rule has run, and a finding that still cannot say is an error
  // rather than a line with a blank in it.
  const runAt = new Date().toISOString();
  evidence.attachAll(results, { at: runAt });
  const missingEvidence = evidence.assertAll(results);
  if (missingEvidence.length) {
    return fail('slopwright: a finding has no evidence of where it came from: ' + missingEvidence.slice(0, 3).join('; ') + '\n');
  }

  // The inventory is written before anything is reported, and even when the scan
  // found something: a bill of materials is not a verdict.
  if (flags.sbom) {
    // 9.5.0: two formats, one scan. A format nobody implements is a refusal, not a
    // CycloneDX file with a misleading name.
    const format = flags.sbomFormat || 'cyclonedx';
    if (format !== 'cyclonedx' && format !== 'spdx') {
      return fail('slopwright: --sbom-format ' + format + ' is not a format this tool writes (cyclonedx, spdx)\n');
    }
    try {
      const doc = format === 'spdx'
        ? spdx.build({ root, results, version: VERSION })
        : sbom.build({ root, results, version: VERSION });
      fs.writeFileSync(path.resolve(flags.sbom), JSON.stringify(doc, null, 2) + '\n');
      process.stderr.write('slopwright: wrote ' + flags.sbom + ' (' + results.length + ' ' +
        (format === 'spdx' ? 'package(s), SPDX 2.3' : 'component(s), CycloneDX 1.5') + ')\n');
    } catch (err) {
      return fail('slopwright: could not write the SBOM to ' + flags.sbom + ' (' + (err.code || err.message) + ')\n');
    }
  }
  cache.save();

  // Why a name is here: the top-level dependency that pulled it in, when a lock
  // file can say. A name with no parent is reported as having none, never guessed.
  let graph = null;
  try { graph = parents.build(root); } catch (e) { graph = null; }
  if (graph) {
    for (const result of results) {
      const via = graph.parentsOf(result.name);
      if (via.length) result.parents = via;
    }
  }

  // A silence that lapsed is worth saying out loud on the finding itself.
  for (const result of results) {
    // Only a finding needs the note: on a clean name it would read as noise.
    if (result.verdict !== 'block' && result.verdict !== 'warn') continue;
    const rule = expired.get(result.ecosystem + ':' + result.name);
    if (!rule) continue;
    result.ignoreExpired = { until: rule.until, reason: rule.reason };
    result.reason = result.reason + ' (an ignore for this expired on ' + rule.until +
      (rule.reason ? ': ' + rule.reason : '') + ')';
  }

  // 10.2.0: a name found in prose is advisory. A README and an agent skill file
  // are where a wrong install command spreads, but they are also where people
  // write examples, so the finding is reported and does not gate the build until
  // the project asks it to. `prose: "block"` in the config is that ask.
  const proseMode = (config && config.prose) || 'warn';
  if (proseMode !== 'block') {
    for (const result of results) {
      if (result.verdict !== 'block') continue;
      const occ = result.occurrences || [];
      if (!occ.length || !occ.every((o) => o.source === 'prose')) continue;
      result.verdict = 'warn';
      result.prose = true;
      result.reason = result.reason + ' (documented command, not a manifest)';
    }
  }

  // Per-rule policy: a project can decide that a rule blocks, warns, or is off.
  // A rule that is off is counted and reported, never dropped in silence.
  const policy = config.rules && typeof config.rules === 'object' ? config.rules : null;
  let silenced = 0;
  if (policy) {
    const kept = [];
    for (const result of results) {
      const severity = policy[result.rule];
      if (!severity) { kept.push(result); continue; }
      if (severity === 'off') { silenced++; continue; }
      if (severity === 'warn' && result.verdict === 'block') {
        result.verdict = 'warn';
        result.policy = 'warn';
        result.reason = result.reason + ' (downgraded to warn by policy)';
      } else if (severity === 'block' && result.verdict === 'warn') {
        result.verdict = 'block';
        result.policy = 'block';
        result.reason = result.reason + ' (raised to block by policy)';
      }
      kept.push(result);
    }
    results.length = 0;
    results.push(...kept);
  }

  if (flags.fix || flags.dryRun) {
    // --json makes the plan data instead of a write: a bot can apply it, and a
    // reviewer can read it first. It never changes a file on its own.
    if (flags.json) {
      const plan = planFixes(results, data);
      // 18.0.0: the document a second machine can apply: a version, a checksum over the
      // plan and the tree it was built from, and the state of every file it touches.
      const built = planDoc.build({ root, schemaVersion: SCHEMA_VERSION, version: VERSION, plan });
      const out = {
        ...built,
        dryRun: true,
        refused: (plan.refused || []).map((r) => ({ name: r.name, ecosystem: r.ecosystem, rule: r.rule, fixable: false, why: r.why })),
        summary: {
          changes: plan.length,
          files: new Set(plan.map((c) => c.file)).size,
          refused: (plan.refused || []).length,
          blocked: results.filter((r) => r.verdict === 'block').length
        }
      };
      process.stdout.write(JSON.stringify(out, null, 2) + '\n');
      return results.some((r) => r.verdict === 'block') ? 1 : 0;
    }
    // 17.4.0: --fix --dry-run --diff prints a patch instead of a list. A ref with --fix is
    // a different question, and asking both at once is refused rather than guessed.
    const wantsPatch = Boolean(flags.fix && flags.dryRun && flags.diff === 'HEAD');
    if (flags.fix && flags.diff && flags.diff !== 'HEAD') {
      return fail('slopwright: --diff <ref> narrows the scan; with --fix use --diff on its own for a patch\n');
    }
    const changed = applyFixes(results, { dryRun: flags.dryRun, data, patch: wantsPatch });
    if (changed && !flags.dryRun) return check(rootArg, { ...flags, fix: false, dryRun: false });
    if (flags.dryRun) return results.some((r) => r.verdict === 'block') ? 1 : 0;
  }

  // An import in a test file that is not on the registry is more often a local
  // fixture than a typo, so it warns instead of blocking. It is still reported.
  const isTestFile = (file) => {
    const base = path.basename(file);
    const dir = path.dirname(file).split(path.sep).join('/');
    return /^(test_.*\.py|.*_test\.py|conftest\.py|.*\.(test|spec)\.[cm]?[jt]sx?)$/.test(base) ||
      /(^|\/)(tests?|__tests__|spec)(\/|$)/.test(dir);
  };
  for (const result of results) {
    if (result.verdict !== 'block') continue;
    const occurrences = result.occurrences || [];
    if (!occurrences.length || !occurrences.every((o) => isTestFile(o.file))) continue;
    result.verdict = 'warn';
    result.reason = result.reason + ' (imported only from test files)';
    result.fromTest = true;
  }

  // A baseline is how a project with existing problems adopts the tool: the
  // names in the file are still reported, and no longer fail the build. Anything
  // new still does.
  const key = (r) => r.ecosystem + ':' + r.name;
  let accepted = 0;
  let baselineExpired = 0;
  if (flags.baseline) {
    const file = path.resolve(flags.baseline);
    let doc = { names: [] };
    try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (err) {
      return fail('slopwright: cannot read the baseline at ' + file + ': ' + err.message + '\n');
    }
    // A baseline entry is a name, or a decision with a reason and a date - the
    // same shape an ignore has, because it is the same kind of decision. A
    // malformed entry is refused: a baseline nobody can read silences nothing.
    const entries = new Map();
    const bad = (i, why) => {
      process.stderr.write('slopwright: bad baseline ' + file + ': names[' + i + '] ' + why + '\n');
      return false;
    };
    // 26.9.2: one validator for every command that reads a baseline, so the shape, the missing
    // ecosystem and an ecosystem this tool does not read are refused the same way everywhere.
    const checked = require('./baseline.js').validate(doc, file);
    if (!checked.ok) { recordWhy(checked.why); return fail(checked.error + '\n'); }
    const list = checked.list;
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (typeof entry === 'string') { entries.set(entry, { reason: null, until: null }); continue; }
      entries.set(entry.name, { reason: entry.reason || null, until: entry.until || null });
    }
    for (const result of results) {
      if (result.verdict === 'ok') continue;
      const entry = entries.get(key(result));
      if (!entry) continue;
      // An acceptance is a decision, and a decision can have a date. An expired
      // one stops applying: the finding comes back and says why.
      if (entry.until && entry.until < today) {
        result.baselineExpired = { until: entry.until, reason: entry.reason };
        result.reason = result.reason + ' (a baseline acceptance for this expired on ' + entry.until + ')';
        baselineExpired++;
        continue;
      }
      result.accepted = true;
      accepted++;
    }
  }
  if (flags.saveBaseline) {
    const file = path.resolve(flags.saveBaseline);
    const until = flags.baselineUntil || null;
    if (until && !/^\d{4}-\d{2}-\d{2}$/.test(String(until))) {
      return fail('slopwright: --baseline-until must be a date, YYYY-MM-DD\n');
    }
    const names = results.filter((r) => r.verdict === 'block' || r.verdict === 'warn').map(key).sort();
    const entries = until || flags.baselineReason
      ? names.map((name) => ({ name, reason: flags.baselineReason || null, until }))
      : names;
    const doc = { version: VERSION, saved: today, names: entries };
    fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
    process.stdout.write('  baseline written: ' + file + ' (' + names.length + ' name(s)' +
      (until ? ', lapses on ' + until : '') + ')\n');
  }

  if (flags.record) {
    const file = path.resolve(flags.record);
    const answers = {};
    for (const [key, value] of registries.used) answers[key] = value;
    fs.writeFileSync(file, JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      root,
      recorded: new Date().toISOString(),
      answers
    }, null, 2) + '\n');
    // --json owns stdout, so the note goes to stderr there.
    const note = '  recorded ' + Object.keys(answers).length + ' answer(s) in ' + file + '\n';
    if (flags.json) process.stderr.write(note); else process.stdout.write(note);
  }

  // 10.7.0: a dev dependency that is wrong is a different problem from one that
  // ships, so the kind travels with the finding and the project can decide. The
  // rule that found it stays the rule; this is a policy about where it was found.
  {
    for (const result of results) {
      const kinds = [...new Set((result.occurrences || []).map((o) => o.kind).filter(Boolean))];
      result.kinds = kinds;
      result.dev = Boolean(result.dev) || (kinds.length > 0 && kinds.every((k) => k === 'devDependencies'));
    }
    const devPolicy = config && config.dev;
    if (devPolicy) {
      for (const result of results) {
        if (!result.dev || result.verdict === 'ok' || result.verdict === 'unknown') continue;
        if (devPolicy === 'off') { result.accepted = true; result.verdict = 'ok'; result.reason = result.reason + ' (a dev dependency, ignored by policy)'; continue; }
        if (devPolicy === 'warn' && result.verdict === 'block') {
          result.verdict = 'warn';
          result.policy = 'dev-warn';
          result.reason = result.reason + ' (a dev dependency, so a warning by policy)';
        } else if (devPolicy === 'block' && result.verdict === 'warn') {
          result.verdict = 'block';
          result.policy = 'dev-block';
          result.reason = result.reason + ' (a dev dependency, raised to a block by policy)';
        }
      }
    }
  }

  // 10.8.0: a lock entry with no integrity and no resolved URL was written by
  // hand, or by something that is not the package manager. That is evidence
  // about the lock file and nothing more, and the sentence says so: it never
  // claims the package is malicious, because that is not what was observed.
  {
    for (const result of results) {
      // Only a name whose own answer was clean is judged on its lock entry. An
      // unchecked name stays unchecked, and a blocked one keeps its block.
      if (result.verdict !== 'ok') continue;
      const bare = scan.packages.find((pkg) => pkg.ecosystem === result.ecosystem && pkg.name === result.name && pkg.noIntegrity);
      if (!bare) continue;
      result.verdict = 'warn';
      result.rule = 'missing-integrity';
      result.reason = 'the lock entry has no integrity and no resolved URL: this lock was written by hand, or by something that is not the package manager';
    }
  }

  // 10.4.0: a peer requirement is the one constraint that can make a correct name
  // unusable, and reporting it as a typo sends somebody hunting for a misspelling
  // that is not there. The name is right; the tree does not provide it.
  {
    const hasLock = scan.packages.some((pkg) => (pkg.occurrences || []).some((o) => o.source === 'lock'));
    const provided = new Set(scan.packages.filter((pkg) => !pkg.peer).map((pkg) => pkg.ecosystem + ':' + pkg.name));
    for (const result of results) {
      if (result.verdict === 'block') continue;
      const peer = scan.packages.find((pkg) => pkg.peer && pkg.ecosystem === result.ecosystem && pkg.name === result.name);
      if (!peer) continue;
      // Without a lock there is no evidence about what the tree contains, and a
      // library's own peer list is normally absent from its own checkout.
      if (!hasLock) continue;
      if (provided.has(result.ecosystem + ':' + result.name)) continue;
      result.verdict = 'block';
      result.rule = 'unsatisfiable-peer';
      result.reason = 'required as a peer' + (peer.spec ? ' (' + peer.spec + ')' : '') +
        ', and nothing in the locked tree provides it';
    }
  }

  // 10.3.0: an override that forces a name nothing else in the project asks for
  // is dead weight. It is worth saying out loud, because an override is also the
  // one place a real name can be pinned over a made-up one, and a stale override
  // is a repair somebody meant to make and did not finish. A name that is already
  // blocked keeps the bigger finding: the block is what stops the install.
  {
    const requested = new Set();
    for (const pkg of scan.packages) {
      if (pkg.override) continue;
      requested.add(pkg.ecosystem + ':' + pkg.name);
    }
    for (const result of results) {
      // A name that is blocked keeps the block; a name nobody could check stays
      // unchecked. Only a clean answer is worth demoting to "stale override".
      if (result.verdict !== 'ok') continue;
      const source = scan.packages.find((pkg) => pkg.ecosystem === result.ecosystem && pkg.name === result.name && pkg.override);
      if (!source) continue;
      if (requested.has(result.ecosystem + ':' + result.name)) continue;
      result.verdict = 'warn';
      result.rule = 'dead-override';
      result.reason = 'an override names it, and nothing in this project depends on it';
    }
  }

  // 15.8.0: what an answer cost this time, for the next run's estimate.
  if (registries.liveAnswers > 0) {
    rate.write(ratePath, { liveMs: registries.liveMs, liveAnswers: registries.liveAnswers, previous: learned });
  }

  // 15.3.0: leave the next run something to continue from. A run that judged every
  // name has nothing to resume, so it clears the record rather than leaving one
  // that says work is outstanding when it is not.
  {
    const record = progress.build({ root, results, queue, version: VERSION });
    const neverReached = record.neverReached.length;
    if (record.complete) {
      try { progress.remove(progressPath); }
      catch (err) {
        process.stderr.write('slopwright: could not clear the progress record at ' + progressPath +
          ' (' + (err.code || err.message) + ')\n');
      }
    } else {
      try { progress.write(progressPath, record); }
      catch (err) {
        process.stderr.write('slopwright: could not write the progress record at ' + progressPath +
          ' (' + (err.code || err.message) + '); the next run will start from the beginning\n');
      }
      // The line is for a person reading a report. A machine output on the same
      // stream would be a line its parser cannot read, so it is left out there.
      const human = !flags.json && !flags.jsonFile && !flags.summary && !flags.quiet && !flags.collect &&
        !flags.jsonStream && !flags.format && !flags.html && !flags.sarif && !flags.junit && !flags.junitRules;
      if (human) {
        process.stdout.write('  progress: ' + Object.keys(record.done).length + ' name(s) judged, ' +
          neverReached + ' never reached: run again with --resume to continue\n');
      }
    }
  }

  // 25.6.0: a replay replaces the verdicts here, after every rule that could change one and
  // before the summary counts them, so the counts and the findings cannot disagree. A package
  // the scan never judged still gets a row, because the archive may hold an answer for it.
  if (replayState) {
    for (const pkg of scan.packages) {
      const held = results.some((r) => r.ecosystem === pkg.ecosystem && r.name === pkg.name);
      if (held) continue;
      results.push({ name: pkg.name, ecosystem: pkg.ecosystem, verdict: 'unknown', rule: 'unknown',
        reason: 'not judged in this run', occurrences: pkg.occurrences || [] });
    }
  }
  applyReplay(results);
  // 26.1.0: every finding carries its quotable id before anything prints it.
  for (const result of results) result.id = shortId(result);

  const order = { block: 0, warn: 1, unknown: 2, ok: 3 };
  results.sort((a, b) => order[a.verdict] - order[b.verdict] || a.name.localeCompare(b.name));
  const summary = {
    blocked: results.filter((r) => r.verdict === 'block').length,
    warned: results.filter((r) => r.verdict === 'warn').length,
    ok: results.filter((r) => r.verdict === 'ok').length,
    unknown: results.filter((r) => r.verdict === 'unknown').length,
    scanned: scan.filesScanned,
    notFromRegistry: (scan.notFromRegistry || []).length,
    notFromRegistryKinds: (scan.notFromRegistry || []).reduce((acc, entry) => {
      const kind = entry.why || 'other';
      acc[kind] = (acc[kind] || 0) + 1;
      return acc;
    }, {}),
    networkCalls: registries.networkCalls,
    snapshotHits: registries.snapshotHits,
    snapshotDate: registries.snapshotHits ? snapshot.generated : null,
    // 15.6.0: whose snapshot answered - the one this install carries, or one the
    // run was pointed at with SLOPWRIGHT_SNAPSHOT.
    snapshotSource: snapshot.supplied ? 'supplied' : 'bundled',
    ignored: ignored.length,
    privateScoped: privateNames.length,
    devSkipped: devNames.length,
    ageJudged: results.filter((r) => r.age).length,
    ageUnchecked: results.filter((r) => r.ageUnchecked).length,
    minAgeDays,
    expiredIgnores: expired.size,
    skipped,
    sinceSkipped,
    diffSkipped,
    jobs,
    windows,
    failOnUnknown: unknownMode,
    accepted,
    baselineExpired,
    rangesChecked: results.filter((r) => r.range && r.range.status !== 'unchecked').length,
    rangesUnsatisfiable: results.filter((r) => r.range && r.range.status === 'unsatisfied').length,
    rangesUnchecked: results.filter((r) => r.range && r.range.status === 'unchecked').length,
    silencedByPolicy: silenced,
    provenance: provenanceCounts,
    installScripts: installScript.counts(results),
    signatures: signatures.counts(results),
    maintainerChanges,
    // 15.4.0: the request spacing each host settled on, so a slow scan says which
    // registry was slow and what this run did about it.
    concurrency: registries.limiter.describe(),
    // 15.5.0: how many mirrors are in force, and how many stopped answering.
    mirrors: registries.shardReport(),
    // 15.2.0: the hash of every manifest this scan read, and whether it was read
    // at all. A person who does not believe "unchanged" can check the hash.
    manifests: {
      read: manifestReport.read,
      skipped: manifestReport.skipped,
      files: manifestReport.files.map((row) => ({
        file: path.relative(root, row.file).split(path.sep).join('/') || row.file,
        hash: row.hash,
        state: row.state
      }))
    }
  };

  // An age policy that could not judge a single name is a policy nobody applied,
  // and a policy nobody applied is not a pass.
  const ageBlind = minAgeDays > 0 && results.length > 0 && results.every((r) => r.ageUnchecked);
  if (ageBlind) {
    process.stderr.write('slopwright: the age policy could not judge any name: no publish dates in the answers\n');
  }

  // The run's own record. The delta is against the last entry, and a history file
  // nobody can read stops the run rather than being quietly replaced.
  let historyReport = null;
  if (flags.history) {
    const prior = history.read(flags.history);
    if (prior.error) {
      return fail('slopwright: ' + prior.error + '\n');
    }
    const previous = prior.entries.length ? prior.entries[prior.entries.length - 1] : null;
    // The names of the findings, so a later run can tell a new one from a known one.
    // Bounded: a history file is a small file, not a second report.
    const findingNames = results
      .filter((r) => (r.verdict === 'block' || r.verdict === 'warn') && !r.accepted)
      .map((r) => r.ecosystem + ':' + r.name)
      .sort();
    const FINDING_CAP = 500;
    const entry = {
      at: new Date().toISOString(),
      version: VERSION,
      runId: runRecord.findingsId(results),
      root,
      counts: { blocked: summary.blocked, warned: summary.warned, ok: summary.ok, unknown: summary.unknown },
      findings: findingNames.slice(0, FINDING_CAP),
      findingsTruncated: findingNames.length > FINDING_CAP
    };
    historyReport = {
      file: path.resolve(flags.history),
      entry,
      previous,
      delta: previous ? history.delta(previous, entry) : null,
      sentence: previous ? history.describe(history.delta(previous, entry)) : 'first recorded run'
    };
    try {
      history.append(flags.history, entry);
    } catch (err) {
      return fail('slopwright: could not write the history to ' + flags.history + ' (' + (err.code || err.message) + ')\n');
    }
    if (!flags.json && !flags.summary && !flags.quiet) process.stdout.write('  ' + historyReport.sentence + '\n\n');
  }
  if (flags.collect) {
    return { root, results, summary, filesScanned: scan.filesScanned, ignored, skipped, cfg, exitCode: (
      summary.blocked > 0 || (failOn === 'warn' && summary.warned > 0) ||
        (unknownMode === 'fail' && summary.unknown > 0) ? 1
        : (ageBlind || (unknownMode === 'error' && summary.unknown > 0) ? 2 : 0)) };
  }

  // 26.5.0: owner routing. A finding belongs to the owner of the file that asked for the
  // name, so a large repository can hand each finding to the team that has to fix it. The
  // assignment is a fact about this tree, not a verdict, so it never moves a count.
  const routingRules = require('./grouping.js').readCodeowners(root);
  if (routingRules) {
    for (const r of results) {
      r.owners = require('./grouping.js').ownersOf(r, routingRules, root) || ['unowned'];
    }
    summary.owners = ownerRollup(results);
  }

  if (flags.format === 'vscode') {
    // Nothing else on stdout: an editor reads this stream, and a stray table line would
    // arrive as a finding with a nonsense path.
    process.stdout.write(renderVscode({ results, root }));
  } else if (flags.format === 'lsp') {
    // 17.5.0: the same findings as language-server diagnostics, for a thin client.
    process.stdout.write(renderLsp({ results, root }));
  } else if (flags.format === 'bitbucket') {
    // 14.3.0: the report and its annotations, as files a pipeline step uploads. More
    // annotations than one request accepts becomes more than one file, and the count is
    // said out loud rather than truncated.
    const built = bitbucket.build(results, { root, version: VERSION });
    const out = flags.out ? path.resolve(flags.out) : path.join(root, 'slopwright-bitbucket.json');
    fs.writeFileSync(out, JSON.stringify(built.report, null, 2) + '\n');
    let written = 1;
    for (let i = 1; i < built.pages.length; i++) {
      const page = out.replace(/\.json$/, '') + '.annotations-' + (i + 1) + '.json';
      fs.writeFileSync(page, JSON.stringify({ annotations: built.pages[i] }, null, 2) + '\n');
      written++;
    }
    process.stderr.write('slopwright: wrote ' + out + (written > 1
      ? ' and ' + (written - 1) + ' more file(s): ' + built.annotations.length + ' annotation(s), ' +
        bitbucket.ANNOTATIONS_PER_REQUEST + ' per request'
      : '') + '\n');
  } else if (flags.format === 'azure') {
    // 14.2.0: logging commands for the job log, and the summary the build page shows.
    for (const line of azure.buildLogging(results, { root })) process.stdout.write(line + '\n');
    if (flags.azureSummary !== null && flags.azureSummary !== undefined) {
      const file = path.resolve(flags.azureSummary || 'slopwright-azure-summary.md');
      fs.writeFileSync(file, azure.buildSummary(results, { root }) + '\n');
      process.stderr.write('slopwright: wrote ' + file + '\n');
    }
  } else if (flags.format === 'gitlab') {
    // 14.1.0: the report GitLab reads, and nothing else on stdout. The fingerprint is
    // derived from the finding, so a rerun of the same tree is byte for byte the same.
    process.stdout.write(JSON.stringify(gitlab.build(results, { root, version: VERSION }), null, 2) + '\n');
  } else if (flags.jsonStream) {
    // 15.1.0: one document per package, written as each is judged, so the whole report
    // is never assembled as a single string. The header and the summary are the same
    // shape the one-document output carries, so a reader can treat the stream as that
    // document in pieces.
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION, version: VERSION, root, stream: true,
      run: runRecord.record({ root, version: VERSION, results })
    }) + '\n');
    for (const result of results) {
      process.stdout.write(JSON.stringify(packageRecord(result, root)) + '\n');
    }
    process.stdout.write(JSON.stringify({ summary }) + '\n');
  } else if (flags.summary) {
    process.stdout.write(renderMarkdown({ results, summary }));
  } else if (flags.json) {
    const out = {
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      root,
      // 9.0.0: which run this is, derived from the findings rather than the clock.
      run: runRecord.record({ root, version: VERSION, results }),
      filesScanned: scan.filesScanned,
      changed,
      diff: diffInfo,
      config: cfg.path,
      policyFile: cfg.policyPath || null,
      // What this run actually talked to, and where a credential came from - never the
      // credential itself. A report has to be safe to attach to an issue.
      registries: registries.describe(),
      // 9.8.0: how many answers came live, from the cache, from the snapshot, or not at all.
      provenance: registries.provenance(),
      // 18.6.0: whose clock each time in this report came from. A published date is the
      // registry's; a fetch time is this machine's; they are never the same fact.
      timeOrigins: timeOrigin.forReport(),
      // 20.0.0: `sbom` was removed, as 19.3.0 said it would be. The run manifest records
      // every file a run wrote, with its hash, which is what the field was saying.
      history: historyReport,
      fix: {
        name: ['npm', 'pypi', 'rubygems', 'packagist', 'maven', 'nuget'],
        range: ['npm', 'pypi', 'cargo', 'rubygems', 'packagist']
      },
      ignored,
      skipped,
      // 22.1.0: the specs this run did not read, and why. A spec that names a tarball, a
      // folder or a git ref is not a registry range, and dropping it without a trace is the
      // same silence an unread range used to be.
      skippedPackages: (scan.notFromRegistry || []).slice(0, 500).map((entry) => ({
        name: entry.name,
        file: path.relative(root, entry.file).split(path.sep).join('/') || entry.file,
        line: entry.line || null,
        why: entry.why || 'not from a public registry'
      })),
      // 22.3.0: the runtime floors the tree declares, the date each one went out of
      // support, and the page that date came from. An unknown branch is said to be
      // unknown rather than left out, so a reader can see the question was asked.
      runtimes: runtimeFloorsFound,
      // 25.6.0: a replay replaces every answer with the one the archive held on that date. The
      // verdict is fact-level and says so: the archive keeps facts, not bodies, and a replay
      // that invented the difference would be worse than none.
      replay: replayInfo(),
      // 25.2.0: what changed at the registry between the first and last answer the archive
      // holds for each name. Derived from the archive, never from a fresh fetch.
      registryChanges: registryChanges(),
      // 25.3.0: the revoked names, on their own, so a consumer does not have to filter.
      revocations: revocations(),
      // 24.5.0: a registry that refused enough names to be down, said once, with the
      // endpoint, the date and how many names were not checked.
      outages: registries.outagesReport(),
      // 24.6.0: what the throttle cost, when it cost anything.
      throttle: registries.throttleReport(),
      summary,
      packages: results.map((r) => packageRecord(r, root))
    };
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
  } else {
    const colour = flags.color !== null ? flags.color : (!flags.ci && process.stdout.isTTY && !process.env.NO_COLOR);
    // 22.9.0: --ledger prints the table instead of the findings. It is a view, not a second
    // document: --json already carries every column, and asking for both is refused below.
    if (flags.ledger) {
      if (flags.json) return fail('slopwright: --ledger is a table for a person; --json already carries every column\n');
      process.stdout.write(ledgerTable(results, root));
      return results.some((r) => r.verdict === 'block') ? 1 : 0;
    }
    // 20.4.0: an image reference is not a package, so it is not judged and it is not in the
    // document - it is said out loud, where a person reading the run can see what the build
    // pins that this tool did not check.
    // 20.9.0: what the run read and what it did not. A clean verdict over a tree whose
    // notebook was skipped is a false comfort, and the ledger is the sentence that says so.
    const ledger = scan.coverage || [];
    if (ledger.length) {
      const read = ledger.filter((row) => row.read).map((row) => row.kind + ' ' + row.read).join(', ');
      const skipped = ledger.filter((row) => row.skipped);
      process.stdout.write('  read: ' + (read || 'nothing') + '\n');
      if (skipped.length) {
        process.stdout.write('  skipped: ' + skipped.map((row) => row.kind + ' ' + row.skipped).join(', ') +
          ' (markdown is read only with --include-docs)\n');
      }
      process.stdout.write('\n');
    }
    // 22.3.0: a runtime floor past its date, said where a person reading the run can see it.
    const pastEol = runtimeFloorsFound.filter((row) => row.status === 'end-of-life');
    if (pastEol.length) {
      process.stdout.write('  runtime end of life:\n');
      for (const row of pastEol) process.stdout.write('    ' + row.sentence + ' [' + row.file + ']\n');
      process.stdout.write('\n');
    }
    // 22.8.0: the same package at several versions in one tree, and which file asked for each.
    // A fact, not a verdict - the sentence names all of them and judges none.
    const drifted = results.map((r) => packageRecord(r, root)).filter((p) => p.drift);
    if (drifted.length) {
      process.stdout.write('  drift:\n');
      for (const p of drifted.slice(0, 10)) {
        process.stdout.write('    ' + p.name + ': ' + p.drift.count + ' versions - ' +
          p.drift.versions.map((v) => v.version + ' (' + v.file + ')').join(', ') + '\n');
      }
      if (drifted.length > 10) process.stdout.write('    and ' + (drifted.length - 10) + ' more\n');
      process.stdout.write('\n');
    }
    const images = scan.images || [];
    if (images.length) {
      const shown = images.slice(0, 5).map((image) => image.name).join(', ');
      process.stdout.write('  ' + images.length + ' image reference(s), not checked as packages: ' + shown +
        (images.length > 5 ? ', and ' + (images.length - 5) + ' more' : '') + '\n\n');
    }
    // 25.6.0: a replay says so first, because every verdict below it is as of a date.
    if (replayState) {
      process.stdout.write('  replay: answers as of ' + replayState.asOf + ' from ' + replayState.file +
        ' (' + replayState.rows.size + ' name(s) held, fact-level verdicts)\n\n');
    }
    // 25.2.0: what the registry changed since this archive's first answer, said before the
    // findings because it is the thing a maintainer cannot see anywhere else.
    if (flags.registryChanges) {
      // 25.3.0: a revocation comes first, above everything: it is the one change where a name
      // that was clean yesterday is the reason to stop.
      const revoked = revocations();
      if (revoked.length) {
        process.stdout.write('  revoked since the first recorded answer:\n');
        for (const row of revoked.slice(0, 20)) {
          process.stdout.write('    ' + row.name + '  ' + (row.kind === 'gone' ? 'no longer on the registry' : 'held by the registry') + '\n');
        }
        process.stdout.write('\n');
      }
      const moved = registryChanges();
      process.stdout.write('  registry changes: ' + (moved.length ? moved.length + ' name(s)' : 'nothing since the first recorded answer') + '\n');
      for (const row of moved.slice(0, 20)) {
        process.stdout.write('    ' + row.name + '  ' + row.changes.map((c) => {
          if (c.kind === 'published') return 'published ' + c.to + ' (was ' + c.from + ')';
          if (c.kind === 'yanked') return 'versions fell from ' + c.from + ' to ' + c.to;
          if (c.kind === 'maintainer-added') return 'maintainer added: ' + c.names.join(', ');
          if (c.kind === 'maintainer-removed') return 'maintainer removed: ' + c.names.join(', ');
          if (c.kind === 'deprecated') return 'deprecated';
          return c.kind;
        }).join('; ') + '\n');
      }
      if (moved.length > 20) process.stdout.write('    and ' + (moved.length - 20) + ' more\n');
      process.stdout.write('\n');
    }
    printReport({ root, results, summary, colour, configPath: cfg.path, changed, provenance: registries.provenance(), manifests: summary.manifests, outages: registries.outagesReport(), throttle: registries.throttleReport(), answerAges: registries.answerAges(), groupBy, codeowners });
  }

  // 25.4.0: the archive is compacted only when asked, and it says what it kept and dropped.
  if (flags.compactAnswers && registries.answers) {
    const result = registries.answers.compact();
    const note = '  answers archive: ' + result.rows + ' answer(s) kept, ' + result.dropped +
      ' dropped, ' + result.before + ' -> ' + result.after + ' bytes\n';
    if (flags.json) process.stderr.write(note); else process.stdout.write(note);
  }

  if (flags.sarif !== null && flags.sarif !== undefined) {
    const file = path.resolve(flags.sarif || 'slopwright.sarif');
    // 14.6.0: the baseline the state is measured against, read the same way the scan
    // reads a baseline, so the two cannot disagree about what has been accepted.
    let sarifBaseline = null;
    if (flags.sarifBaseline) {
      let doc = null;
      try { doc = JSON.parse(fs.readFileSync(path.resolve(flags.sarifBaseline), 'utf8')); }
      catch (err) {
        return fail('slopwright: cannot read the SARIF baseline at ' + flags.sarifBaseline + ': ' + (err.code || err.message) + '\n');
      }
      const parsed = require('./policy.js').parseBaseline(doc, flags.sarifBaseline);
      if (parsed.error) {
        return fail('slopwright: ' + parsed.error + '\n');
      }
      sarifBaseline = new Set([...parsed.entries.values()].map((entry) => entry.name));
    }
    const doc = buildSarif({ results, version: VERSION, baseline: sarifBaseline });
    fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
    process.stdout.write('  wrote ' + file + ' (' + doc.runs[0].results.length + ' finding(s))\n');
  }

  if (flags.junit !== null && flags.junit !== undefined) {
    const file = path.resolve(flags.junit || 'slopwright-junit.xml');
    const doc = buildJunit({ sections: [{ root, results, filesScanned: scan.filesScanned }], version: VERSION });
    fs.writeFileSync(file, doc);
    process.stdout.write('  wrote ' + file + ' (' + (doc.match(/<testcase /g) || []).length + ' test case(s))\n');
  }
  if (flags.junitRules !== null && flags.junitRules !== undefined) {
    // 14.5.0: the same run, seen as rules rather than files.
    const file = path.resolve(flags.junitRules || 'slopwright-rules.xml');
    const doc = buildRuleJunit({ sections: [{ root, results, filesScanned: scan.filesScanned }], version: VERSION, catalogue: ruleCatalogue() });
    fs.writeFileSync(file, doc);
    process.stdout.write('  wrote ' + file + ' (' + (doc.match(/<testcase /g) || []).length + ' rule case(s))\n');
  }

  // The job summary goes to $GITHUB_STEP_SUMMARY unless a file is named. A flag
  // that asked for a summary and found nowhere to put it is a failure, not a
  // quiet no-op: the CI would show nothing and look clean.
  if (flags.githubSummary !== null && flags.githubSummary !== undefined) {
    const target = flags.githubSummary === 'env' ? process.env.GITHUB_STEP_SUMMARY : flags.githubSummary;
    if (!target) {
      return fail('slopwright: --github-summary needs GITHUB_STEP_SUMMARY to be set, or a file name\n');
    }
    const file = path.resolve(target);
    fs.appendFileSync(file, renderJobSummary({ results, summary, root, version: VERSION }));
    process.stdout.write('  wrote the job summary to ' + file + '\n');
  }

  if (flags.html) {
    const file = path.resolve(flags.html);
    fs.writeFileSync(file, renderHtml({ root, results, summary, version: VERSION, configPath: cfg.path }));
    process.stdout.write('  wrote ' + file + '\n');
  }

  if (flags.jsonFile) {
    const file = path.resolve(flags.jsonFile);
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, root, summary, ignored, skipped,
      timeOrigins: timeOrigin.forReport(),
      packages: results.map((r) => ({ name: r.name, ecosystem: r.ecosystem, verdict: r.verdict,
        rule: r.rule, reason: r.reason, accepted: Boolean(r.accepted), policy: r.policy || null,
        parents: r.parents || [], range: r.range ? { spec: r.range.spec, status: r.range.status, satisfiedBy: r.range.satisfiedBy || null } : undefined,
        evidence: evidenceFor(r),
        occurrences: (r.occurrences || []).map((o) => ({ file: path.relative(root, o.file) || path.basename(o.file),
          line: o.line, cell: o.cell || undefined, source: o.source })) })) }, null, 2) + '\n');
  }

  // 18.3.0: what this run wrote, with a hash each, so a report can be checked against
  // the run that made it. The list is built from the flags that asked for a file rather
  // than from what happened to be on disk: a file the run did not write is not an artifact
  // of the run, and a file the run asked for and did not get is recorded as not written.
  if (flags.manifest) {
    const named = [
      ['json', flags.jsonFile],
      ['sarif', flags.sarif],
      ['junit', flags.junit],
      ['junit-rules', flags.junitRules],
      ['html', flags.html],
      ['sbom', flags.sbom],
      ['azure-summary', flags.azureSummary === undefined ? null : (flags.azureSummary || 'slopwright-azure-summary.md')],
      ['github-summary', flags.githubSummary === undefined || flags.githubSummary === 'env' ? null : flags.githubSummary]
    ].filter((pair) => pair[1]).map((pair) => ({ kind: pair[0], file: path.resolve(pair[1]) }));
    const inputs = {
      root,
      config: cfg.path ? path.relative(root, cfg.path).split(path.sep).join('/') || cfg.path : null,
      rules: ruleCatalogue().map((rule) => rule.id),
      snapshot: { date: summary.snapshotDate, source: summary.snapshotSource },
      history: flags.history ? path.resolve(flags.history) : null,
      counts: { blocked: summary.blocked, warned: summary.warned, ok: summary.ok, unknown: summary.unknown }
    };
    const doc = runManifest.build(flags.manifest, { root, version: VERSION, runId: runRecord.findingsId(results),
      artifacts: named, inputs });
    const wrote = runManifest.write(flags.manifest, doc);
    if (!flags.json && !flags.jsonStream && !flags.summary && !flags.quiet) {
      process.stdout.write('  wrote the run manifest to ' + wrote + ' (' + doc.artifacts.length + ' file(s)' +
        (doc.notWritten.length ? ', ' + doc.notWritten.length + ' not written' : '') + ')\n');
    }
  }

  // 10.0.1: annotations are a second output. Under GitHub Actions they are turned on for
  // free, which was fine until --format vscode existed: a compiler line and an ::error
  // annotation are both "one line per finding", and printing both broke the promise the
  // format makes. A machine format gets the format alone.
  // 16.0.1: a machine format owns stdout. An annotation is a line, and a line on
  // stdout is a line the caller's parser has to read: `--json` and `--json-stream`
  // were missing from this list, so under GitHub Actions every JSON report carried
  // `::error file=...` lines that are not JSON. The annotations still go to the log,
  // on stderr, because a person watching CI still wants them.
  const machineOutput = flags.json || flags.jsonStream || flags.summary ||
    flags.format === 'vscode' || flags.format === 'lsp' || flags.format === 'gitlab' ||
    flags.format === 'azure' || flags.format === 'bitbucket';
  const wantAnnotations = flags.annotations === true ||
    (flags.annotations === null && process.env.GITHUB_ACTIONS === 'true');
  if (wantAnnotations) {
    const annotationStream = machineOutput ? process.stderr : process.stdout;
    for (const line of buildAnnotations(results)) annotationStream.write(line + '\n');
  }
  // 21.0.0: a kind of file that holds names and was not read is a hole in the answer. A
  // clean verdict over a tree whose README was skipped is the false comfort this flag exists
  // to refuse: the run says what it did not look at, and exits 2 rather than 0.
  if (flags.strictCoverage) {
    const skipped = (scan.coverage || []).filter((row) => row.skipped);
    if (skipped.length) {
      const sentence = 'coverage is not complete: ' + skipped.map((row) => row.kind + ' ' + row.skipped).join(', ') +
        ' not read (markdown needs --include-docs)';
      process.stderr.write('slopwright: ' + sentence + '\n');
      recordWhy(sentence);
      return 2;
    }
  }

  const counted = results.filter((r) => !r.accepted);
  const blocked = counted.filter((r) => r.verdict === 'block').length;
  const warned = counted.filter((r) => r.verdict === 'warn').length;
  if (failOn === 'warn' && blocked + warned > 0) return 1;
  if (blocked > 0) return 1;
  // A name nobody could verify: the CI chose what that means, and the default is
  // that the scan is incomplete rather than clean.
  if (unknownMode === 'fail' && summary.unknown > 0) return 1;
  if (unknownMode === 'error' && summary.unknown > 0) {
    recordWhy(summary.unknown + ' name(s) could not be checked, and this run is set to exit 2 on that');
    return 2;
  }
  if (ageBlind) {
    recordWhy('a release age could not be read, and a run that cannot see age does not claim a pass');
    return 2;
  }
  return 0;
}

// Rewrites the recorded lines in place. Only names with a suggestion are touched.
// Every change the fixer would make, worked out before anything is written.
// --dry-run prints this list and stops there.
// Every verdict says what it was built from, so a reader can tell "checked and
// clean" from "nothing was asked".
// 23.0.0: the ledger as a document. Every column is a fact the check already has; this gives
// them a shape a consumer can read, so an upgrade review can be generated rather than read off
// a terminal. The rows are the same rows `--ledger` prints, from the same facts.
function versionsRow(r, root) {
  const body = r.info && r.info.status === 200 ? r.info.body : null;
  const published = (r.age && r.age.published) || (body && body.latestPublished) || null;
  const versions = [...new Set((r.occurrences || []).map((o) => o.version).filter(Boolean))];
  const flags = [];
  if (r.dev) flags.push('dev');
  if (versions.length > 1) flags.push('drift(' + versions.length + ')');
  if (r.verdict !== 'ok' && r.rule) flags.push(r.rule);
  if (r.suggestion && r.suggestion.version) flags.push('try ' + r.suggestion.version);
  return {
    name: r.name,
    ecosystem: r.ecosystem,
    asked: (r.range && r.range.spec) || r.version || null,
    resolved: r.version || (body && body.latest) || null,
    published: published ? String(published).slice(0, 10) : null,
    flags,
    rule: r.rule || null,
    verdict: r.verdict || null
  };
}

// 23.1.0: the fleet file, read and printed. A list of roots in a shell script is a list nobody
// can review; this is the same list in a file that can be read, with the policy each root runs
// under named beside it. The scan itself is the next version's work.
async function fleetCommand(args, flags) {
  const file = (args || []).find((a) => a && !a.startsWith('-')) || fleet.NAME;
  const found = fleet.read(file);
  if (!found.ok) return fail('slopwright: ' + found.reason + '\n');
  // 23.2.0: one process scans every root, keeps the results apart, and answers the question the
  // organisation actually has - are we clean, and where are we not. The merged verdict is the
  // worst root's: a fleet is not cleaner than its dirtiest repository.
  if (flags.scan) {
    // 23.4.0: a shared baseline. Every entry names the root it was accepted in, because two
    // roots that share a name do not share a reason - a baseline that blurs them accepts the
    // wrong thing in the wrong place.
    let fleetBaseline = null;
    if (flags.baseline) {
      const file = path.resolve(flags.baseline);
      let doc;
      try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); }
      catch (err) {
        return fail('slopwright: cannot read the fleet baseline at ' + file + ': ' + err.message + '\n');
      }
      const list = Array.isArray(doc.entries) ? doc.entries : null;
      if (!list) return fail('slopwright: bad fleet baseline ' + file + ': "entries" must be a list\n');
      const byRoot = new Map();
      for (const [index, entry] of list.entries()) {
        if (!entry || typeof entry !== 'object' || typeof entry.root !== 'string' || !entry.root ||
          typeof entry.name !== 'string' || !entry.name) {
          return fail('slopwright: bad fleet baseline ' + file + ': entries[' + index +
            '] needs a "root" and a "name"\n');
        }
        if (entry.until !== undefined && entry.until !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(entry.until))) {
          return fail('slopwright: bad fleet baseline ' + file + ': entries[' + index +
            '] has an "until" that is not a date\n');
        }
        if (!byRoot.has(entry.root)) byRoot.set(entry.root, []);
        byRoot.get(entry.root).push({ name: entry.name, reason: entry.reason || null, until: entry.until || null });
      }
      fleetBaseline = byRoot;
      // An entry for a root the fleet does not name is reported rather than silently ignored:
      // it is either a typo or a root that has left the fleet, and both are worth a line.
      for (const label of byRoot.keys()) {
        if (!found.roots.some((r) => r.label === label)) {
          process.stderr.write('slopwright: the fleet baseline accepts names in ' + label +
            ', which this fleet does not name\n');
        }
      }
    }
    const perRoot = [];
    for (const root of found.roots) {
      if (!root.exists) {
        perRoot.push({ path: root.label, verdict: 'missing', counts: null, results: [] });
        continue;
      }
      // Only this root's entries go to this root's scan, so a name accepted in one root still
      // blocks in another.
      let baselineFile = flags.baseline || null;
      if (fleetBaseline) {
        const mine = fleetBaseline.get(root.label) || [];
        if (mine.length) {
          baselineFile = path.join(os.tmpdir(), 'slopwright-fleet-baseline-' + process.pid + '-' +
            Math.random().toString(36).slice(2) + '.json');
          fs.writeFileSync(baselineFile, JSON.stringify({ names: mine }, null, 2));
        } else baselineFile = null;
      }
      // 23.6.0: this root's own budget and name cap, if it names them. A shared one would let
      // one huge root starve the rest.
      const got = await check(root.path, { ...flags, scan: false, collect: true, quiet: true, json: false,
        baseline: baselineFile, saveBaseline: null,
        timeout: root.budget || flags.timeout, maxNames: root.maxNames || flags.maxNames,
        policyFile: root.ownPolicy ? root.policy : (flags.policyFile || null) });
      if (fleetBaseline && baselineFile && baselineFile !== flags.baseline) {
        try { fs.unlinkSync(baselineFile); } catch (e) { /* a leftover temp file is not a failure */ }
      }
      // 23.6.0: a root whose own budget or name cap refused the scan is reported as not
      // reached, not as clean. Silence from a root that never ran is the worst reading.
      if (!got || !got.results) {
        perRoot.push({ path: root.label, verdict: 'unknown',
          counts: { block: 0, warn: 0, ok: 0, unknown: 0 }, results: [],
          budget: root.budget || null, maxNames: root.maxNames || null,
          note: 'the scan did not run: its own budget or name cap refused it' });
        continue;
      }
      const results = (got && got.results) || [];
      const counts = { block: 0, warn: 0, ok: 0, unknown: 0 };
      for (const r of results) counts[r.verdict === 'block' ? 'block' : r.verdict === 'warn' ? 'warn'
        : r.verdict === 'ok' ? 'ok' : 'unknown']++;
      perRoot.push({ path: root.label, verdict: counts.block ? 'block' : counts.warn ? 'warn'
        : counts.unknown ? 'unknown' : 'ok', counts, results,
        budget: root.budget || null, maxNames: root.maxNames || null });
    }
    // The merged verdict is the worst root's, and "unknown" outranks "ok": a root nobody could
    // check is not a clean root.
    // 23.5.0: a name used in several roots is one line, not three. A fleet report that lists one
    // name once per root triples the work of reading it, and the verdict is the worst of them:
    // a name that is blocked anywhere is not clean.
    const shared = new Map();
    for (const r of perRoot) {
      for (const result of r.results || []) {
        const key = result.ecosystem + ':' + result.name;
        if (!shared.has(key)) shared.set(key, { name: result.name, ecosystem: result.ecosystem, roots: [] });
        shared.get(key).roots.push({ root: r.path, verdict: result.verdict, rule: result.rule || null,
          reason: result.reason || null });
      }
    }
    const across = [...shared.values()].filter((row) => row.roots.length > 1).map((row) => {
      const rank = { block: 3, warn: 2, unknown: 1, ok: 0 };
      const worstOf = row.roots.reduce((a, b) => (rank[b.verdict] || 0) > (rank[a.verdict] || 0) ? b : a, row.roots[0]);
      return { ...row, verdict: worstOf.verdict, rule: worstOf.rule, reason: worstOf.reason };
    }).sort((a, b) => (b.verdict === 'block') - (a.verdict === 'block') || a.name.localeCompare(b.name));
    // 23.8.0: one monitor state per root and one digest. A monitor per repository is forty jobs
    // and forty emails; this is one run that says which roots have something new and stays
    // quiet when none of them do.
    let digest = null;
    if (flags.monitor) {
      const stateDir = path.resolve(path.join(path.dirname(found.file), '.slopwright-fleet-state'));
      const at = new Date().toISOString();
      digest = [];
      for (const r of perRoot) {
        if (!r.counts) {
          digest.push({ path: r.path, fresh: [], resolved: [], note: r.note || 'the root could not be scanned' });
          continue;
        }
        const slug = r.path.replace(/[^a-zA-Z0-9._-]+/g, '-');
        const file = path.join(stateDir, slug + '.json');
        const read = monitorState.read(file);
        if (read.error) return fail('slopwright: ' + read.error + '\n');
        const findings = (r.results || []).filter((x) => x.verdict !== 'ok')
          .map((x) => ({ id: x.ecosystem + ':' + x.name, verdict: x.verdict, rule: x.rule || null, reason: x.reason || null }));
        const compared = monitorState.compare(read.state, findings, at);
        monitorState.write(file, compared.next);
        digest.push({ path: r.path, fresh: compared.fresh, resolved: compared.resolved, first: read.fresh });
      }
      const anyNew = digest.some((d) => d.fresh.length);
      if (flags.json) {
        process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION,
          file: found.file, verdict: worst, quiet: !anyNew,
          roots: digest.map((d) => ({ path: d.path, new: d.fresh.length, resolved: d.resolved.length,
            findings: d.fresh.map((f) => ({ id: f.id, verdict: f.verdict, rule: f.rule })) })) }, null, 2) + '\n');
      } else if (anyNew) {
        const lines = ['slopwright  fleet digest', ''];
        for (const d of digest) {
          if (!d.fresh.length) continue;
          lines.push('  ' + d.path + '  ' + d.fresh.length + ' new');
          for (const f of d.fresh.slice(0, 5)) lines.push('      ' + f.verdict.padEnd(6) + f.id + '  ' + (f.rule || ''));
          if (d.fresh.length > 5) lines.push('      and ' + (d.fresh.length - 5) + ' more');
        }
        const quiet = digest.filter((d) => !d.fresh.length).map((d) => d.path);
        if (quiet.length) lines.push('', '  nothing new in ' + quiet.join(', '));
        process.stdout.write(lines.join('\n') + '\n');
      }
      // Quiet means quiet: nothing is printed, and the run passes.
      return anyNew ? 1 : 0;
    }
    if (flags.saveBaseline) {
      const file = path.resolve(typeof flags.saveBaseline === 'string' ? flags.saveBaseline : 'slopwright-fleet-baseline.json');
      const unreadable = perRoot.filter((r) => !r.counts);
      if (unreadable.length) {
        return fail('slopwright: cannot save a fleet baseline while ' +
          unreadable.map((r) => r.path).join(', ') + ' could not be scanned\n');
      }
      const until = flags.baselineUntil || null;
      if (until && !/^\d{4}-\d{2}-\d{2}$/.test(String(until))) {
        return fail('slopwright: --baseline-until must be a date, YYYY-MM-DD\n');
      }
      const entries = [];
      for (const r of perRoot) {
        for (const result of r.results) {
          if (result.verdict !== 'block' && result.verdict !== 'warn') continue;
          entries.push({ root: r.path, name: result.ecosystem + ':' + result.name,
            reason: flags.baselineReason || null, until });
        }
      }
      entries.sort((a, b) => a.root.localeCompare(b.root) || a.name.localeCompare(b.name));
      fs.writeFileSync(file, JSON.stringify({ version: VERSION,
        saved: new Date().toISOString().slice(0, 10), entries }, null, 2) + '\n');
      process.stdout.write('  fleet baseline written: ' + file + ' (' + entries.length + ' entr(y/ies)' +
        (until ? ', lapses on ' + until : '') + ')\n');
    }
    const worst = perRoot.some((r) => r.verdict === 'block' || r.verdict === 'missing') ? 'block'
      : perRoot.some((r) => r.verdict === 'warn') ? 'warn'
        : perRoot.some((r) => r.verdict === 'unknown') ? 'unknown' : 'ok';
    // 23.9.0: the index. Every root, its verdict and the day it was checked, in a file that can
    // be committed - the estate read without a server or a dashboard. Regenerating it from the
    // same run produces the same file, which is what makes it reviewable in a diff.
    if (flags.index) {
      const file = path.resolve(typeof flags.index === 'string' ? flags.index : 'slopwright-fleet-index.json');
      const generated = new Date().toISOString();
      const doc = {
        version: VERSION,
        generated,
        fleet: found.file,
        verdict: worst,
        roots: perRoot.map((r) => ({
          path: r.path,
          verdict: r.verdict,
          checkedAt: generated,
          counts: r.counts || null,
          ...(r.note ? { note: r.note } : {})
        }))
      };
      fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
      process.stdout.write('  fleet index written: ' + file + ' (' + doc.roots.length + ' root(s))\n');
    }
    if (flags.html) {
      // 23.3.0: one page, two levels - the fleet's answer at the top, a section per root below.
      const out = path.resolve(typeof flags.html === 'string' && flags.html !== true ? flags.html : 'slopwright-fleet.html');
      fs.writeFileSync(out, require('./html.js').renderFleetHtml({ file: found.file, version: VERSION,
        verdict: worst, roots: perRoot }));
      process.stdout.write('wrote ' + out + '\n');
      return worst === 'ok' || worst === 'warn' ? 0 : worst === 'block' ? 1 : 2;
    }
    if (flags.json) {
      process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION,
        file: found.file, verdict: worst,
        roots: perRoot.map((r) => ({ path: r.path, verdict: r.verdict, counts: r.counts })),
        // 23.5.0: the names more than one root asks for, once each, with every location.
        shared: across.map((row) => ({ ecosystem: row.ecosystem, name: row.name, verdict: row.verdict,
          rule: row.rule, roots: row.roots.map((x) => ({ path: x.root, verdict: x.verdict })) })) }, null, 2) + '\n');
    } else {
      const lines = ['slopwright  fleet  ' + worst.toUpperCase(), ''];
      for (const r of perRoot) {
        const counts = r.counts
          ? r.counts.block + ' blocked  ·  ' + r.counts.warn + ' warned  ·  ' + r.counts.ok + ' ok  ·  ' + r.counts.unknown + ' unchecked' +
            (r.counts.unknown ? ' (not reached in this root)' : '')
          : 'the root is not there';
        lines.push('  ' + r.path.padEnd(28) + r.verdict.padEnd(8) + counts);
        if (r.note) lines.push('      ' + r.note);
        const blocked = r.results.filter((x) => x.verdict !== 'ok').slice(0, 5);
        for (const b of blocked) lines.push('      ' + b.verdict.padEnd(8) + b.name + '  ' + (b.rule || ''));
      }
      if (across.length) {
        lines.push('');
        lines.push('  across the fleet:');
        for (const row of across.slice(0, 20)) {
          lines.push('    ' + row.verdict.padEnd(8) + row.ecosystem + ':' + row.name + '  ' +
            row.roots.map((x) => x.root + ' (' + x.verdict + ')').join(', '));
        }
        if (across.length > 20) lines.push('    and ' + (across.length - 20) + ' more');
      }
      lines.push('');
      lines.push('  ' + perRoot.length + ' root(s), the fleet is ' + worst);
      process.stdout.write(lines.join('\n') + '\n');
    }
    return worst === 'ok' || worst === 'warn' ? 0 : worst === 'block' ? 1 : 2;
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION,
      file: found.file, policy: found.policy,
      roots: found.roots.map((r) => ({ path: r.path, policy: r.policy, ownPolicy: r.ownPolicy, exists: r.exists })) }, null, 2) + '\n');
    return 0;
  }
  process.stdout.write(fleet.render(found));
  return found.roots.every((r) => r.exists) ? 0 : 2;
}

async function versionsCommand(args, flags) {
  const target = (args || []).find((a) => a && !a.startsWith('-')) || '.';
  const dir = path.resolve(target);
  const got = await check(dir, { ...flags, collect: true, quiet: true, json: false });
  const results = (got && got.results) || [];
  const rows = results.map((r) => versionsRow(r, dir));
  const doc = {
    schemaVersion: SCHEMA_VERSION,
    version: VERSION,
    root: dir,
    rows,
    summary: {
      rows: rows.length,
      drifted: rows.filter((row) => row.flags.some((f) => f.startsWith('drift('))).length,
      endOfLife: rows.filter((row) => row.rule === 'end-of-life-runtime').length,
      downgrades: rows.filter((row) => row.rule === 'downgrade').length
    }
  };
  if (flags.json) process.stdout.write(JSON.stringify(doc, null, 2) + '\n');
  else process.stdout.write(ledgerTable(results, dir));
  return results.some((r) => r.verdict === 'block') ? 1 : 0;
}

// `slopwright diff-lock a.lock b.lock`: two locks, side by side, as a review.
function diffLockCommand(args, flags) {
  const files = (args || []).filter((a) => a && !a.startsWith('-'));
  if (files.length !== 2) {
    return fail('slopwright: diff-lock takes two lock files: slopwright diff-lock a.lock b.lock\n');
  }
  const result = lockdiff.diff(files[0], files[1]);
  if (!result.ok) {
    return fail('slopwright: ' + result.reason + '\n');
  }
  if (flags.json) {
    const { ok, ...rest } = result;
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, ...rest }, null, 2) + '\n');
    return 0;
  }
  process.stdout.write(lockdiff.render(result));
  return 0;
}

// 9.6.0: the monitor with a state file. First run records what is there and passes, so a
// scheduler does not fail on its first night for findings it inherited; after that, only a
// finding that was not there last time fails the run. A finding that went away is reported
// as resolved, because a monitor that only ever adds is a monitor nobody trusts.
async function monitorWithState(target, flags) {
  const file = path.resolve(flags.state === true || flags.state === '' ? path.join(target, monitorState.STATE_NAME) : flags.state);
  const read = monitorState.read(file);
  if (read.error) {
    return fail('slopwright: ' + read.error + '\n');
  }
  const collected = await check(target, { ...flags, collect: true, quiet: true, state: null });
  if (!collected || !collected.results) return collected === 0 ? 0 : 2;
  const findings = collected.results
    .filter((r) => (r.verdict === 'block' || r.verdict === 'warn') && !r.accepted)
    .map((r) => ({ id: r.ecosystem + ':' + r.name, verdict: r.verdict, reason: r.reason }));
  const at = new Date().toISOString();
  const compared = monitorState.compare(read.state, findings, at);
  const unchecked = collected.summary.unknown;
  const firstRun = read.fresh;
  const status = unchecked > 0 ? 2 : (!firstRun && compared.fresh.length) ? 1 : 0;
  try {
    monitorState.write(file, compared.next);
  } catch (err) {
    return fail('slopwright: could not write the monitor state to ' + file + ' (' + (err.code || err.message) + ')\n');
  }
  if (!flags.quiet || compared.fresh.length || compared.resolved.length || status === 2) {
    const lines = [];
    lines.push('slopwright  monitor  ' + path.resolve(target));
    lines.push('');
    if (firstRun) lines.push('  first recorded run: ' + findings.length + ' finding(s) recorded as known');
    else if (!compared.fresh.length) {
      lines.push('  no new finding since ' + (read.state.updatedAt || 'the last run') + ' (' + findings.length + ' known)');
    }
    for (const finding of (firstRun ? findings : compared.fresh)) {
      lines.push('  ' + (firstRun ? 'KNOWN' : 'NEW  ') + ' ' + finding.id.padEnd(40) + finding.verdict + '  ' + finding.reason);
    }
    for (const finding of compared.resolved) {
      lines.push('  GONE  ' + finding.id.padEnd(40) + 'no longer found');
    }
    if (unchecked) lines.push('  ' + unchecked + ' name(s) could not be checked');
    lines.push('');
    lines.push('  ' + compared.next.runs + ' run(s) recorded in ' + file);
    lines.push('  exit ' + status + (status === 1 ? ': a finding that was not there last time'
      : status === 2 ? ': something could not be checked' : ': nothing new'));
    process.stdout.write(lines.join('\n') + '\n');
  }
  return status;
}

// 10.0.0: the contract, checked rather than claimed. It runs every command that writes JSON
// and validates the document against the schema it ships, then reads the checked-in
// documents from every schema version this tool has written.
function contractCommand(flags) {
  // 19.3.0: one document against one schema. A field marked deprecated in the schema is
  // reported and the document still reads: a deprecation that breaks a caller is a removal
  // with extra steps.
  if (flags.doc) {
    const schemaFile = path.resolve(flags.schema || path.join(__dirname, '..', 'schema', 'check.schema.json'));
    let schemaDoc;
    let document;
    try { schemaDoc = JSON.parse(fs.readFileSync(schemaFile, 'utf8')); }
    catch (err) { return fail('slopwright: cannot read the schema at ' + schemaFile + ' (' + (err.code || err.message) + ')\n'); }
    try { document = JSON.parse(fs.readFileSync(path.resolve(flags.doc), 'utf8')); }
    catch (err) { return fail('slopwright: cannot read the document at ' + flags.doc + ' (' + (err.code || err.message) + ')\n'); }
    const floor = flags.requireSchema === undefined ? null : flags.requireSchema;
    if (floor !== null && (!Number.isInteger(floor) || floor < 1)) {
      return fail('slopwright: --require-schema takes a schema version, like 9\n');
    }
    const readFrom = document && document.schemaVersion;
    if (floor !== null && (!Number.isInteger(readFrom) || readFrom < floor)) {
      recordWhy('the document is schema ' + readFrom + ' and the floor asked for is ' + floor);
      return fail('slopwright: the document at ' + flags.doc + ' is schema ' + readFrom +
        ', older than the floor of ' + floor + '\n');
    }
    const errors = require('./schema.js').validate(schemaDoc, document);
    const deprecated = deprecation.warnings(schemaDoc, document);
    if (flags.json) {
      process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION,
        document: path.resolve(flags.doc), schema: schemaFile, valid: errors.length === 0, errors,
        deprecations: deprecated.map((warning) => ({ ...warning, sentence: deprecation.sentence(warning) })) }, null, 2) + '\n');
    } else {
      process.stdout.write('  ' + path.resolve(flags.doc) + ': ' + (errors.length ? 'does not match ' + path.basename(schemaFile) : 'matches ' + path.basename(schemaFile)) + '\n');
      for (const error of errors) process.stdout.write('    ' + error + '\n');
      for (const warning of deprecated) process.stdout.write('    deprecated  ' + deprecation.sentence(warning) + '\n');
      if (!deprecated.length) process.stdout.write('    nothing deprecated in it\n');
    }
    return errors.length ? 1 : 0;
  }
  const results = contract.runAll();
  const docs = contract.reader();
  const readerRows = [];
  for (const { file, doc } of docs) {
    const up = runRecord.upgrade(doc);
    readerRows.push({
      file,
      from: doc.schemaVersion,
      ok: Boolean(up),
      upgraded: Boolean(up && up.upgraded),
      error: up ? null : 'schemaVersion ' + doc.schemaVersion + ' is not one this reader knows'
    });
  }
  // 19.4.0: a floor turns "this reader can read it" into "this caller will accept it".
  const floor = flags.requireSchema === undefined ? null : flags.requireSchema;
  if (floor !== null && (!Number.isInteger(floor) || floor < 1)) {
    return fail('slopwright: --require-schema takes a schema version, like 9\n');
  }
  for (const row of readerRows) {
    row.belowFloor = floor !== null && (!Number.isInteger(row.from) || row.from < floor);
    if (row.belowFloor) row.error = 'schema ' + row.from + ' is older than the floor of ' + floor;
  }
  const failed = results.filter((r) => r.status === 'fail').concat(readerRows.filter((r) => !r.ok || r.belowFloor).map((r) => ({ name: r.file, errors: [r.error] })));
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      commands: results,
      reader: readerRows,
      readerRange: { from: runRecord.MIN_SCHEMA, to: runRecord.CURRENT_SCHEMA },
      floor,
      summary: { checked: results.length, failed: failed.length, documents: docs.length },
      exitCode: failed.length ? 1 : 0
    }, null, 2) + '\n');
    return failed.length ? 1 : 0;
  }
  const lines = [];
  lines.push('slopwright  contract  ' + VERSION);
  lines.push('');
  lines.push('  every command that writes JSON, against the schema it ships');
  for (const result of results) {
    lines.push('  ' + (result.status === 'ok' ? 'ok  ' : result.status === 'skipped' ? 'skip' : 'FAIL').padEnd(6) +
      result.name.padEnd(14) + (result.schema || 'version only') + (result.errors.length ? '  ' + result.errors[0] : ''));
  }
  lines.push('');
  lines.push('  the documents this reader must accept');
  for (const row of readerRows) {
    lines.push('  ' + (row.ok ? 'ok  ' : 'FAIL').padEnd(6) + ('schema ' + row.from).padEnd(14) + row.file + (row.upgraded ? '  upgraded' : ''));
  }
  lines.push('');
  lines.push('  ' + (failed.length ? failed.length + ' problem(s): the contract and the code disagree' : results.length + ' command(s) and ' + docs.length + ' document(s): the contract holds'));
  process.stdout.write(lines.join('\n') + '\n');
  return failed.length ? 1 : 0;
}

// 9.9.0: one gate before a merge. Check, audit and policy lint are three questions about
// the same repository, and a person opening a pull request wants one answer, not three
// commands and a mental merge. The exit code is the worst of the three: a blocked name, an
// orphaned lock entry and a policy that will not load are all reasons not to merge.
// 26.3.0: the queue is a page of decisions, so it is written and read, not scrolled past in
// a terminal. It is a different document from the review: the review says what fired, this
// says what to do about it, in three columns, each entry holding the evidence for its column.
// 26.5.0/26.7.0: a quiet scan never reaches the report's routing, so anything that reads the
// results for a person - the queue, the digest - routes them itself.
// 26.8.0: a .gitignore that cannot be written is said out loud. Silence there leaves a user with
// untracked artefacts and no explanation of why.
function noteGitignore(result) {
  if (!result || result.changed) return;
  if (!/cannot write/.test(result.why || '')) return;
  process.stderr.write('slopwright: could not add the run artefacts to ' + result.file +
    ' (' + result.why + '), so they will show as untracked\n');
}

// 27.0.0: the per-owner count, in one place so the report and the triage document agree.
function ownerRollup(results) {
  const rolled = new Map();
  for (const r of results) {
    if (r.accepted) continue;
    for (const owner of r.owners || []) {
      const row = rolled.get(owner) || { owner, findings: 0, blocked: 0, warned: 0 };
      row.findings += 1;
      if (r.verdict === 'block') row.blocked += 1;
      if (r.verdict === 'warn') row.warned += 1;
      rolled.set(owner, row);
    }
  }
  return [...rolled.values()].sort((a, b) => b.blocked - a.blocked || b.findings - a.findings ||
    (a.owner < b.owner ? -1 : a.owner > b.owner ? 1 : 0));
}

function routeOwners(root, results) {
  const codeowners = require('./grouping.js').readCodeowners(root);
  if (!codeowners) return;
  for (const result of results) {
    if (!result.owners) result.owners = require('./grouping.js').ownersOf(result, codeowners, root) || ['unowned'];
  }
}

// 26.8.0: the waivers whose date has passed. A deadline that passes without being read is a
// decision nobody made again, so the digest names them rather than letting them lapse.
function expiredWaivers(root, flags) {
  return decisions.audit({ root, flags })
    .decisions.filter((d) => d.kind === 'expired waiver')
    .map((d) => ({ name: d.subject, owner: d.owner || null, until: d.until || null, root }));
}

// 26.8.0: the waivers that still stand. A digest that only names the lapsed ones leaves a lead
// guessing whether anything was accepted at all.
function liveWaivers(root, flags) {
  return decisions.audit({ root, flags })
    .decisions.filter((d) => d.kind === 'waiver')
    .map((d) => ({ name: d.subject, owner: d.owner || null, until: d.until || null, root }));
}

function writeQueue(root, flags, results, codeowners = null, label = null, acceptedCount = 0) {
  const queue = require('./queue.js');
  const today = new Date().toISOString().slice(0, 10);
  // 26.5.0: the queue says who owns each finding, so the routing is computed here too: a
  // review run collects its results quietly and never reaches the report's own routing.
  if (codeowners) {
    for (const result of results) {
      if (!result.owners) result.owners = require('./grouping.js').ownersOf(result, codeowners, root) || ['unowned'];
    }
  }
  const built = queue.buildQueue(results, { root, today, codeowners });
  // A name the policy or the baseline already accepted is not in the results the scan hands
  // back, so the count has to come from the scan's own summary or the page would claim none.
  if (acceptedCount > built.already) built.already = acceptedCount;
  const page = queue.renderQueue(built, { root: label || root, today });
  const target = path.resolve(flags.queue || 'review-queue.md');
  fs.writeFileSync(target, page);
  const counts = built.columns.map((c) => c.entries.length + ' ' + c.heading.toLowerCase()).join(', ');
  process.stdout.write('slopwright  review --queue\n\n');
  process.stdout.write('  ' + counts + '\n');
  process.stdout.write('  ' + built.total + ' finding(s) to decide, written to ' + target + '\n');
  if (built.already) process.stdout.write('  ' + built.already + ' already accepted, not in the queue\n');
  return 0;
}

// `slopwright triage`: the scan turned into one document - a queue with owners, the decisions the
// run stands on, and the ledger behind them. The queue is a file, and the file is the integration.
async function triageCommand(rootArg, flags) {
  const triage = require('./triage.js');
  const queue = require('./queue.js');
  const root = path.resolve(rootArg || process.cwd());
  if (!fs.existsSync(root)) {
    return fail('slopwright: no such path: ' + root + '\n');
  }
  const checked = await check(root, { ...flags, collect: true, quiet: true, json: false, jsonFile: null, triage: null });
  if (!checked || !checked.results) {
    return fail('slopwright: the scan could not run, so there is no triage document\n');
  }
  routeOwners(root, checked.results);
  const today = new Date().toISOString().slice(0, 10);
  const built = queue.buildQueue(checked.results, { root, today, codeowners: require('./grouping.js').readCodeowners(root) });
  const audited = decisions.audit({ root, flags, baselinePath: flags.baseline || null });
  const book = require('./ledger.js').read(flags.out ? path.resolve(flags.out).replace(/\.md$/, '') + '-ledger.json' : path.join(root, require('./ledger.js').NAME));
  const doc = triage.finish(triage.build({
    root, results: checked.results, queue: built, decisions: audited.decisions, ledger: book,
    today, owners: ownerRollup(checked.results)
  }), { schemaVersion: SCHEMA_VERSION, version: VERSION });
  if (flags.json) {
    process.stdout.write(JSON.stringify(doc, null, 2) + '\n');
    return 0;
  }
  const page = triage.render(doc);
  const target = flags.out ? path.resolve(flags.out) : path.join(root, 'triage.md');
  fs.writeFileSync(target, page);
  process.stdout.write('slopwright  triage\n\n');
  process.stdout.write('  ' + doc.counts.mustFix + ' must fix, ' + doc.counts.accept + ' accept, ' +
    doc.counts.ask + ' ask, ' + doc.counts.decisions + ' decision(s), ' + doc.counts.ledger + ' in the ledger\n');
  process.stdout.write('  written to ' + target + '\n');
  return 0;
}

// `slopwright ledger`: the accepted findings, each with who accepted it, when, why and what the
// tool knew at the time. This is the file an auditor asks for, and the one that makes an
// acceptance reviewable rather than folk memory.
async function ledgerCommand(args, flags) {
  const ledger = require('./ledger.js');
  const sub = args[0] === 'record' ? 'record' : null;
  const rootArg = sub ? args[1] : args[0];
  const root = path.resolve(rootArg || process.cwd());
  if (!fs.existsSync(root)) {
    return fail('slopwright: no such path: ' + root + '\n');
  }
  const file = flags.out ? path.resolve(flags.out) : path.join(root, ledger.NAME);
  if (sub === 'record') {
    const checked = await check(root, { ...flags, collect: true, quiet: true, json: false, jsonFile: null, ledger: null });
    if (!checked || !checked.results) {
      return fail('slopwright: the scan could not run, so nothing could be recorded\n');
    }
    const today = new Date().toISOString().slice(0, 10);
    // The internal result carries the answer, not the evidence block the document exposes, so
    // the ledger records what the JSON would have said at the time.
    const withEvidence = checked.results.map((r) => ({ ...r, evidence: (packageRecord(r, root) || {}).evidence || {} }));
    const written = ledger.record({ results: withEvidence, decisions: decisions.audit({ root, flags, baselinePath: flags.baseline || null }).decisions, today, file });
    process.stdout.write('slopwright  ledger\n\n');
    process.stdout.write('  ' + written.added.length + ' acceptance(s) recorded, ' + written.total + ' in the ledger\n');
    process.stdout.write('  ' + file + '\n');
    return 0;
  }
  const book = ledger.read(file);
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION, version: VERSION, root, file, entries: book.entries
    }, null, 2) + '\n');
    return 0;
  }
  const lines = ['', 'slopwright  ledger  ' + root, ''];
  if (!book.entries.length) lines.push('  no acceptances recorded yet: run `slopwright ledger record`');
  for (const entry of book.entries) lines.push('  ' + ledger.line(entry));
  if (book.entries.length) {
    lines.push('');
    lines.push('  ' + book.entries.length + ' acceptance(s), each with the evidence at the time it was taken');
  }
  process.stdout.write(lines.join('\n') + '\n');
  return 0;
}

// `slopwright digest`: one paragraph a lead can read. What changed since last time, what needs
// a person, what was accepted - the only part of the output a manager reads.
async function digestCommand(rootArg, flags) {
  const digest = require('./digest.js');
  const runs = [];
  const expired = [];
  const live = [];
  let stateFile;
  if (flags.fleet) {
    const found = fleet.read(flags.fleet);
    if (!found.ok) return fail('slopwright: ' + found.reason + '\n');
    for (const entry of found.roots) {
      const checked = await check(entry.path, { ...flags, collect: true, quiet: true, json: false, jsonFile: null, digest: null });
      if (!checked || !checked.results) {
        return fail('slopwright: the scan of ' + entry.path + ' could not run, so there is no digest\n');
      }
      routeOwners(entry.path, checked.results);
      expired.push(...expiredWaivers(entry.path, flags));
      live.push(...liveWaivers(entry.path, flags));
      runs.push({ root: entry.path, results: checked.results, summary: checked.summary });
    }
    stateFile = flags.state ? path.resolve(flags.state) : path.join(path.dirname(path.resolve(flags.fleet)), digest.STATE_NAME);
  } else {
    const root = path.resolve(rootArg || process.cwd());
    if (!fs.existsSync(root)) return fail('slopwright: no such path: ' + root + '\n');
    const checked = await check(root, { ...flags, collect: true, quiet: true, json: false, jsonFile: null, digest: null });
    if (!checked || !checked.results) {
      return fail('slopwright: the scan could not run, so there is no digest\n');
    }
    routeOwners(root, checked.results);
    expired.push(...expiredWaivers(root, flags));
    live.push(...liveWaivers(root, flags));
    runs.push({ root, results: checked.results, summary: checked.summary });
    stateFile = flags.state ? path.resolve(flags.state) : path.join(root, digest.STATE_NAME);
  }
  const today = new Date().toISOString().slice(0, 10);
  noteGitignore(require('./gitignore.js').ensure(path.dirname(stateFile)));
  const previous = digest.readState(stateFile);
  const rendered = digest.render({ runs, previous, today, expired, live });
  fs.writeFileSync(stateFile, JSON.stringify(rendered.state, null, 2) + '\n');
  if (flags.out) {
    fs.writeFileSync(path.resolve(flags.out), rendered.paragraph + '\n');
  }
  process.stdout.write(rendered.paragraph + '\n');
  return 0;
}

// `slopwright comment`: one pull-request comment, updated in place behind a marker. The
// update is the point: a bot that appends a comment per push trains everyone to ignore it.
async function commentCommand(rootArg, flags) {
  const root = path.resolve(rootArg || process.cwd());
  if (!fs.existsSync(root)) {
    return fail('slopwright: no such path: ' + root + '\n');
  }
  const comment = require('./comment.js');
  const checked = await check(root, { ...flags, collect: true, quiet: true, json: false, jsonFile: null, comment: null });
  if (!checked || !checked.results) {
    return fail('slopwright: the scan could not run, so there is no comment to write\n');
  }
  const today = new Date().toISOString().slice(0, 10);
  // 26.7.1: the state file the next run needs is not something to commit, so the tree's own
  // .gitignore gets the block - appended, once, and only in a git tree.
  noteGitignore(require('./gitignore.js').ensure(root));
  const rendered = comment.write({ root, results: checked.results, stateFile: flags.state || null, today });
  // The comment belongs to the tree it describes, not to the directory the shell was in.
  const target = path.resolve(flags.out || path.join(root, 'slopwright-comment.md'));
  fs.writeFileSync(target, rendered.body);
  process.stdout.write('slopwright  comment\n\n');
  process.stdout.write('  ' + rendered.current + ' finding(s), ' + rendered.resolved + ' resolved since the last run\n');
  process.stdout.write('  one comment, marker ' + comment.MARKER + '\n');
  process.stdout.write('  written to ' + target + ', state in ' + comment.statePath(root, flags.state || null) + '\n');
  return 0;
}

async function reviewCommand(rootArg, flags) {
  const root = path.resolve(rootArg || process.cwd());
  if (!fs.existsSync(root)) {
    return fail('slopwright: no such path: ' + root + '\n');
  }
  // 26.3.0: a queue from a document somebody sent, so a review can be read without a
  // registry, a network or the tree it came from.
  if (flags.queue !== undefined && flags.from) {
    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(path.resolve(flags.from), 'utf8'));
    } catch (err) {
      return fail('slopwright: cannot read ' + flags.from + ': ' + (err && err.message) + '\n');
    }
    if (!doc || !Array.isArray(doc.packages)) {
      return fail('slopwright: ' + flags.from + ' is not a check document: it has no packages\n');
    }
    return writeQueue(root, flags, doc.packages, require('./grouping.js').readCodeowners(root), doc.root || null);
  }
  const sections = [];

  const checked = await check(root, { ...flags, collect: true, quiet: true, review: null, json: false, jsonFile: null });
  if (!checked || !checked.results) {
    sections.push({ name: 'check', exitCode: 2, sentence: 'the scan could not run', detail: [] });
  } else {
    const s = checked.summary;
    sections.push({
      name: 'check',
      exitCode: checked.exitCode,
      sentence: s.blocked + ' blocked, ' + s.warned + ' warned, ' + s.ok + ' ok, ' + s.unknown + ' unchecked',
      detail: checked.results.filter((r) => r.verdict === 'block').slice(0, 20)
        .map((r) => 'BLOCK ' + r.ecosystem + ':' + r.name + ' - ' + r.reason)
    });
  }

  if (flags.queue !== undefined && checked && checked.results) {
    return writeQueue(root, flags, checked.results, require('./grouping.js').readCodeowners(root), null, checked.summary.accepted || 0);
  }

  // The audit is about the lock rather than the names, so it runs on the same tree but
  // reports separately: an orphan is not a typo, and a typo is not an orphan.
  const report = audit(root);
  // A repository with no lock file has nothing to audit, and that is not the same fact as
  // "the audit could not run". It is reported as n/a and does not fail the review; an
  // unreadable lock is still exit 2, because that is a question nobody answered.
  const notApplicable = !report.ok && /no package-lock\.json or npm-shrinkwrap\.json/i.test(String(report.reason));
  if (notApplicable) {
    sections.push({ name: 'audit', exitCode: 0, state: 'n/a', sentence: 'no lock file, so nothing to audit', detail: [] });
  } else if (!report.ok) {
    sections.push({ name: 'audit', exitCode: 2, sentence: report.reason, detail: [] });
  } else {
    sections.push({
      name: 'audit',
      exitCode: 0,
      sentence: report.orphans.length + ' lock entr' + (report.orphans.length === 1 ? 'y' : 'ies') + ' nothing asks for',
      detail: report.orphans.slice(0, 20).map((o) => 'ORPHAN ' + o.ecosystem + ':' + o.name + ' - ' + o.reason)
    });
  }

  const linted = policy.lint({ root, flags });
  sections.push({
    name: 'policy',
    exitCode: linted.exitCode,
    sentence: linted.sentence,
    detail: linted.errors.slice(0, 20).map((e) => 'POLICY ' + e)
  });

  // 18.4.0: the decisions this run is standing on, with the file and line each one is
  // written on. They do not change the verdict - a waiver was already applied to the
  // scan - but a reviewer reading "2 blocked" deserves to know what was silenced to get
  // there, and where the silence lives.
  const decisionReport = decisions.report({ root, flags, baselinePath: flags.baseline || null });
  sections.push({
    name: 'decisions',
    exitCode: 0,
    sentence: decisionReport.decisions.length
      ? decisionReport.decisions.length + ' decision(s) in force'
      : 'none: nothing is waived, downgraded or switched off',
    detail: decisionReport.lines.slice(0, 20)
  });

  // The worst code wins, and 2 outranks 1: "something could not be checked" is a worse
  // answer than "something is wrong", because the second one is at least known.
  const worst = sections.reduce((code, section) => Math.max(code, section.exitCode), 0);
  const failed = sections.filter((section) => section.exitCode !== 0);

  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      root,
      run: runRecord.record({ root, version: VERSION, results: (checked && checked.results) || [] }),
      sections,
      decisions: decisionReport.decisions,
      summary: {
        exitCode: worst,
        sentence: failed.length
          ? failed.length + ' section(s) not clean: ' + failed.map((f) => f.name + ' (' + f.exitCode + ')').join(', ')
          : 'check, audit and policy are all clean'
      },
      exitCode: worst
    }, null, 2) + '\n');
    return worst;
  }

  const lines = [];
  lines.push('slopwright  review  ' + root);
  lines.push('');
  for (const section of sections) {
    const mark = section.state === 'n/a' ? 'n/a' : section.exitCode === 0 ? 'ok  ' : section.exitCode === 1 ? 'FAIL' : 'UNKNOWN';
    lines.push('  ' + mark.padEnd(8) + section.name.padEnd(10) + section.sentence);
    for (const line of section.detail) lines.push('           ' + line);
  }
  lines.push('');
  lines.push('  ' + (failed.length
    ? failed.length + ' section(s) not clean: ' + failed.map((f) => f.name + ' (' + f.exitCode + ')').join(', ')
    : 'check, audit and policy are all clean'));
  process.stdout.write(lines.join('\n') + '\n');
  return worst;
}

// `slopwright monitor`: the run a scheduler makes. It scans, records itself in the
// history, and fails only on a finding that was not in the last recorded run, so a
// nightly job is quiet about the problems the team already knows about.
async function monitorCommand(args, flags) {
  const target = (args || []).filter((a) => a && !a.startsWith('-'))[0] || '.';
  // 9.6.0: --state is a memory of its own, narrower than the history: the findings already
  // reported and since when. Asking for both is asking one run to keep two memories that
  // can disagree, so it is a refusal.
  if (flags.state && flags.history) {
    return fail('slopwright: monitor keeps one memory: --state or --history, not both\n');
  }
  if (flags.state) return monitorWithState(target, flags);
  const file = flags.history ? path.resolve(flags.history) : path.join(path.resolve(target), '.slopwright-history.jsonl');
  const prior = history.read(file);
  if (prior.error) {
    return fail('slopwright: ' + prior.error + '\n');
  }
  const previous = prior.entries.length ? prior.entries[prior.entries.length - 1] : null;
  const known = new Set((previous && previous.findings) || []);
  const firstRun = !previous;

  // The inner scan records the run but does not print its own sentence: monitor says
  // what a scheduler needs to hear, in one block.
  const collected = await check(target, { ...flags, history: file, collect: true, quiet: true });
  if (!collected || !collected.results) return collected === 0 ? 0 : 2;
  const findings = collected.results
    .filter((r) => (r.verdict === 'block' || r.verdict === 'warn') && !r.accepted)
    .map((r) => ({ id: r.ecosystem + ':' + r.name, verdict: r.verdict, reason: r.reason }));
  const fresh = findings.filter((f) => !known.has(f.id));
  const unchecked = collected.summary.unknown;
  // A first run has nothing to be new against: it records what is there and passes, so
  // a scheduled job does not fail on its first night for findings it inherited.
  const status = unchecked > 0 ? 2 : (!firstRun && fresh.length) ? 1 : 0;
  if (!flags.quiet || fresh.length || status === 2) {
    const lines = [];
    lines.push('slopwright  monitor  ' + path.resolve(target));
    lines.push('');
    if (firstRun) lines.push('  first recorded run: ' + findings.length + ' finding(s) recorded as known');
    else if (!fresh.length) lines.push('  no new finding since ' + previous.at + ' (' + findings.length + ' known)');
    if (firstRun) {
      for (const finding of findings) lines.push('  KNOWN ' + finding.id.padEnd(40) + finding.verdict + '  ' + finding.reason);
    } else {
      for (const finding of fresh) lines.push('  NEW  ' + finding.id.padEnd(40) + finding.verdict + '  ' + finding.reason);
    }
    if (unchecked) lines.push('  ' + unchecked + ' name(s) could not be checked');
    lines.push('');
    lines.push('  exit ' + status + (status === 1 ? ': a finding that was not there last time' : status === 2 ? ': something could not be checked' : ': nothing new'));
    process.stdout.write(lines.join('\n') + '\n');
  }
  return status;
}

// `slopwright scan-diff a.json b.json`: two scans, and what moved between them.
function scanDiffCommand(args, flags) {
  const files = (args || []).filter((a) => a && !a.startsWith('-'));
  if (files.length !== 2) {
    return fail('slopwright: scan-diff takes two reports: slopwright scan-diff a.json b.json\n');
  }
  const result = scandiff.diff(files[0], files[1]);
  if (result.error) {
    return fail('slopwright: ' + result.error + '\n');
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, ...result }, null, 2) + '\n');
    return 0;
  }
  process.stdout.write(scandiff.render(result));
  return 0;
}

// 15.1.0: one package, as every machine output writes it. Defined once so the streamed
// document and the assembled one cannot describe the same finding two ways.
// 23.0.0: a lock that resolves below the manifest. The occurrence kinds say which file is
// which: a manifest pin and a lock entry that disagree, with the lock lower, is a downgrade.
function downgradeOf(r) {
  const pins = (r.occurrences || []).filter((o) => o.version && !o.lockedVersion);
  const locks = (r.occurrences || []).filter((o) => o.lockedVersion);
  if (!pins.length || !locks.length) return null;
  const semver = require('./semver.js');
  const from = semver.highest(pins.map((o) => String(o.version)));
  const to = semver.highest(locks.map((o) => String(o.lockedVersion)));
  if (!from || !to) return null;
  const a = semver.parse(from);
  const b = semver.parse(to);
  if (!a || !b || semver.compare(a, b) <= 0) return null;
  return { from, to };
}

// 22.8.0: which versions of this name the tree asks for, and where. Null versions are not
// drift - a range-only record names no version at all - and one version in five files is not
// drift either. Two or more is.
function driftOf(r, root) {
  const seen = new Map();
  for (const o of r.occurrences || []) {
    const version = o.version ? String(o.version) : null;
    if (!version) continue;
    const file = path.relative(root, o.file) || path.basename(o.file);
    const key = version + '\u0000' + file;
    if (!seen.has(key)) seen.set(key, { version, file, line: o.line || null, kind: o.kind || null });
  }
  const versions = [...new Set([...seen.values()].map((row) => row.version))];
  if (versions.length < 2) return undefined;
  const rows = [...seen.values()].sort((a, b) => a.version.localeCompare(b.version) || a.file.localeCompare(b.file));
  return { count: versions.length, versions: rows };
}

// 22.9.0: the ledger. One row per name: what the tree asked for, what the registry would
// resolve, when that went out, and the flags that apply. Every column is a fact the run
// already has - this adds no request and no judgement, it puts them side by side because
// that is the page a person reads before an upgrade.
function ledgerTable(results, root) {
  const rows = results.map((r) => {
    const body = r.info && r.info.status === 200 ? r.info.body : null;
    const published = (r.age && r.age.published) || (body && body.latestPublished) || null;
    const versions = [...new Set((r.occurrences || []).map((o) => o.version).filter(Boolean))];
    const flags = [];
    if (r.dev) flags.push('dev');
    if (versions.length > 1) flags.push('drift(' + versions.length + ')');
    if (r.verdict !== 'ok' && r.rule) flags.push(r.rule);
    if (r.suggestion && r.suggestion.version) flags.push('try ' + r.suggestion.version);
    return {
      name: r.name,
      asked: (r.range && r.range.spec) || r.version || '-',
      resolved: r.version || (body && body.latest) || '-',
      published: published ? String(published).slice(0, 10) : '-',
      flags: flags.join(', ') || '-'
    };
  });
  const width = (key) => Math.max(key.length, ...rows.map((row) => String(row[key]).length));
  const w = { name: width('name'), asked: width('asked'), resolved: width('resolved'), published: 10, flags: width('flags') };
  const line = (row) => '  ' + String(row.name).padEnd(w.name) + '  ' + String(row.asked).padEnd(w.asked) +
    '  ' + String(row.resolved).padEnd(w.resolved) + '  ' + String(row.published).padEnd(w.published) +
    '  ' + row.flags;
  const out = [];
  out.push('slopwright  ledger');
  out.push('');
  out.push(line({ name: 'name', asked: 'asked', resolved: 'resolved', published: 'published', flags: 'flags' }));
  for (const row of rows) out.push(line(row));
  out.push('');
  out.push('  ' + rows.length + ' name(s): what the tree asks for, what the registry resolves, when it went out');
  return out.join('\n') + '\n';
}

function packageRecord(r, root) {
  return {
    // 26.1.0: the seven-character id a reviewer can paste into a comment. Derived from the
    // fingerprint, so it is the same across runs and machines.
    id: shortId(r),
    name: r.name,
    ecosystem: r.ecosystem,
    verdict: r.verdict,
    rule: r.rule,
    reason: r.reason,
    note: r.note || undefined,
    accepted: Boolean(r.accepted),
    dev: Boolean(r.dev),
    baselineExpired: r.baselineExpired || null,
    policy: r.policy || null,
    parents: r.parents || [],
    // 26.5.0: the owners of the files that asked for this name, from CODEOWNERS. Absent when
    // the tree has no CODEOWNERS, because then there is nothing to route by.
    owners: r.owners || undefined,
    age: r.age || undefined,
    // 22.5.0: the version the range should have asked for, printed and never written.
    suggestion: r.suggestion || undefined,
    ignoreExpired: r.ignoreExpired || null,
    range: r.range ? { spec: r.range.spec, status: r.range.status, satisfiedBy: r.range.satisfiedBy || null } : undefined,
    evidence: evidenceFor(r),
    kinds: r.kinds || [],
    // 22.8.0: the same package at several versions in one tree, with the file that asked for
    // each. A fact, not a verdict: block 13 puts rule ids on the hazards at 23.0.0.
    drift: driftOf(r, root),
    occurrences: (r.occurrences || []).map((o) => ({
      kind: o.kind || null,
      cell: o.cell || null,
      file: path.relative(root, o.file) || path.basename(o.file),
      line: o.line,
      source: o.source || 'source',
      version: o.version || null
    }))
  };
}

function evidenceFor(result) {
  const info = result.info || null;
  // A name on the bundled popular list is known without a request, and the
  // evidence should say that rather than "not checked".
  const found = info
    ? (info.refused ? 'refused' : info.status === 200 ? 'found' : info.status === 404 ? 'missing' : 'not-checked')
    : (result.knownPopular ? 'bundled' : 'not-checked');
  const body = (info && info.body) || {};
  return {
    registry: result.ecosystem,
    // 12.9.0: where this answer came from, at which endpoint, and when.
    source: result.source || null,
    endpoint: result.endpoint || (info && info.endpoint) || null,
    fetchedAt: result.fetchedAt || null,
    name: found,
    latest: body.latest || body.maxVersion || null,
    downloadsWeekly: body.downloads && typeof body.downloads.weekly === 'number' ? body.downloads.weekly : null,
    range: result.range ? { spec: result.range.spec, status: result.range.status, satisfiedBy: result.range.satisfiedBy || null } : null,
    policy: result.policy || null,
    provenance: result.provenance
      ? { status: result.provenance.status, version: result.provenance.version || null,
          predicateType: result.provenance.predicateType || null }
      : null,
    maintainers: result.maintainers
      ? { recorded: result.maintainers.recorded, current: result.maintainers.current,
          added: result.maintainers.added, removed: result.maintainers.removed }
      : null,
    // 24.2.0: the name as the registry spells it, and what folding got there. Null when
    // the manifest's spelling is already the registry's.
    normalisation: (() => {
      const fold = foldName(result.ecosystem, result.name);
      return fold.applied.length ? { from: result.name, to: fold.name, applied: fold.applied } : null;
    })(),
    // 12.5.0: what the other registries said about the same name, when the run asked.
    crossEcosystem: result.crossEcosystem || null,
    installScript: result.installScript || null,
    signature: result.signature || null
  };
}

// A name fix in each ecosystem's own shape. A Maven coordinate is two elements inside
// one <dependency> block, so it cannot be a text replacement of "group:artifact"; a
// NuGet id is an attribute value. Everything else is the name as a word.
function replaceNameInFile(text, from, to, ecosystem, nearLine) {
  if (ecosystem === 'maven') {
    const [fromGroup, fromArtifact] = String(from).split(':');
    const [toGroup, toArtifact] = String(to).split(':');
    if (!fromGroup || !fromArtifact || !toGroup || !toArtifact) return null;
    const parts = text.split(/(<dependency>)/);
    let best = null;
    let bestDistance = Infinity;
    for (let i = 1; i < parts.length; i += 2) {
      const head = parts[i];
      const body = parts[i + 1] || '';
      const end = body.indexOf('</dependency>');
      if (end === -1) continue;
      const block = body.slice(0, end);
      const group = (/<groupId>\s*([^<]+?)\s*<\/groupId>/.exec(block) || [])[1];
      const artifact = (/<artifactId>\s*([^<]+?)\s*<\/artifactId>/.exec(block) || [])[1];
      if (group !== fromGroup || artifact !== fromArtifact) continue;
      // The occurrence's own line picks the block when a coordinate appears twice.
      const line = text.slice(0, parts.slice(0, i).join('').length + head.length).split('\n').length;
      const distance = nearLine ? Math.abs(line - nearLine) : 0;
      if (distance < bestDistance) { best = { i, block, body, end, line }; bestDistance = distance; }
    }
    if (!best) return null;
    const nextBlock = best.block
      .replace(/(<groupId>\s*)[^<]+/, '$1' + toGroup)
      .replace(/(<artifactId>\s*)[^<]+/, '$1' + toArtifact);
    const nextBody = nextBlock + best.body.slice(best.end);
    parts[best.i + 1] = nextBody;
    const after = (nextBlock.match(/<artifactId>[^<]+/) || [''])[0];
    const beforeArtifact = (best.block.match(/<artifactId>[^<]+/) || [''])[0];
    void after; void beforeArtifact;
    const changedLine = text.split('\n').findIndex((l, i) => i >= best.line && l.includes(beforeArtifact.replace(/<\/?artifactId>\s*/g, '').trim()));
    return { text: parts.join(''), line: changedLine === -1 ? best.line + 1 : changedLine + 1 };
  }
  if (ecosystem === 'nuget') {
    // Include="Id", in a project file or a packages.config id attribute.
    const pattern = new RegExp('(\\bInclude\\s*=\\s*"|\\bid\\s*=\\s*")' + from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"', 'gi');
    if (!pattern.test(text)) return null;
    const next = text.replace(pattern, (match, prefix) => prefix + to + '"');
    const at = text.indexOf(from);
    return { text: next, line: text.slice(0, at === -1 ? 0 : at).split('\n').length };
  }
  // A Cargo table cannot hold the same key twice: renaming `serfe = "0.1"` to `serde`
  // when `serde` is already declared there produces a manifest that no longer parses. When
  // the name it should become is already in the file, the wrong line is the thing to
  // remove, not the thing to rename.
  if (ecosystem === 'cargo') {
    const lines = text.split('\n');
    const key = (name) => new RegExp('^\\s*' + String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*=');
    if (lines.some((line) => key(to).test(line))) {
      const at = lines.findIndex((line) => key(from).test(line));
      if (at === -1) return null;
      const removed = lines.slice(0, at).concat(lines.slice(at + 1)).join('\n');
      return { text: removed, line: at + 1, removed: true };
    }
  }
  const escaped = String(from).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp('(^|[^A-Za-z0-9._/-])' + escaped + '(?=$|[^A-Za-z0-9._/-])', 'g');
  if (!pattern.test(text)) return null;
  const next = text.replace(pattern, '$1' + to);
  const at = text.indexOf(from);
  return { text: next, line: text.slice(0, at === -1 ? 0 : at).split('\n').length };
}

// A lock file is generated: the next install rewrites it, and editing it by hand makes
// the lock disagree with the manifest. A name fix therefore never writes one, and the
// plan says how many occurrences it left for the next install to sort out.
const LOCK_FILES = new Set(['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml',
  'Gemfile.lock', 'composer.lock', 'poetry.lock', 'uv.lock', 'Cargo.lock', 'Pipfile.lock',
  'packages.lock.json', 'go.sum']);

function isLockFile(file, source) {
  if (source === 'lock') return true;
  return LOCK_FILES.has(path.basename(String(file)));
}

// 10.1.0: a repair is a claim about what somebody meant, so it is written only
// when the evidence proves it. Everything else is refused out loud. A wrong
// rename installs cleanly and breaks at runtime, which is worse than no fix at
// all, so the bar is evidence and not similarity.
const FIXABLE_RULES = new Set(['not-on-registry', 'security-holding']);
// 17.2.0: scope-typo is handled before this set is read, because its candidate is the
// corrected scope rather than a name one edit away.
const MIN_FIX_LENGTH = 5;
const NPM_AUDIENCE_WEEKLY = 10000;

function popularFor(data, ecosystem) {
  if (!data) return null;
  switch (ecosystem) {
    case 'npm': return data.npmPopular;
    case 'pypi': return data.pypiPopular;
    case 'cargo': return data.cratesPopular;
    case 'rubygems': return data.rubygemsPopular;
    case 'packagist': return data.packagistPopular;
    case 'maven': return data.mavenPopular;
    case 'nuget': return data.nugetPopular;
    default: return null;
  }
}

// Why this finding must not be repaired, or null when the repair is proved.
// The tests are the five the plan set down: the rule that found it, one candidate
// within one edit, a runner-up that is not as close, a candidate with a real
// audience, and a name long enough for one edit to mean something.
// 17.2.0: a fix is only written when the name it would be written as is a package on
// the registry. The candidate comes from the popular list, so this is true by
// construction - and it is checked anyway, because "by construction" is how a tool ends
// up writing a name nobody can install.
function knownTarget(ecosystem, name, data) {
  if (!data || !name) return false;
  const norm = (n) => String(n).toLowerCase().replace(/[._-]+/g, '-');
  switch (ecosystem) {
    case 'npm': return Boolean(data.npmTop && data.npmTop.has(name));
    case 'pypi': return Boolean(data.pypiTop && data.pypiTop.has(norm(name)));
    case 'cargo': return Boolean(data.cratesTop && data.cratesTop.has(name));
    case 'rubygems': return Boolean(data.rubygemsTop && data.rubygemsTop.has(name));
    case 'packagist': return Boolean(data.packagistTop && data.packagistTop.has(String(name).toLowerCase()));
    case 'maven': return Boolean(data.mavenTop && data.mavenTop.has(name));
    case 'nuget': return Boolean(data.nugetTop && data.nugetTop.has(String(name).toLowerCase()));
    case 'pub': return Boolean(data.pubTop && data.pubTop.has(String(name).toLowerCase()));
    case 'hex': return Boolean(data.hexTop && data.hexTop.has(String(name).toLowerCase()));
    default: return false;
  }
}

function fixRefusal(result, data) {
  if (!FIXABLE_RULES.has(result.rule)) return 'the rule that found it is not proof of a typo';
  if (String(result.name).length < MIN_FIX_LENGTH) {
    return 'the name is shorter than ' + MIN_FIX_LENGTH + ' characters, so every candidate is a guess';
  }
  const popular = popularFor(data, result.ecosystem);
  if (!popular || !popular.length) return 'no popular-name list for ' + result.ecosystem + ', so no candidate can be weighed';
  const within = nearestN(result.name, popular, 6, 1);
  if (!within.length) return 'nothing popular is one edit away';
  if (within.length > 1) {
    return 'more than one popular name is one edit away (' + within.map((c) => c.name).join(', ') + ')';
  }
  const candidate = within[0];
  const ranked = nearestN(result.name, popular, 6, 3).filter((c) => c.name !== candidate.name);
  const runnerUp = ranked[0];
  if (runnerUp && runnerUp.distance <= 1 && !(candidate.weekly >= runnerUp.weekly * 10)) {
    return 'the runner-up ' + runnerUp.name + ' is as close as ' + candidate.name;
  }
  // npm publishes weekly downloads, so audience is a number. PyPI does not, and
  // the other six lists are already a popularity cut, so being on the list is the
  // audience test there.
  if (result.ecosystem === 'npm' && !(candidate.weekly >= NPM_AUDIENCE_WEEKLY)) {
    return candidate.name + ' has ' + fmtCount(candidate.weekly) + ' downloads/week, too small to be the name somebody meant';
  }
  return null;
}

// 17.3.0: the lock a fix would leave behind. Null means the fix may be written; a string
// is the refusal, and it names the tool that has to regenerate the lock.
function lockRefusalFor(fix, to) {
  for (const occ of fix.occurrences || []) {
    if (!isLockFile(occ.file, occ.source)) continue;
    let text;
    try { text = fs.readFileSync(occ.file, 'utf8'); } catch (e) { continue; }
    const generator = locks.generatorOf(occ.file, text);
    const base = path.basename(occ.file);
    if (!generator) return 'the lock at ' + base + ' is in a format this tool cannot read, so the manifest and the lock cannot be fixed together';
    // The same split as below: a lock this tool can rewrite must be readable, and one a
    // tool owns is left to that tool when this tool cannot parse it.
    if (generator.unconfirmed) {
      if (locks.EDITABLE.has(base)) return 'the lock at ' + base + ' cannot be read, so the manifest and the lock cannot be fixed together';
      continue;
    }
    if (!generator.editable) {
      return 'the lock at ' + path.basename(occ.file) + ' is generated by ' + generator.tool +
        ', which rewrites it: fix the manifest and run ' + generator.command +
        ' (or fix both by hand), because a manifest fixed alone leaves the two disagreeing';
    }
    if (!locks.fixLockJson(text, fix.name, to)) {
      return 'the lock at ' + path.basename(occ.file) + ' does not carry ' + fix.name + ', so it cannot be fixed with the manifest';
    }
  }
  // 17.3.0: a lock the scanner did not read still carries the old name, so a manifest in
  // a directory that has one is not fixed alone either. The generator is read from the
  // file's own metadata, and only a lock a tool owns is refused.
  const seen = new Set();
  for (const occ of fix.occurrences || []) {
    const dir = path.dirname(occ.file);
    if (seen.has(dir)) continue;
    seen.add(dir);
    const candidates = locks.GENERATED.map((g) => g.file).concat([...locks.EDITABLE]);
    for (const name of candidates) {
      const generator = { file: name };
      const file = path.join(dir, generator.file);
      let text;
      try { text = fs.readFileSync(file, 'utf8'); } catch (e) { continue; }
      const found = locks.generatorOf(file, text);
      // A lock in a format this tool can rewrite but cannot read is refused: it is the
      // one case where half-fixing is silent breakage. A lock a tool owns that this tool
      // cannot parse is left to that tool, which regenerates it on the next install.
      if (found && found.unconfirmed && locks.EDITABLE.has(name)) {
        return 'the lock at ' + name + ' in ' + (path.relative(process.cwd(), dir) || '.') +
          ' cannot be read, so the manifest and the lock cannot be fixed together';
      }
      if (found && found.unconfirmed) continue;
      if (found && !found.editable) {
        return 'the lock at ' + generator.file + ' in ' + (path.relative(process.cwd(), dir) || '.') +
          ' is generated by ' + found.tool + ', which rewrites it: fix the manifest and run ' +
          found.command + ' (or fix both by hand), because a manifest fixed alone leaves the two disagreeing';
      }
    }
  }
  return null;
}

function planFixes(results, data) {
  const plan = [];
  plan.lockSkipped = 0;
  // Every finding that asked to be repaired, with the name it would be written as,
  // or a refusal with the reason. The refusal is printed: a tool that quietly
  // declines looks the same as a tool that found nothing.
  plan.refused = [];
  const fixes = [];
  for (const r of results) {
    if (r.alias && r.alias.package) {
      // The alias table is the one mapping allowed to rewrite a name that exists.
      fixes.push({ fix: r, to: r.alias.package, byAlias: true });
      continue;
    }
    if (r.verdict !== 'block') continue;
    // 17.2.0: a wrong scope is as mechanical as a wrong name: @tyeps/lodash is
    // @types/lodash with one letter in the scope, and the package inside it is real.
    if (r.rule === 'scope-typo' && r.near && r.near.name) {
      // The scope is one from the list of scopes people actually use, so the part to
      // verify is the package inside it: @types/lodash is real when lodash is.
      const bare = String(r.near.name).split('/')[1] || '';
      if (!knownTarget(r.ecosystem, bare, data)) {
        plan.refused.push({ name: r.name, ecosystem: r.ecosystem, rule: r.rule, fixable: false,
          why: 'the name it would be written as is not a package on this registry' });
        continue;
      }
      fixes.push({ fix: r, to: r.near.name, byRule: 'scope-typo' });
      continue;
    }
    if (!r.near || !r.near.name) {
      // 16.3.0: a name built out of words is refused for its own reason: the split is
      // what the finding is, and there is no single name it should have been.
      const why = r.rule === 'segmented-name'
        ? 'the name is built out of words, not mistyped from one, so there is nothing to rename it to'
        : 'nothing popular is close enough to be the intent';
      plan.refused.push({ name: r.name, ecosystem: r.ecosystem, rule: r.rule, fixable: false, why });
      continue;
    }
    const refusal = fixRefusal(r, data);
    if (refusal) {
      plan.refused.push({ name: r.name, ecosystem: r.ecosystem, rule: r.rule, fixable: false, why: refusal });
      continue;
    }
    const proved = nearestN(r.name, popularFor(data, r.ecosystem), 1, 1)[0];
    const to = proved ? proved.name : r.near.name;
    // 17.2.0: never write a name that is not on the registry, whatever produced it.
    if (!knownTarget(r.ecosystem, to, data)) {
      plan.refused.push({ name: r.name, ecosystem: r.ecosystem, rule: r.rule, fixable: false,
        why: 'the name it would be written as is not a package on this registry' });
      continue;
    }
    fixes.push({ fix: r, to });
  }
  for (const { fix, to } of fixes) {
    // 17.3.0: a manifest fixed without its lock leaves the two disagreeing, so the lock
    // is read before anything is written: either both are fixed, or the fix is refused
    // and the tool that regenerates the lock is named.
    const lockRefusal = lockRefusalFor(fix, to);
    if (lockRefusal) {
      plan.refused.push({ name: fix.name, ecosystem: fix.ecosystem, rule: fix.rule, fixable: false, why: lockRefusal });
      continue;
    }
    const files = new Map();
    for (const occ of fix.occurrences || []) {
      if (isLockFile(occ.file, occ.source)) {
        // Only a lock this tool can rewrite exactly is written; a lock a tool owns is
        // left to that tool, and the refusal above has already said which one it is.
        if (!locks.EDITABLE.has(path.basename(occ.file))) { plan.lockSkipped++; continue; }
        let text;
        try { text = fs.readFileSync(occ.file, 'utf8'); } catch (e) { continue; }
        if (files.has(occ.file)) continue;
        const next = locks.fixLockJson(text, fix.name, to);
        if (!next) { plan.lockSkipped++; continue; }
        files.set(occ.file, next);
        plan.push({ file: occ.file, line: null, from: fix.name, to, before: null, after: null,
          ecosystem: fix.ecosystem, alias: !!fix.alias, lock: true });
        continue;
      }
      let text;
      try { text = fs.readFileSync(occ.file, 'utf8'); } catch (e) { continue; }
      if (!files.has(occ.file)) files.set(occ.file, text);
      const current = files.get(occ.file);
      const replaced = replaceNameInFile(current, fix.name, to, fix.ecosystem, occ.line);
      if (!replaced || replaced.text === current) continue;
      const next = replaced.text;
      const lineNumber = replaced.line || occ.line || null;
      const before = (text.split(/\r?\n/)[(lineNumber || 1) - 1] || '').trim();
      const after = (next.split(/\r?\n/)[(lineNumber || 1) - 1] || '').trim();
      files.set(occ.file, next);
      plan.push({ file: occ.file, line: lineNumber, from: fix.name, to, before, after, ecosystem: fix.ecosystem, alias: !!fix.alias });
    }
  }
  // A range nobody can install is repaired to the newest published version, in
  // the shape that ecosystem writes a range in. A lockfile is generated, not
  // edited by hand, so it is left alone.
  for (const r of results) {
    // Only a range finding is repaired here. A name that is wrong is the name
    // fix's job, and its "latest" is not a version anyone wants.
    if (r.rule !== 'unsatisfiable-range' || !r.range || r.range.status !== 'unsatisfied' || !r.range.latest) continue;
    // Each ecosystem writes a range in its own shape: PyPI's floor, Ruby's
    // pessimistic operator, and a caret for the others.
    const to = r.ecosystem === 'pypi' ? '>=' + r.range.latest
      : r.ecosystem === 'rubygems' ? '~> ' + r.range.latest
      : '^' + r.range.latest;
    for (const occ of r.occurrences || []) {
      if (occ.source === 'lock' || !occ.line) continue;
      let text;
      try { text = fs.readFileSync(occ.file, 'utf8'); } catch (e) { continue; }
      const rows = text.split(/\r?\n/);
      const before = rows[occ.line - 1];
      if (before === undefined || !before.includes(r.range.spec)) continue;
      const after = before.split(r.range.spec).join(to);
      plan.push({
        file: occ.file, line: occ.line, from: r.range.spec, to, before: before.trim(), after: after.trim(),
        kind: 'spec'
      });
    }
  }
  return plan;
}

function printPlan(plan, dryRun) {
  const rel = (file) => path.relative(process.cwd(), file) || path.basename(file);
  if (!plan.length) {
    for (const refused of plan.refused || []) {
      process.stdout.write('  NO FIX  ' + refused.name + '  needs a human: ' + refused.why + '\n');
    }
    process.stdout.write('  nothing to fix\n\n');
    return 0;
  }
  for (const change of plan) {
    const verb = dryRun ? 'would fix' : 'fix';
    process.stdout.write('  ' + verb + '  ' + rel(change.file) + (change.line ? ':' + change.line : '') +
      '  ' + change.from + ' -> ' + change.to + (change.kind === 'spec' ? '  (version)' : '') +
      (change.lock ? '  (lock)' : '') + '\n');
    if (change.before) {
      process.stdout.write('           - ' + change.before + '\n');
      process.stdout.write('           + ' + change.after + '\n');
    }
  }
  for (const refused of plan.refused || []) {
    process.stdout.write('  NO FIX  ' + refused.name + '  needs a human: ' + refused.why + '\n');
  }
  const files = new Set(plan.map((p) => p.file)).size;
  process.stdout.write('  ' + plan.length + ' change(s) in ' + files + ' file(s)' +
    (dryRun ? ', nothing written (--dry-run)\n' : '\n'));
  if (plan.lockSkipped) {
    process.stdout.write('  ' + plan.lockSkipped + ' lock occurrence(s) left alone: the lock does not carry the name\n');
  }
  process.stdout.write('\n');
  return files;
}

async function checkMany(roots, flags) {
  // Roots are scanned at the same time. They share one cache file, and the cache
  // merges on write, so the last save cannot drop what another root learned.
  const sections = await Promise.all(roots.map(async (root) => {
    const got = await check(root, { ...flags, collect: true });
    if (!got || !got.results) return { root: path.resolve(root), error: true, results: [], summary: null };
    return got;
  }));
  let code = 0;
  for (const section of sections) {
    if (section.error) { code = Math.max(code, 2); continue; }
    code = Math.max(code, section.exitCode);
  }
  const all = sections.flatMap((s) => s.results || []);
  const count = (verdict) => all.filter((r) => r.verdict === verdict).length;
  const summary = {
    blocked: count('block'), warned: count('warn'), ok: count('ok'), unknown: count('unknown'),
    scanned: sections.reduce((n, s) => n + (s.filesScanned || 0), 0),
    networkCalls: sections.reduce((n, s) => n + ((s.summary && s.summary.networkCalls) || 0), 0),
    snapshotHits: sections.reduce((n, s) => n + ((s.summary && s.summary.snapshotHits) || 0), 0),
    snapshotDate: (sections.find((s) => s.summary && s.summary.snapshotDate) || { summary: {} }).summary.snapshotDate || null,
    ignored: sections.reduce((n, s) => n + ((s.summary && s.summary.ignored) || 0), 0),
    skipped: sections.reduce((n, s) => n + ((s.summary && s.summary.skipped) || 0), 0),
    accepted: sections.reduce((n, s) => n + ((s.summary && s.summary.accepted) || 0), 0),
    rangesChecked: sections.reduce((n, s) => n + ((s.summary && s.summary.rangesChecked) || 0), 0),
    rangesUnsatisfiable: sections.reduce((n, s) => n + ((s.summary && s.summary.rangesUnsatisfiable) || 0), 0),
    rangesUnchecked: sections.reduce((n, s) => n + ((s.summary && s.summary.rangesUnchecked) || 0), 0),
    silencedByPolicy: sections.reduce((n, s) => n + ((s.summary && s.summary.silencedByPolicy) || 0), 0)
  };

  if (flags.json) {
    const out = {
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      roots: sections.map((s) => ({
        root: s.root,
        filesScanned: s.filesScanned || 0,
        summary: s.summary,
        packages: (s.results || []).map((r) => ({
          name: r.name, ecosystem: r.ecosystem, verdict: r.verdict, rule: r.rule, reason: r.reason,
          accepted: Boolean(r.accepted), policy: r.policy || null,
          range: r.range ? { spec: r.range.spec, status: r.range.status, satisfiedBy: r.range.satisfiedBy || null } : undefined,
          evidence: evidenceFor(r),
          occurrences: (r.occurrences || []).map((o) => ({
            file: path.relative(s.root, o.file) || path.basename(o.file), line: o.line, source: o.source || 'source'
          }))
        }))
      })),
      summary
    };
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    return code;
  }

  if (flags.jsonFile) {
    const file = path.resolve(flags.jsonFile);
    fs.writeFileSync(file, JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      roots: sections.map((s) => ({
        root: s.root,
        filesScanned: s.filesScanned || 0,
        summary: s.summary,
        packages: (s.results || []).map((r) => ({
          name: r.name, ecosystem: r.ecosystem, verdict: r.verdict, rule: r.rule, reason: r.reason,
          accepted: Boolean(r.accepted), policy: r.policy || null, parents: r.parents || [],
          range: r.range ? { spec: r.range.spec, status: r.range.status, satisfiedBy: r.range.satisfiedBy || null } : undefined,
          evidence: evidenceFor(r),
          occurrences: (r.occurrences || []).map((o) => ({
            file: path.relative(s.root, o.file) || path.basename(o.file), line: o.line, source: o.source || 'source'
          }))
        }))
      })),
      summary
    }, null, 2) + '\n');
  }

  const colour = flags.color !== null ? flags.color : (!flags.ci && process.stdout.isTTY && !process.env.NO_COLOR);
  for (const section of sections) {
    process.stdout.write('\n' + (colour ? '\x1b[1m' : '') + '== ' + section.root + (colour ? '\x1b[0m' : '') + '\n');
    if (section.error) { process.stdout.write('  could not be scanned\n'); continue; }
    printReport({ root: section.root, results: section.results, summary: section.summary, colour, configPath: section.cfg && section.cfg.path });
  }
  if (flags.annotations === true) {
    for (const section of sections) for (const line of buildAnnotations(section.results || [])) process.stdout.write(line + '\n');
  }
  process.stdout.write('  ' + summary.blocked + ' blocked  ·  ' + summary.warned + ' warned  ·  ' + summary.ok +
    ' ok  ·  ' + summary.unknown + ' unchecked  across ' + sections.length + ' roots\n');
  if (flags.sarif !== null && flags.sarif !== undefined) {
    const file = path.resolve(flags.sarif || 'slopwright.sarif');
    // One SARIF run per root: a code-scanning reader shows each root's findings
    // against that root's own paths.
    const runs = sections.filter((sec) => !sec.error)
      .map((sec) => buildSarif({ results: sec.results || [], version: VERSION }).runs[0]);
    fs.writeFileSync(file, JSON.stringify({ version: '2.1.0',
      $schema: 'https://json.schemastore.org/sarif-2.1.0.json', runs }, null, 2) + '\n');
    process.stdout.write('  wrote ' + file + ' (' + runs.length + ' run(s))\n');
  }
  if (flags.junit !== null && flags.junit !== undefined) {
    const file = path.resolve(flags.junit || 'slopwright-junit.xml');
    const doc = buildJunit({ sections: sections.map((s) => ({ root: s.root, results: s.results || [], filesScanned: s.filesScanned })), version: VERSION });
    fs.writeFileSync(file, doc);
    process.stdout.write('  wrote ' + file + ' (' + sections.length + ' suite(s))\n');
  }
  if (summary.notFromRegistry > 0) {
    process.stdout.write('  ' + summary.notFromRegistry + ' spec(s) skipped: not from a public registry (workspace, file, git, url, editable)\n');
  }
  if (summary.unknown > 0) process.stdout.write('  ' + summary.unknown + ' name(s) could not be checked\n');
  if (summary.blocked > 0) process.stdout.write('  do not install until these are fixed\n');
  process.stdout.write('\n');
  return code;
}

// 11.0.0: the version question, on its own. `check` answers "is this name
// real"; `resolve` answers "would this install", from the manifest alone, and
// writes the reason for every range that fails. It reads the same scan, so the
// two commands can never disagree about a version.
// 12.0.0: the matrix, generated from the code rather than written by hand. What
// this tool can and cannot verify in each ecosystem is the one claim a reader
// should be able to check without reading the source.
function ecosystemsCommand(flags) {
  const { ECOSYSTEMS } = require('./ecosystems.js');
  const { DEFAULT_ENDPOINTS } = require('./registry.js');
  const rows = ECOSYSTEMS.map((e) => ({
    ecosystem: e.ecosystem,
    display: e.display,
    registry: e.registry,
    endpoints: e.endpoints.map((name) => ({ name, url: DEFAULT_ENDPOINTS[name] || null })),
    manifests: e.manifests,
    corpus: 'fixtures/corpus/' + e.corpus,
    fixture: 'fixtures/' + e.fixture,
    canFix: e.canFix,
    notes: e.notes
  }));
  if (flags.json) {
    process.stdout.write(JSON.stringify({ version: VERSION, count: rows.length, ecosystems: rows }, null, 2) + '\n');
    return 0;
  }
  process.stdout.write('\nslopwright ecosystems  ' + rows.length + ' registries\n\n');
  for (const row of rows) {
    process.stdout.write('  ' + row.display.padEnd(22) + row.ecosystem.padEnd(12) +
      (row.canFix ? 'fix' : '   ') + '  ' + row.registry + '\n');
    process.stdout.write('      ' + row.manifests.join(', ') + '\n');
    process.stdout.write('      ' + row.notes + '\n');
  }
  process.stdout.write('\n');
  return 0;
}

async function resolveCommand(rootArg, flags) {
  const root = path.resolve(rootArg || '.');
  // The scan runs with --json and its document is the source of truth; nothing
  // here re-implements a range.
  const captured = [];
  const original = process.stdout.write.bind(process.stdout);
  let code = 0;
  process.stdout.write = (chunk) => { captured.push(String(chunk)); return true; };
  try {
    code = await check(root, { ...flags, json: true, fix: false, dryRun: false, sarif: null, junit: null, html: null, resolve: true });
  } finally {
    process.stdout.write = original;
  }
  let scan;
  try { scan = JSON.parse(captured.join('')); } catch (e) {
    return fail('slopwright resolve: the scan produced no document to read\n');
  }
  const resolved = [];
  for (const pkg of scan.packages || []) {
    if (!pkg.range || !pkg.range.spec) continue;
    const status = pkg.range.status || 'unchecked';
    resolved.push({
      name: pkg.name,
      ecosystem: pkg.ecosystem,
      spec: pkg.range.spec,
      status,
      satisfiedBy: pkg.range.satisfiedBy || null,
      reason: status === 'satisfied' ? 'a published version satisfies ' + pkg.range.spec
        : status === 'unsatisfied' ? 'no published version satisfies ' + pkg.range.spec
        : 'this range shape was not checked'
    });
  }
  const failures = resolved.filter((r) => r.status === 'unsatisfied');
  const unchecked = resolved.filter((r) => r.status === 'unchecked');
  const doc = {
    schemaVersion: SCHEMA_VERSION,
    version: VERSION,
    root,
    resolved,
    failures,
    unchecked,
    summary: {
      ranges: resolved.length,
      satisfied: resolved.filter((r) => r.status === 'satisfied').length,
      failed: failures.length,
      unchecked: unchecked.length
    }
  };
  const schema = require(path.join(__dirname, '..', 'schema', 'resolve.schema.json'));
  const errors = require('./schema.js').validate(schema, doc);
  if (errors.length) {
    return fail('slopwright resolve: the document does not match its schema: ' + errors[0] + '\n');
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify(doc, null, 2) + '\n');
  } else {
    process.stdout.write('\n' + 'slopwright resolve' + '  ' + root + '\n\n');
    if (!resolved.length) process.stdout.write('  no version ranges found\n');
    for (const entry of resolved) {
      const label = entry.status === 'satisfied' ? 'ok   ' : entry.status === 'unsatisfied' ? 'FAIL ' : '?    ';
      process.stdout.write('  ' + label + '  ' + entry.name + '  ' + entry.ecosystem + '  ' + entry.reason +
        (entry.satisfiedBy ? ' (' + entry.satisfiedBy + ')' : '') + '\n');
    }
    process.stdout.write('\n  ' + doc.summary.satisfied + ' satisfied  ·  ' + doc.summary.failed + ' failed  ·  ' +
      doc.summary.unchecked + ' unchecked\n');
    if (doc.summary.failed) process.stdout.write('  the install would fail until these are fixed\n');
    process.stdout.write('\n');
  }
  if (failures.length) return 1;
  if (unchecked.length) {
    recordWhy(unchecked.length + ' name(s) could not be checked');
    return 2;
  }
  return 0;
}

// 17.4.0: what a change would write to one file, computed without writing it. Both the
// write and the patch read this, so a diff cannot describe something else than the fix.
function nextTextFor(change, text) {
  if (change.kind === 'spec') {
    const lines = text.split(/\r?\n/);
    const index = change.line - 1;
    if (lines[index] === undefined || !lines[index].includes(change.from)) return null;
    lines[index] = lines[index].split(change.from).join(change.to);
    return lines.join('\n');
  }
  if (change.lock) return locks.fixLockJson(text, change.from, change.to);
  const replaced = replaceNameInFile(text, change.from, change.to, change.ecosystem, change.line);
  let next = replaced ? replaced.text : text;
  if (/requirements.*\.txt$/i.test(change.file)) {
    const seen = new Set();
    next = next.split(/\r?\n/).filter((line) => {
      const key = line.trim();
      if (!key || key.startsWith('#')) return true;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).join('\n');
  }
  return next === text ? null : next;
}

function applyFixes(results, { dryRun = false, data = null, patch = false } = {}) {
  const plan = planFixes(results, data);
  if (!patch) printPlan(plan, dryRun);
  if (!plan.length) return 0;
  if (patch) {
    // 17.4.0: the diff is the review. Every file is read, the change is computed, and a
    // unified patch is printed; nothing is written.
    const touched = new Set();
    const chunks = [];
    for (const change of plan) {
      let text;
      try { text = fs.readFileSync(change.file, 'utf8'); } catch (e) { continue; }
      const next = nextTextFor(change, text);
      if (!next || next === text) continue;
      const relative = path.relative(process.cwd(), change.file);
      // A patch is applied from where it was made, so a path outside the working
      // directory is named by its base rather than by ../../.. chains.
      const rel = relative && !relative.startsWith('..') ? relative : path.basename(change.file);
      const diff = patchdiff.unified(change.file, text, next, { label: rel });
      if (diff) { chunks.push(diff); touched.add(change.file); }
    }
    process.stdout.write(chunks.join(''));
    if (!chunks.length) process.stdout.write('  no patch: every change was already in place\n');
    process.stdout.write('  ' + touched.size + ' file(s) in the patch, nothing written (--fix --dry-run --diff)\n\n');
    return touched.size;
  }
  if (dryRun) return 0;
  const touched = new Map();
  for (const change of plan) {
    let text;
    try { text = fs.readFileSync(change.file, 'utf8'); } catch (e) { continue; }
    const next = nextTextFor(change, text);
    if (!next || next === text) continue;
    fs.writeFileSync(change.file, next);
    touched.set(change.file, (touched.get(change.file) || 0) + 1);
  }
  return touched.size;
}

// What the command is actually about to install. `pip install -r backend/x.txt`
// is about backend, not about wherever the shell happens to be.
function guardTargets(command, cwd) {
  const args = command.slice(1);
  const manifests = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    // Only -r / --requirement: -c means "constraints" to pip and "run this
    // string" to sh, and guessing wrong points the scan at the wrong folder.
    if (arg === '-r' || arg === '--requirement') {
      if (args[i + 1]) manifests.push(args[i + 1]);
    } else if (arg.startsWith('--requirement=')) manifests.push(arg.slice(14));
  }
  const roots = [];
  const seen = new Set();
  for (const manifest of manifests) {
    const full = path.resolve(cwd, manifest);
    let root = null;
    try {
      root = fs.statSync(full).isDirectory() ? full : path.dirname(full);
    } catch (e) { root = null; } // a path that is not there is not a target
    if (root && !seen.has(root)) { seen.add(root); roots.push(root); }
  }
  if (!roots.length) roots.push(cwd);
  return { roots, manifests };
}

async function guard(argv, flags) {
  const sep = argv.indexOf('--');
  const command = sep >= 0 ? argv.slice(sep + 1) : argv;
  if (!command.length) {
    return fail('slopwright guard: give a command after --\n');
  }
  const { roots, manifests } = guardTargets(command, process.cwd());
  const scanFlags = { ...flags, fix: false, dryRun: false, json: false, summary: false, sarif: null,
    jsonFile: null, html: null, annotations: false, changed: null };
  for (const root of roots) {
    if (manifests.length) {
      process.stdout.write('  ' + 'guard: scanning ' + root + ' (from ' + manifests.join(', ') + ')\n');
    }
    const code = await check(root, scanFlags);
    if (code !== 0) {
      process.stderr.write('slopwright: refusing to run: ' + command.join(' ') + '\n');
      process.stderr.write('slopwright: fix the names above, then run it yourself\n');
      return code;
    }
  }
  const res = spawnSync(command[0], command.slice(1), {
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });
  if (res.error) {
    return fail('slopwright: could not run ' + command[0] + ': ' + res.error.message + '\n');
  }
  return res.status === null ? 1 : res.status;
}

// A lockfile should contain exactly what the tree needs. Anything else was put
// there by something other than a dependency.
// One rule, its sentence, and what it looks like in a real project.
function explainRule(id) {
  const { RULES } = require('./rules.js');
  let examples;
  try { examples = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'examples.json'), 'utf8')).examples; }
  catch (e) { examples = {}; }
  if (!RULES[id]) {
    process.stderr.write('slopwright: no rule called "' + id + '"\n\n');
    return fail('rules: ' + Object.keys(RULES).join(', ') + '\n');
  }
  const example = examples[id];
  const out = [];
  out.push('');
  out.push('  ' + id);
  out.push('    ' + RULES[id]);
  if (example) {
    out.push('');
    out.push('  what it looks like');
    out.push('    ' + example.name + ' (' + example.ecosystem + ') -> ' + example.verdict.toUpperCase());
    out.push('    ' + example.why);
  }
  out.push('');
  process.stdout.write(out.join('\n') + '\n');
  return 0;
}

function auditCommand(rootArg, flags) {
  const root = path.resolve(rootArg || '.');
  if (!fs.existsSync(root)) {
    return fail('slopwright: no such path: ' + root + '\n');
  }
  const report = audit(root);
  if (!report.ok) {
    return fail('slopwright audit: ' + report.reason + '\n');
  }
  const orphans = report.orphans;
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      root: report.root,
      lockfile: report.lockfile,
      topLevel: report.topLevel.length,
      entries: report.entries,
      orphans,
      summary: { orphans: orphans.length }
    }, null, 2) + '\n');
    return orphans.length ? 1 : 0;
  }
  const out = [];
  out.push('');
  out.push('slopwright  audit  ' + (path.relative(process.cwd(), root) || '.'));
  out.push('  ' + report.lockfile + ': ' + report.entries + ' package(s), ' + report.topLevel.length + ' asked for by the manifest');
  out.push('');
  if (!orphans.length) {
    out.push('  every package in the lock is reachable from something the manifest asks for');
    out.push('');
    process.stdout.write(out.join('\n') + '\n');
    return 0;
  }
  for (const orphan of orphans) {
    out.push('  ORPHAN  ' + orphan.name + (orphan.version ? '@' + orphan.version : ''));
    out.push('          ' + report.lockfile + (orphan.line ? ':' + orphan.line : '') +
      (orphan.resolved ? '  ' + orphan.resolved : ''));
  }
  out.push('');
  out.push('  ' + orphans.length + ' package(s) in the lock that nothing asks for');
  out.push('  do not install until these are explained');
  out.push('');
  process.stdout.write(out.join('\n') + '\n');
  return 1;
}

function hookCommand(sub, flags) {
  const cli = path.join(__dirname, '..', 'bin', 'slopwright.js');
  const kind = flags.prePush ? 'pre-push' : 'pre-commit';
  if (sub === 'remove') {
    const res = hook.remove(process.cwd(), kind);
    if (!res.ok) {
      return fail('slopwright hook remove: ' + res.reason + '\n');
    }
    process.stdout.write((res.deleted ? 'removed ' : 'removed the slopwright block from ') + res.file + '\n');
    return 0;
  }
  const res = hook.install(process.cwd(), cli, { force: flags.force, kind });
  if (!res.ok) {
    process.stderr.write('slopwright hook install: ' + res.reason + '\n');
    if (res.needsForce) {
      process.stderr.write('  run again with --force to append the slopwright check to your hook\n');
      process.stderr.write('  your existing hook is kept; only the slopwright block is added\n');
      recordWhy('a hook is already installed here, and --force was not given');
    }
    return 2;
  }
  process.stdout.write((res.appended ? 'appended the slopwright check to ' : 'wrote ') + res.file + '\n');
  process.stdout.write(kind === 'pre-push'
    ? 'it scans the whole tree before a push\n'
    : 'it scans the staged files, and only when the commit touches a manifest or a source file\n');
  return 0;
}

async function explainCommand(nameArg, flags) {
  if (!nameArg) {
    return fail('slopwright explain: give a package name\n');
  }
  const registry = (flags.registry || 'npm').toLowerCase();
  if (registry !== 'npm' && registry !== 'pypi') {
    return fail('slopwright explain: --registry must be npm or pypi\n');
  }
  let cfg = { config: {}, path: null, dir: process.cwd() };
  if (!flags.noConfig) {
    try { cfg = configFile.load(process.cwd()); }
    catch (err) { return fail('slopwright: ' + err.message + '\n'); }
  }
  const config = cfg.config || {};
  const failOn = flags.failOn || config.failOn || 'block';
  const cachePath = flags.cache ? path.resolve(flags.cache)
    : config.cache ? path.resolve(cfg.dir || process.cwd(), config.cache)
    : path.join(process.cwd(), '.slopwright-cache.json');
  const cache = new Cache(cachePath);
  const registries = new Registries({ cache, offline: flags.offline || config.offline === true, refresh: flags.refresh });
  if (flags.family) {
    // 13.0.0: one page for one name. A name on the bundled list is answered from the
    // list itself, so the page is the same page every time it is rendered; anything
    // else is asked for and the page says which surface answered.
    const data = loadData();
    const wanted = registry;
    const known = wanted === 'npm' ? data.npmTop.has(nameArg)
      : data.pypiTop.has(nameArg.toLowerCase().replace(/[._-]+/g, '-'));
    const info = known ? null : (wanted === 'npm' ? await registries.npm(nameArg) : await registries.pypi(nameArg));
    const verdict = wanted === 'npm'
      ? judgeNpm(nameArg, info, { popular: data.npmPopular, topNames: data.npmTop })
      : judgePypi(nameArg, info, { popular: data.pypiPopular, topNames: data.pypiTop });
    const entry = (wanted === 'npm' ? data.npmPopular : data.pypiPopular)
      .find((p) => p.name.toLowerCase() === nameArg.toLowerCase());
    const record = Snapshot.load().peek(wanted + ':' + nameArg);
    const answer = known ? 'bundled list' : (info && info.fromCache ? 'cache' : info && info.fromSnapshot ? 'snapshot' : 'registry');
    const doc = family.build({
      name: nameArg,
      ecosystem: wanted,
      data,
      facts: { popular: entry ? { weekly: entry.weekly || 0, latest: entry.latest || null } : null },
      verdict: verdict.verdict,
      rule: verdict.rule,
      reason: verdict.reason,
      source: answer,
      recorded: record && record.body
        ? { latest: record.body.latest || null, maintainers: record.body.maintainers || [] }
        : null
    });
    cache.save();
    if (flags.json) process.stdout.write(JSON.stringify(doc, null, 2) + '\n');
    else process.stdout.write(family.render(doc));
    return doc.verdict === 'block' ? 1 : doc.verdict === 'unknown' ? 2 : 0;
  }
  const result = await explain(nameArg, { data: loadData(), registries, ecosystem: registry, range: flags.range || null });
  cache.save();
  // 17.1.0: `why` is the short projection of this document, so it asks for the document
  // rather than building a second one that could disagree with it.
  if (flags.collect) return { doc: result };
  if (flags.json) {
    result.schemaVersion = SCHEMA_VERSION;
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    const colour = flags.color !== null ? flags.color : (!flags.ci && process.stdout.isTTY && !process.env.NO_COLOR);
    process.stdout.write(renderExplain(result, { colour }));
  }
  if (result.verdict === 'block') return 1;
  if (result.verdict === 'unknown') {
    recordWhy('explain could not check ' + nameArg + ': nothing answered for it');
    return 2;
  }
  if (result.verdict === 'warn' && failOn === 'warn') return 1;
  return 0;
}

// Re-records the answers shipped for --offline. This is the one command that
// writes inside the installed package, so a read-only install gets a clear error
// instead of a stack trace.
async function updateDb(names, flags = {}) {
  // 15.6.0: a team that has already scanned its estate has the answers and no
  // reason to ask the registries again. A snapshot built from that cache is the
  // same document, made offline, and a scan can be pointed at it.
  if (flags.fromCache) {
    const source = flags.cache ? path.resolve(flags.cache) : path.join(process.cwd(), '.slopwright-cache.json');
    const read = require('./cachecmd.js').read(source);
    if (read.error) {
      return fail('slopwright update-db --from-cache: ' + read.error + '\n');
    }
    const keys = Object.keys(read.entries || {});
    // An empty cache is not an empty snapshot: it is nothing to build one from.
    if (!keys.length) {
      return fail('slopwright update-db --from-cache: no entries in ' + source +
        '; run a scan with that cache first, or point --cache at one\n');
    }
    const entries = {};
    let skipped = 0;
    for (const key of keys) {
      const hit = read.entries[key];
      const value = hit && hit.v ? hit.v : hit;
      // Only an answer belongs in a snapshot. A refusal is a fact about a moment,
      // not about a name, and shipping it would turn "nobody answered" into "no".
      if (!value || (value.status !== 200 && value.status !== 404)) { skipped++; continue; }
      entries[key] = value;
    }
    if (!Object.keys(entries).length) {
      return fail('slopwright update-db --from-cache: ' + source +
        ' holds ' + keys.length + ' entr' + (keys.length === 1 ? 'y' : 'ies') +
        ', none of them an answer; there is nothing to ship\n');
    }
    const today = new Date().toISOString().slice(0, 10);
    const doc = { generated: today, source: 'built from the cache at ' + source + ' on ' + today, entries };
    const out = flags.out ? path.resolve(flags.out) : require('./snapshot.js').FILE;
    try {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, JSON.stringify(doc, null, 0) + '\n');
    } catch (err) {
      return fail('slopwright: could not write the snapshot to ' + out + ' (' + (err.code || err.message) + ')\n');
    }
    process.stdout.write('snapshot: ' + Object.keys(entries).length + ' entries from ' + source +
      (skipped ? ', ' + skipped + ' not an answer and left out' : '') + '\n  wrote ' + out + '\n');
    return 0;
  }
  // 11.5.0: the Hackage index is a list of every package name, and it is the one
  // thing a Haskell scan needs before it can say anything at all.
  // 11.6.0: the General registry is one TOML file listing every package with its
  // UUID, so the index is built from it in one request.
  if (names.includes('julia')) {
    const file = path.join(process.cwd(), '.slopwright', 'julia-registry.json');
    const res = await fetchTextSafe('https://raw.githubusercontent.com/JuliaRegistries/General/master/Registry.toml');
    if (!res) {
      return fail('slopwright update-db julia: the General registry did not answer\n');
    }
    const packages = {};
    for (const line of res.split(/\r?\n/)) {
      const m = line.match(/^([0-9a-f-]{36})\s*=\s*\{\s*name\s*=\s*"([^"]+)"/i);
      if (m) packages[m[2]] = m[1];
    }
    if (!Object.keys(packages).length) {
      return fail('slopwright update-db julia: the registry file had no packages this reader recognises\n');
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({
      generated: new Date().toISOString().slice(0, 10),
      source: 'https://raw.githubusercontent.com/JuliaRegistries/General/master/Registry.toml',
      count: Object.keys(packages).length,
      packages
    }) + '\n');
    process.stdout.write('  wrote ' + file + ' (' + Object.keys(packages).length + ' packages)\n');
    return 0;
  }
  if (names.includes('hackage')) {
    const file = path.join(process.cwd(), '.slopwright', 'hackage-index.txt');
    const res = await fetchTextSafe('https://hackage.haskell.org/packages/names');
    if (!res) {
      return fail('slopwright update-db hackage: hackage.haskell.org did not answer\n');
    }
    // The page is HTML: every package is a /package/<name> link, and that link is
    // the name. Anything that is not a name is dropped rather than guessed at.
    const names = [...new Set([...res.matchAll(/href="\/package\/([A-Za-z0-9][A-Za-z0-9._-]*)"/g)].map((m) => m[1]))].sort();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '# Hackage package names, from https://hackage.haskell.org/packages/names on ' +
      new Date().toISOString().slice(0, 10) + '\n' + names.join('\n') + '\n');
    process.stdout.write('  wrote ' + file + ' (' + names.length + ' names)\n');
    return 0;
  }
  const snap = Snapshot.load();
  const keys = [...new Set([...Object.keys(snap.entries), ...names.map((n) => (
    /^(npm|pypi):/.test(n) ? n : 'npm:' + n))])];
  const cache = new Cache(path.join(require('os').tmpdir(), 'slopwright-update-db.json'));
  const registries = new Registries({ cache, refresh: true });
  const entries = {};
  let failed = 0;

  const meta = keys.filter((k) => !k.startsWith('dl:'));
  const infos = await mapLimit(meta, CONCURRENCY, async (key) => {
    const [kind, ...rest] = key.split(':');
    const name = rest.join(':');
    return kind === 'pypi' ? registries.pypi(name) : registries.npm(name);
  });
  meta.forEach((key, i) => {
    if (infos[i]) entries[key] = infos[i];
    else failed++;
  });

  const npmNames = meta.filter((k) => k.startsWith('npm:') && entries[k] && entries[k].status === 200)
    .map((k) => k.slice(4));
  const downloads = npmNames.length ? await registries.npmDownloadsBulk(npmNames) : new Map();
  for (const [name, weekly] of downloads) entries['dl:' + name] = { status: 200, body: { weekly } };

  const doc = { generated: new Date().toISOString().slice(0, 10),
    source: 'registry.npmjs.org and pypi.org, recorded answers', entries };
  try {
    fs.writeFileSync(require('./snapshot.js').FILE, JSON.stringify(doc, null, 0) + '\n');
  } catch (err) {
    return fail('slopwright: could not write the snapshot (' + err.code + '). A read-only install cannot update it.\n');
  }
  process.stdout.write('snapshot: ' + Object.keys(entries).length + ' entries' +
    (failed ? ', ' + failed + ' could not be refreshed' : '') + '\n');
  return failed ? 2 : 0;
}

// A diagnostic that cannot be read is a diagnostic nobody runs twice, so the
// JSON shape is stable and the text is one line per check.
async function doctorCommand(flags) {
  const root = path.resolve(flags.changed && flags.changed !== 'HEAD' ? flags.changed : process.cwd());
  const registryOptions = buildRegistryOptions(flags);
  if (registryOptions.error) {
    return fail('slopwright: ' + registryOptions.error + '\n');
  }
  const result = await doctor({
    root,
    flags,
    dataDir: path.join(__dirname, '..', 'data'),
    snapshotFile: require('./snapshot.js').FILE,
    version: VERSION,
    registryOptions
  });
  // 17.8.0: --fix repairs the three mechanical checks and refuses the rest with the reason.
  if (flags.fix) {
    const rows = repair(result, {
      root,
      flags,
      snapshotFile: require('./snapshot.js').FILE,
      configPath: flags.config || null
    });
    if (flags.json) process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, root, repairs: rows }, null, 2) + '\n');
    else process.stdout.write(renderRepair(rows));
    return rows.some((r) => r.status === 'refused') ? 1 : 0;
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      root,
      checks: result.checks,
      stale: result.stale,
      summary: result.sentence,
      exitCode: result.exitCode
    }, null, 2) + '\n');
  } else {
    process.stdout.write(renderDoctor(result));
  }
  return result.exitCode;
}

// 9.4.0: what a policy change would do. Two files, both read the way a scan reads them,
// and a list of what moved: which rules got stricter or looser, which names were
// silenced, which settings changed. A policy lands on everyone's build at once.
function policyDiffCommand(rest, flags) {
  if (rest.length !== 2) {
    return fail('slopwright policy diff: give two policy files\n');
  }
  const loaded = [];
  for (const file of rest) {
    try {
      loaded.push(configFile.loadPolicy(file, null));
    } catch (err) {
      return fail('slopwright: ' + err.message + '\n');
    }
  }
  // 13.7.0: the same diff, asked about the names a reviewer already signed off.
  if (flags.againstBaseline) {
    const baselinePath = path.resolve(flags.againstBaseline);
    let doc;
    try { doc = JSON.parse(fs.readFileSync(baselinePath, 'utf8')); }
    catch (err) {
      return fail('slopwright: cannot read the baseline at ' + baselinePath + ': ' + (err.code || err.message) + '\n');
    }
    const parsed = policy.parseBaseline(doc, baselinePath);
    if (parsed.error) {
      return fail('slopwright: ' + parsed.error + '\n');
    }
    const against = policy.diffAgainstBaseline(loaded[0].policy, loaded[1].policy, [...parsed.entries.values()]);
    if (flags.json) {
      process.stdout.write(JSON.stringify({
        schemaVersion: SCHEMA_VERSION, version: VERSION,
        from: loaded[0].path, to: loaded[1].path, baseline: baselinePath,
        accepted: against.counts, unaccepted: against.unaccepted,
        stillAccepted: against.stillAccepted, newlyAccepted: against.newlyAccepted,
        summary: against.sentence
      }, null, 2) + '\n');
    } else {
      process.stdout.write(policy.renderAgainstBaseline(against, loaded[0].path, loaded[1].path, baselinePath));
    }
    return 0;
  }
  const result = policy.diffPolicies(loaded[0].policy, loaded[1].policy);
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      from: loaded[0].path,
      to: loaded[1].path,
      changes: result.changes,
      counts: result.counts,
      summary: result.sentence
    }, null, 2) + '\n');
  } else {
    process.stdout.write(policy.renderDiff(result, loaded[0].path, loaded[1].path));
  }
  return 0;
}

// 8.9.0: the history page. A reading of the record, not a scan: it opens the file
// the scans appended to, and writes what a person can still read a month later.
// 19.9.0: the limits page, printed. A promise on a plan page is a promise nobody can grep;
// this prints the annotations the code itself carries.
function limitsCommand(flags) {
  const list = limits.annotations();
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, limits: list }, null, 2) + '\n');
    return 0;
  }
  process.stdout.write(limits.build(list));
  return 0;
}

// 19.2.0: the conformance suite. The cases are data, so another implementation can be
// held to the same ones this binary is, and a deliberately broken binary has to fail them.
function conformanceCommand(flags) {
  const binary = flags.binary || process.execPath;
  const args = flags.binary ? [] : [path.join(__dirname, '..', 'bin', 'slopwright.js')];
  const casesFile = flags.cases ? path.resolve(flags.cases) : path.join(__dirname, '..', 'data', 'conformance.json');
  const loaded = conformance.load(casesFile);
  if (loaded.error) return fail('slopwright: ' + loaded.error + '\n');
  const cache = path.join(__dirname, '..', 'test', 'fixtures', 'cache.json');
  // A binary with its own arguments is run through a shim so the case arguments still land
  // in the right place.
  const results = [];
  for (const testCase of loaded.cases) {
    const command = flags.binary ? binary : process.execPath;
    const caseArgs = flags.binary ? (testCase.args || []) : args.concat(testCase.args || []);
    results.push(conformance.runCase(command, { ...testCase, args: caseArgs },
      { cwd: path.join(__dirname, '..'), cache }));
  }
  const failed = results.filter((result) => !result.ok);
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, binary,
      cases: results.length, passed: results.length - failed.length, failed: failed.length, results }, null, 2) + '\n');
  } else {
    for (const result of results) {
      process.stdout.write('  ' + (result.ok ? 'pass' : 'FAIL').padEnd(5) + ' ' + result.id +
        (result.ok ? '' : ': ' + result.failures.join('; ')) + '\n');
    }
    process.stdout.write('  ' + (results.length - failed.length) + ' of ' + results.length + ' case(s) passed\n');
  }
  return failed.length ? 1 : 0;
}

// 19.0.0: what was known on a date, out of a directory of scans, histories and policies.
// The answer names the file each part of it came from, because an answer nobody can check
// is a claim, and a claim is what an auditor is there to test.
function auditTrailCommand(dirArg, flags) {
  if (!dirArg) return fail('slopwright: audit-trail needs a directory: slopwright audit-trail <dir> --on 2026-12-05\n');
  const dir = path.resolve(dirArg);
  if (!fs.existsSync(dir)) return fail('slopwright: no such path: ' + dir + '\n');
  const on = flags.on || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(on))) {
    return fail('slopwright: --on takes a date, YYYY-MM-DD\n');
  }
  const result = auditTrail.reconstruct(dir, String(on));
  const known = Boolean(result.scan || result.policy || result.history.length);
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, dir, known,
      answer: auditTrail.sentence(result), ...result }, null, 2) + '\n');
  } else {
    process.stdout.write('  ' + auditTrail.sentence(result) + '\n');
    for (const source of result.sources) {
      process.stdout.write('    from ' + source.file + ': ' + source.used +
        (source.at ? ' (' + String(source.at).slice(0, 10) + (source.atFrom === 'file' ? ', a file time' : '') + ')' : '') + '\n');
    }
    if (result.scan) {
      for (const finding of result.scan.findings.slice(0, 20)) {
        process.stdout.write('      ' + finding.verdict.toUpperCase() + ' ' + finding.ecosystem + ':' + finding.name +
          (finding.reason ? ' - ' + finding.reason : '') + '\n');
      }
    }
    if (result.policy) {
      for (const waiver of result.policy.waivers.filter((w) => w.inForce)) {
        process.stdout.write('      WAIVED ' + waiver.name + (waiver.until ? ' until ' + waiver.until : '') +
          (waiver.reason ? ' because ' + waiver.reason : '') + '\n');
      }
    }
  }
  if (!known) {
    // Nothing recorded is an answer, but it is not a clean one: a date before anything was
    // written cannot be reconstructed, and saying so is different from saying "nothing found".
    recordWhy('nothing was recorded on or before ' + on + ' in ' + dir);
    return 2;
  }
  return 0;
}

// 18.9.0: the export an auditor reads. It runs the scan itself so the file and the
// report cannot disagree, and it copies the decisions in rather than pointing at a config
// that may not exist by the time somebody reads this.
async function auditExportCommand(rootArg, flags) {
  const root = path.resolve(rootArg || process.cwd());
  const collected = await check(root, { ...flags, collect: true, quiet: true, json: false, jsonFile: null });
  if (!collected || !collected.results) {
    // A run that could not scan has nothing to export, and 2 without a reason is the code
    // a log keeps while the explanation is lost.
    recordWhy('the scan could not run, so there is nothing to export');
    return 2;
  }
  const decisionReport = decisions.report({ root, flags, baselinePath: flags.baseline || null });
  const catalogue = ruleCatalogue();
  const loaded = (() => { try { return configFile.loadWithPolicy(root, flags.config || null, flags.policyFile || null); } catch (err) { return { config: {} }; } })();
  const configured = (loaded.config && loaded.config.rules) || {};
  const rules = catalogue.map((rule) => ({ id: rule.id, severity: configured[rule.id] || rule.severity || null }));
  const doc = auditExport.build({
    root,
    version: VERSION,
    findings: collected.results.map((r) => packageRecord(r, root)),
    decisions: decisionReport.decisions,
    rules,
    counts: collected.summary ? { blocked: collected.summary.blocked, warned: collected.summary.warned,
      ok: collected.summary.ok, unknown: collected.summary.unknown } : null,
    history: flags.history ? path.resolve(flags.history) : null
  });
  const file = auditExport.write(flags.out || path.join(root, 'slopwright-audit.json'), doc);
  const coverage = auditExport.audit(doc, collected.results.map((r) => packageRecord(r, root)));
  if (!coverage.ok) {
    return fail('slopwright: the export does not carry every finding: ' + coverage.problems.join('; ') + '\n');
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, file,
      findings: doc.findings.length, decisions: doc.decisions.length, rules: doc.rules.length }, null, 2) + '\n');
  } else {
    process.stdout.write('  wrote the audit export to ' + file + ' (' + doc.findings.length + ' finding(s), ' +
      doc.decisions.length + ' decision(s), ' + doc.rules.length + ' rule(s))\n');
  }
  return 0;
}

// 18.5.0: the run as an in-toto statement, and the check for one. The statement is
// built from the manifest, never from a second reading of the scan, so the subjects and
// the record they claim to speak for cannot drift apart.
function attestCommand(arg, flags) {
  if (flags.verify) {
    if (!arg) return fail('slopwright: attest --verify needs the statement file\n');
    const result = attestation.verify(arg, { manifestPath: flags.manifest || null });
    if (result.error) return fail('slopwright: ' + result.error + '\n');
    if (flags.json) {
      process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION,
        statement: path.resolve(arg), manifest: result.manifestPath, manifestState: result.manifestState,
        subjects: result.rows.length, ok: result.ok.length, bad: result.bad.length, rows: result.rows }, null, 2) + '\n');
    } else {
      for (const row of result.bad) {
        process.stdout.write('  ' + row.state + '  ' + row.name +
          (row.state === 'file changed' ? ' (recorded ' + String(row.statement).slice(0, 12) + ', now ' + String(row.file).slice(0, 12) + ')' : '') + '\n');
      }
      process.stdout.write('  ' + result.manifestState + '  ' + result.manifestPath + '\n');
      process.stdout.write('  ' + result.ok.length + ' subject(s) as attested' +
        (result.bad.length ? ', ' + result.bad.length + ' not' : '') + '\n');
    }
    return result.bad.length || result.manifestState === 'manifest changed' ? 1 : 0;
  }
  if (!arg) return fail('slopwright: attest needs a run manifest: slopwright attest run-manifest.json\n');
  const read = runManifest.read(arg);
  if (read.error) return fail('slopwright: ' + read.error + '\n');
  // The findings come from the JSON report the manifest records, when the run wrote one.
  // A statement that names no findings is still a statement about files; it just has less
  // to say, and it says so with null rather than an empty list that reads as "none".
  let findings = null;
  const jsonArtifact = (read.doc.artifacts || []).find((artifact) => artifact.kind === 'json');
  if (jsonArtifact) {
    const reportFile = path.isAbsolute(jsonArtifact.path) ? jsonArtifact.path
      : path.resolve(path.dirname(path.resolve(arg)), jsonArtifact.path);
    try {
      const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
      findings = {
        counts: (report.summary && {
          blocked: report.summary.blocked, warned: report.summary.warned,
          ok: report.summary.ok, unknown: report.summary.unknown
        }) || null,
        packages: (report.packages || []).filter((p) => p.verdict === 'block' || p.verdict === 'warn')
          .slice(0, 500).map((p) => ({ name: p.name, ecosystem: p.ecosystem, verdict: p.verdict, rule: p.rule || null, reason: p.reason || null }))
      };
    } catch (err) {
      findings = null;
    }
  }
  const statement = attestation.build(arg, read.doc, { findings });
  const out = attestation.write(flags.out || path.join(path.dirname(path.resolve(arg)), 'attestation.json'), statement);
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, statement: out,
      subjects: statement.subject.length, findings: findings ? findings.packages.length : null }, null, 2) + '\n');
  } else {
    process.stdout.write('  wrote the statement to ' + out + ' (' + statement.subject.length + ' subject(s)' +
      (findings ? ', ' + findings.packages.length + ' finding(s)' : ', no findings recorded') + ')\n');
  }
  return 0;
}

// 18.3.0: the manifest of a run, checked against the files it names. A report that was
// edited after the run, or lost, is caught here by name; a file that still matches says
// only that it is the file this run wrote, not who ran it.
function manifestCommand(file, flags) {
  if (!file) return fail('slopwright: manifest needs the manifest file: slopwright manifest run-manifest.json\n');
  const result = runManifest.verify(file);
  if (result.error) return fail('slopwright: ' + result.error + '\n');
  const doc = result.doc;
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, file: path.resolve(file),
      runId: doc.runId || null, tool: doc.tool || null, at: doc.at || null, root: doc.root || null,
      checked: result.rows.length, ok: result.ok.length, changed: result.changed.length, missing: result.missing.length,
      files: result.rows }, null, 2) + '\n');
  } else {
    for (const row of result.rows) {
      if (row.state === 'ok') continue;
      process.stdout.write('  ' + row.state + '  ' + row.path +
        (row.state === 'changed' ? ' (recorded ' + String(row.expected).slice(0, 12) + ', now ' + String(row.actual).slice(0, 12) + ')' : '') + '\n');
    }
    process.stdout.write('  ' + result.ok.length + ' file(s) as recorded' +
      (result.changed.length ? ', ' + result.changed.length + ' changed' : '') +
      (result.missing.length ? ', ' + result.missing.length + ' missing' : '') +
      (doc.runId ? ' (run ' + doc.runId + ')' : '') + '\n');
  }
  return result.changed.length || result.missing.length ? 1 : 0;
}

function historyCommand(rootArg, flags) {
  const root = path.resolve(rootArg || process.cwd());
  const file = flags.history ? path.resolve(flags.history) : path.join(root, '.slopwright-history.jsonl');
  const read = history.read(file);
  if (read.error) {
    return fail('slopwright: ' + read.error + '\n');
  }
  if (!read.entries.length) {
    return fail('slopwright: no recorded runs in ' + file + '; run a scan with --history first\n');
  }
  // 18.8.0: a monorepo and a single repository can share one record. The root each entry
  // was recorded for is what keeps them apart, so a query per root answers about that root
  // and says how many runs it left out rather than quietly averaging two projects together.
  const rootFilter = flags.root ? path.resolve(flags.root) : null;
  const entries = rootFilter
    ? read.entries.filter((entry) => entry.root && path.resolve(entry.root) === rootFilter)
    : read.entries;
  if (rootFilter && !entries.length) {
    return fail('slopwright: no recorded runs for ' + rootFilter + ' in ' + file + '\n');
  }
  // 18.1.0: fold runs that record exactly the same thing. Every change stays; the quiet
  // nights become one line that says how many they were.
  if (flags.compact) {
    const before = history.changes(read.entries);
    const folded = history.compact(read.entries);
    const after = history.changes(folded.entries);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      return fail('slopwright: compaction would lose a change, so nothing was written\n');
    }
    if (!flags.dryRun) {
      const tmp = file + '.compact';
      fs.writeFileSync(tmp, folded.entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
      fs.renameSync(tmp, file);
    }
    if (flags.json) {
      process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, file,
        before: read.entries.length, after: folded.entries.length, folded: folded.folded,
        changes: after.length, written: !flags.dryRun }, null, 2) + '\n');
    } else {
      process.stdout.write('  ' + folded.folded + ' run(s) folded, ' + read.entries.length + ' entries became ' +
        folded.entries.length + ', ' + after.length + ' change(s) kept' +
        (flags.dryRun ? ' (dry run, nothing written)' : '') + '\n');
    }
    return 0;
  }
  // 18.7.0: retention. An entry a live waiver cites is the evidence that decision was
  // taken against, so it stays and is named; the rest older than the cutoff go. A dry run
  // says what would happen and writes nothing.
  if (flags.keep !== undefined && flags.keep !== null) {
    if (!Number.isFinite(flags.keep) || flags.keep < 0) {
      return fail('slopwright: --keep takes a number of days\n');
    }
    // The waivers in force, and the run each one cites. An expired waiver is not in force:
    // it no longer silences anything, so it cannot hold an entry hostage.
    const today = new Date().toISOString().slice(0, 10);
    const cited = new Map();
    try {
      const loaded = configFile.loadWithPolicy(root, flags.config || null, flags.policyFile || null);
      for (const raw of (loaded.config || {}).ignore || []) {
        const entry = typeof raw === 'string' ? { name: raw } : raw;
        if (!entry.run) continue;
        if (entry.until && entry.until < today) continue;
        if (!cited.has(entry.run)) cited.set(entry.run, entry.name);
      }
    } catch (err) {
      return fail('slopwright: ' + err.message + '\n');
    }
    const split = history.retention(read.entries, flags.keep);
    const protectedEntries = [];
    const pruned = [];
    for (const entry of split.drop) {
      if (entry.runId && cited.has(entry.runId)) protectedEntries.push(entry);
      else pruned.push(entry);
    }
    const kept = split.keep.concat(protectedEntries);
    // The order of the file is the order runs happened in; sorting by time keeps that
    // true after a protected entry is carried forward.
    kept.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
    if (!flags.dryRun) {
      const tmp = file + '.keep';
      fs.writeFileSync(tmp, kept.map((e) => JSON.stringify(e)).join('\n') + (kept.length ? '\n' : ''));
      fs.renameSync(tmp, file);
    }
    if (flags.json) {
      process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, file,
        keepDays: flags.keep, cutoff: split.cutoff, before: read.entries.length, kept: kept.length,
        dropped: pruned.length,
        protected: protectedEntries.map((entry) => ({ runId: entry.runId || null, at: entry.at || null, waiver: cited.get(entry.runId) })),
        written: !flags.dryRun }, null, 2) + '\n');
    } else {
      process.stdout.write('  kept ' + kept.length + ' of ' + read.entries.length + ' entries (older than ' +
        split.cutoff.slice(0, 10) + ' would go)' +
        (pruned.length ? ', ' + pruned.length + ' dropped' : '') +
        (flags.dryRun ? ' (dry run, nothing written)' : '') + '\n');
      for (const entry of protectedEntries) {
        process.stdout.write('  kept ' + (entry.at || 'an undated run') + ' (run ' + (entry.runId || 'no id') +
          '): a live waiver cites it: ' + cited.get(entry.runId) + '\n');
      }
    }
    return 0;
  }

  // 18.2.0: sign every unsigned entry, or report which of the three each one is.
  if (flags.sign) {
    let key;
    try { key = fs.readFileSync(path.resolve(flags.sign), 'utf8'); }
    catch (err) { return fail('slopwright: could not read the signing key at ' + flags.sign + ': ' + (err.code || err.message) + '\n'); }
    let signed = 0;
    const next = read.entries.map((entry) => {
      if (entry.sig) return entry;
      signed++;
      return history.signEntry(entry, key);
    });
    const tmp = file + '.signed';
    fs.writeFileSync(tmp, next.map((e) => JSON.stringify(e)).join('\n') + '\n');
    fs.renameSync(tmp, file);
    if (flags.json) {
      process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, file, signed, entries: next.length }, null, 2) + '\n');
    } else {
      process.stdout.write('  signed ' + signed + ' entr' + (signed === 1 ? 'y' : 'ies') + ' in ' + file + '\n');
    }
    return 0;
  }
  if (flags.verifySignatures) {
    let key;
    try { key = fs.readFileSync(path.resolve(flags.verifySignatures), 'utf8'); }
    catch (err) { return fail('slopwright: could not read the public key at ' + flags.verifySignatures + ': ' + (err.code || err.message) + '\n'); }
    const report = history.verifyAll(read.entries, key);
    if (flags.json) {
      process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, file,
        runs: read.entries.length, valid: report.valid, invalid: report.invalid, unsigned: report.unsigned,
        rows: report.rows }, null, 2) + '\n');
    } else {
      process.stdout.write('  ' + read.entries.length + ' run(s): ' + report.valid + ' valid, ' +
        report.invalid + ' invalid, ' + report.unsigned + ' unsigned' +
        (report.unsigned ? '\n  an unsigned entry is not evidence of a problem: it is evidence of nothing' : '') + '\n');
      for (const row of report.rows) process.stdout.write('    ' + row.state.padEnd(8) + ' ' + (row.at || 'no time') + '\n');
    }
    return report.invalid > 0 ? 1 : 0;
  }
  const limit = Number.isFinite(flags.limit) && flags.limit > 0 ? flags.limit : 20;
  const rows = history.trend(entries, limit);
  const changes = history.transitions(entries, limit);
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      file,
      root: rootFilter,
      runs: entries.length,
      roots: new Set(entries.map((entry) => entry.root || null)).size,
      rows,
      changes
    }, null, 2) + '\n');
    return 0;
  }
  if (flags.html) {
    const target = path.resolve(flags.html);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, history.renderPage({
      file,
      entries,
      rows,
      changes,
      version: VERSION,
      generatedAt: new Date().toISOString().replace('T', ' ').slice(0, 19)
    }));
    process.stderr.write('slopwright: wrote ' + target + ' (' + entries.length + ' run(s))\n');
    return 0;
  }
  process.stdout.write(history.renderTrend(rows, file));
  return 0;
}

// 8.8.0: a policy file drafted from the repository rather than from a template. It
// reads manifests only: no registry, no cache, no scan of the network.
function policyInitCommand(rootArg, flags) {
  const root = path.resolve(rootArg || process.cwd());
  // 13.5.0: from a baseline, so the names a project already accepts become dated
  // waivers with reasons and an owner instead of a permanent silence.
  if (flags.fromBaseline) {
    const result = policy.initFromBaseline({
      root,
      baseline: flags.fromBaseline,
      owner: flags.owner || null,
      until: flags.until || null,
      out: flags.out || null,
      force: Boolean(flags.force)
    });
    if (flags.json) {
      process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, root,
        path: result.path, wrote: result.wrote, findings: result.findings, settings: result.settings,
        warnings: result.warnings, errors: result.errors,
        summary: result.sentence || result.errors.join('; '), exitCode: result.exitCode }, null, 2) + '\n');
    } else if (result.wrote) {
      process.stdout.write('  ' + result.sentence + '\n');
    } else {
      process.stderr.write('slopwright: ' + result.errors.join('; ') + '\n');
    }
    return result.exitCode;
  }
  const result = policy.init({ root, out: flags.out || null, force: Boolean(flags.force), configPath: flags.config || null });
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      root,
      path: result.path,
      wrote: result.wrote,
      settings: result.settings,
      detected: result.found,
      skipped: result.skipped,
      warnings: result.warnings,
      errors: result.errors,
      summary: result.sentence || result.errors.join('; '),
      exitCode: result.exitCode
    }, null, 2) + '\n');
  } else if (result.wrote) {
    process.stdout.write(policy.renderInit(result));
  } else {
    process.stderr.write(policy.renderInit(result));
  }
  return result.exitCode;
}

// 14.0.0: `policy bundle`. A policy and everything it needs, as one directory with a
// manifest and a checksum per file, so it can be copied, reviewed and applied with one
// flag.
function policyBundleCommand(rest, flags) {
  const policyArg = rest[0];
  if (!policyArg) {
    return fail('slopwright policy bundle: give a policy file (and --out <dir>)\n');
  }
  if (!flags.out) {
    return fail('slopwright policy bundle: give --out <dir>, the directory to write the bundle into\n');
  }
  const built = bundle.build({
    policyPath: path.resolve(policyArg),
    out: flags.out,
    extra: flags.with || [],
    force: Boolean(flags.force)
  });
  if (built.error) {
    return fail('slopwright: ' + built.error + '\n');
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION,
      dir: built.dir, manifest: built.manifest, summary: 'wrote ' + built.dir + ': ' + built.manifest.files.length + ' file(s)' }, null, 2) + '\n');
  } else {
    process.stdout.write('  wrote ' + built.dir + ': ' + built.manifest.files.length + ' file(s)\n');
    for (const file of built.manifest.files) process.stdout.write('    ' + file.path + '  ' + file.sha256.slice(0, 12) + '  (' + file.role + ')\n');
  }
  return 0;
}

// 13.9.0: `policy test`. The examples a policy carries, run against the rule engine with
// the network off: the answers come from the cache and the bundled snapshot, never from
// a registry, so the test is the same test on every machine and in CI.
async function policyTestCommand(fileArg, flags) {
  const file = path.resolve(fileArg || process.cwd());
  let loaded;
  try { loaded = configFile.loadPolicy(file, null); }
  catch (err) { return fail('slopwright: ' + err.message + '\n'); }
  const examples = loaded.policy.examples || [];
  if (!examples.length) {
    return fail('slopwright: ' + loaded.path + ' carries no examples; add an "examples" list of name and expect\n');
  }
  const cachePath = flags.cache ? path.resolve(flags.cache) : path.join(path.dirname(loaded.path), '.slopwright-cache.json');
  const cache = new Cache(cachePath);
  const registries = new Registries({ cache, offline: true });
  const data = loadData();
  const results = [];
  for (const example of examples) {
    const ecosystem = example.ecosystem || 'npm';
    let info = null;
    let judged;
    if (ecosystem === 'npm') {
      info = await registries.npm(example.name);
      judged = judgeNpm(example.name, info, { popular: data.npmPopular, topNames: data.npmTop });
    } else if (ecosystem === 'pypi') {
      info = await registries.pypi(example.name);
      judged = judgePypi(example.name, info, { popular: data.pypiPopular, topNames: data.pypiTop });
    } else {
      results.push({ name: example.name, expect: example.expect, got: 'not-run', pass: false,
        reason: 'policy test reads npm and PyPI examples; ' + ecosystem + ' has no offline judge here', ecosystem });
      continue;
    }
    const applied = policy.applySeverity(loaded.policy.rules, judged);
    results.push({
      name: example.name,
      ecosystem,
      expect: example.expect,
      got: applied.verdict,
      rule: applied.rule,
      policy: applied.policy,
      reason: judged.reason,
      pass: applied.verdict === example.expect
    });
  }
  cache.save();
  const failed = results.filter((r) => !r.pass).length;
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, policyFile: loaded.path,
      results, summary: { examples: results.length, failed }, exitCode: failed ? 1 : 0 }, null, 2) + '\n');
  } else {
    process.stdout.write(policy.renderExamples(results));
  }
  return failed ? 1 : 0;
}

// The linter reads what the tool would believe, and touches nothing else: no
// scan, no registry, no cache.
function policyCommand(rootArg, flags) {
  const root = path.resolve(rootArg || process.cwd());
  // A policy file can be linted on its own, before any repository uses it.
  if (flags.policyFile) {
    let loaded = null;
    try {
      loaded = configFile.loadPolicy(flags.policyFile, null);
    } catch (err) {
      return fail('slopwright: ' + err.message + '\n');
    }
    const keys = Object.keys(loaded.policy);
    // The file is validated against the schema it ships, so "it parses" is not the only
    // claim: the shape is checked too, and a shape error is a refusal.
    const schema = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'schema', 'policy.schema.json'), 'utf8'));
    const problems = require('./schema.js').validate(schema, loaded.policy);
    if (problems.length) {
      for (const problem of problems) {
        process.stderr.write('slopwright: ' + loaded.path + ': ' + problem + '\n');
        recordWhy(loaded.path + ': ' + problem);
      }
      return 2;
    }
    const sentence = 'policy file ' + loaded.path + ': ' + keys.length + ' setting(s)' +
      (keys.length ? ' (' + keys.join(', ') + ')' : '') + ', valid against schema/policy.schema.json';
    // 13.1.0: a policy that extends others is reported as the chain it is, because
    // the file a reviewer opens is the last link and not the whole instruction.
    const chain = loaded.chain || [loaded.path];
    // 13.2.0: the document version, and what it means when the file does not say.
    const versionLine = 'policyVersion' in loaded.policy
      ? 'policyVersion  ' + loaded.policy.policyVersion + ' (as written)'
      : 'policyVersion  none written: read as ' + configFile.POLICY_VERSION + ', the only shape this tool knows';
    const extendsLine = chain.length > 1
      ? 'extends  ' + chain.join(' -> ') + ' (' + chain.length + ' files, flattened; a child wins on every key it sets)'
      : 'extends  none (one file)';
    // 13.3.0: the waivers in the file, judged the same way the linter judges them.
    const ignores = (loaded.policy.ignore || []).map((e) => (typeof e === 'string' ? { name: e } : e));
    const waivers = policy.waiverReport(ignores, { expired: true });
    const waiverLine = !waivers.count ? 'waivers  none: nothing is silenced'
      : waivers.problems.length ? 'warn     waivers  ' + waivers.problems.join('; ')
        : 'waivers  ' + waivers.count + ' complete: each has a reason, an owner and a date';
    // 13.4.0: the budget, counted the same way the linter counts it.
    // 13.8.0: who wrote it. Unsigned is reported as unsigned; a signature that does
    // not match the file is a refusal.
    const sig = policy.signatureState({ policyPath: loaded.path, keyPath: flags.policyKey || null, parsed: loaded.policy });
    const sigLine = 'signature  ' + sig.status + ': ' + sig.why;
    const budget = loaded.policy.waiverBudget || null;
    const counted = budget ? policy.budgetReport(ignores, budget) : null;
    const budgetLine = !counted ? null : (counted.ok ? 'budget   ' + counted.detail : 'FAIL     budget   ' + counted.detail);
    const exitCode = sig.status === 'invalid' ? 2 : counted && !counted.ok ? 2 : waivers.problems.length ? 1 : 0;
    if (flags.json) {
      process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION,
        policyFile: loaded.path, keys, chain, policyVersion: loaded.policy.policyVersion || null,
        waivers: { count: waivers.count, problems: waivers.problems }, budget: counted, signature: sig,
        summary: sentence, extends: extendsLine, exitCode }, null, 2) + '\n');
    } else {
      process.stdout.write(sentence + '\n');
      process.stdout.write(versionLine + '\n');
      process.stdout.write(extendsLine + '\n');
      process.stdout.write(waiverLine + '\n');
      if (budgetLine) process.stdout.write(budgetLine + '\n');
      process.stdout.write(sigLine + '\n');
    }
    return exitCode;
  }
  // 23.7.0: inheritance that cannot be printed is inheritance nobody trusts. `--fleet` lints
  // every root against the policy it actually runs with, and prints the layers it was built
  // from, so a person can see the fleet policy and the root override side by side.
  if (flags.fleet) {
    const file = typeof flags.fleet === 'string' && flags.fleet !== true ? flags.fleet : fleet.NAME;
    const found = fleet.read(file);
    if (!found.ok) return fail('slopwright: ' + found.reason + '\n');
    const perRoot = [];
    for (const entry of found.roots) {
      if (!entry.exists) {
        perRoot.push({ path: entry.label, checks: [{ name: 'root', status: 'fail', detail: 'the root is not there' }], exitCode: 2 });
        continue;
      }
      // A root that names no policy of its own runs under the fleet's, so that is the policy
      // the lint reads - otherwise the block would claim a root runs with defaults.
      const linted = policy.lint({ root: entry.path, flags: { ...flags, fleet: null,
        policyFile: entry.ownPolicy ? entry.policy : (flags.policyFile || found.policy) } });
      perRoot.push({ path: entry.label, policy: entry.policy, ownPolicy: entry.ownPolicy,
        checks: linted.checks, warnings: linted.warnings, errors: linted.errors, exitCode: linted.exitCode });
    }
    const worst = perRoot.some((r) => r.exitCode === 2) ? 2 : perRoot.some((r) => r.exitCode === 1) ? 1 : 0;
    if (flags.json) {
      process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION,
        file: found.file, policy: found.policy, roots: perRoot, exitCode: worst }, null, 2) + '\n');
      return worst;
    }
    const lines = ['slopwright  policy lint  --fleet', '', '  ' + found.file, ''];
    for (const r of perRoot) {
      lines.push('  ' + r.path + (r.ownPolicy ? '  (its own policy)' : '') +
        (r.exitCode === 0 ? '' : '  ' + (r.exitCode === 2 ? 'cannot be read' : 'a problem was found')));
      // The two lines that matter are the chain (which layers were read) and the flattened
      // result (what this root actually runs with).
      for (const name of ['extends', 'flattened']) {
        const line = (r.checks || []).find((c) => (c.id || c.name) === name);
        if (line) lines.push('      ' + line.detail);
      }
      for (const c of (r.checks || []).filter((x) => x.status === 'fail')) lines.push('      ' + c.detail);
      lines.push('');
    }
    lines.push('  ' + perRoot.length + ' root(s), the fleet is ' + (worst === 0 ? 'consistent' : worst === 1 ? 'not consistent' : 'not fully readable'));
    process.stdout.write(lines.join('\n') + '\n');
    return worst;
  }
  const result = policy.lint({ root, flags });
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      root,
      checks: result.checks,
      warnings: result.warnings,
      errors: result.errors,
      summary: result.sentence,
      exitCode: result.exitCode
    }, null, 2) + '\n');
  } else {
    process.stdout.write(policy.renderLint(result));
  }
  return result.exitCode;
}

// Several scans, one verdict. The files are whatever `check --json` wrote, and
// the exit code means exactly what it means on a scan: 1 for a block (or a warn
// with --fail-on warn), 2 for a name nobody could verify.
function reportCommand(files, flags) {
  if (!flags.merge) {
    return fail('slopwright report: give --merge and the reports to merge\n');
  }
  if (!files.length) {
    return fail('slopwright report --merge: give at least one report file\n');
  }
  const read = merge.readReports(files);
  if (read.error) { return fail('slopwright: ' + read.error + '\n'); }
  // A 9 reader accepts what 6, 7 and 8 wrote: the run record is derived from the
  // document's own findings, and the merge says which documents it had to fill in.
  const upgraded = [];
  const docs = [];
  for (const { file, doc, format, raw } of read.docs) {
    // 15.0.0: a SARIF, a GitLab report and a JUnit document are normalised into the
    // same package shape here, so a CI matrix can merge whatever its jobs wrote.
    if (format !== 'json') {
      const packages = format === 'sarif' ? merge.sarifPackages(doc, file)
        : format === 'gitlab' ? merge.gitlabPackages(doc, file)
        : merge.junitPackages(raw, file);
      docs.push({ file, format, packages });
      continue;
    }
    const up = runRecord.upgrade(doc);
    if (!up) {
      const version = doc && doc.schemaVersion;
      // Two different refusals: a file that is not a report at all, and a report from a
      // schema this reader does not know. Saying which is the difference between a typo in
      // a file name and a version to upgrade for.
      if (!Number.isInteger(version)) {
        process.stderr.write('slopwright: ' + file + ': not a slopwright report (no schemaVersion)\n');
      } else {
        process.stderr.write('slopwright: ' + file + ': schemaVersion ' + version +
          ' is not one this reader knows (' + runRecord.MIN_SCHEMA + ' to ' + runRecord.CURRENT_SCHEMA + ')\n');
        recordWhy(file + ': schemaVersion ' + version + ' is not one this reader knows');
      }
      return 2;
    }
    if (up.upgraded) upgraded.push({ file, from: up.from });
    docs.push({ file, format: 'json', doc: up.doc });
  }
  const result = merge.mergeDocs(docs);
  if (result.error) { return fail('slopwright: ' + result.error + '\n'); }
  const failOn = flags.failOn || 'block';
  if (flags.html) {
    // The merged answer as one page, written before the text report so a CI job
    // gets both from one run.
    fs.writeFileSync(flags.html, merge.renderMergedHtml(result, { version: VERSION }));
    process.stderr.write('slopwright: wrote ' + flags.html + '\n');
  }
  // 15.0.0: every surface, written from the merged answer rather than from one job's
  // file. The writers are the ones the scan uses, so a merged SARIF and a scanned SARIF
  // are the same document shape.
  if (flags.sarif !== null && flags.sarif !== undefined) {
    const file = path.resolve(flags.sarif || 'slopwright.sarif');
    fs.writeFileSync(file, JSON.stringify(buildSarif({ results: result.packages, version: VERSION }), null, 2) + '\n');
    process.stderr.write('slopwright: wrote ' + file + '\n');
  }
  if (flags.junit !== null && flags.junit !== undefined) {
    const file = path.resolve(flags.junit || 'slopwright-junit.xml');
    // A merged answer has no single root, so the document is written from the working
    // directory: the paths in it are already relative to where the merge was run.
    fs.writeFileSync(file, buildJunit({ sections: [{ root: process.cwd(), results: result.packages, filesScanned: 0 }], version: VERSION }));
    process.stderr.write('slopwright: wrote ' + file + '\n');
  }
  if (flags.junitRules !== null && flags.junitRules !== undefined) {
    const file = path.resolve(flags.junitRules || 'slopwright-rules.xml');
    fs.writeFileSync(file, buildRuleJunit({ sections: [{ root: process.cwd(), results: result.packages, filesScanned: 0 }], version: VERSION, catalogue: ruleCatalogue() }));
    process.stderr.write('slopwright: wrote ' + file + '\n');
  }
  if (flags.gitlab) {
    fs.writeFileSync(path.resolve(flags.gitlab), JSON.stringify(gitlab.build(result.packages, { root: process.cwd() }), null, 2) + '\n');
    process.stderr.write('slopwright: wrote ' + path.resolve(flags.gitlab) + '\n');
  }
  if (flags.summary) {
    process.stdout.write(renderMarkdown({ results: result.packages, summary: {
      blocked: result.summary.blocked, warned: result.summary.warned, ok: result.summary.ok,
      unknown: result.summary.unknown, scanned: result.summary.roots, ignored: 0, skipped: 0, notFromRegistry: 0
    } }));
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      run: runRecord.record({ root: null, version: VERSION, results: result.packages }),
      sources: result.sources,
      upgraded,
      summary: result.summary,
      packages: result.packages.map((p) => ({
        name: p.name, ecosystem: p.ecosystem, verdict: p.verdict, rule: p.rule || null, reason: p.reason,
        roots: p.roots, accepted: Boolean(p.accepted)
      }))
    }, null, 2) + '\n');
  } else {
    process.stdout.write(merge.renderMerged(result) + '\n');
  }
  const s = result.summary;
  if (s.blocked > 0) return 1;
  if (failOn === 'warn' && s.warned > 0) return 1;
  if (s.unknown > 0) {
    recordWhy(s.unknown + ' name(s) could not be checked');
    return 2;
  }
  return 0;
}

// An ignore is a decision, so it is written with a reason and, if the person
// wants one, a date. A decision nobody can read later is not a decision.
function ignoreCommand(args, flags) {
  const action = args[0];
  if (action !== 'add') {
    return fail('slopwright ignore: only "add" is supported (slopwright ignore add <name> --reason ...)\n');
  }
  const name = args[1];
  if (!name) {
    return fail('slopwright ignore add: give a package name\n');
  }
  if (!flags.reason) {
    return fail('slopwright ignore add: give --reason, because a silence with no reason is a trap\n');
  }
  if (flags.until && !/^\d{4}-\d{2}-\d{2}$/.test(String(flags.until))) {
    return fail('slopwright ignore add: --until must be a date, YYYY-MM-DD\n');
  }
  // 26.4.0: a decision has a person and a day behind it, and the command writes both. An
  // owner is not guessed from a filename: it is the one given, or the one git already knows,
  // or there is no decision to record.
  const owner = flags.owner || gitWho();
  if (!owner) {
    return fail('slopwright ignore add: give --owner, because a decision with no owner is a decision nobody made\n');
  }
  const decided = new Date().toISOString().slice(0, 10);
  // 26.5.0: the tree is named, not assumed. A decision written into the directory the shell
  // happened to be in is a decision in the wrong file, and the wrong file is silent.
  const target = args[2] ? path.resolve(args[2]) : process.cwd();
  if (args[2] && !fs.existsSync(target)) {
    return fail('slopwright ignore add: no such path: ' + target + '\n');
  }
  const result = ignoreWriter.add({
    root: target,
    configPath: flags.config || null,
    name,
    reason: flags.reason,
    until: flags.until || null,
    owner,
    decided,
    ticket: flags.ticket || null
  });
  if (result.error) {
    return fail('slopwright ignore add: ' + result.error + '\n');
  }
  process.stdout.write('  ignored ' + name + ' in ' + result.file +
    (flags.until ? ', until ' + flags.until : '') +
    ', owner ' + owner + ', decided ' + decided +
    (flags.ticket ? ', ticket ' + flags.ticket : '') + '\n');
  return 0;
}

// Who is taking the decision. Git already knows the answer in a repository, and asking the
// same person to type their own name on every waiver is how a waiver ends up with no name.
function gitWho() {
  for (const key of ['user.email', 'user.name']) {
    const res = require('child_process').spawnSync('git', ['config', '--get', key], { encoding: 'utf8' });
    const value = (res.stdout || '').trim();
    if (res.status === 0 && value) return value;
  }
  return null;
}

// `slopwright decisions`: every decision a run is standing on, with the person and the day
// that made it, and the ones that carry neither called out rather than counted as normal.
function decisionsCommand(rootArg, flags) {
  const root = path.resolve(rootArg || process.cwd());
  if (!fs.existsSync(root)) {
    return fail('slopwright: no such path: ' + root + '\n');
  }
  // 26.9.1: the same baseline check refuses is refused here, so the two commands cannot tell a
  // user two different things about one file.
  if (flags.baseline) {
    const baselineFile = path.resolve(flags.baseline);
    let doc = null;
    try { doc = JSON.parse(fs.readFileSync(baselineFile, 'utf8')); }
    catch (err) { return fail('slopwright: cannot read the baseline at ' + baselineFile + ': ' + err.message + '\n'); }
    const checkedBaseline = require('./baseline.js').validate(doc, baselineFile);
    if (!checkedBaseline.ok) return fail(checkedBaseline.error + '\n');
  }
  const audited = decisions.audit({ root, flags, baselinePath: flags.baseline || null });
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      version: VERSION,
      root,
      decisions: audited.decisions.map((d) => ({
        kind: d.kind, subject: d.subject, owner: d.owner || null, decided: d.decided || null,
        until: d.until || null, ticket: d.ticket || null, reason: d.reason || null,
        where: d.place ? d.place.file + (d.place.line ? ':' + d.place.line : '') : null,
        recorded: Boolean(d.owner && d.decided)
      })),
      unrecorded: audited.unrecorded.length
    }, null, 2) + '\n');
    return audited.unrecorded.length ? 1 : 0;
  }
  const lines = ['', 'slopwright  decisions  ' + root, ''];
  if (!audited.decisions.length) {
    lines.push('  no decisions: nothing is accepted and nothing is switched off');
  }
  for (const decision of audited.decisions) {
    const recorded = decision.owner && decision.decided;
    const mark = decision.kind === 'waiver' || decision.kind === 'expired waiver' || decision.kind === 'baseline'
      ? (recorded ? 'ok  ' : 'UNRECORDED') : '    ';
    lines.push('  ' + mark.padEnd(11) + decisions.describe(decision));
  }
  lines.push('');
  if (audited.unrecorded.length) {
    lines.push('  ' + audited.unrecorded.length + ' decision(s) carry no owner or no date: ' +
      'somebody typed them into a file instead of taking them with `slopwright ignore add`');
  } else if (audited.recordable.length) {
    lines.push('  every decision names who took it and when');
  }
  process.stdout.write(lines.join('\n') + '\n');
  if (audited.unrecorded.length) {
    recordWhy(audited.unrecorded.length + ' decision(s) carry no owner or no date');
    return 1;
  }
  return 0;
}

// The cache, on purpose. Inspecting never writes; pruning writes only what it
// dropped, and a pinned answer is never dropped.
function cacheCommand(args, flags) {
  const file = flags.cache ? path.resolve(flags.cache) : path.join(process.cwd(), '.slopwright-cache.json');
  const action = args[0] || 'inspect';
  const read = cacheCmd.read(file);
  if (read.error) { return fail('slopwright: ' + read.error + '\n'); }
  if (action === 'inspect') {
    const summary = { ...cacheCmd.summarise(read.entries), missing: Boolean(read.missing) };
    if (flags.json) {
      process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, file,
        missing: Boolean(read.missing), summary: { ...summary, oldest: cacheCmd.iso(summary.oldest), newest: cacheCmd.iso(summary.newest) } }, null, 2) + '\n');
    } else {
      process.stdout.write(cacheCmd.render(summary, file));
    }
    return 0;
  }
  if (action !== 'prune' && action !== 'expire') {
    return fail('slopwright cache: inspect (default), prune, or expire <days>\n');
  }
  let olderThanDays = null;
  if (action === 'expire') {
    const days = Number(args[1]);
    if (!Number.isInteger(days) || days < 0) {
      return fail('slopwright cache expire: give a whole number of days, 0 or more\n');
    }
    olderThanDays = days;
  }
  if (read.missing) {
    process.stdout.write('  no cache at ' + file + ': nothing to drop\n');
    return 0;
  }
  const { kept, dropped } = cacheCmd.drop(read.entries, {
    expiredOnly: action === 'prune', olderThanDays
  });
  if (dropped) cacheCmd.write(file, kept);
  process.stdout.write('  dropped ' + dropped + ' entr' + (dropped === 1 ? 'y' : 'ies') +
    ', kept ' + Object.keys(kept).length + ' in ' + file + '\n');
  return 0;
}

// The numbers, taken now, on this machine. A benchmark that measured nothing and
// printed a promise would be worse than no benchmark.
async function benchmarkCommand(flags) {
  const runs = flags.runs === null || flags.runs === undefined ? 3 : flags.runs;
  if (!Number.isInteger(runs) || runs < 1 || runs > 9) {
    return fail('slopwright benchmark: --runs must be a whole number from 1 to 9\n');
  }
  const rows = await benchmark.run({
    runs,
    root: process.cwd(),
    check: (root, extra) => check(root, { ...extra, ci: true, json: false, collect: true }),
    data: loadData()
  });
  // 15.9.0: a printed number is forgotten by the next commit, so it can be written
  // down and compared. The comparison fails only a case that got slower by more
  // than the stated percentage: a faster machine is not a regression, and a case
  // the baseline never had is new rather than broken.
  const defaultFile = path.join(process.cwd(), 'slopwright-benchmark.json');
  const saveFile = flags.benchSave !== null && flags.benchSave !== undefined
    ? path.resolve(flags.benchSave || 'slopwright-benchmark.json') : null;
  const compareFile = flags.benchCompare !== null && flags.benchCompare !== undefined
    ? path.resolve(flags.benchCompare || 'slopwright-benchmark.json') : null;
  const maxRegressionPct = flags.maxRegression === null || flags.maxRegression === undefined
    ? benchmark.DEFAULT_REGRESSION_PCT : flags.maxRegression;
  if (!Number.isFinite(maxRegressionPct) || maxRegressionPct < 0) {
    return fail('slopwright benchmark: --max-regression must be a percentage, 0 or more\n');
  }
  let comparison = null;
  if (compareFile) {
    const loaded = benchmark.load(compareFile);
    if (loaded.error) {
      return fail('slopwright benchmark: ' + loaded.error + '\n');
    }
    comparison = benchmark.compare(rows, loaded.doc, { maxRegressionPct });
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION, version: VERSION, runs, cases: rows,
      compared: comparison ? { file: compareFile, maxRegressionPct, rows: comparison.rows, failed: comparison.failed.length } : null
    }, null, 2) + '\n');
  } else {
    process.stdout.write(benchmark.render(rows));
    if (comparison) process.stdout.write(benchmark.renderComparison(comparison, compareFile));
  }
  if (saveFile) {
    try {
      benchmark.save(saveFile, rows, { version: VERSION });
      process.stderr.write('slopwright benchmark: wrote ' + saveFile + '\n');
    } catch (err) {
      return fail('slopwright benchmark: could not write ' + saveFile + ' (' + (err.code || err.message) + ')\n');
    }
  }
  // A regression past the percentage is a failure, the same way a blocked name is.
  if (comparison && comparison.failed.length) return 1;
  return 0;
}

// Every finding, with the evidence the scan already gathered. It scans once, then
// reads what it found: nothing is asked of a registry twice.
async function explainAllCommand(rootArg, flags) {
  const root = path.resolve(rootArg || process.cwd());
  const got = await check(root, { ...flags, collect: true, json: false, summary: false, sarif: null,
    junit: null, html: null, jsonFile: null, githubSummary: null, all: false });
  if (!got || !got.results) {
    recordWhy('the scan did not return results');
    return 2;
  }
  const entries = explainAll.collect(got.results, root);
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      schemaVersion: SCHEMA_VERSION, version: VERSION, root, findings: entries
    }, null, 2) + '\n');
  } else if (flags.markdown) {
    process.stdout.write(explainAll.renderMarkdown(entries, { root, version: VERSION }));
  } else {
    process.stdout.write(explainAll.renderText(entries, { root, version: VERSION }));
  }
  return got.exitCode;
}

// The shipped corpus, scanned the way a person would scan it. A block or a warning
// here is a false positive by construction: every name in these projects is real.
async function corpusCommand(flags) {
  const list = corpus.projects(path.join(__dirname, '..'));
  if (!list.length) {
    return fail('slopwright corpus: the shipped projects are missing from this install\n');
  }
  const sections = [];
  for (const root of list) {
    const got = await check(root, { ...flags, collect: true, json: false, summary: false, sarif: null,
      junit: null, html: null, jsonFile: null, githubSummary: null, offline: true, corpus: true });
    if (!got || !got.results) {
    recordWhy('the scan did not return results');
    return 2;
  }
    sections.push({ root, results: got.results });
  }
  const summary = corpus.summarise(sections);
  // 16.9.0: per rule, how many findings the corpus produced.
  if (flags.precision) {
    const doc = corpus.precision(summary, Object.keys(require('./rules.js').RULES));
    if (flags.json) process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, ...doc }, null, 2) + '\n');
    else process.stdout.write(corpus.renderPrecision(doc));
    return summary.exitCode;
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, ...summary }, null, 2) + '\n');
  } else {
    process.stdout.write(corpus.render(summary));
  }
  return summary.exitCode;
}

// 17.1.0: why <name>. The verdict, the rule, the evidence and the command that fixes it,
// in one screen. Every line is a field of explain --json for the same name.
// 21.1.0: one name, before it is added. A scan answers a tree; this answers the name
// somebody is about to type, with the same engine and the same evidence, and writes it
// into the manifest only when the person asked for the write.
// The version a manifest entry needs. A scan does not ask about a name its popular list
// already covers, because the verdict does not depend on the answer; a written entry does.
async function latestVersion(eco, name, flags) {
  try {
    const cachePath = flags.cache ? path.resolve(flags.cache) : path.join(process.cwd(), '.slopwright-cache.json');
    const cache = new Cache(cachePath);
    const registryOptions = buildRegistryOptions(flags);
    if (registryOptions.error) return null;
    const registries = new Registries({ cache, offline: Boolean(flags.offline), refresh: flags.refresh,
      snapshot: Snapshot.load(), endpoints: registryOptions.endpoints, shards: registryOptions.shards,
      feeds: registryOptions.feeds, tokens: registryOptions.tokens });
    const info = eco === 'npm' ? await registries.npm(name)
      : eco === 'pypi' ? await registries.pypi(name)
      : await registries.crates(name);
    cache.save();
    return info && info.status === 200 ? info.body : null;
  } catch (e) { return null; }
}

async function addCommand(args, flags) {
  const deps = { scan: check, data: loadData(), root: process.cwd(),
    latest: (eco, name) => latestVersion(eco, name, flags), allow: allowFile.load(process.cwd()) };
  if (flags.watchGate) {
    return addOne.watch({ ...flags, schemaVersion: SCHEMA_VERSION, version: VERSION }, deps);
  }
  const out = await addOne.command(args, { ...flags, schemaVersion: SCHEMA_VERSION, version: VERSION }, deps);
  if (out.text) {
    if (out.err) process.stderr.write(out.text);
    else process.stdout.write(out.text);
  }
  if (out.err) recordWhy(out.text);
  return out.code;
}

// 22.0.0: the gate as one entry point. A tree path in, a verdict document out, three exit
// codes - the thing a package manager, an editor or an agent can call without knowing how
// any of it is made.
async function gateCommand(root, flags) {
  const got = await gate.run(root, flags, { scan: check,
    lockGate: (tree, f) => lockGate.run(tree, f, check, { verify: (eco, name, version) => lockVersion(eco, name, version, f) }) });
  if (!got.doc) return fail('slopwright: the gate could not read this tree\n');
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, exit: got.code, ...got.doc }, null, 2) + '\n');
    return got.code;
  }
  if (got.doc.why) process.stderr.write('slopwright: ' + got.doc.why + '\n');
  process.stdout.write(gate.render(got.doc));
  if (got.code === 1) recordWhy('the gate refused ' + got.doc.refusals.length + ' name(s)');
  if (got.code === 2) recordWhy('the gate could not check this tree');
  return got.code;
}

// 21.9.0: what the gate decided here, and why.
function gateLogCommand(flags) {
  const read = gateLog.read(process.cwd(), flags.limit);
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, ...read }, null, 2) + '\n');
    return read.error ? 2 : 0;
  }
  process.stdout.write(gateLog.render(read, flags.limit));
  return read.error ? 2 : 0;
}

// 21.7.0: the gate in front of an install from a lock.
// The lock's own pin, asked of the registry the same way the scan asks about a manifest's.
async function lockVersion(eco, name, version, flags) {
  try {
    const cachePath = flags.cache ? path.resolve(flags.cache) : path.join(process.cwd(), '.slopwright-cache.json');
    const cache = new Cache(cachePath);
    const registryOptions = buildRegistryOptions(flags);
    if (registryOptions.error) return null;
    const registries = new Registries({ cache, offline: Boolean(flags.offline), refresh: flags.refresh,
      snapshot: Snapshot.load(), endpoints: registryOptions.endpoints, shards: registryOptions.shards,
      feeds: registryOptions.feeds, tokens: registryOptions.tokens });
    const info = eco === 'pypi' ? await registries.pypiVersion(name, version)
      : eco === 'cargo' ? await registries.cargoVersion(name, version)
      : await registries.npmVersion(name, version);
    cache.save();
    if (!info) return null;
    if (info.status === 200) return 'published';
    if (info.status === 404) return 'missing';
    return null;
  } catch (e) { return null; }
}

async function lockGateCommand(root, flags) {
  const got = await lockGate.run(root, flags, check, { verify: (eco, name, version) => lockVersion(eco, name, version, flags) });
  if (flags.json) {
    if (!got.doc) return fail('slopwright: the lock gate could not read this tree\n');
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, ...got.doc }, null, 2) + '\n');
    return got.code;
  }
  if (!got.doc) return fail('slopwright: the lock gate could not read this tree\n');
  if (got.why) {
    process.stderr.write('slopwright: ' + got.why + '\n');
    recordWhy(got.why);
  }
  process.stdout.write(lockGate.render(got.doc));
  if (got.code === 1) recordWhy('the lock does not resolve: ' + got.doc.refused.length + ' entr(y/ies) refused');
  return got.code;
}

// 21.3.0: what this repository has decided to accept, with the reason and whether the
// decision still stands. The gate reads the same file; this is the reviewer's view of it.
function allowCommand(flags) {
  const loaded = allowFile.load(process.cwd());
  if (loaded.error) {
    return fail('slopwright allow: ' + loaded.error + '\n');
  }
  if (flags.json) {
    const entries = loaded.entries.map((e) => ({ ...e, state: allowFile.state(e) }));
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION,
      file: loaded.file, entries }, null, 2) + '\n');
    return 0;
  }
  if (!loaded.file) {
    process.stdout.write('\n  no ' + allowFile.REL + ' in this tree: nothing has been accepted here\n\n');
    return 0;
  }
  if (!loaded.entries.length) {
    process.stdout.write('\n  ' + loaded.file + ': no acceptances\n\n');
    return 0;
  }
  const lines = ['', '  ' + loaded.file, ''];
  const width = Math.max(...loaded.entries.map((e) => (e.ecosystem + ':' + e.name).length));
  for (const entry of loaded.entries) {
    const state = allowFile.state(entry);
    lines.push('  ' + (entry.ecosystem + ':' + entry.name).padEnd(width) + '  ' + entry.until.padEnd(10) + '  ' +
      (state === 'active' ? 'accepted' : 'expired ') + '  ' + entry.reason);
  }
  const expired = loaded.entries.filter((e) => allowFile.state(e) === 'expired').length;
  lines.push('');
  lines.push('  ' + loaded.entries.length + ' acceptance(s)' + (expired ? ', ' + expired + ' expired: the gate refuses those again' : '') + '.');
  lines.push('  The scan reports every one of them either way.');
  lines.push('');
  process.stdout.write(lines.join('\n') + '\n');
  return 0;
}

async function whyCommand(nameArg, flags) {
  if (!nameArg) {
    return fail('slopwright why: give a package name\n');
  }
  const got = await explainCommand(nameArg, { ...flags, collect: true });
  if (!got || !got.doc) {
    recordWhy('explain did not return a document for ' + nameArg);
    return 2;
  }
  const short = why.project(got.doc);
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION, ...short }, null, 2) + '\n');
  } else {
    const colour = flags.color !== null ? flags.color : (!flags.ci && process.stdout.isTTY && !process.env.NO_COLOR);
    process.stdout.write(why.render(short, { colour }));
  }
  if (short.verdict === 'block') return 1;
  if (short.verdict === 'unknown') {
    recordWhy('why could not check ' + nameArg + ': nothing answered for it');
    return 2;
  }
  return 0;
}

// 17.6.0: the completion files, printed from the same tables the parser reads, so a shell
// can be set up without the files being installed anywhere.
function completionsCommand(shell) {
  const files = completions.build({ BOOLEAN, VALUED });
  const wanted = shell || '';
  if (wanted === 'list') {
    process.stdout.write(Object.keys(files).join('\n') + '\n');
    return 0;
  }
  const NAME = { bash: 'slopwright.bash', zsh: '_slopwright', fish: 'slopwright.fish' };
  const name = NAME[wanted] && files[NAME[wanted]] ? NAME[wanted] : null;
  if (!name) {
    return fail('slopwright completions: choose one of ' + Object.keys(files).join(', ') + '\n');
  }
  process.stdout.write(files[name]);
  return 0;
}

// 18.0.0: apply a plan somewhere else. The plan carries a checksum over itself and the
// state of every file it read, so a tree that has moved is refused rather than half-fixed.
function applyPlanCommand(flags) {
  const file = path.resolve(flags.applyPlan);
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (err) { return fail('slopwright: could not read the plan at ' + file + ': ' + (err.code || err.message) + '\n'); }
  const root = process.cwd();
  const refusal = planDoc.verify(doc, root);
  if (refusal) return fail('slopwright: this plan cannot be applied here: ' + refusal + '\n');
  const touched = planDoc.apply(doc, root, replaceNameInFile);
  if (flags.json) {
    process.stdout.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, version: VERSION,
      planVersion: doc.planVersion, checksum: doc.checksum, changes: (doc.plan || []).length,
      applied: touched.length, files: touched }, null, 2) + '\n');
  } else {
    process.stdout.write('  applied ' + (doc.plan || []).length + ' change(s) in ' + touched.length +
      ' file(s) from ' + path.basename(file) + '\n');
    for (const name of touched) process.stdout.write('    ' + name + '\n');
  }
  return 0;
}

function init() {
  const file = path.join(process.cwd(), configFile.NAME);
  if (fs.existsSync(file)) {
    return fail('slopwright: ' + configFile.NAME + ' already exists here, not overwriting it\n');
  }
  fs.writeFileSync(file, configFile.starter());
  process.stdout.write('wrote ' + configFile.NAME + '\n');
  return 0;
}

// 14.3.2: the first run. A stranger who types the tool's name gets what it does, the
// three commands worth knowing first, and where the rest is written down. The full flag
// list is --help, and this is not it: a wall of flags on a first run is not orientation.
function orientation() {
  return [
    '',
    'slopwright  ' + VERSION,
    '',
    '  Catch the package name your AI made up, before the install runs.',
    '',
    '  slopwright check <path>      check every name a project asks for, and block the',
    '                               ones that are missing, one keystroke from a real',
    '                               package, or published last week by a new account',
    '  slopwright explain <name>    every fact the tool holds about one name',
    '  slopwright demo              run the check on the bundled demo app, so you see',
    '                               a real finding without setting anything up',
    '',
    '  slopwright --help            every command and every flag',
    '  README.md                    what the rules mean and what this tool does not do',
    ''
  ].join('\n');
}

// The demo: the bundled app, checked against the answers shipped with the tool, from
// whatever directory the person happens to be in. Nothing is written next to them.
async function demoCommand(flags) {
  const root = path.join(__dirname, '..', 'demo-app');
  if (!fs.existsSync(root)) {
    return fail('slopwright demo: the bundled demo app is not in this install (' + root + ')\n');
  }
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'slopwright-demo-'));
  process.stdout.write('  demo: checking the bundled app in ' + root + '\n');
  process.stdout.write('  (answers come from the snapshot shipped with the tool; no network)\n');
  const code = await check(root, { ...flags, offline: true, cache: path.join(dir, '.slopwright-cache.json'), quiet: false });
  fs.rmSync(dir, { recursive: true, force: true });
  return code;
}

// 25.0.0: for every ecosystem, what the endpoint answered, what the tool understood, and what
// it would do with that answer. The point is to make the two halves visible side by side: an
// endpoint that answers 500 has not told us the name is missing, and this command says so in
// the same sentence a verdict would use.
const REGISTRY_PROBES = {
  npm: { name: 'left-pad', call: (r, n) => r.npm(n) },
  pypi: { name: 'requests', call: (r, n) => r.pypi(n) },
  cargo: { name: 'serde', call: (r, n) => r.crates(n) },
  rubygems: { name: 'rails', call: (r, n) => r.rubygems(n) },
  packagist: { name: 'monolog/monolog', call: (r, n) => r.packagist(n) },
  maven: { name: 'org.slf4j:slf4j-api', call: (r, n) => r.maven(String(n).split(':')[0], String(n).split(':')[1]) },
  nuget: { name: 'Newtonsoft.Json', call: (r, n) => r.nuget(n) },
  go: { name: 'github.com/stretchr/testify', call: (r, n) => r.goModule(n) },
  pub: { name: 'http', call: (r, n) => r.pub(n) },
  hex: { name: 'jason', call: (r, n) => r.hex(n) },
  swift: { name: 'apple/swift-argument-parser', call: (r, n) => r.swift(n, 'https://github.com/' + n + '.git') },
  cocoapods: { name: 'AFNetworking', call: (r, n) => r.cocoapods(n) },
  hackage: { name: 'aeson', call: (r, n) => r.hackage(n) },
  conda: { name: 'numpy', call: (r, n) => r.conda(n) },
  cran: { name: 'ggplot2', call: (r, n) => r.cran(n) },
  julia: { name: 'Example', call: (r, n) => r.julia(n, null) }
};

// The registry names a person reads, in the same words the findings use.
const ECOSYSTEM_LABELS = { npm: 'npm', pypi: 'PyPI', cargo: 'crates.io', rubygems: 'rubygems.org',
  packagist: 'packagist', maven: 'Maven Central', nuget: 'NuGet', go: 'the Go module proxy',
  pub: 'pub.dev', hex: 'hex.pm', swift: 'github.com', cocoapods: 'CocoaPods trunk',
  hackage: 'Hackage', julia: 'the General registry', conda: 'conda-forge', cran: 'CRAN' };

async function registryCommand(args, flags) {
  const table = (() => {
    try { return require('../data/endpoints.json').endpoints; } catch (e) { return {}; }
  })();
  const wanted = (args || []).filter((a) => !String(a).startsWith('-'));
  const ecosystems = wanted.length ? wanted : Object.keys(REGISTRY_PROBES);
  const unknown = ecosystems.filter((eco) => !REGISTRY_PROBES[eco]);
  if (unknown.length) {
    return fail('slopwright registry: no probe for ' + unknown.join(', ') + '\n');
  }
  const cache = flags.cache ? path.resolve(flags.cache) : path.join(os.tmpdir(), 'slopwright-registry-' + process.pid + '.json');
  // The same registry settings every other command reads, so a stand-in or a mirror is
  // pointed at the same way here as it is for a scan.
  const options = buildRegistryOptions(flags);
  if (options.error) return fail('slopwright registry: ' + options.error + '\n');
  const registries = new Registries({
    cache: new Cache(cache, 24 * 60 * 60 * 1000, 5 * 60 * 1000),
    offline: Boolean(flags.offline),
    snapshot: Snapshot.load(),
    endpoints: options.endpoints,
    shards: options.shards,
    feeds: options.feeds,
    tokens: options.tokens
  });
  const rows = [];
  for (const ecosystem of ecosystems) {
    const probe = REGISTRY_PROBES[ecosystem];
    const name = flags.name && ecosystems.length === 1 ? String(flags.name) : probe.name;
    let answer = null;
    try { answer = await probe.call(registries, name); } catch (err) { answer = { status: 0, error: err.message }; }
    const httpStatus = answer && (answer.httpStatus || answer.status) || 0;
    const understood = !answer ? 'nothing: no answer'
      : answer.status === 200 ? 'found'
      : answer.status === 404 ? 'not on this registry'
      : 'nothing: the registry did not answer about the name';
    const label = ECOSYSTEM_LABELS[ecosystem] || ecosystem;
    // A 200 is not a fact about a status going wrong; it is the answer being usable.
    const wouldDo = httpStatus === 200
      ? 'use the answer: the name is on ' + label
      : statusFact(httpStatus).sentence(label);
    rows.push({
      ecosystem,
      // The endpoint actually asked, which is the documented one unless a mirror or a
      // stand-in moved it.
      endpoint: (REGISTRY_PROBES[ecosystem] && registries.endpoints[(table[ecosystem] && table[ecosystem].ecosystem) || ecosystem]) ||
        (table[ecosystem] && table[ecosystem].url) || null,
      httpStatus,
      understood,
      wouldDo
    });
  }
  const width = rows.reduce((w, r) => Math.max(w, r.ecosystem.length), 0);
  for (const row of rows) {
    process.stdout.write('  ' + row.ecosystem.padEnd(width) + '  ' + (row.endpoint || '-') +
      '  ' + (row.httpStatus ? 'HTTP ' + row.httpStatus : 'no answer') +
      '  understood: ' + row.understood + '\n');
    process.stdout.write('  ' + ' '.repeat(width) + '  would do: ' + row.wouldDo + '\n');
  }
  const bad = rows.filter((r) => r.httpStatus !== 200 && r.httpStatus !== 404);
  process.stdout.write('\n  ' + rows.length + ' endpoint(s), ' + bad.length + ' that did not answer about the name\n');
  return bad.length ? 2 : 0;
}

// 25.2.0: the archive diff for this run. Grouped by ecosystem and name, first answer against
// last, and only the names where something moved.
// 25.3.0: the names the archive says were revoked - gone from the registry, or held by it -
// so the next scan can say so without fetching the whole tree again.
function revocations() {
  return registryChanges()
    .filter((row) => row.changes.some((c) => c.kind === 'gone' || c.kind === 'held'))
    .map((row) => ({
      name: row.name,
      ecosystem: row.ecosystem,
      kind: row.changes.find((c) => c.kind === 'gone' || c.kind === 'held').kind,
      since: row.to
    }));
}

function registryChanges() {
  if (!archiveRows) return [];
  const groups = new Map();
  for (const row of archiveRows) {
    if (!row || !row.name) continue;
    const key = (row.ecosystem || '?') + ':' + row.name;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const out = [];
  for (const [key, rows] of groups) {
    const ordered = rows.slice().sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
    const changes = diffRows(ordered);
    if (!changes) continue;
    const at = key.indexOf(':');
    out.push({ name: key.slice(at + 1), ecosystem: key.slice(0, at),
      from: ordered[0].ts || null, to: ordered[ordered.length - 1].ts || null, changes });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// 25.5.0: every answer the tool holds for a name, oldest first. The question this answers is
// when something changed, which no single scan can answer: a scan knows what the registry says
// now, and the archive is the only place that knows what it said before.
async function archiveCommand(args, flags) {
  const name = (args || []).find((a) => !String(a).startsWith('-'));
  if (!name) return fail('slopwright archive: which name? usage: slopwright archive <name> [--cache <file>]\n');
  const cachePath = flags.cache ? path.resolve(flags.cache) : null;
  const store = Answers.forCache(cachePath, process.cwd());
  const rows = store.read()
    .filter((row) => String(row.name) === String(name) || String(row.name).startsWith(String(name) + '@'))
    .sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  if (!rows.length) {
    process.stdout.write('  no answers held for ' + name + ' in ' + store.file + '\n');
    // An empty history is not a clean one, and the reason is recorded like every other 2.
    recordWhy('no answers held for ' + name + ' in ' + store.file);
    return 2;
  }
  process.stdout.write('  ' + name + '  ' + rows.length + ' answer(s) in ' + store.file + '\n\n');
  let previous = null;
  for (const row of rows) {
    const when = String(row.ts || '').replace('T', ' ').replace(/\.\d+Z$/, 'Z');
    process.stdout.write('  ' + when + '  ' + (row.endpoint || '-') + '  ' +
      (row.status === null ? 'no answer' : 'HTTP ' + row.status) +
      (row.facts && row.facts.latest ? '  latest ' + row.facts.latest : '') + '\n');
    // What changed since the answer above it, in the same words the diff uses.
    const changes = previous ? diffRows([previous, row]) : null;
    if (changes) {
      process.stdout.write('    changed: ' + changes.map((c) => {
        if (c.kind === 'published') return 'published ' + c.to + ' (was ' + c.from + ')';
        if (c.kind === 'yanked') return 'versions fell from ' + c.from + ' to ' + c.to;
        if (c.kind === 'maintainer-added') return 'maintainer added: ' + c.names.join(', ');
        if (c.kind === 'maintainer-removed') return 'maintainer removed: ' + c.names.join(', ');
        if (c.kind === 'gone') return 'no longer on the registry';
        if (c.kind === 'held') return 'held by the registry';
        if (c.kind === 'deprecated') return 'deprecated';
        return c.kind;
      }).join('; ') + '\n');
    }
    previous = row;
  }
  process.stdout.write('\n');
  return 0;
}

// 25.6.0: replay from the archive. The verdict is fact-level, because the archive keeps facts
// rather than bodies - a replay that filled in the rest would be inventing the past, which is
// the opposite of an audit.
let replayState = null;

function replayInfo() {
  return replayState ? { asOf: replayState.asOf, archive: replayState.file, names: replayState.rows.size, factLevel: true } : null;
}

function applyReplay(results) {
  if (!replayState) return results;
  const { asOf, rows } = replayState;
  for (const result of results) {
    const row = rows.get(result.ecosystem + ':' + result.name) ||
      rows.get(result.ecosystem + ':' + String(result.name).split('@')[0]);
    if (!row) {
      result.verdict = 'unknown';
      result.rule = 'unknown';
      result.reason = 'no answer in the archive for ' + asOf;
      result.replay = { asOf, source: 'archive', factLevel: true };
      continue;
    }
    const label = ECOSYSTEM_LABELS[result.ecosystem] || result.ecosystem;
    const facts = row.facts || {};
    if (row.status === 404) {
      result.verdict = 'block';
      result.rule = 'not-on-registry';
      result.reason = 'not on ' + label + ' as of ' + asOf;
    } else if (facts.holding) {
      result.verdict = 'block';
      result.rule = 'security-holding';
      result.reason = 'held by ' + label + ' as of ' + asOf;
    } else if (facts.deprecated) {
      result.verdict = 'warn';
      result.rule = 'deprecated-version';
      result.reason = 'deprecated as of ' + asOf;
    } else {
      result.verdict = 'ok';
      result.rule = 'clean';
      result.reason = 'as of ' + asOf + (facts.latest ? ': latest ' + facts.latest : '');
    }
    result.replay = { asOf, source: 'archive', factLevel: true };
  }
  return results;
}

// 26.0.0: one page per name holding every answer the tool has - when it came, from where, and
// what changed between them. Every claim on the page is a field of a row in the archive, which is
// what the suite checks.
function evidencePage(name, rows) {
  const ordered = rows.slice().sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  const lines = [];
  for (let i = 0; i < ordered.length; i++) {
    const row = ordered[i];
    const change = i === 0 ? null : diffRows([ordered[i - 1], row]);
    lines.push({
      date: String(row.ts || '').slice(0, 10),
      endpoint: row.endpoint || null,
      status: row.status === null || row.status === undefined ? null : row.status,
      latest: (row.facts && row.facts.latest) || null,
      maintainers: (row.facts && row.facts.maintainers) || null,
      change: change ? change.map((c) => {
        if (c.kind === 'published') return 'published ' + c.to + ' (was ' + c.from + ')';
        if (c.kind === 'yanked') return 'versions fell from ' + c.from + ' to ' + c.to;
        if (c.kind === 'maintainer-added') return 'maintainer added: ' + c.names.join(', ');
        if (c.kind === 'maintainer-removed') return 'maintainer removed: ' + c.names.join(', ');
        if (c.kind === 'gone') return 'no longer on the registry';
        if (c.kind === 'held') return 'held by the registry';
        if (c.kind === 'deprecated') return 'deprecated';
        return c.kind;
      }).join('; ') : null
    });
  }
  return { name, answers: ordered.length, lines };
}

function evidenceHtml(pages) {
  const esc = (v) => String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const out = [];
  out.push('<!doctype html><html lang="en"><head><meta charset="utf-8">');
  out.push('<title>slopwright evidence</title><style>');
  out.push('body{font:14px/1.5 system-ui,sans-serif;margin:2rem;color:#111}');
  out.push('h1{font-size:1.4rem}h2{font-size:1.1rem;margin-top:2rem}');
  out.push('table{border-collapse:collapse;width:100%;margin:.5rem 0 1rem}');
  out.push('th,td{text-align:left;padding:.3rem .5rem;border-bottom:1px solid #ddd;vertical-align:top}');
  out.push('th{font-weight:600}.change{color:#a40}');
  out.push('</style></head><body>');
  out.push('<h1>slopwright evidence</h1>');
  out.push('<p>' + pages.length + ' name(s) from the answers archive.</p>');
  for (const page of pages) {
    out.push('<h2>' + esc(page.name) + '</h2>');
    out.push('<table><thead><tr><th>date</th><th>endpoint</th><th>status</th><th>latest</th><th>changed</th></tr></thead><tbody>');
    for (const line of page.lines) {
      out.push('<tr><td>' + esc(line.date) + '</td><td>' + esc(line.endpoint) + '</td><td>' +
        esc(line.status === null ? 'no answer' : 'HTTP ' + line.status) + '</td><td>' + esc(line.latest) + '</td><td class="change">' +
        esc(line.change || '') + '</td></tr>');
    }
    out.push('</tbody></table>');
  }
  out.push('</body></html>');
  return out.join('\n') + '\n';
}

async function evidenceCommand(args, flags) {
  const name = (args || []).find((a) => !String(a).startsWith('-'));
  if (!name && !flags.all) return fail('slopwright evidence: name a package, or ask for --all\n');
  const store = Answers.forCache(flags.cache ? path.resolve(flags.cache) : null, process.cwd());
  const rows = store.read();
  const groups = new Map();
  for (const row of rows) {
    if (!row || !row.name) continue;
    if (!groups.has(row.name)) groups.set(row.name, []);
    groups.get(row.name).push(row);
  }
  const names = flags.all ? [...groups.keys()].sort() : [name];
  const pages = names.map((n) => evidencePage(n, groups.get(n) || []));
  const empty = pages.filter((page) => page.answers === 0);
  if (empty.length && !flags.all) {
    process.stdout.write('  no answers held for ' + name + ' in ' + store.file + '\n');
    recordWhy('no answers held for ' + name + ' in ' + store.file);
    return 2;
  }
  if (flags.out) {
    const file = path.resolve(flags.out);
    fs.writeFileSync(file, evidenceHtml(pages));
    process.stdout.write('  evidence: ' + pages.length + ' page(s) in ' + file + '\n');
    return 0;
  }
  for (const page of pages) {
    process.stdout.write('  ' + page.name + '  ' + page.answers + ' answer(s)\n');
    for (const line of page.lines) {
      process.stdout.write('    ' + line.date + '  ' + (line.endpoint || '-') + '  ' +
        (line.status === null ? 'no answer' : 'HTTP ' + line.status) +
        (line.latest ? '  latest ' + line.latest : '') + (line.change ? '  changed: ' + line.change : '') + '\n');
    }
    process.stdout.write('\n');
  }
  return 0;
}

async function main(argv) {
  const { flags, rest } = parseArgs(argv);
  if (flags.explainRule) { process.exitCode = explainRule(flags.explainRule); return; }
  if (flags.help) { process.stdout.write(help() + '\n'); return; }
  // 14.3.2: no arguments is a first run, not a mistake. It gets the three commands
  // that matter and one line about what the tool is for; --help is the full list.
  if (!rest.length && !flags.version) { process.stdout.write(orientation() + '\n'); return; }
  if (flags.version) { process.stdout.write(VERSION + '\n'); return; }
  const command = rest[0];
  if (command === 'init') process.exitCode = init();
  else if (command === 'update-db') process.exitCode = await updateDb(rest.slice(1), flags);
  else if (command === 'doctor') process.exitCode = await doctorCommand(flags);
  else if (command === 'registry') process.exitCode = await registryCommand(rest.slice(1), flags);
  else if (command === 'archive') process.exitCode = await archiveCommand(rest.slice(1), flags);
  else if (command === 'evidence') process.exitCode = await evidenceCommand(rest.slice(1), flags);
  else if (command === 'policy' && rest[1] === 'lint') process.exitCode = policyCommand(rest[2], flags);
  else if (command === 'policy' && rest[1] === 'init') process.exitCode = policyInitCommand(rest[2], flags);
  else if (command === 'policy' && rest[1] === 'diff') process.exitCode = policyDiffCommand(rest.slice(2), flags);
  else if (command === 'policy' && rest[1] === 'test') process.exitCode = await policyTestCommand(rest[2], flags);
  else if (command === 'policy' && rest[1] === 'bundle') process.exitCode = policyBundleCommand(rest.slice(2), flags);
  else if (command === 'history') process.exitCode = historyCommand(rest[1], flags);
  else if (command === 'manifest') process.exitCode = manifestCommand(rest[1], flags);
  else if (command === 'attest') process.exitCode = attestCommand(rest[1], flags);
  else if (command === 'audit-export') process.exitCode = await auditExportCommand(rest[1], flags);
  else if (command === 'audit-trail') process.exitCode = auditTrailCommand(rest[1], flags);
  else if (command === 'conformance') process.exitCode = conformanceCommand(flags);
  else if (command === 'limits') process.exitCode = limitsCommand(flags);
  else if (command === 'report') process.exitCode = reportCommand(rest.slice(1), flags);
  else if (command === 'ignore') process.exitCode = ignoreCommand(rest.slice(1), flags);
  else if (command === 'decisions') process.exitCode = decisionsCommand(rest[1], flags);
  else if (command === 'cache') process.exitCode = cacheCommand(rest.slice(1), flags);
  else if (command === 'benchmark') process.exitCode = await benchmarkCommand(flags);
  else if (command === 'corpus') process.exitCode = await corpusCommand(flags);
  else if (command === 'add') process.exitCode = await addCommand(rest.slice(1), flags);
  else if (command === 'shims') process.exitCode = shims.command(rest[1], flags);
  else if (command === 'allow') process.exitCode = allowCommand(flags);
  else if (command === 'lock-gate') process.exitCode = await lockGateCommand(rest[1], flags);
  else if (command === 'gate-log') process.exitCode = gateLogCommand(flags);
  else if (command === 'gate') process.exitCode = await gateCommand(rest[1], flags);
  else if (command === 'explain' && flags.all) process.exitCode = await explainAllCommand(rest[1], flags);
  else if (command === 'explain') process.exitCode = await explainCommand(rest[1], flags);
  else if (command === 'why') process.exitCode = await whyCommand(rest[1], flags);
  else if (command === 'completions') process.exitCode = completionsCommand(rest[1]);
  else if (command === 'fix' && flags.applyPlan) process.exitCode = applyPlanCommand(flags);
  else if (command === 'check' && flags.watch) process.exitCode = await watchCommand(rest.length > 2 ? rest.slice(1) : rest[1], flags);
  else if (command === 'check') process.exitCode = await check(rest.length > 2 ? rest.slice(1) : rest[1], flags);
  else if (command === 'demo') process.exitCode = await demoCommand(flags);
  else if (command === 'ecosystems') process.exitCode = ecosystemsCommand(flags);
  else if (command === 'resolve') process.exitCode = await resolveCommand(rest[1], flags);
  else if (command === 'guard') process.exitCode = await guard(argv.slice(argv.indexOf('guard') + 1), flags);
  else if (command === 'hook') process.exitCode = hookCommand(rest[1], flags);
  else if (command === 'audit') process.exitCode = auditCommand(rest[1], flags);
  else if (command === 'diff-lock') process.exitCode = diffLockCommand(rest.slice(1), flags);
  else if (command === 'versions') process.exitCode = await versionsCommand(rest.slice(1), flags);
  else if (command === 'fleet') process.exitCode = await fleetCommand(rest.slice(1), flags);
  else if (command === 'scan-diff') process.exitCode = scanDiffCommand(rest.slice(1), flags);
  else if (command === 'monitor') process.exitCode = await monitorCommand(rest.slice(1), flags);
  else if (command === 'review') process.exitCode = await reviewCommand(rest[1], flags);
  else if (command === 'comment') process.exitCode = await commentCommand(rest[1], flags);
  else if (command === 'digest') process.exitCode = await digestCommand(rest[1], flags);
  else if (command === 'ledger') process.exitCode = await ledgerCommand(rest.slice(1), flags);
  else if (command === 'triage') process.exitCode = await triageCommand(rest[1], flags);
  else if (command === 'contract') process.exitCode = contractCommand(flags);
  else {
    recordWhy('unknown command "' + command + '"');
    process.stderr.write('slopwright: unknown command "' + command + '"\n\n' + help() + '\n');
    process.exitCode = 2;
  }
  // 17.9.0: the explanation goes last, on stdout, so a log keeps it after whatever the
  // command printed and before the code it explains.
  if (flags.explainExit) process.stdout.write(explainExit(process.exitCode || 0));
}

module.exports = { main, check, parseArgs, explainCommand, whyCommand, planFixes, fixRefusal, knownTarget, BOOLEAN, VALUED, VERSION };

if (require.main === module) main(process.argv.slice(2));
